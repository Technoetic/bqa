import test from "node:test";
import assert from "node:assert/strict";
import {
  BarcodeTelemetryTracker, assessStatisticalReadiness, clopperPearsonLowerBound,
} from "../lib/core/telemetry.mjs";
import { overlayLabelDiagnostics } from "../lib/core/diagnose.mjs";

test("2995 successes without physical sample provenance cannot claim population reliability", () => {
  const tracker = new BarcodeTelemetryTracker();
  for (let i = 0; i < 2995; i++) tracker.recordFirstAttempt({ outcome: "PASS" });
  const report = tracker.computeKpis();
  // v0.10.0 compatibility numbers are still returned as conditional arithmetic.
  assert.equal(report.kpis.fprr, 1);
  assert.equal(report.fprrOneSidedLcl95, 0.999);
  assert.equal(report.kpis.far, 0);
  assert.equal(report.kpis.meanDecodeMs, 0);
  const readiness = assessStatisticalReadiness({ totalFirstTriggers: report.totalFirstTriggers });
  assert.equal(readiness.verdict, "no_claim");
  assert.equal(readiness.claimAllowed, false);
  assert.deepEqual(readiness.reasons, ["INDEPENDENCE_UNVERIFIED", "LABEL_COUNT_UNVERIFIED", "LOT_COUNT_UNVERIFIED"]);
  assert.equal(readiness.independentVerified, null);
  assert.equal(report.kpiEvidence.kpis.fprr, 1);
  assert.equal(report.kpiEvidence.kpis.far, null);
  assert.equal(report.kpiEvidence.kpis.meanDecodeMs, null);
  assert.equal(report.kpiEvidence.kpis.p95DecodeMs, null);
  assert.equal(report.kpiEvidence.confidence.populationClaimAllowed, false);
  assert.equal(report.kpiEvidence.confidence.populationFprrOneSidedLcl95, null);
  assert.equal(report.kpiEvidence.confidence.legacyBounds, "conditional_arithmetic_only");
});

test("readiness demands explicit independence and all physical labels unique; lot coverage not inferred", () => {
  const n = 30;
  const full = { totalFirstTriggers: n, distinctLabels: n, distinctLots: 2, independentVerified: true };
  const readiness = assessStatisticalReadiness(full);
  assert.equal(readiness.verdict, "testable");
  assert.equal(readiness.claimAllowed, true);
  assert.equal(readiness.evidenceScope, "caller_declared_not_independently_authenticated");
  assert.equal(readiness.representativenessVerified, false);
  assert.equal(readiness.isCertification, false);
  for (const [change, reason] of [
    [{ independentVerified: null }, "INDEPENDENCE_UNVERIFIED"],
    [{ independentVerified: false }, "NON_INDEPENDENT_OBSERVATIONS"],
    [{ distinctLabels: null }, "LABEL_COUNT_UNVERIFIED"],
    [{ distinctLabels: n-1 }, "NON_UNIQUE_LABELS"],
    [{ distinctLabels: 15 }, "NON_UNIQUE_LABELS"],
    [{ distinctLots: null }, "LOT_COUNT_UNVERIFIED"],
    [{ distinctLots: 0 }, "LOT_COUNT_UNVERIFIED"],
    [{ distinctLots: 1 }, "SINGLE_LOT_CONCENTRATION"],
  ]) {
    const blocked = assessStatisticalReadiness({ ...full, ...change });
    assert.equal(blocked.verdict, "no_claim", reason);
    assert.equal(blocked.claimAllowed, false, reason);
    assert.ok(blocked.reasons.includes(reason), reason);
  }
  assert.equal(assessStatisticalReadiness({ ...full, totalFirstTriggers: 8, distinctLabels: 8, distinctLots: 1 }).verdict, "weak");
  assert.equal(assessStatisticalReadiness().verdict, "absent");
});

test("malformed readiness attestations fail closed instead of using coercion or impossible counts", () => {
  const full = { totalFirstTriggers: 30, distinctLabels: 30, distinctLots: 2, independentVerified: true };
  for (const change of [
    { totalFirstTriggers: -1 }, { totalFirstTriggers: "30" }, { totalFirstTriggers: null },
    { totalRetries: -1 }, { totalRetries: 1.5 }, { totalRetries: true },
    { distinctLabels: 31 }, { distinctLabels: "30" }, { distinctLabels: 29.5 },
    { distinctLots: -1 }, { distinctLots: Infinity }, { distinctLots: 31 },
    { distinctLabels: 2, distinctLots: 3 },
    { minTestableSamples: 0 }, { minTestableSamples: 1.5 }, { minTestableSamples: NaN },
    { independentVerified: 1 }, { independentVerified: "true" }, { independentVerified: {} },
  ]) assert.throws(() => assessStatisticalReadiness({ ...full, ...change }), /INVALID_(?:TRIALS|READINESS_)/);
});

test("scoped KPI values and denominators distinguish unknown, partial and measured zero", () => {
  const tracker = new BarcodeTelemetryTracker();
  const empty = tracker.computeKpis();
  assert.ok(Object.values(empty.kpis).every(value => value === 0));
  assert.ok(Object.values(empty.kpiEvidence.kpis).every(value => value === null));
  assert.equal(empty.kpiEvidence.farStatus, "unmeasured");
  assert.equal(empty.kpiEvidence.latencyStatus, "unmeasured");

  tracker.recordNegativeAttempt();
  tracker.recordNegativeAttempt({ falseAccepted: "false" }); // not a measured boolean
  tracker.recordFirstAttempt({ outcome: "NO_READ", latencyMs: 0 });
  let report = tracker.computeKpis();
  assert.equal(report.kpiEvidence.kpis.far, null);
  assert.equal(report.kpiEvidence.denominators.unknownNegativeOutcomes, 2);
  assert.equal(report.kpiEvidence.kpis.meanDecodeMs, null);
  assert.equal(report.kpiEvidence.denominators.latencyEligible, 0);

  tracker.recordNegativeAttempt({ falseAccepted: false });
  tracker.recordFirstAttempt({ outcome: "PASS", latencyMs: 0 });
  tracker.recordFirstAttempt({ outcome: "PASS" });
  report = tracker.computeKpis();
  assert.equal(report.kpiEvidence.kpis.far, 0);
  assert.equal(report.kpiEvidence.kpis.meanDecodeMs, 0);
  assert.equal(report.kpiEvidence.kpis.p95DecodeMs, 0);
  assert.equal(report.kpiEvidence.farStatus, "partial");
  assert.equal(report.kpiEvidence.latencyStatus, "partial");
  assert.equal(report.kpiEvidence.denominators.explicitNegativeOutcomes, 1);
  assert.equal(report.kpiEvidence.denominators.explicitNegativeFalseAccepted, 0);
  assert.equal(report.kpiEvidence.denominators.measuredDecodeLatencies, 1);
  assert.equal(report.kpiEvidence.denominators.unmeasuredEligibleLatencies, 1);

  tracker.recordNegativeAttempt({ falseAccepted: true });
  assert.equal(tracker.computeKpis().kpiEvidence.kpis.far, 0.5);
  tracker.reset();
  tracker.recordNegativeAttempt({ falseAccepted: false });
  tracker.recordFirstAttempt({ outcome: "PASS", latencyMs: 0 });
  report = tracker.computeKpis();
  assert.equal(report.kpiEvidence.kpis.far, 0);
  assert.equal(report.kpiEvidence.kpis.meanDecodeMs, 0);
  assert.equal(report.kpiEvidence.farStatus, "measured");
  assert.equal(report.kpiEvidence.latencyStatus, "measured");
});

test("evidence denominators follow the retained window and never hide unscoped rows", () => {
  const tracker = new BarcodeTelemetryTracker({ maxAttempts: 3, maxStrata: 1 });
  tracker.recordFirstAttempt({ outcome: "NO_READ", stratumKey: "hard", failureLayer: "OPTICAL_NO_READ" });
  for (let i = 0; i < 3; i++) tracker.recordFirstAttempt({ outcome: "PASS", stratumKey: "easy" });
  tracker.recordNegativeAttempt();
  tracker.recordNegativeAttempt({ falseAccepted: false });
  tracker.recordNegativeAttempt({ falseAccepted: false });
  tracker.recordNegativeAttempt({ falseAccepted: true });
  const r = tracker.computeKpis({ confidenceAlpha: 0.1 });
  assert.equal(r.evictedFirstAttempts, 1);
  assert.equal(r.kpiEvidence.scope, "retained_attempts");
  assert.equal(r.kpiEvidence.denominators.firstAttempts, 3);
  assert.equal(r.kpiEvidence.denominators.scopedFirstAttempts, 1);
  assert.equal(r.kpiEvidence.denominators.unscopedFirstAttempts, 2);
  assert.equal(r.kpiEvidence.denominators.explicitNegativeOutcomes, 3);
  assert.equal(r.kpiEvidence.denominators.explicitNegativeFalseAccepted, 1);
  assert.equal(r.fprrOneSidedLcl, clopperPearsonLowerBound(3, 0, 0.1));
  assert.equal(r.kpiEvidence.confidence.populationFprrOneSidedLcl, null);
  assert.equal(r.failureLayers.OPTICAL_NO_READ, 1); // cumulative, outside retained window
});

test("diagnose keeps exploratory stratum leads but does not claim significance from aggregate counts", async () => {
  const tracker = new BarcodeTelemetryTracker();
  for (let i = 0; i < 20; i++) {
    tracker.recordFirstAttempt({ outcome: "PASS", stratumKey: "L1|P1" });
    tracker.recordFirstAttempt({ outcome: i < 8 ? "PASS" : "NO_READ", stratumKey: "L1|P2" });
  }
  const diagnostic = await overlayLabelDiagnostics({
    payload: "TEST0110", symbology: "CODE128", moduleDots: 3,
    printerProfileId: "toshiba-bfv4-gs-203", labelSpecId: "70x30",
  }, { includeStress: false, includeArtwork: false, telemetry: tracker });
  const p = diagnostic.panels.find(panel => panel.id === "telemetry_disagreement");
  assert.equal(p.status, "ok");
  assert.equal(p.metrics.readiness.claimAllowed, false);
  assert.equal(p.metrics.inferenceEstablished, false);
  assert.ok(p.metrics.signals.length > 0);
  assert.equal(p.metrics.suppressedByHolm, null);
  assert.ok(p.headline.includes("exploratory"));
  for (const drop of p.metrics.signals) {
    assert.equal(drop.holmSignificant, null);
    assert.equal(drop.holmAdjustedP, null);
    assert.equal(drop.pValue, null);
    assert.equal(drop.higher.lcl95, null);
    assert.equal(drop.lower.lcl95, null);
    assert.equal(drop.inferenceEstablished, false);
    assert.ok(drop.drop > 0);
  }
  assert.equal(diagnostic.isCertification, false);
});
