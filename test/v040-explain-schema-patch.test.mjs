import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  BqaError,
  explainLabelRequest,
  renderExplainText,
  buildBqaJsonSchema,
  applyAtomicJsonPatch,
} from "../lib/core/index.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const CLI = path.join(ROOT, "scripts", "barcode-bqa.mjs");

test("explainLabelRequest tags [written] vs [default], computes dot candidates, and surfaces SST4 203dpi warning", () => {
  const exp = explainLabelRequest({
    payload: "MES2026",
    printerProfileId: "toshiba-bfv4-ts-300",
    moduleDots: 4,
  });
  assert.equal(exp.fields.payload.source, "written");
  assert.equal(exp.fields.printerProfileId.source, "written");
  assert.equal(exp.fields.moduleDots.source, "written");
  assert.equal(exp.fields.symbology.source, "default");
  assert.equal(exp.fields.labelSpecId.source, "default");
  assert.equal(exp.fields.sstPresetId.source, "default");
  assert.equal(exp.derived.dotsPerMm, 11.8);
  assert.equal(exp.derived.effectiveXmm, Number((4 / 11.8).toFixed(4)));
  assert.equal(exp.maturity.approvalPipeline, "stable");
  assert.equal(exp.maturity.optInCapabilities.artwork.status, "experimental");

  const text = renderExplainText(exp);
  assert.match(text, /\[written\]\s+payload\s+=\s+MES2026/);
  assert.match(text, /\[default\]\s+symbology\s+=\s+CODE128/);

  // SST 4 on 203 dpi (0 integer dot candidates) emits a warning finding
  const sst4 = explainLabelRequest({
    symbology: "GS1_DATAMATRIX",
    printerProfileId: "toshiba-bfv4-gs-203",
    sstPresetId: "gs1-sst4-2d-mro",
  });
  assert.equal(sst4.derived.dotCandidates.length, 0);
  assert.ok(sst4.findings.some((f) => f.kind === "warning" && f.code === "geometry.x_outside_profile"));
});

test("buildBqaJsonSchema emits Draft 2020-12 schemas with x-status: experimental tags and rejects unknown targets", () => {
  const all = buildBqaJsonSchema("all");
  assert.equal(all.$schema, "https://json-schema.org/draft/2020-12/schema");
  assert.ok(all.$defs.approvalRequest);
  assert.ok(all.$defs.verifierRecord);
  assert.ok(all.$defs.decodeRequest);
  assert.equal(all.$defs.benchmarkCase["x-status"], "experimental");
  assert.equal(all.$defs.experimentalCapabilities["x-status"], "experimental");

  for (const target of ["approval", "verifier", "decode", "benchmark", "patch"]) {
    const s = buildBqaJsonSchema(target);
    assert.equal(s.$schema, "https://json-schema.org/draft/2020-12/schema");
  }
  assert.throws(
    () => buildBqaJsonSchema("nonexistent"),
    (err) => err instanceof BqaError && err.code === "input.invalid_option",
  );
});

test("applyAtomicJsonPatch supports all 6 RFC 6902 ops, RFC 6901 escapes, prototype guard, and atomic rollback", () => {
  const original = {
    payload: "MES-001",
    moduleDots: 3,
    tags: ["a", "b"],
    "x/y~z": 10,
  };
  const snapshot = JSON.stringify(original);

  const patched = applyAtomicJsonPatch(original, [
    { op: "test", path: "/moduleDots", value: 3 },
    { op: "replace", path: "/moduleDots", value: 4 },
    { op: "add", path: "/tags/-", value: "c" },
    { op: "copy", from: "/payload", path: "/backupPayload" },
    { op: "move", from: "/backupPayload", path: "/hriText" },
    { op: "replace", path: "/x~1y~0z", value: 20 },
    { op: "remove", path: "/tags/0" },
  ]);

  // Input document is never mutated
  assert.equal(JSON.stringify(original), snapshot);
  assert.equal(patched.ok, true);
  assert.equal(patched.appliedOps, 7);
  assert.equal(patched.document.moduleDots, 4);
  assert.deepEqual(patched.document.tags, ["b", "c"]);
  assert.equal(patched.document.hriText, "MES-001");
  assert.equal(patched.document["x/y~z"], 20);
  // Canonical sorted-key JSON output
  const keys = Object.keys(JSON.parse(patched.canonicalJson));
  assert.deepEqual(keys, keys.slice().sort());

  // Prototype pollution guard
  for (const badPath of ["/__proto__/polluted", "/constructor/prototype/polluted", "/prototype/x"]) {
    assert.throws(
      () => applyAtomicJsonPatch(original, [{ op: "add", path: badPath, value: true }]),
      (err) => err instanceof BqaError && err.code === "patch.operation_failed",
    );
  }
  assert.equal(({}).polluted, undefined);

  // Failing test op rolls back atomically
  assert.throws(
    () => applyAtomicJsonPatch(original, [
      { op: "replace", path: "/moduleDots", value: 5 },
      { op: "test", path: "/payload", value: "WRONG" },
    ]),
    (err) => err instanceof BqaError && err.code === "patch.operation_failed" && err.where === "/1/path",
  );
  assert.equal(original.moduleDots, 3);
});

test("CLI patch --in-place --validate-approval writes atomically on pass and leaves file untouched on rejection", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "bqa-patch-cli-"));
  try {
    const reqPath = path.join(tmpDir, "req.json");
    const initial = JSON.stringify({ payload: "MES20261221", printerProfileId: "toshiba-bfv4-gs-203", moduleDots: 3 }, null, 2) + "\n";
    fs.writeFileSync(reqPath, initial, "utf8");

    // Attempt invalid patch (fractional moduleDots = 1.5) with --validate-approval
    const badRun = spawnSync(process.execPath, [
      CLI, "patch", "--in", reqPath,
      "--ops", JSON.stringify([{ op: "replace", path: "/moduleDots", value: 1.5 }]),
      "--in-place", "--validate-approval", "--json",
    ], { encoding: "utf8" });
    assert.equal(badRun.status, 1);
    const badErr = JSON.parse(badRun.stderr);
    assert.equal(badErr.code, "patch.operation_failed");
    // File must remain byte-identical to initial!
    assert.equal(fs.readFileSync(reqPath, "utf8"), initial);

    // Apply valid patch (switch to 300 dpi + 4 dots)
    const okRun = spawnSync(process.execPath, [
      CLI, "patch", "--in", reqPath,
      "--ops", JSON.stringify([
        { op: "replace", path: "/printerProfileId", value: "toshiba-bfv4-ts-300" },
        { op: "replace", path: "/moduleDots", value: 4 },
      ]),
      "--in-place", "--validate-approval", "--json",
    ], { encoding: "utf8" });
    assert.equal(okRun.status, 0, okRun.stderr);
    const updated = JSON.parse(fs.readFileSync(reqPath, "utf8"));
    assert.equal(updated.printerProfileId, "toshiba-bfv4-ts-300");
    assert.equal(updated.moduleDots, 4);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
