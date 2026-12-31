import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  inspectAimScanInput,
  formatVerifierGradeNotation,
  laneyPChart,
  ewmaChart,
  bernoulliCusum,
  percentilePpk,
  individualsMovingRange,
  attributeAgreement,
  weightedKappa,
  intraclassCorrelation,
  blandAltman,
} from "../lib/core/index.mjs";
import { auditFiles } from "../lib/audit/controls.mjs";
import { buildAuditSarifReport, auditFindingFingerprint } from "../lib/audit/sarif.mjs";

const GTIN = "09506000134352"; // valid Mod-10 body used across GS1 fixtures

test("AIM inspection confirms GS1 identifiers and flags payload mismatch", () => {
  const ok = inspectAimScanInput(`]C1` + "01" + GTIN, { expectedSymbology: "GS1_128", expectedGs1: true });
  assert.equal(ok.ok, true);
  assert.equal(ok.gs1, true);
  assert.equal(ok.payload, "01" + GTIN);

  // Plain Code 128 where GS1-128 was expected: the classic silent swap.
  const swapped = inspectAimScanInput("]C0" + "01" + GTIN, { expectedSymbology: "GS1_128", expectedGs1: true });
  assert.equal(swapped.ok, false);
  assert.ok(swapped.warnings.includes("AIM_SYMBOLOGY_MISMATCH"));
  assert.ok(swapped.warnings.includes("AIM_GS1_EXPECTATION_MISMATCH"));

  // GS1 identifier, payload that does not parse as GS1.
  const badPayload = inspectAimScanInput("]d2HELLO-WORLD");
  assert.ok(badPayload.warnings.includes("AIM_GS1_PAYLOAD_UNPARSEABLE"));

  // Non-GS1 identifier carrying 0x1D separators.
  const sep = inspectAimScanInput("]C0ABC\x1dDEF");
  assert.ok(sep.warnings.includes("AIM_NON_GS1_WITH_GS_SEPARATOR"));

  // Unknown identifier and missing identifier are explicit, never assumed.
  assert.ok(inspectAimScanInput("]z9ABC").warnings.includes("AIM_UNKNOWN_IDENTIFIER"));
  const missing = inspectAimScanInput("01" + GTIN, { expectedGs1: true });
  assert.equal(missing.present, false);
  assert.equal(missing.gs1, null);
  assert.ok(missing.warnings.includes("AIM_MISSING_GS1_UNPROVEN"));
  assert.equal(inspectAimScanInput("PLAIN123").ok, true);
});

test("verifier grade notation formats grade/aperture/wavelength and disclaims 15426", () => {
  const out = formatVerifierGradeNotation({ overallGrade: 2.5, apertureMil: 6, wavelengthNm: 660, standard: "ISO/IEC 15416:2025" });
  assert.equal(out.notation, "2.5/06/660");
  assert.equal(out.iso15426Tested, false);
  assert.match(out.disclaimer, /15426/);
  const dpm = formatVerifierGradeNotation({ overallGrade: 3.0, apertureMil: 10, wavelengthNm: 660, lightingAngle: 45 });
  assert.equal(dpm.notation, "3.0/10/660/45");
  const unknown = formatVerifierGradeNotation({ overallGrade: 1.5 });
  assert.equal(unknown.notation, "1.5/?/?");
});

function badReport() {
  return auditFiles([{
    rel: "src/label.js",
    ext: ".js",
    content: "JsBarcode(el, code, { format: 'CODE128', margin: 0, width: 1.5 });\nconst pitch = 25.4 / 203;\n",
  }]);
}

test("SARIF output maps controls to rules and findings to results", () => {
  const report = badReport();
  assert.ok(report.findingsCount >= 3);
  const sarif = buildAuditSarifReport(report, { version: "0.9.0" });
  assert.equal(sarif.version, "2.1.0");
  assert.equal(sarif.runs[0].tool.driver.rules.length, 21);
  assert.equal(sarif.runs[0].results.length, report.findingsCount);
  for (const r of sarif.runs[0].results) {
    assert.match(r.partialFingerprints["bqa/v1"], /^[0-9a-f]{64}$/);
    assert.ok(["error", "warning", "note"].includes(r.level));
    assert.equal(r.baselineState, undefined);
  }
  // Silence positive control: clean code yields zero results, rules intact.
  const clean = buildAuditSarifReport(auditFiles([{ rel: "a.js", ext: ".js", content: "const x = 1;\n" }]));
  assert.equal(clean.runs[0].results.length, 0);
  assert.equal(clean.runs[0].tool.driver.rules.length, 21);
});

test("SARIF baseline reads every run and reports absent findings", () => {
  const report = badReport();
  const first = buildAuditSarifReport(report);
  // Split the baseline across two runs: results in runs[1] must still match.
  const split = {
    version: "2.1.0",
    runs: [
      { tool: first.runs[0].tool, results: first.runs[0].results.slice(0, 1) },
      { tool: first.runs[0].tool, results: first.runs[0].results.slice(1) },
    ],
  };
  const again = buildAuditSarifReport(report, { baseline: split });
  assert.ok(again.runs[0].results.every((r) => r.baselineState === "unchanged"));

  // A finding that disappears is reported absent, not dropped.
  const shrunk = buildAuditSarifReport(auditFiles([{ rel: "a.js", ext: ".js", content: "const x = 1;\n" }]), { baseline: first });
  assert.equal(shrunk.runs[0].results.length, report.findingsCount);
  assert.ok(shrunk.runs[0].results.every((r) => r.baselineState === "absent"));

  assert.throws(() => buildAuditSarifReport(report, { baseline: { runs: [{ results: "no" }] } }), RangeError);
  assert.throws(() => buildAuditSarifReport(report, { baseline: {} }), RangeError);
});

test("SARIF suppressions require justification and future expiry", () => {
  const report = badReport();
  const fp = auditFindingFingerprint(report.findings[0], 0);
  const now = Date.parse("2026-12-31T00:00:00Z");
  const active = buildAuditSarifReport(report, {
    now,
    suppressions: [{ fingerprint: fp, justification: "legacy label station, ticket 123", expiresAt: "2027-03-31T00:00:00Z" }],
  });
  const suppressed = active.runs[0].results.find((r) => r.partialFingerprints["bqa/v1"] === fp);
  assert.equal(suppressed.suppressions[0].kind, "external");

  // Expired suppression stops suppressing and is flagged (boundary: expiry == now).
  const expired = buildAuditSarifReport(report, {
    now,
    suppressions: [{ fingerprint: fp, justification: "old", expiresAt: "2026-12-31T00:00:00Z" }],
  });
  const flagged = expired.runs[0].results.find((r) => r.partialFingerprints["bqa/v1"] === fp);
  assert.equal(flagged.suppressions, undefined);
  assert.equal(flagged.properties.suppressionExpired, "2026-12-31T00:00:00Z");

  assert.throws(() => buildAuditSarifReport(report, { suppressions: [{ fingerprint: fp, justification: " ", expiresAt: "2027-01-01" }] }), RangeError);
  assert.throws(() => buildAuditSarifReport(report, { suppressions: [{ fingerprint: "zz", justification: "x", expiresAt: "2027-01-01" }] }), RangeError);
  assert.throws(() => buildAuditSarifReport(report, { suppressions: [{ fingerprint: fp, justification: "x", expiresAt: "not-a-date" }] }), RangeError);
});

test("Laney p' widens limits under overdispersion and alarms on shift", () => {
  // Large subgroups, p alternating 0.01/0.03: binomial limits would alarm
  // constantly; Laney sigma-z absorbs the between-subgroup spread.
  const baseline = Array.from({ length: 20 }, (_, i) => ({ trials: 10000, failures: i % 2 ? 300 : 100 }));
  const chart = laneyPChart([...baseline, { trials: 10000, failures: 200 }, { trials: 10000, failures: 900 }], { baselineCount: 20 });
  assert.equal(chart.overdispersed, true);
  assert.ok(chart.sigmaZ > 5);
  assert.equal(chart.points[20].alarm, false);
  assert.equal(chart.points[21].alarm, true);
  assert.deepEqual(chart.alarms, [21]);

  // Homogeneous subgroups: sigma-z floored at 1, limits stay binomial.
  const calm = laneyPChart(Array.from({ length: 10 }, () => ({ trials: 1000, failures: 20 })));
  assert.equal(calm.sigmaZ, 1);
  assert.equal(calm.alarms.length, 0);

  assert.throws(() => laneyPChart([{ trials: 100, failures: 101 }, { trials: 100, failures: 1 }]), RangeError);
  assert.throws(() => laneyPChart([{ trials: 0, failures: 0 }, { trials: 100, failures: 1 }]), RangeError);
});

test("EWMA and Bernoulli CUSUM detect sustained shifts, stay silent in control", () => {
  const inControl = ewmaChart(Array.from({ length: 30 }, (_, i) => 2.5 + (i % 2 ? 0.05 : -0.05)), { mu0: 2.5, sigma: 0.1 });
  assert.equal(inControl.alarms.length, 0);
  const shifted = ewmaChart([...Array(10).fill(2.5), ...Array(15).fill(2.1)], { mu0: 2.5, sigma: 0.1 });
  assert.ok(shifted.alarms.length > 0);
  assert.throws(() => ewmaChart([1, 2], { lambda: 0 }), RangeError);
  assert.throws(() => ewmaChart([1, Number.NaN]), RangeError);

  const calm = bernoulliCusum(Array.from({ length: 200 }, (_, i) => i % 100 === 0), { p0: 0.01, p1: 0.05, h: 4 });
  assert.equal(calm.firstAlarmIndex, null);
  const burst = bernoulliCusum([...Array(50).fill(false), ...Array(20).fill(true)], { p0: 0.01, p1: 0.05, h: 4 });
  assert.ok(burst.firstAlarmIndex !== null && burst.firstAlarmIndex >= 50);
  assert.throws(() => bernoulliCusum([true], { p0: 1.5, p1: 0.05 }), RangeError);
  assert.throws(() => bernoulliCusum([true], { p0: 0.05, p1: 0.01 }), RangeError);
});

test("percentile Ppk and I-MR handle one-sided specs and reject bad input", () => {
  const grades = Array.from({ length: 200 }, (_, i) => 2.0 + (i % 10) * 0.1);
  const ppk = percentilePpk(grades, { lsl: 1.5 });
  assert.equal(ppk.ppk, null);
  assert.equal(ppk.status, "insufficient_tail_support");
  assert.ok(ppk.empiricalPpk > 0.5);
  assert.equal(ppk.ppu, null);
  assert.throws(() => percentilePpk(grades, {}), RangeError);
  assert.throws(() => percentilePpk([1, 2, 3], { lsl: 1 }), RangeError);

  const imr = individualsMovingRange([2.5, 2.6, 2.4, 2.5, 2.6, 2.5, 2.4, 2.5, 0.5]);
  assert.ok(imr.alarms.includes(8));
  assert.throws(() => individualsMovingRange([2.5, "A", 2.4]), RangeError);
});

test("attribute agreement separates within, between and vs-reference", () => {
  const records = [];
  for (let item = 0; item < 10; item++) {
    const reference = item < 8; // 8 good, 2 bad
    for (const appraiser of ["scanner-a", "zxing", "verifier"]) {
      for (let trial = 0; trial < 2; trial++) {
        let verdict = reference;
        if (appraiser === "scanner-a" && item === 8) verdict = true; // false accept
        if (appraiser === "zxing" && item === 0 && trial === 1) verdict = false; // inconsistent
        records.push({ itemId: `L${item}`, appraiser, verdict, reference });
      }
    }
  }
  const out = attributeAgreement(records);
  assert.equal(out.withinAppraiser["verifier"].agreement, 1);
  assert.ok(out.withinAppraiser["zxing"].agreement < 1);
  assert.equal(out.vsReference["verifier"].effectiveness, 1);
  assert.equal(out.vsReference["scanner-a"].falseAccepts, 1);
  assert.equal(out.vsReference["scanner-a"].misses, 0);
  assert.ok(out.betweenAppraisers.agreement < 1);
  assert.throws(() => attributeAgreement([{ itemId: "x", appraiser: "a", verdict: "yes" }, { itemId: "y", appraiser: "a", verdict: true }]), RangeError);
});

test("weighted kappa, ICC and Bland-Altman expose bias beside agreement", () => {
  const perfect = weightedKappa([[1, 1], [2, 2], [3, 3], [2, 2]], { categories: [1, 2, 3] });
  assert.equal(perfect.kappa, 1);
  const offByOne = weightedKappa([[1, 2], [2, 3], [3, 3], [2, 2], [1, 1], [3, 2]], { categories: [1, 2, 3] });
  assert.ok(offByOne.kappa < 1 && offByOne.kappa > 0);
  assert.ok(offByOne.exactAgreement < 1);
  assert.throws(() => weightedKappa([[1, 9], [2, 2]], { categories: [1, 2, 3] }), RangeError);

  // Appraiser B grades exactly 0.5 higher: correlation perfect, ICC(2,1)
  // absolute agreement penalizes the bias, Bland-Altman names it.
  const matrix = [[1.5, 2.0], [2.0, 2.5], [2.5, 3.0], [3.0, 3.5], [2.2, 2.7], [2.8, 3.3]];
  const icc = intraclassCorrelation(matrix);
  assert.ok(icc.icc < 1);
  assert.ok(Math.abs(icc.appraiserMeans[1] - icc.appraiserMeans[0] - 0.5) < 1e-9);
  const ba = blandAltman(matrix);
  assert.ok(Math.abs(ba.bias + 0.5) < 1e-9);
  assert.ok(ba.limitsOfAgreement.upper - ba.limitsOfAgreement.lower < 1e-9);
  assert.throws(() => intraclassCorrelation([[1, 2], [3]]), RangeError);
});

test("CLI aim/spc/msa and check --format sarif are opt-in", () => {
  const cli = path.resolve("scripts/barcode-bqa.mjs");
  const aim = JSON.parse(execFileSync(process.execPath, [cli, "aim", "--payload", "]C1" + "01" + GTIN, "--expected-gs1"], { encoding: "utf8" }));
  assert.equal(aim.ok, true);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bqa-v090-"));
  try {
    fs.writeFileSync(path.join(dir, "label.js"), "JsBarcode(el, code, { margin: 0 });\n");
    const sarif = JSON.parse(execFileSync(process.execPath, [cli, "check", "--project", dir, "--format", "sarif"], { encoding: "utf8" }));
    assert.equal(sarif.version, "2.1.0");
    assert.ok(sarif.runs[0].results.length >= 1);
    // Modifier without --format sarif is an error, not silently ignored.
    assert.throws(() => execFileSync(process.execPath, [cli, "check", "--project", dir, "--baseline", "x.json"], { encoding: "utf8", stdio: "pipe" }));

    const spcIn = path.join(dir, "spc.json");
    fs.writeFileSync(spcIn, JSON.stringify({ subgroups: [{ trials: 1000, failures: 10 }, { trials: 1000, failures: 12 }, { trials: 1000, failures: 11 }] }));
    const spc = JSON.parse(execFileSync(process.execPath, [cli, "spc", "--in", spcIn], { encoding: "utf8" }));
    assert.equal(spc.method, "laney-p-prime");

    const msaIn = path.join(dir, "msa.json");
    fs.writeFileSync(msaIn, JSON.stringify({ pairs: [[1, 1], [2, 2], [3, 2], [2, 2]], options: { categories: [1, 2, 3] } }));
    const msa = JSON.parse(execFileSync(process.execPath, [cli, "msa", "--in", msaIn, "--mode", "kappa"], { encoding: "utf8" }));
    assert.equal(msa.method, "weighted-kappa");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
