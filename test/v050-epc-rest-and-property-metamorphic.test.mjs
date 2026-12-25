import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  computeGs1Mod10,
  parseGs1DigitalLink,
  buildGs1DigitalLink,
  digitalLinkToEpcUrn,
  epcUrnToDigitalLink,
  buildEpcisObjectEvent,
  resolveDeterministicNow,
  buildProvenanceEnvelope,
  validateAndApproveLabel,
  toGray255,
  applyAtomicJsonPatch,
  canonicalJsonStringify,
} from "../lib/core/index.mjs";
import { createBqaServer } from "../lib/server/bqa-server.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const CLI = path.join(ROOT, "scripts", "barcode-bqa.mjs");

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomDigits(rng, len) {
  let s = "";
  for (let i = 0; i < len; i++) s += String(Math.floor(rng() * 10));
  return s;
}

function randomAlnum(rng, minLen, maxLen, alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-.") {
  const len = minLen + Math.floor(rng() * (maxLen - minLen + 1));
  let s = "";
  for (let i = 0; i < len; i++) s += alphabet[Math.floor(rng() * alphabet.length)];
  return s;
}

// Minimal deterministic shrinker for property-based test counterexample minimization (Hypothesis pattern)
function shrinkString(str, predicateStillFails) {
  let current = str;
  while (current.length > 1) {
    let shrunk = false;
    for (let i = 0; i < current.length; i++) {
      const candidate = current.slice(0, i) + current.slice(i + 1);
      if (candidate.length > 0 && predicateStillFails(candidate)) {
        current = candidate;
        shrunk = true;
        break;
      }
    }
    if (!shrunk) break;
  }
  return current;
}

test("GS1 TDS 2.3 EPC URN <-> Digital Link bijective translation and EPCIS 2.0.1 ObjectEvent work offline", () => {
  // 1. SGTIN (including literal dot in serial)
  const dlSgtin = "https://id.gs1.org/01/09506000134352/21/SN.2026-01";
  const toSgtin = digitalLinkToEpcUrn(dlSgtin, { companyPrefixLength: 7 });
  assert.equal(toSgtin.ok, true);
  assert.equal(toSgtin.scheme, "sgtin");
  assert.equal(toSgtin.urn, "urn:epc:id:sgtin:9506000.013435.SN.2026-01");
  assert.equal(toSgtin.resolverCalled, false);
  const backSgtin = epcUrnToDigitalLink(toSgtin.urn);
  assert.equal(backSgtin.ok, true);
  assert.equal(backSgtin.byAi["01"], "09506000134352");
  assert.equal(backSgtin.byAi["21"], "SN.2026-01");
  assert.equal(backSgtin.digitalLink, dlSgtin);

  // 2. LGTIN (class-level)
  const gs1Lot = "]d2010950600013435210LOT26A";
  const toLgtin = digitalLinkToEpcUrn(gs1Lot, { companyPrefixLength: 7 });
  assert.equal(toLgtin.ok, true);
  assert.equal(toLgtin.scheme, "lgtin");
  assert.equal(toLgtin.level, "class");
  assert.equal(toLgtin.urn, "urn:epc:class:lgtin:9506000.013435.LOT26A");
  const backLgtin = epcUrnToDigitalLink(toLgtin.urn);
  assert.equal(backLgtin.ok, true);
  assert.equal(backLgtin.byAi["01"], "09506000134352");
  assert.equal(backLgtin.byAi["10"], "LOT26A");

  // 3. SSCC
  const ssccBody = "30614141123456789";
  const sscc18 = ssccBody + computeGs1Mod10(ssccBody);
  const toSscc = digitalLinkToEpcUrn(`00${sscc18}`, { companyPrefixLength: 7 });
  assert.equal(toSscc.ok, true);
  assert.equal(toSscc.scheme, "sscc");
  assert.equal(toSscc.urn, "urn:epc:id:sscc:0614141.3123456789");
  const backSscc = epcUrnToDigitalLink(toSscc.urn);
  assert.equal(backSscc.ok, true);
  assert.equal(backSscc.byAi["00"], sscc18);

  // 4. SGLN (including 12-digit GCP with empty locationRef)
  const glnBody = "061414112345";
  const gln13 = glnBody + computeGs1Mod10(glnBody);
  const toSgln12 = digitalLinkToEpcUrn(`414${gln13}`, { companyPrefixLength: 12 });
  assert.equal(toSgln12.ok, true);
  assert.equal(toSgln12.urn, "urn:epc:id:sgln:061414112345..0");
  const backSgln12 = epcUrnToDigitalLink(toSgln12.urn);
  assert.equal(backSgln12.ok, true);
  assert.equal(backSgln12.byAi["414"], gln13);

  // Fail closed on invalid GCP length or malformed URN
  assert.equal(digitalLinkToEpcUrn(dlSgtin, { companyPrefixLength: 5 }).code, "EPC_INVALID_GCP_LENGTH");
  assert.equal(epcUrnToDigitalLink("urn:epc:id:sgtin:12345.12345678.SN1").code, "EPC_INVALID_URN");

  // 5. EPCIS 2.0.1 ObjectEvent (instance -> epcList, class -> quantityList)
  const instEv = buildEpcisObjectEvent({
    payload: dlSgtin,
    eventTime: "2026-12-24T00:00:00Z",
    readPoint: "urn:epc:id:sgln:0614141.12345.0",
  });
  assert.equal(instEv.ok, true);
  assert.equal(instEv.epcisVersion, "2.0.1");
  assert.equal(instEv.event.type, "ObjectEvent");
  assert.deepEqual(instEv.event.epcList, [dlSgtin]);
  assert.equal(instEv.event.eventTime, "2026-12-24T00:00:00.000Z");

  const classEv = buildEpcisObjectEvent({
    payload: gs1Lot,
    eventTime: "2026-12-24T00:00:00Z",
    includeDigitalLink: false,
  });
  assert.equal(classEv.ok, true);
  assert.deepEqual(classEv.event.epcList, []);
  assert.deepEqual(classEv.event.quantityList, [{ epcClass: toLgtin.urn }]);
});

test("resolveDeterministicNow honors SOURCE_DATE_EPOCH and buildProvenanceEnvelope stamps timestampSource", () => {
  const prev = process.env.SOURCE_DATE_EPOCH;
  try {
    process.env.SOURCE_DATE_EPOCH = "1766534400"; // 2025-12-24T00:00:00.000Z
    const resolved = resolveDeterministicNow();
    assert.equal(resolved.source, "SOURCE_DATE_EPOCH");
    assert.equal(resolved.iso, "2025-12-24T00:00:00.000Z");

    const env = buildProvenanceEnvelope({ dataset: "test.ds", computedMs: 12.345, servedMs: 13.0 });
    assert.equal(env.timestamp, "2025-12-24T00:00:00.000Z");
    assert.equal(env.timestampSource, "SOURCE_DATE_EPOCH");
    assert.equal(env.computedMs, 12.35);

    // Explicit timestamp overrides SOURCE_DATE_EPOCH
    const explicit = resolveDeterministicNow("2026-01-01T00:00:00Z");
    assert.equal(explicit.source, "explicit");
    assert.equal(explicit.iso, "2026-01-01T00:00:00.000Z");

    // Non-integer SOURCE_DATE_EPOCH fails closed
    process.env.SOURCE_DATE_EPOCH = "not-an-epoch";
    assert.throws(() => resolveDeterministicNow(), /INVALID_SOURCE_DATE_EPOCH/);
  } finally {
    if (prev === undefined) delete process.env.SOURCE_DATE_EPOCH;
    else process.env.SOURCE_DATE_EPOCH = prev;
  }
});

test("REST server enforces /bqa/v1/ready gate (503 -> 200), compute budget guard, provenance, and /bqa/v1/diagnose", async () => {
  const token = "bqa_v050_secret_token_0123456789";
  const srv = createBqaServer({ host: "127.0.0.1", port: 0, token, autoWarmup: false });
  const { port } = await srv.listen();
  const base = `http://127.0.0.1:${port}`;
  const auth = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };

  try {
    // Alive (/health = 200) but not yet warmed (/ready = 503)
    const h = await fetch(`${base}/bqa/v1/health`);
    assert.equal(h.status, 200);
    const rPending = await fetch(`${base}/bqa/v1/ready`);
    assert.equal(rPending.status, 503);
    const rPendingJson = await rPending.json();
    assert.equal(rPendingJson.ready, false);
    assert.equal(rPendingJson.code, "server.not_ready");

    // Warmup -> /ready transitions to 200
    const w = await srv.warmup();
    assert.equal(w.ready, true);
    const rReady = await fetch(`${base}/bqa/v1/ready`);
    assert.equal(rReady.status, 200);
    const rReadyJson = await rReady.json();
    assert.equal(rReadyJson.ready, true);
    assert.equal(rReadyJson.gate, "passed");
    assert.equal(rReadyJson.wasmReady, true);
    assert.ok(rReadyJson.provenance.timestamp);

    // Pre-execution compute budget guard blocks oversized budgetMs and pixel dimensions with 400
    const badBudget = await fetch(`${base}/bqa/v1/decode`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({ grayBase64: "AA==", width: 1, height: 1, budgetMs: 9999 }),
    });
    assert.equal(badBudget.status, 400);
    const badBudgetJson = await badBudget.json();
    assert.equal(badBudgetJson.code, "server.compute_budget_exceeded");
    assert.equal(badBudgetJson.details.maxBudgetMs, 5000);

    const badDim = await fetch(`${base}/bqa/v1/decode`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({ grayBase64: "AA==", width: 5000, height: 1000 }),
    });
    assert.equal(badDim.status, 400);
    const badDimJson = await badDim.json();
    assert.equal(badDimJson.code, "server.compute_budget_exceeded");

    // Valid /decode returns provenance envelope
    const approved = await validateAndApproveLabel({ payload: "PROV2026", moduleDots: 3, renderSvg: false });
    const grayB64 = Buffer.from(toGray255(approved.artifact.bitmap)).toString("base64");
    const dec = await fetch(`${base}/bqa/v1/decode`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({ grayBase64: grayB64, width: approved.artifact.widthDots, height: approved.artifact.heightDots }),
    });
    assert.equal(dec.status, 200);
    const decJson = await dec.json();
    assert.equal(decJson.ok, true);
    assert.equal(decJson.provenance.dataset, "bqa.vision.decode");
    assert.ok(typeof decJson.provenance.computedMs === "number");

    // Authenticated /bqa/v1/diagnose returns 6-panel overlay + provenance
    const diag = await fetch(`${base}/bqa/v1/diagnose`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({ payload: "DIAG-HTTP-01", symbology: "CODE128", moduleDots: 3, includeStress: false }),
    });
    assert.equal(diag.status, 200);
    const diagJson = await diag.json();
    assert.equal(diagJson.ok, true);
    assert.equal(diagJson.separateScoreSpaces, true);
    assert.equal(diagJson.panels.length, 6);
    assert.equal(diagJson.provenance.dataset, "bqa.diagnose.overlay");
  } finally {
    await srv.close();
  }
});

test("CLI v0.5.0 subcommands (epc, diagnose, explain --replay --orientation, lcl --anytime, artwork --iso2024 --qualify, status SOURCE_DATE_EPOCH)", () => {
  const epcUrn = JSON.parse(execFileSync(process.execPath, [CLI, "epc", "--to-urn", "https://id.gs1.org/01/09506000134352/21/SN42"], { encoding: "utf8" }));
  assert.equal(epcUrn.ok, true);
  assert.equal(epcUrn.urn, "urn:epc:id:sgtin:9506000.013435.SN42");

  const epcDl = JSON.parse(execFileSync(process.execPath, [CLI, "epc", "--to-dl", epcUrn.urn], { encoding: "utf8" }));
  assert.equal(epcDl.ok, true);
  assert.equal(epcDl.byAi["21"], "SN42");

  const epcis = JSON.parse(execFileSync(process.execPath, [CLI, "epc", "--epcis-event", "--payload", "https://id.gs1.org/01/09506000134352/21/SN42"], {
    encoding: "utf8",
    env: { ...process.env, SOURCE_DATE_EPOCH: "1766534400" },
  }));
  assert.equal(epcis.ok, true);
  assert.equal(epcis.event.eventTime, "2025-12-24T00:00:00.000Z");

  const diag = JSON.parse(execFileSync(process.execPath, [CLI, "diagnose", "--payload", "MES20261221", "--dots", "3", "--no-stress"], { encoding: "utf8" }));
  assert.equal(diag.separateScoreSpaces, true);
  assert.equal(diag.panels.length, 6);
  assert.equal(diag.provenance.dataset, "bqa.cli.diagnose");

  const exp = JSON.parse(execFileSync(process.execPath, [CLI, "explain", "--payload", "MES20261221", "--dots", "3", "--replay", "--orientation", "picket_fence", "--json"], { encoding: "utf8" }));
  assert.equal(exp.thermalOrientationRisk.riskLevel, "high");
  assert.ok(exp.replay.curl.includes("$BQA_SERVER_TOKEN"));

  const lcl = JSON.parse(execFileSync(process.execPath, [CLI, "lcl", "--trials", "100", "--failures", "1", "--anytime"], { encoding: "utf8" }));
  assert.ok(lcl.anytimeValid95Lcl <= lcl.oneSided95Lcl);

  const art = JSON.parse(execFileSync(process.execPath, [CLI, "artwork", "--payload", "ART2026", "--symbology", "DATAMATRIX", "--label", "70x50", "--dots", "4", "--iso2024", "--qualify"], { encoding: "utf8" }));
  assert.equal(art.iso2024.predicted, true);
  assert.equal(art.multiScaleQualification.qualified, true);

  const st = JSON.parse(execFileSync(process.execPath, [CLI, "status"], {
    encoding: "utf8",
    env: { ...process.env, SOURCE_DATE_EPOCH: "1766534400" },
  }));
  assert.equal(st.checkedAt, "2025-12-24T00:00:00.000Z");
});

test("Seeded property-based & metamorphic invariants (Code128/DM/QR round-trip + scale monotonicity, Digital Link/EPC bijection, RFC 6902 patch reversibility)", async () => {
  const rng = mulberry32(20260501);

  // Verify shrinker helper deterministically minimizes a failing predicate
  const shrunk = shrinkString("ABCDEFG12345", (s) => s.includes("G") && s.includes("3"));
  assert.equal(shrunk, "G3");

  // Property 1 + Metamorphic Relation: Random payloads approve cleanly and scaling moduleDots 2 -> 3 increases widthDots strictly
  for (let i = 0; i < 15; i++) {
    const payload = randomAlnum(rng, 4, 10, "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-");
    const r2 = await validateAndApproveLabel({ payload, symbology: "CODE128", moduleDots: 2, labelSpecId: "70x30", renderSvg: false });
    const r3 = await validateAndApproveLabel({ payload, symbology: "CODE128", moduleDots: 3, labelSpecId: "70x30", renderSvg: false });
    assert.equal(r2.approved, true, `Code128 2dot failed for ${payload}`);
    assert.equal(r3.approved, true, `Code128 3dot failed for ${payload}`);
    assert.ok(r3.artifact.widthDots > r2.artifact.widthDots, "Metamorphic scale relation violated");
    assert.equal(r2.artifact.expectedRawHex, r3.artifact.expectedRawHex);
  }
  for (let i = 0; i < 10; i++) {
    const payload = randomAlnum(rng, 4, 16, "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-.");
    const sym = i % 2 === 0 ? "DATAMATRIX" : "QR";
    const res = await validateAndApproveLabel({ payload, symbology: sym, moduleDots: 3, labelSpecId: "70x50", renderSvg: false });
    assert.equal(res.approved, true, `${sym} approval failed for ${payload}`);
  }

  // Property 2 + Metamorphic Relation: 40 random EPC/Digital Link tuples satisfy exact bijection AND path <-> compressed query invariance
  for (let i = 0; i < 40; i++) {
    const gcpLen = 6 + (i % 7); // 6..12
    const kind = i % 4;
    let dlPath, dlCompressed;
    if (kind === 0) {
      const body = randomDigits(rng, 13);
      const gtin14 = body + computeGs1Mod10(body);
      const serial = randomAlnum(rng, 3, 12, "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-.");
      dlPath = buildGs1DigitalLink({ byAi: { "01": gtin14, "21": serial } }, { origin: "https://id.gs1.org", compressed: false });
      dlCompressed = buildGs1DigitalLink({ byAi: { "01": gtin14, "21": serial } }, { origin: "https://id.gs1.org", compressed: true });
    } else if (kind === 1) {
      const body = randomDigits(rng, 13);
      const gtin14 = body + computeGs1Mod10(body);
      const lot = randomAlnum(rng, 3, 12, "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-.");
      dlPath = buildGs1DigitalLink({ byAi: { "01": gtin14, "10": lot } }, { origin: "https://id.gs1.org", compressed: false });
      dlCompressed = buildGs1DigitalLink({ byAi: { "01": gtin14, "10": lot } }, { origin: "https://id.gs1.org", compressed: true });
    } else if (kind === 2) {
      const body = randomDigits(rng, 17);
      const sscc18 = body + computeGs1Mod10(body);
      dlPath = buildGs1DigitalLink({ byAi: { "00": sscc18 } }, { origin: "https://id.gs1.org", compressed: false });
      dlCompressed = buildGs1DigitalLink({ byAi: { "00": sscc18 } }, { origin: "https://id.gs1.org", compressed: true });
    } else {
      const body = randomDigits(rng, 12);
      const gln13 = body + computeGs1Mod10(body);
      dlPath = buildGs1DigitalLink({ byAi: { "414": gln13 } }, { origin: "https://id.gs1.org", compressed: false });
      dlCompressed = buildGs1DigitalLink({ byAi: { "414": gln13 } }, { origin: "https://id.gs1.org", compressed: true });
    }
    const p1 = parseGs1DigitalLink(dlPath);
    const p2 = parseGs1DigitalLink(dlCompressed);
    assert.equal(p1.ok, true);
    assert.equal(p2.ok, true);
    assert.equal(p1.canonicalElementString, p2.canonicalElementString, "Path vs compressed query metamorphic invariance violated");

    const urn = digitalLinkToEpcUrn(dlPath, { companyPrefixLength: gcpLen });
    assert.equal(urn.ok, true);
    const back = epcUrnToDigitalLink(urn.urn);
    assert.equal(back.ok, true);
    assert.equal(back.canonicalElementString, p1.canonicalElementString, `EPC bijection violated for ${urn.urn}`);
  }

  // Property 3: 30 random RFC 6902 JSON Patch add+remove round-trips restore exact canonical JSON
  for (let i = 0; i < 30; i++) {
    const baseDoc = { payload: `P-${i}`, moduleDots: 2 + (i % 4), tags: ["a", "b"] };
    const key = `k${i}`;
    const val = randomAlnum(rng, 2, 10);
    const step1 = applyAtomicJsonPatch(baseDoc, [{ op: "add", path: `/${key}`, value: val }]);
    const step2 = applyAtomicJsonPatch(step1.document, [{ op: "remove", path: `/${key}` }]);
    assert.equal(step2.canonicalJson, canonicalJsonStringify(baseDoc));
  }
});
