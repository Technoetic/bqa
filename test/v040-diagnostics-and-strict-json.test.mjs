import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  ERROR_CODE_CATALOGUE,
  FINDING_KINDS,
  BqaError,
  createBqaError,
  lookupErrorCode,
  formatErrorPayload,
  makeFinding,
  partitionFindings,
  parseStrictJson,
  renderErrorCodesMarkdown,
  validateAndApproveLabel,
  toGray255,
} from "../lib/core/index.mjs";
import { createBqaServer } from "../lib/server/bqa-server.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

test("ERROR_CODE_CATALOGUE is sorted, unique, maps legacy codes, and matches docs/reference/error-codes.md", () => {
  assert.ok(ERROR_CODE_CATALOGUE.length >= 30);
  const codes = ERROR_CODE_CATALOGUE.map((e) => e.code);
  const sorted = codes.slice().sort((a, b) => a.localeCompare(b));
  assert.deepEqual(codes, sorted);
  assert.equal(new Set(codes).size, codes.length);

  assert.equal(lookupErrorCode("GS1_CHECK_DIGIT_ERROR:01")?.code, "gs1.syntax_or_policy_error");
  assert.equal(lookupErrorCode("DL_CREDENTIALS_NOT_ALLOWED")?.code, "digital_link.invalid_uri");
  assert.equal(lookupErrorCode("UNKNOWN_PRINTER_PROFILE:ghost")?.code, "profile.unknown_preset");
  assert.equal(lookupErrorCode("FAULT_HOOK_ACTIVE")?.code, "fault.hook_active");

  const doc = fs.readFileSync(path.join(ROOT, "docs", "reference", "error-codes.md"), "utf8").replace(/\r\n/g, "\n");
  assert.equal(doc, renderErrorCodesMarkdown());
});

test("BqaError supports both constructor overloads and formatErrorPayload never throws or leaks non-finite details", () => {
  const e1 = new BqaError("json.duplicate_key", { message: "dup", where: "/a", details: { key: "a" } });
  const e2 = createBqaError("patch.operation_failed", "bad op", { where: "/0/path", details: { bad: Number.NaN } });
  assert.equal(e1.code, "json.duplicate_key");
  assert.equal(e1.where, "/a");
  assert.equal(e2.code, "patch.operation_failed");
  assert.equal(e2.message, "bad op");

  const p1 = formatErrorPayload(e1);
  assert.equal(p1.ok, false);
  assert.equal(p1.code, "json.duplicate_key");
  assert.equal(p1.where, "/a");
  assert.deepEqual(p1.details, { key: "a" });

  // Non-finite details must be dropped silently rather than crashing JSON serialization.
  const p2 = formatErrorPayload(e2);
  assert.equal(p2.ok, false);
  assert.equal(p2.code, "patch.operation_failed");
  assert.equal(p2.details, undefined);
});

test("makeFinding and partitionFindings separate fatal refusals from non-refusal warnings and info", () => {
  assert.deepEqual([...FINDING_KINDS], ["error", "unavailable", "deferred", "warning", "info"]);
  const list = [
    makeFinding({ kind: "info", code: "vision.cascade_fallback_used", message: "fallback used" }),
    makeFinding({ kind: "warning", code: "fault.hook_active", message: "hook active" }),
    makeFinding({ kind: "error", code: "geometry.non_integer_dots", message: "non-integer" }),
  ];
  const part = partitionFindings(list);
  assert.equal(part.ok, false);
  assert.equal(part.errors.length, 1);
  assert.equal(part.warnings.length, 1);
  assert.equal(part.info.length, 1);
  assert.throws(() => makeFinding({ kind: "bogus", code: "x", message: "y" }));
});

test("parseStrictJson enforces RFC 8259, rejects duplicate keys with RFC 6901 pointers, and enforces maxDepth", () => {
  const ok = parseStrictJson('{"a":1,"b":[true,false,null,"hi\\u0020\\ud83d\\ude00"],"c":{"x":2.5e-2}}');
  assert.equal(ok.a, 1);
  assert.equal(ok.b[3], "hi \ud83d\ude00");
  assert.equal(ok.c.x, 0.025);

  assert.throws(
    () => parseStrictJson('{"payload":"A","payload":"B"}'),
    (err) => err instanceof BqaError && err.code === "json.duplicate_key" && err.where === "/payload",
  );
  assert.throws(
    () => parseStrictJson('{"labelSpec":{"widthMm":70,"widthMm":80}}'),
    (err) => err instanceof BqaError && err.code === "json.duplicate_key" && err.where === "/labelSpec/widthMm",
  );
  assert.throws(
    () => parseStrictJson('{"items":[{"id":1},{"id":2,"id":3}]}'),
    (err) => err instanceof BqaError && err.code === "json.duplicate_key" && err.where === "/items/1/id",
  );
  // RFC 6901 escaping for '/' (~1) and '~' (~0)
  assert.throws(
    () => parseStrictJson('{"a/b~c":1,"a/b~c":2}'),
    (err) => err instanceof BqaError && err.code === "json.duplicate_key" && err.where === "/a~1b~0c",
  );
  // Depth limit
  const tooDeep = "[".repeat(70) + "0" + "]".repeat(70);
  assert.throws(
    () => parseStrictJson(tooDeep, { requireObject: false, maxDepth: 64 }),
    (err) => err instanceof BqaError && err.code === "json.depth_exceeded",
  );
  // Trailing garbage & non-object when requireObject=true
  assert.throws(
    () => parseStrictJson('{"a":1} trailing'),
    (err) => err instanceof BqaError && err.code === "json.parse_error",
  );
  assert.throws(
    () => parseStrictJson("[1,2,3]", { requireObject: true }),
    (err) => err instanceof BqaError && err.code === "json.parse_error",
  );
});

test("REST server rejects duplicate-key JSON bodies with HTTP 400 json.duplicate_key and forwards recordAttempts on /bqa/v1/decode", async () => {
  const token = "bqa-v040-test-secret-token-987654";
  const srv = createBqaServer({ host: "127.0.0.1", port: 0, token });
  const bound = await srv.listen();
  const baseUrl = `http://${bound.host}:${bound.port}`;
  try {
    const dupRes = await fetch(`${baseUrl}/bqa/v1/approve`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: '{"payload":"MES1","payload":"MES2"}',
    });
    assert.equal(dupRes.status, 400);
    const dupBody = await dupRes.json();
    assert.equal(dupBody.ok, false);
    assert.equal(dupBody.code, "json.duplicate_key");
    assert.equal(dupBody.where, "/payload");
    assert.ok(typeof dupBody.hint === "string" && dupBody.hint.length > 0);

    // Encode a valid CODE128 bitmap and decode with recordAttempts: true
    const approved = await validateAndApproveLabel({ payload: "TRACE2026", moduleDots: 3, renderSvg: false });
    assert.equal(approved.approved, true);
    const gray = toGray255(approved.artifact.bitmap);
    const decRes = await fetch(`${baseUrl}/bqa/v1/decode`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        width: approved.artifact.widthDots,
        height: approved.artifact.heightDots,
        grayBase64: Buffer.from(gray).toString("base64"),
        recordAttempts: true,
      }),
    });
    assert.equal(decRes.status, 200);
    const decBody = await decRes.json();
    assert.equal(decBody.ok, true);
    assert.equal(decBody.text, "TRACE2026");
    assert.ok(typeof decBody.cascadeStage === "string");
    assert.ok(Array.isArray(decBody.cascadeAttempts) && decBody.cascadeAttempts.length >= 1);
    assert.ok(Array.isArray(decBody.findings));
  } finally {
    await srv.close();
  }
});
