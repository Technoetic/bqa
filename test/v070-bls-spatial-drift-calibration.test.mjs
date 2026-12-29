import test from "node:test";
import { fixturePhysicalEvidence, fixtureMeasuredPairs } from "./calibration-provenance-fixture.mjs";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  detectPeriodicDefect,
  detectPeriodicDipBls,
  detectPeriodic1Norm,
  vetSpatialDefectAttribution,
  auditEnsembleDeviceDrift,
  VERIFICATION_BASIS_LADDER,
  assessPredictorReliability,
  classifyVerificationBasis,
  analyzeFailureCooccurrence,
  calibrateConformalGradeInterval,
  overlayLabelDiagnostics,
} from "../lib/core/index.mjs";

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

test("detectPeriodicDipBls (binned BLS + trapezoid rampEdge): recovers planted platen-roller notch period and rejects pure noise", () => {
  const rng = mulberry32(701);
  const truePeriod = 17.5;
  const samples = [];
  for (let i = 0; i < 240; i++) {
    const t = i * 1.13 + (rng() - 0.5) * 0.25;
    const phase = ((t % truePeriod) + truePeriod) % truePeriod / truePeriod;
    // Narrow 8% duty-cycle platen notch where ISO contrast score dips sharply
    let y = 3.6 + (rng() - 0.5) * 0.12;
    if (phase >= 0.40 && phase <= 0.48) {
      y -= 2.1;
    } else if (phase >= 0.38 && phase < 0.40) {
      y -= 2.1 * ((phase - 0.38) / 0.02);
    } else if (phase > 0.48 && phase <= 0.50) {
      y -= 2.1 * ((0.50 - phase) / 0.02);
    }
    samples.push({ t, y });
  }

  const bls = detectPeriodicDipBls(samples, {
    method: "bls",
    minPeriod: 8,
    maxPeriod: 35,
    nPeriods: 240,
    dipDirection: "down",
  });
  assert.equal(bls.algorithm, "box-least-squares");
  assert.equal(bls.estimable, true);
  assert.equal(bls.isIsoGrade, false);
  assert.equal(bls.isCertification, false);
  assert.equal(bls.significant, true, `Expected significant BLS detection, got SDE=${bls.sde}, p=${bls.pValueApprox}`);
  assert.ok(Math.abs(bls.dominantPeriod - truePeriod) / truePeriod <= 0.02, `period=${bls.dominantPeriod} vs ${truePeriod}`);
  assert.ok(bls.dipDepth < -1.2, `dipDepth=${bls.dipDepth}`);

  // TLS-style trapezoid ramp edge model
  const tls = detectPeriodicDipBls(samples, {
    method: "bls",
    rampEdge: true,
    minPeriod: 8,
    maxPeriod: 35,
    nPeriods: 240,
    dipDirection: "down",
  });
  assert.equal(tls.rampEdge, true);
  assert.equal(tls.significant, true);
  assert.ok(Math.abs(tls.dominantPeriod - truePeriod) / truePeriod <= 0.02);

  // Pure white noise should not produce a false periodic alarm
  const noiseRng = mulberry32(702);
  const noise = Array.from({ length: 180 }, (_, i) => ({
    t: i * 1.17 + noiseRng() * 0.4,
    y: 3.5 + (noiseRng() - 0.5) * 0.6,
  }));
  const noiseRes = detectPeriodicDipBls(noise, { minPeriod: 8, maxPeriod: 35, nPeriods: 160 });
  assert.equal(noiseRes.significant, false);
});

test("detectPeriodicDipBls (Sparse BLS sbls): recovers narrow periodic dip on irregular sparse timestamps and enforces pre-execution grid budget", () => {
  const rng = mulberry32(703);
  const truePeriod = 13.2;
  const samples = [];
  let t = 0;
  for (let i = 0; i < 160; i++) {
    t += 0.6 + rng() * 1.9; // strongly irregular cadence
    const phase = (t % truePeriod) / truePeriod;
    const isHit = phase >= 0.25 && phase <= 0.34;
    samples.push({ t, y: isHit ? 1.0 : 0.0 });
  }

  const sbls = detectPeriodicDipBls(samples, {
    method: "sbls",
    minPeriod: 6,
    maxPeriod: 28,
    nPeriods: 200,
    dipDirection: "up",
  });
  assert.equal(sbls.algorithm, "sparse-box-least-squares");
  assert.equal(sbls.method, "sbls");
  assert.equal(sbls.significant, true, `Expected significant SBLS detection, got SDE=${sbls.sde}, p=${sbls.pValueApprox}`);
  assert.ok(Math.abs(sbls.dominantPeriod - truePeriod) / truePeriod <= 0.03, `sbls period=${sbls.dominantPeriod} vs ${truePeriod}`);

  // Pre-execution grid budget guard fails closed without silent thinning (AstroQ pattern)
  const bigSamples = Array.from({ length: 12000 }, (_, i) => ({ t: i * 1.1, y: i % 10 === 0 ? 1 : 0 }));
  assert.throws(
    () => detectPeriodicDipBls(bigSamples, { minPeriod: 4, maxPeriod: 40, nPeriods: 1500, nDurations: 8 }),
    /PERIODIC_GRID_LIMIT_EXCEEDED/,
  );
});

test("detectPeriodic1Norm (L1 IRLS periodogram): resists heavy sporadic impulse outliers and guards against sampling aliasing", () => {
  const rng = mulberry32(704);
  const truePeriod = 19.0;
  const samples = [];
  for (let i = 0; i < 160; i++) {
    const t = i * 1.15 + (rng() - 0.5) * 0.35;
    let y = 2.0 + 0.8 * Math.sin((2 * Math.PI * t) / truePeriod) + (rng() - 0.5) * 0.15;
    // Inject 6 massive +40 outlier spikes (scanner cradle drop / spurious flash)
    if (i === 17 || i === 41 || i === 73 || i === 99 || i === 128 || i === 147) {
      y += 40.0;
    }
    samples.push({ t, y });
  }

  const l1 = detectPeriodic1Norm(samples, { minPeriod: 8, maxPeriod: 40, nPeriods: 180 });
  assert.equal(l1.algorithm, "robust-1norm-periodogram");
  assert.equal(l1.estimable, true);
  assert.equal(l1.isIsoGrade, false);
  assert.equal(l1.significant, true, `Expected L1 detection despite heavy outliers, got z=${l1.robustZ}, red=${l1.peakL1Reduction}, p=${l1.permutationPValue}`);
  assert.ok(Math.abs(l1.dominantPeriod - truePeriod) / truePeriod <= 0.03, `L1 period=${l1.dominantPeriod} vs ${truePeriod}`);

  // Strict alpha compliance: alpha = 0.001 must NEVER accept permP > alpha
  const strictL1 = detectPeriodic1Norm(samples, { minPeriod: 8, maxPeriod: 40, nPeriods: 120, alpha: 0.001 });
  if (strictL1.significant) {
    assert.ok(strictL1.permutationPValue <= 0.001, `permP=${strictL1.permutationPValue} exceeded alpha=0.001`);
  }

  // Cadence aliasing guard: samples strictly on integer multiples of 10 with period=10 should flag window aliasing
  const aliased = Array.from({ length: 40 }, (_, i) => ({ t: i * 10, y: Math.sin(i * 0.7) }));
  const aliasRes = detectPeriodic1Norm(aliased, { periods: [10, 12, 15, 20] });
  if (aliasRes.dominantPeriod === 10) {
    assert.equal(aliasRes.aliasingWarning, true);
    assert.equal(aliasRes.significant, false);
  }
});

test("vetSpatialDefectAttribution: separates localized on-target column burn, off-target contamination, global degradation, and clean strips", () => {
  const width = 64;
  const height = 16;
  const nFrames = 12;

  // 1) Localized dead printhead dot column inside target ROI (x = 28..31)
  const onTargetFrames = [];
  for (let f = 0; f < nFrames; f++) {
    const gray = new Uint8Array(width * height).fill(120);
    const amp = f % 2 === 0 ? 120 : 250;
    for (let y = 0; y < height; y++) {
      for (let x = 24; x < 32; x++) gray[y * width + x] = amp;
    }
    onTargetFrames.push({ gray, width, height, t: f });
  }
  const onTarget = vetSpatialDefectAttribution({ frames: onTargetFrames }, {
    targetRoi: { x0: 12, x1: 52, y0: 0, y1: 16 },
    tileCols: 8,
  });
  assert.equal(onTarget.verdict, "localized_on_target_column");
  assert.equal(onTarget.peakInTargetRoi, true);
  assert.equal(onTarget.isIsoGrade, false);

  // 2) Off-target contamination strictly in left quiet zone (x = 0..7)
  const offTargetFrames = [];
  for (let f = 0; f < nFrames; f++) {
    const gray = new Uint8Array(width * height).fill(120);
    const amp = f % 2 === 0 ? 10 : 240;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < 8; x++) gray[y * width + x] = amp;
    }
    offTargetFrames.push({ gray, width, height, t: f });
  }
  const offTarget = vetSpatialDefectAttribution({ frames: offTargetFrames }, {
    targetRoi: { x0: 12, x1: 52, y0: 0, y1: 16 },
    tileCols: 8,
  });
  assert.equal(offTarget.verdict, "off_target_contamination");
  assert.equal(offTarget.peakInTargetRoi, false);

  // 3) Global uniform contrast fade across every column
  const globalProfiles = Array.from({ length: nFrames }, (_, f) =>
    Array.from({ length: 16 }, () => 100 + f * 12),
  );
  const glob = vetSpatialDefectAttribution({ profiles: globalProfiles }, { tileCols: 8 });
  assert.equal(glob.verdict, "global_uniform_degradation");

  // 4) Clean flat strips
  const cleanProfiles = Array.from({ length: nFrames }, () => Array.from({ length: 16 }, () => 128));
  const clean = vetSpatialDefectAttribution({ profiles: cleanProfiles }, { tileCols: 8 });
  assert.equal(clean.verdict, "clean_no_defect");
});

test("auditEnsembleDeviceDrift: separates single-device drift from corroborated fleet-wide shift and flags insufficient overlap", () => {
  // 1) Single-device drift: PRN-C degrades monotonically while PRN-A and PRN-B stay flat (with missing gaps, never interpolated)
  const driftSamples = [];
  for (let b = 0; b < 16; b++) {
    if (b === 5 || b === 11) continue; // deliberate missing time gaps
    const t = b * 10;
    driftSamples.push({ t, deviceId: "PRN-A", y: 0.02 + (b % 2) * 0.005 });
    driftSamples.push({ t, deviceId: "PRN-B", y: 0.022 + ((b + 1) % 2) * 0.005 });
    driftSamples.push({ t, deviceId: "PRN-C", y: 0.02 + b * 0.025 });
  }
  const singleDrift = auditEnsembleDeviceDrift(driftSamples, { binSpan: 10 });
  assert.equal(singleDrift.estimable, true);
  assert.equal(singleDrift.classification, "single_device_drift");
  assert.ok(singleDrift.warnings.includes("SINGLE_DEVICE_DRIFT"));
  assert.deepEqual(singleDrift.driftingDevices, ["PRN-C"]);
  assert.equal(singleDrift.isIsoGrade, false);

  // 2) Corroborated fleet-wide shift (all 3 devices degrade together on bad ribbon lot)
  const commonSamples = [];
  for (let b = 0; b < 14; b++) {
    const t = b * 10;
    const commonWave = 0.02 + (b >= 7 ? 0.30 : 0) + 0.03 * Math.sin(b);
    commonSamples.push({ t, deviceId: "SCN-1", y: commonWave });
    commonSamples.push({ t, deviceId: "SCN-2", y: commonWave + 0.004 });
    commonSamples.push({ t, deviceId: "SCN-3", y: commonWave - 0.003 });
  }
  const commonRes = auditEnsembleDeviceDrift(commonSamples, { binSpan: 10 });
  assert.equal(commonRes.estimable, true);
  assert.equal(commonRes.classification, "corroborated_common_shift");
  assert.equal(commonRes.warnings.length, 0);
  assert.ok(commonRes.medianPairwiseCoherence >= 0.9);

  // 3) Disjoint windows -> insufficient_overlap (never interpolates across gaps!)
  const disjoint = [
    ...Array.from({ length: 6 }, (_, i) => ({ t: i * 10, deviceId: "D1", y: 0.05 })),
    ...Array.from({ length: 6 }, (_, i) => ({ t: 200 + i * 10, deviceId: "D2", y: 0.45 })),
  ];
  const noOv = auditEnsembleDeviceDrift(disjoint, { binSpan: 10, minOverlapBins: 4 });
  assert.equal(noOv.estimable, false);
  assert.equal(noOv.classification, "insufficient_overlap");

  // 4) K=2 static offset with correlated ripple & K=4 2-vs-2 split must report device_divergence, never consistent_fleet
  const k2Static = [];
  for (let b = 0; b < 10; b++) {
    const rip = 0.01 * Math.sin(b);
    k2Static.push({ t: b * 10, deviceId: "D1", y: 0.02 + rip });
    k2Static.push({ t: b * 10, deviceId: "D2", y: 0.52 + rip });
  }
  const k2Div = auditEnsembleDeviceDrift(k2Static, { binSpan: 10 });
  assert.equal(k2Div.classification, "device_divergence");
  assert.ok(k2Div.warnings.length > 0);

  const k4Split = [];
  for (let b = 0; b < 10; b++) {
    k4Split.push({ t: b * 10, deviceId: "A1", y: 0.02 });
    k4Split.push({ t: b * 10, deviceId: "A2", y: 0.02 });
    k4Split.push({ t: b * 10, deviceId: "B1", y: 0.42 });
    k4Split.push({ t: b * 10, deviceId: "B2", y: 0.42 });
  }
  const k4Div = auditEnsembleDeviceDrift(k4Split, { binSpan: 10 });
  assert.equal(k4Div.classification, "device_divergence");
  assert.ok(k4Div.warnings.includes("DEVICE_DIVERGENCE"));
});

test("assessPredictorReliability: classifies reliable/partial/unreliable/unmeasured with informationValue transferability and rejects predicted ground truth", () => {
  const stratum = { symbology: "CODE128", substrate: "matte_paper", moduleDots: 3 };
  const reliablePairs = [
    { ...stratum, predictedGrade: 3.4, physicalIsoGrade: 3.3, measuredByVerifier: true },
    { ...stratum, predictedGrade: 3.1, physicalIsoGrade: 3.0, measuredByVerifier: true },
    { ...stratum, predictedGrade: 2.8, physicalIsoGrade: 2.9, measuredByVerifier: true },
    { ...stratum, predictedGrade: 3.6, physicalIsoGrade: 3.5, measuredByVerifier: true },
    { ...stratum, predictedGrade: 3.2, physicalIsoGrade: 3.2, measuredByVerifier: true },
    // Predicted masquerading as ground truth must be rejected
    { ...stratum, predictedGrade: 4.0, physicalIsoGrade: 4.0, physicalIsPredicted: true },
    { ...stratum, predictedGrade: 4.0, physicalIsoGrade: 4.0, isCertification: false },
  ];
  const rel = assessPredictorReliability(stratum, fixtureMeasuredPairs(reliablePairs));
  assert.equal(rel.verdict, "reliable");
  assert.equal(rel.informationValue, "stratum_specific");
  assert.equal(rel.nMatched, 5);
  assert.equal(rel.rejectedNonMeasured, 2);
  assert.equal(rel.isIsoGrade, false);

  const unreliablePairs = [
    { ...stratum, substrate: "gloss_foil", predictedGrade: 3.6, physicalIsoGrade: 1.5, measuredByVerifier: true },
    { ...stratum, substrate: "gloss_foil", predictedGrade: 3.5, physicalIsoGrade: 1.2, measuredByVerifier: true },
    { ...stratum, substrate: "gloss_foil", predictedGrade: 3.4, physicalIsoGrade: 1.8, measuredByVerifier: true },
    { ...stratum, substrate: "gloss_foil", predictedGrade: 3.7, physicalIsoGrade: 1.4, measuredByVerifier: true },
    { ...stratum, substrate: "gloss_foil", predictedGrade: 3.3, physicalIsoGrade: 1.1, measuredByVerifier: true },
  ];
  const unrel = assessPredictorReliability({ ...stratum, substrate: "gloss_foil" }, fixtureMeasuredPairs(unreliablePairs));
  assert.equal(unrel.verdict, "unreliable");
  assert.equal(unrel.informationValue, "high_transferable_warning");
  assert.ok(unrel.optimismBias > 1.5);

  const unmeas = assessPredictorReliability({ symbology: "QR", substrate: "ceramic" }, fixtureMeasuredPairs(reliablePairs));
  assert.equal(unmeas.verdict, "unmeasured");
  assert.equal(unmeas.informationValue, "none");
});

test("classifyVerificationBasis: enforces 5-rung evidence ladder, separates measured vs predicted counts, and flags weakBasisPromotion", () => {
  assert.equal(VERIFICATION_BASIS_LADDER.length, 5);
  assert.equal(VERIFICATION_BASIS_LADDER[0], "calibrated_iso_verifier");

  // Promoting software artwork prediction to iso_certified must trigger weakBasisPromotion
  const weak = classifyVerificationBasis(
    [
      { type: "artwork_prediction", predicted: true, overallGrade: 3.5 },
      { type: "wasm_decode", ok: true },
      { type: "iso_verifier", predicted: true, isCertification: false, overallGrade: 3.5 },
    ],
    { claimedStatus: "iso_certified" },
  );
  assert.equal(weak.strongestBasis, "embedded_wasm_decode");
  assert.equal(weak.weakBasisPromotion, true);
  assert.equal(weak.measuredCount, 0);
  assert.equal(weak.predictedCount, 2);
  assert.equal(weak.hasPhysicalIsoVerifier, false);

  // Spoofed basis: "calibrated_iso_verifier" with predicted: true or isCertification: false must NEVER promote
  const spoofed = classifyVerificationBasis(
    [{ basis: "calibrated_iso_verifier", predicted: true, isCertification: false, overallGrade: 3.5 }],
    { claimedStatus: "iso_certified" },
  );
  assert.equal(spoofed.strongestBasis, "preprint_heuristic_prediction");
  assert.equal(spoofed.weakBasisPromotion, true);
  assert.equal(spoofed.measuredCount, 0);
  assert.equal(spoofed.predictedCount, 1);
  assert.equal(spoofed.hasPhysicalIsoVerifier, false);

  // Genuine physical verifier record supports iso_certified without weak promotion
  const strong = classifyVerificationBasis(
    [
      { type: "artwork_prediction", predicted: true, overallGrade: 3.4 },
      { ...fixturePhysicalEvidence(0), type: "iso_verifier", overallGrade: 3.2, isCertification: true },
    ],
    { claimedStatus: "iso_certified" },
  );
  assert.equal(strong.strongestBasis, "calibrated_iso_verifier");
  assert.equal(strong.weakBasisPromotion, false);
  assert.equal(strong.measuredCount, 1);
  assert.equal(strong.predictedCount, 1);
  assert.equal(strong.hasPhysicalIsoVerifier, true);
});

test("analyzeFailureCooccurrence: computes with/without contrast lift, enforces weaker-side readiness gating, and produces reproducible permutation p-values", () => {
  const events = [];
  // 4 distinct runs: high failure rate specifically when ribbon='LOT-X' AND NOT speed='slow'
  for (let r = 1; r <= 4; r++) {
    for (let i = 0; i < 6; i++) {
      events.push({ eventId: `E${events.length}`, runId: `R${r}`, ribbon: "LOT-X", speed: "fast", failed: i < 5 }); // 20/24 fail
    }
    for (let i = 0; i < 6; i++) {
      events.push({ eventId: `E${events.length}`, runId: `R${r}`, ribbon: "LOT-X", speed: "slow", failed: i === 0 }); // 4/24 fail
    }
    for (let i = 0; i < 12; i++) {
      events.push({ eventId: `E${events.length}`, runId: `R${r}`, ribbon: "LOT-Y", speed: "fast", failed: i === 0 }); // 4/48 fail
    }
  }

  const co1 = analyzeFailureCooccurrence(events, {
    withCondition: { ribbon: "LOT-X" },
    withoutCondition: { speed: "slow" },
    assumeWithinRunExchangeability: true,
    seed: 99,
    permutations: 300,
  });
  const co2 = analyzeFailureCooccurrence(events, {
    withCondition: { ribbon: "LOT-X" },
    withoutCondition: { speed: "slow" },
    assumeWithinRunExchangeability: true,
    seed: 99,
    permutations: 300,
  });
  assert.deepEqual(co1, co2, "Seeded permutation null must be deterministic");
  assert.equal(co1.counts.targetN, 24);
  assert.equal(co1.counts.targetFails, 20);
  assert.equal(co1.readiness.pair, "testable");
  assert.equal(co1.enrichment.quotable, true);
  assert.ok(co1.enrichment.observedOverExpected > 2.0);
  assert.equal(co1.permutationNull.significant, true);
  assert.equal(co1.causalClaim, false);

  // Single-run events must be gated to no_claim (observedOverExpected suppressed to null)
  const singleRunEvents = events.slice(0, 12).map((e) => ({ ...e, runId: "ONLY-ONE" }));
  const gated = analyzeFailureCooccurrence(singleRunEvents, {
    withCondition: { ribbon: "LOT-X" },
    minDistinctRuns: 2,
  });
  assert.equal(gated.readiness.claimAllowed, false);
  assert.equal(gated.enrichment.observedOverExpected, null);
  assert.equal(gated.permutationNull.significant, false);

  // Regression: withoutCondition must NOT let excluded (A & B) runs inflate target (A & !B) run diversity
  const spoofRuns = [
    ...Array.from({ length: 10 }, () => ({ runId: "R1", ribbon: "X", speed: "fast", failed: true })),
    ...Array.from({ length: 10 }, () => ({ runId: "R2", ribbon: "X", speed: "slow", failed: false })),
    ...Array.from({ length: 10 }, (_, i) => ({ runId: i < 5 ? "R1" : "R2", ribbon: "Y", speed: "fast", failed: false })),
  ];
  const gatedWithout = analyzeFailureCooccurrence(spoofRuns, {
    withCondition: { ribbon: "X" },
    withoutCondition: { speed: "slow" },
    minDistinctRuns: 2,
  });
  assert.equal(gatedWithout.readiness.withSide, "no_claim");
  assert.equal(gatedWithout.readiness.claimAllowed, false);
  assert.equal(gatedWithout.permutationNull.significant, false);
});

test("calibrateConformalGradeInterval: finite-sample split, weighted covariate-shift, and measurement-error conformal intervals never claim ISO certification", () => {
  const pairs = [
    { predictedGrade: 3.5, physicalIsoGrade: 3.4, measuredByVerifier: true },
    { predictedGrade: 3.2, physicalIsoGrade: 3.0, measuredByVerifier: true },
    { predictedGrade: 3.0, physicalIsoGrade: 2.7, measuredByVerifier: true },
    { predictedGrade: 2.8, physicalIsoGrade: 2.7, measuredByVerifier: true },
    { predictedGrade: 3.6, physicalIsoGrade: 3.3, measuredByVerifier: true },
    { predictedGrade: 3.1, physicalIsoGrade: 2.9, measuredByVerifier: true },
    { predictedGrade: 2.5, physicalIsoGrade: 2.1, measuredByVerifier: true },
    { predictedGrade: 3.4, physicalIsoGrade: 3.2, measuredByVerifier: true },
    { predictedGrade: 3.3, physicalIsoGrade: 3.1, measuredByVerifier: true },
    { predictedGrade: 2.9, physicalIsoGrade: 2.6, measuredByVerifier: true },
  ];

  // Split conformal at 90% coverage (alpha=0.1, n=10 -> ceil((10+1)*0.9)=10th residual = 0.4)
  const split = calibrateConformalGradeInterval(3.1, fixtureMeasuredPairs(pairs), { alpha: 0.1 });
  assert.equal(split.algorithm, "split-conformal-grade-interval");
  assert.equal(split.estimable, true);
  assert.equal(split.predicted, true);
  assert.equal(split.isIsoGrade, false);
  assert.equal(split.isCertification, false);
  assert.ok(Math.abs(split.qHat - 0.4) < 1e-6, `qHat=${split.qHat}`);
  assert.ok(Math.abs(split.lowerGrade - 2.7) < 1e-6);
  assert.ok(Math.abs(split.upperGrade - 3.5) < 1e-6);

  // Weighted covariate shift placing heavy weight on larger-residual strata widens interval
  const weightedPairs = pairs.map((p, idx) => ({
    ...p,
    weight: idx === 6 ? 8.0 : 1.0,
    measurementError: 0.15,
  }));
  const weighted = calibrateConformalGradeInterval(3.1, fixtureMeasuredPairs(weightedPairs), {
    alpha: 0.1,
    testMeasurementError: 0.1,
  });
  assert.equal(weighted.algorithm, "weighted-conformal-grade-interval");
  assert.equal(weighted.weighted, true);
  assert.equal(weighted.measurementErrorAdjusted, true);
  assert.ok(weighted.halfWidth > split.halfWidth, "Measurement-error + shifted weights should widen interval");
  assert.equal(weighted.predicted, true);
  assert.equal(weighted.isCertification, false);

  // Strict non-coercion: null / "" / false grades must fail closed instead of coercing to 0.0 (grade F)
  assert.throws(
    () => calibrateConformalGradeInterval(null, pairs),
    /INVALID_CALIBRATION_RECORDS/,
  );
  assert.throws(
    () => calibrateConformalGradeInterval(3.0, Array(5).fill({ predictedGrade: "", physicalIsoGrade: 3.0, measuredByVerifier: true })),
    /INVALID_CALIBRATION_RECORDS/,
  );
});

test("detectPeriodicDefect dispatch supports opt-in method bls | sbls | l1 while leaving default gls unchanged", () => {
  const rng = mulberry32(709);
  const period = 15.0;
  const samples = Array.from({ length: 140 }, (_, i) => {
    const t = i * 1.1 + rng() * 0.2;
    const phase = (t % period) / period;
    return { t, y: phase < 0.12 ? 1.0 : 0.0 };
  });

  const gls = detectPeriodicDefect(samples, { minPeriod: 6, maxPeriod: 30 });
  assert.equal(gls.algorithm, "generalized-lomb-scargle");

  const bls = detectPeriodicDefect(samples, { method: "bls", minPeriod: 6, maxPeriod: 30, dipDirection: "up" });
  assert.equal(bls.algorithm, "box-least-squares");
  assert.ok(Math.abs(bls.dominantPeriod - period) / period <= 0.03);

  const sbls = detectPeriodicDefect(samples, { method: "sbls", minPeriod: 6, maxPeriod: 30, dipDirection: "up" });
  assert.equal(sbls.algorithm, "sparse-box-least-squares");

  const l1 = detectPeriodicDefect(samples, { method: "l1", minPeriod: 6, maxPeriod: 30 });
  assert.equal(l1.algorithm, "robust-1norm-periodogram");

  assert.throws(() => detectPeriodicDefect(samples, { method: "bogus" }), /INVALID_PERIODIC_SAMPLES/);
});

test("overlayLabelDiagnostics: opt-in v0.7.0 panels 10-13 attach cleanly in separate score spaces while preserving default 6-panel output", async () => {
  const baseReq = {
    payload: "LOT-V070-DIAG",
    symbology: "CODE128",
    printerProfileId: "toshiba-bfv4-gs-203",
    labelSpecId: "70x30",
    moduleDots: 3,
  };

  // Default call remains 6 panels unchanged
  const def = await overlayLabelDiagnostics(baseReq, { includeStress: false });
  assert.equal(def.panels.length, 6);

  // Opt-in all 4 v0.7.0 panels
  const calibrationPairs = Array.from({ length: 6 }, (_, i) => ({
    ...fixturePhysicalEvidence(i),
    symbology: "CODE128",
    moduleDots: 3,
    predictedGrade: 3.5,
    physicalIsoGrade: 1.4,
    measuredByVerifier: true,
  }));
  const verificationEvidence = {
    claimedStatus: "iso_certified",
    records: [{ type: "artwork_prediction", predicted: true, overallGrade: 3.5 }],
  };
  const ensembleSamples = [];
  for (let b = 0; b < 10; b++) {
    ensembleSamples.push({ t: b * 10, deviceId: "P1", y: 0.02 });
    ensembleSamples.push({ t: b * 10, deviceId: "P2", y: 0.02 });
    ensembleSamples.push({ t: b * 10, deviceId: "P3", y: 0.02 + b * 0.04 });
  }
  const coEvents = [];
  for (let r = 1; r <= 3; r++) {
    for (let i = 0; i < 6; i++) coEvents.push({ eventId: `E${coEvents.length}`, runId: `R${r}`, ribbon: "BAD", failed: i < 5 });
    for (let i = 0; i < 6; i++) coEvents.push({ eventId: `E${coEvents.length}`, runId: `R${r}`, ribbon: "GOOD", failed: false });
  }

  const ext = await overlayLabelDiagnostics(baseReq, {
    includeStress: false,
    calibrationPairs,
    verificationEvidence,
    ensembleSamples,
    cooccurrenceSpec: { events: coEvents, withCondition: { ribbon: "BAD" }, assumeWithinRunExchangeability: true },
  });
  assert.equal(ext.panels.length, 10);
  const ids = ext.panels.map((p) => p.id);
  assert.ok(ids.includes("predictor_reliability"));
  assert.ok(ids.includes("verification_basis"));
  assert.ok(ids.includes("ensemble_device_drift"));
  assert.ok(ids.includes("failure_cooccurrence"));
  // Both ensemble_device_drift and failure_cooccurrence flag read_rate_degradation -> convergence lead!
  assert.ok(ext.leads.some((l) => l.factor === "read_rate_degradation" && l.nAxes >= 2));

  // Without artwork panel, conformalInterval must remain null (never fabricate predictedGrade=3.0)
  const noArt = await overlayLabelDiagnostics(baseReq, {
    includeStress: false,
    includeArtwork: false,
    calibrationPairs,
  });
  const relPanel = noArt.panels.find((p) => p.id === "predictor_reliability");
  assert.equal(relPanel.metrics.conformalInterval, null);
});

test("CLI barcode-bqa periodic (bls/sbls/l1/drift/cooccur) and calibrate subcommands emit strict JSON with provenance", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "bqa-v070-cli-"));
  try {
    const period = 12.0;
    const periodicPath = path.join(tmpDir, "periodic.json");
    const samples = Array.from({ length: 120 }, (_, i) => {
      const t = i * 1.1;
      const phase = (t % period) / period;
      return { t, y: phase < 0.12 ? 1.0 : 0.0 };
    });
    const ensembleSamples = [];
    for (let b = 0; b < 8; b++) {
      ensembleSamples.push({ t: b * 10, deviceId: "D1", y: 0.01 });
      ensembleSamples.push({ t: b * 10, deviceId: "D2", y: 0.01 });
      ensembleSamples.push({ t: b * 10, deviceId: "D3", y: 0.01 + b * 0.05 });
    }
    const events = [];
    for (let r = 1; r <= 3; r++) {
      for (let i = 0; i < 6; i++) events.push({ eventId: `E${events.length}`, runId: `R${r}`, lot: "X", failed: i < 5 });
      for (let i = 0; i < 6; i++) events.push({ eventId: `E${events.length}`, runId: `R${r}`, lot: "Y", failed: false });
    }
    fs.writeFileSync(periodicPath, JSON.stringify({
      samples,
      ensembleSamples,
      cooccurrenceSpec: { events, withCondition: { lot: "X" }, assumeWithinRunExchangeability: true },
    }));

    for (const [mode, field] of [
      ["all", "cooccurrence"],
      ["bls", "periodicDip"],
      ["sbls", "periodicDip"],
      ["l1", "periodicL1"],
      ["drift", "ensembleDrift"],
      ["cooccur", "cooccurrence"],
    ]) {
      const run = spawnSync(process.execPath, [CLI, "periodic", "--in", periodicPath, "--mode", mode, "--min-period", "5", "--max-period", "25", "--json"], {
        cwd: ROOT,
        encoding: "utf8",
      });
      assert.equal(run.status, 0, `periodic --mode ${mode} failed: ${run.stderr}`);
      const parsed = JSON.parse(run.stdout);
      assert.equal(parsed.mode, mode);
      assert.ok(parsed[field], `Expected ${field} in periodic --mode ${mode}`);
      assert.equal(parsed.isCertification, false);
      assert.ok(parsed.provenance?.version);
    }

    const calPath = path.join(tmpDir, "calibrate.json");
    fs.writeFileSync(calPath, JSON.stringify({
      stratum: { symbology: "CODE128", moduleDots: 3 },
      predictedGrade: 3.1,
      calibrationPairs: Array.from({ length: 6 }, (_, i) => ({
        ...fixturePhysicalEvidence(i),
        symbology: "CODE128",
        moduleDots: 3,
        predictedGrade: 3.2,
        physicalIsoGrade: 3.0 - (i % 2) * 0.1,
        measuredByVerifier: true,
      })),
      evidenceRecords: [{ type: "artwork_prediction", predicted: true, overallGrade: 3.1 }],
      claimedStatus: "iso_certified",
    }));
    const calRun = spawnSync(process.execPath, [CLI, "calibrate", "--in", calPath, "--predicted-grade", "3.1", "--alpha", "0.1", "--json"], {
      cwd: ROOT,
      encoding: "utf8",
    });
    assert.equal(calRun.status, 0, `calibrate failed: ${calRun.stderr}`);
    const cal = JSON.parse(calRun.stdout);
    assert.equal(cal.predicted, true);
    assert.equal(cal.isCertification, false);
    assert.equal(cal.reliability.verdict, "reliable");
    assert.equal(cal.conformalInterval.estimable, true);
    assert.equal(cal.verificationBasis.weakBasisPromotion, true);
    assert.ok(cal.provenance?.dataset === "bqa.cli.calibrate");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
