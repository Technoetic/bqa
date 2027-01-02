import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createBqaServer } from "../lib/server/bqa-server.mjs";
import { validateAndApproveLabel, toGray255 } from "../lib/core/index.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const CLI = path.join(ROOT, "scripts", "barcode-bqa.mjs");

test("BQA HTTP server enforces loopback host, Bearer token auth, approval/decode/scan/verify/kpi endpoints", async () => {
  assert.throws(() => createBqaServer({ host: "0.0.0.0", token: "1234567890123456" }), /NON_LOOPBACK_HOST_FORBIDDEN/);
  assert.throws(() => createBqaServer({ host: "127.0.0.1", token: "short" }), /BQA_SERVER_TOKEN_TOO_SHORT/);

  const token = "bqa_test_secret_token_9876543210";
  const srv = createBqaServer({ host: "127.0.0.1", port: 0, token });
  const { port } = await srv.listen();
  const base = `http://127.0.0.1:${port}`;
  const auth = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };

  try {
    const h = await fetch(`${base}/bqa/v1/health`);
    assert.equal(h.status, 200);
    assert.equal(h.headers.get("x-content-type-options"), "nosniff");

    // Missing token -> 401
    const unauth = await fetch(`${base}/bqa/v1/profiles`);
    assert.equal(unauth.status, 401);

    // Approve valid Code 128 + register labelId
    const ap = await fetch(`${base}/bqa/v1/approve`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({ payload: "MES20261221", symbology: "CODE128", moduleDots: 3, labelId: "L-100" }),
    });
    assert.equal(ap.status, 200);
    const apJson = await ap.json();
    assert.equal(apJson.approved, true);
    assert.equal(apJson.stressProfile.misreads, 0);
    assert.ok(apJson.tpcl.includes("\x1bXB00;"));

    // Approve valid 2D Data Matrix ECC200 over HTTP
    const dm = await fetch(`${base}/bqa/v1/approve`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({ payload: "DM-HTTP-01", symbology: "DATAMATRIX", labelSpecId: "70x50", moduleDots: 3, emitZpl: true }),
    });
    assert.equal(dm.status, 200);
    const dmJson = await dm.json();
    assert.equal(dmJson.approved, true);
    assert.ok(dmJson.zpl.includes("^BXN,3,200"));

    // Approve UTF-8 QR and CODE39 over HTTP -> must succeed (200) using lossless SG_DOTMAP TPCL fallback
    const utf8Qr = await fetch(`${base}/bqa/v1/approve`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({ payload: "한글QR테스트", symbology: "QR", labelSpecId: "70x50", moduleDots: 3, emitZpl: true }),
    });
    assert.equal(utf8Qr.status, 200);
    const utf8QrJson = await utf8Qr.json();
    assert.equal(utf8QrJson.approved, true);
    assert.equal(utf8QrJson.tpclFormat, "SG_DOTMAP");
    assert.ok(utf8QrJson.tpcl.includes("\x1bSG;"));
    assert.equal(utf8QrJson.zplFormat, "GF_DOTMAP");
    assert.match(utf8QrJson.zpl, /\^GFA,/);

    const c39Http = await fetch(`${base}/bqa/v1/approve`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({ payload: "PART-01", symbology: "CODE39", labelSpecId: "70x50", moduleDots: 2 }),
    });
    assert.equal(c39Http.status, 200);
    const c39Json = await c39Http.json();
    assert.equal(c39Json.tpclFormat, "SG_DOTMAP");

    // Non-object JSON body -> 400; negative /decode dimensions -> 400; oversized body (>256 KiB) -> clean 413
    const nullBody = await fetch(`${base}/bqa/v1/approve`, { method: "POST", headers: auth, body: "null" });
    assert.equal(nullBody.status, 400);
    const badDec = await fetch(`${base}/bqa/v1/decode`, { method: "POST", headers: auth, body: JSON.stringify({ grayBase64: "AA==", width: -1, height: -1 }) });
    assert.equal(badDec.status, 400);
    const bigBody = await fetch(`${base}/bqa/v1/approve`, { method: "POST", headers: auth, body: JSON.stringify({ payload: "A".repeat(300_000) }) });
    assert.equal(bigBody.status, 413);

    // 1.5-dot fractional rejected -> 422
    const bad = await fetch(`${base}/bqa/v1/approve`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({ payload: "MES20261221", moduleDots: 1.5 }),
    });
    assert.equal(bad.status, 422);

    // Decode grayscale buffer over HTTP
    const localApproved = await validateAndApproveLabel({ payload: "HTTPDEC1", moduleDots: 3, renderSvg: false });
    const grayB64 = Buffer.from(toGray255(localApproved.artifact.bitmap)).toString("base64");
    const dec = await fetch(`${base}/bqa/v1/decode`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({ grayBase64: grayB64, width: localApproved.artifact.widthDots, height: localApproved.artifact.heightDots, invertLuminance: false }),
    });
    const decJson = await dec.json();
    assert.equal(decJson.ok, true);
    assert.equal(decJson.text, "HTTPDEC1");

    // Idempotent scan commit
    const scanBody = JSON.stringify({
      operationId: "OP-1", labelId: "L-100", operationType: "ASSY", operationGeneration: 1,
      rawPayloadHex: apJson.artifact.expectedRawHex, labelGeneration: 1, latencyMs: 12,
    });
    const s1 = await (await fetch(`${base}/bqa/v1/scan-attempts`, { method: "POST", headers: auth, body: scanBody })).json();
    const s2 = await (await fetch(`${base}/bqa/v1/scan-attempts`, { method: "POST", headers: auth, body: scanBody })).json();
    assert.equal(s1.duplicate, false);
    assert.equal(s2.duplicate, true);

    // Verifier endpoint blocks synthetic grade -> 400; accepts real verifier -> 201
    const vBad = await fetch(`${base}/bqa/v1/verify-results`, {
      method: "POST", headers: auth, body: JSON.stringify({ standard: "ISO/IEC 15416:2025", overallGrade: 4.0, isSyntheticDecode: true }),
    });
    assert.equal(vBad.status, 400);
    const vOk = await fetch(`${base}/bqa/v1/verify-results`, {
      method: "POST", headers: auth, body: JSON.stringify({ labelId: "L-100", standard: "ISO/IEC 29158:2025", overallGrade: 3.49, verifierModel: "ISO-15426-2" }),
    });
    assert.equal(vOk.status, 201);

    const kpi = await (await fetch(`${base}/bqa/v1/kpi`, { headers: auth })).json();
    assert.equal(kpi.totalFirstTriggers, 1, "replaying a receipt does not produce a new physical trigger");
    assert.equal(kpi.failureLayers.DUPLICATE_SCAN, 1);
    assert.equal(kpi.verifyRecordsCount, 1);
    assert.equal(kpi.kpis.far, 0); // backwards-compatible numeric placeholder
    assert.equal(kpi.kpiEvidence.kpis.far, null);
    assert.equal(kpi.kpiEvidence.denominators.explicitNegativeOutcomes, 0);
    assert.equal(kpi.kpiEvidence.kpis.meanDecodeMs, 12);
    assert.equal(kpi.kpiEvidence.confidence.populationClaimAllowed, false);
  } finally {
    await srv.close();
  }

  // IPv6 loopback (::1) bracketed URL handling regression
  const srv6 = createBqaServer({ host: "::1", port: 0, token });
  try {
    const { port: port6 } = await srv6.listen();
    const h6 = await fetch(`http://[::1]:${port6}/bqa/v1/health`);
    assert.equal(h6.status, 200);
    const j6 = await h6.json();
    assert.equal(j6.host, "::1");
  } finally {
    await srv6.close();
  }
});

test("CLI subcommands (check, approve, gs1, lcl, degrade, demo) execute cleanly", () => {
  const goodOut = JSON.parse(execFileSync(process.execPath, [CLI, "check", "--project", path.join(ROOT, "examples", "mes-sample-good"), "--fail-on-finding", "--json"], { encoding: "utf8" }));
  assert.equal(goodOut.findingsCount, 0);

  const lclOut = JSON.parse(execFileSync(process.execPath, [CLI, "lcl", "--target", "0.999"], { encoding: "utf8" }));
  assert.deepEqual(lclOut.minSamples, { c0: 2995, c1: 4742, c2: 6294 });

  const gs1Out = JSON.parse(execFileSync(process.execPath, [CLI, "gs1", "--payload", "]C1010950600013435210LOT99\\x1d21SN01"], { encoding: "utf8" }));
  assert.equal(gs1Out.ok, true);
  assert.equal(gs1Out.lotId, "LOT99");

  const qrOut = JSON.parse(execFileSync(process.execPath, [CLI, "approve", "--payload", "CLI-QR-TEST", "--symbology", "QR", "--label", "70x50", "--dots", "3", "--stress"], { encoding: "utf8" }));
  assert.equal(qrOut.approved, true);
  assert.equal(qrOut.stress.totalCases, 13);
  assert.equal(qrOut.stress.baseCascadeOk, true);
  assert.equal(qrOut.stress.misreads, 0);

  const tmpHtml = path.join(os.tmpdir(), `bqa-cli-demo-${Date.now()}.html`);
  try {
    const demoRes = JSON.parse(execFileSync(process.execPath, [CLI, "demo", "--out", tmpHtml], { encoding: "utf8" }));
    assert.equal(demoRes.ok, true);
    assert.ok(fs.readFileSync(tmpHtml, "utf8").includes("window.MesBarcodeBqa"));
  } finally {
    if (fs.existsSync(tmpHtml)) fs.unlinkSync(tmpHtml);
  }
});
