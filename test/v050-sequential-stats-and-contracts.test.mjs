import test from "node:test";
import assert from "node:assert/strict";
import {
  clopperPearsonLowerBound,
  anytimeBetaMartingaleLogE,
  anytimeValidLowerBound,
  runEDetectorShift,
  detectBayesianBlocks,
  assessStatisticalReadiness,
  holmBonferroniAdjust,
  detectLayerDisagreement,
  assessPrintReadiness,
  classifyGenerationRevisit,
  BarcodeTelemetryTracker,
} from "../lib/core/index.mjs";
import { compareBenchmarkRuns } from "../scripts/bench-runner.mjs";

test("SAVi anytime-valid lower confidence sequence is strictly conservative vs Clopper-Pearson and matches closed form for f=0", () => {
  assert.equal(anytimeValidLowerBound(0, 0, 0.05), 0);
  assert.equal(anytimeValidLowerBound(25, 25, 0.05), 0);
  assert.equal(anytimeBetaMartingaleLogE(0, 0, 0.99), 0);

  // Exact closed form for f = 0: floor6((alpha / (n + 1))^(1/n))
  for (const n of [10, 50, 300, 2995]) {
    const expected = Math.floor(Math.pow(0.05 / (n + 1), 1 / n) * 1e6 + 1e-12) / 1e6;
    const actual = anytimeValidLowerBound(n, 0, 0.05);
    assert.equal(actual, expected);
    assert.ok(actual <= clopperPearsonLowerBound(n, 0, 0.05), `n=${n} f=0 must be <= CP`);
  }

  // Strictly conservative across non-zero failure regimes
  const pairs = [[20, 1], [100, 2], [500, 3], [1000, 5], [3000, 1], [5000, 10]];
  for (const [n, f] of pairs) {
    const savi = anytimeValidLowerBound(n, f, 0.05);
    const cp = clopperPearsonLowerBound(n, f, 0.05);
    assert.ok(savi >= 0 && savi <= cp, `n=${n}, f=${f}: SAVi ${savi} must be in [0, CP=${cp}]`);
    // At the computed SAVi lower bound, martingale log e-value must be >= log(1/alpha) (when savi > 0)
    if (savi > 1e-5) {
      assert.ok(anytimeBetaMartingaleLogE(n, f, savi) >= Math.log(20) - 1e-3);
    }
  }

  assert.throws(() => anytimeValidLowerBound(-1, 0), /INVALID_TRIALS/);
  assert.throws(() => anytimeValidLowerBound(10, 11), /INVALID_FAILURES/);
});

test("Shiryaev-Roberts E-detector stays silent on stationary 99% stream and triggers rapidly on downward FPRR drop", () => {
  const cleanStream = Array.from({ length: 200 }, () => "PASS");
  const cleanRes = runEDetectorShift(cleanStream, { baselineRate: 0.99, alternativeRate: 0.90, alpha: 0.05 });
  assert.equal(cleanRes.alarmTriggered, false);
  assert.equal(cleanRes.alarmIndex, null);
  assert.equal(cleanRes.isIsoGrade, false);
  assert.ok(cleanRes.maxStat < cleanRes.threshold);

  // Plant a sharp degradation after 60 clean scans (60% pass rate afterward)
  const degradedStream = [
    ...Array.from({ length: 60 }, () => 1),
    ...Array.from({ length: 40 }, (_, i) => (i % 5 < 3 ? 1 : 0)),
  ];
  const shiftRes = runEDetectorShift(degradedStream, { baselineRate: 0.99, alternativeRate: 0.90, alpha: 0.05 });
  assert.equal(shiftRes.alarmTriggered, true);
  assert.ok(shiftRes.alarmIndex >= 60 && shiftRes.alarmIndex < 80, `Expected rapid alarm after index 60, got ${shiftRes.alarmIndex}`);
  assert.ok(shiftRes.maxStat >= shiftRes.threshold);

  assert.throws(() => runEDetectorShift("not-array"), /INVALID_OUTCOMES_ARRAY/);
  assert.throws(() => runEDetectorShift([], { baselineRate: 0.9, alternativeRate: 0.95 }), /INVALID_ALTERNATIVE_RATE/);
});

test("Bernoulli Bayesian Blocks recovers exact planted regime change-point without spurious splits on constant streams", () => {
  const empty = detectBayesianBlocks([]);
  assert.equal(empty.n, 0);
  assert.deepEqual(empty.changePoints, []);
  assert.deepEqual(empty.blocks, []);

  // Stationary stream -> 0 change-points
  const stationary = Array.from({ length: 60 }, () => true);
  const stRes = detectBayesianBlocks(stationary);
  assert.deepEqual(stRes.changePoints, []);
  assert.equal(stRes.blocks.length, 1);
  assert.equal(stRes.blocks[0].fprr, 1);

  // Planted regime shift at index 40: 40x PASS followed by 40x 50% alternating PASS/FAIL
  const stepped = [
    ...Array.from({ length: 40 }, () => "PASS"),
    ...Array.from({ length: 40 }, (_, i) => (i % 2 === 0 ? "NO_READ" : "PASS")),
  ];
  const stepRes = detectBayesianBlocks(stepped);
  assert.equal(stepRes.isIsoGrade, false);
  assert.equal(stepRes.changePoints.length, 1);
  assert.ok(Math.abs(stepRes.changePoints[0] - 40) <= 2, `Expected change-point near 40, got ${stepRes.changePoints[0]}`);
  assert.equal(stepRes.blocks.length, 2);
  assert.equal(stepRes.blocks[0].fprr, 1);
  assert.ok(stepRes.blocks[1].fprr >= 0.45 && stepRes.blocks[1].fprr <= 0.55);
});

test("assessStatisticalReadiness enforces BioQ-style absent / no_claim / weak / testable gates", () => {
  const absent = assessStatisticalReadiness({ totalFirstTriggers: 0 });
  assert.equal(absent.verdict, "absent");
  assert.equal(absent.claimAllowed, false);

  const nonIndep = assessStatisticalReadiness({ totalFirstTriggers: 100, independentVerified: false });
  assert.equal(nonIndep.verdict, "no_claim");
  assert.equal(nonIndep.claimAllowed, false);
  assert.ok(nonIndep.reasons.includes("NON_INDEPENDENT_OBSERVATIONS"));

  const repeated = assessStatisticalReadiness({ totalFirstTriggers: 40, distinctLabels: 5, distinctLots: 3 });
  assert.equal(repeated.verdict, "no_claim");
  assert.ok(repeated.reasons.includes("REPEATED_LABEL_DOMINANCE"));

  const singleLot = assessStatisticalReadiness({ totalFirstTriggers: 40, distinctLabels: 40, distinctLots: 1 });
  assert.equal(singleLot.verdict, "no_claim");
  assert.ok(singleLot.reasons.includes("SINGLE_LOT_CONCENTRATION"));

  const weak = assessStatisticalReadiness({ totalFirstTriggers: 12, distinctLabels: 12, distinctLots: 2, independentVerified: true });
  assert.equal(weak.verdict, "weak");
  assert.equal(weak.claimAllowed, true);

  const testable = assessStatisticalReadiness({ totalFirstTriggers: 50, distinctLabels: 50, distinctLots: 4, independentVerified: true });
  assert.equal(testable.verdict, "testable");
  assert.equal(testable.claimAllowed, true);
});

test("holmBonferroniAdjust and opt-in Holm + permutation null in detectLayerDisagreement control multi-testing FWER", () => {
  // Textbook Holm (1979) step-down example:
  // sorted p: 0.005 (*4=0.02), 0.01 (*3=0.03), 0.03 (*2=0.06), 0.04 (*1=0.04 -> max(0.06,0.04)=0.06)
  const adj = holmBonferroniAdjust([0.01, 0.04, 0.03, 0.005]);
  assert.deepEqual(adj, [0.03, 0.06, 0.06, 0.02]);
  assert.deepEqual(holmBonferroniAdjust([]), []);

  const tracker = new BarcodeTelemetryTracker();
  // Create 1 strong real drop (LINE1|P1: 40/40 vs LINE1|P2: 24/40) and 2 mild noisy strata (LINE1|P3: 37/40, LINE1|P4: 38/40)
  const push = (stratumKey, total, passCount) => {
    for (let i = 0; i < total; i++) {
      tracker.recordFirstAttempt({
        stratumKey,
        outcome: i < passCount ? "PASS" : "NO_READ",
      });
    }
  };
  push("LINE1|P1", 40, 40);
  push("LINE1|P2", 40, 24);
  push("LINE1|P3", 40, 37);
  push("LINE1|P4", 40, 38);

  // Default behavior must stay 100% backward compatible (no holmCorrection / permutationNull keys)
  const base = detectLayerDisagreement(tracker, { minPerStratum: 30 });
  assert.equal("holmCorrection" in base, false);
  assert.equal("permutationNull" in base, false);
  assert.ok(base.signals.length >= 1);

  // Opt-in Holm + seeded permutation null
  const corrected = detectLayerDisagreement(tracker, {
    minPerStratum: 30,
    holmCorrection: true,
    permutationTrials: 100,
    seed: 42,
  });
  assert.equal(corrected.holmCorrection, true);
  assert.ok(corrected.signals.length >= 1);
  assert.ok(corrected.signals.every((s) => s.holmSignificant === true && s.holmAdjustedP <= 0.05));
  assert.ok(corrected.permutationNull.trials === 100);
  assert.ok(corrected.permutationNull.empiricalP < 0.05);

  // Reproducible with same seed
  const corrected2 = detectLayerDisagreement(tracker, {
    minPerStratum: 30,
    holmCorrection: true,
    permutationTrials: 100,
    seed: 42,
  });
  assert.deepEqual(corrected.permutationNull, corrected2.permutationNull);
});

test("assessPrintReadiness separates censored records, excludes synthetic predictions, and blocks misreads", () => {
  const req = { printerProfileId: "toshiba-bfv4-gs-203", symbology: "CODE128", moduleDots: 3 };

  const censoredOnly = assessPrintReadiness(req, [
    { ...req, status: "timeout", censored: true },
    { ...req, status: "blur_rejected" },
  ]);
  assert.equal(censoredOnly.verdict, "unmeasured");
  assert.equal(censoredOnly.informationValue, "censored_only");
  assert.equal(censoredOnly.exactRecords, 0);
  assert.equal(censoredOnly.censoredRecords, 2);

  const reliable = assessPrintReadiness(req, [
    { ...req, passed: true, overallGrade: 3.6 },
    { ...req, passed: true, overallGrade: 3.4 },
    { ...req, passed: true, overallGrade: 3.5 },
    { ...req, passed: true, overallGrade: 3.2 },
    { ...req, passed: true, overallGrade: 3.3 },
    // Predicted grade must NOT pollute meanIsoGrade
    { ...req, passed: true, overallGrade: 0.5, predicted: true, isCertification: false },
    // Censored record kept separate
    { ...req, status: "timeout", censored: true },
  ]);
  assert.equal(reliable.verdict, "reliable");
  assert.equal(reliable.exactRecords, 6);
  assert.equal(reliable.censoredRecords, 1);
  assert.equal(reliable.physicalIsoRecordCount, 5);
  assert.equal(reliable.meanIsoGrade, 3.4);

  const misread = assessPrintReadiness(req, [
    { ...req, outcome: "PASS" },
    { ...req, outcome: "MISREAD" },
  ]);
  assert.equal(misread.verdict, "unreliable");
  assert.equal(misread.informationValue, "hard_block_misread");
  assert.equal(misread.exactMisreads, 1);
});

test("classifyGenerationRevisit and compareBenchmarkRuns separate all 8 classes and flag vanished/misread_introduced regressions", () => {
  const older = [
    { id: "c1", verdict: "correct" },
    { id: "c2", verdict: "miss" },
    { id: "c3", verdict: "miss", beyondOlderReach: true },
    { id: "c4", verdict: "miss" },
    { id: "c5", verdict: "correct" },
    { id: "c6", verdict: "correct" },
    { id: "c7", verdict: "misread" },
    { id: "c8", verdict: "flagged" },
  ];
  const newer = [
    { id: "c1", verdict: "correct" }, // stable_pass
    { id: "c2", verdict: "miss" },    // stable_miss
    { id: "c3", verdict: "correct", beyondOlderReach: true }, // revealed
    { id: "c4", verdict: "correct" }, // appeared
    { id: "c5", verdict: "miss" },    // vanished (REGRESSION)
    { id: "c6", verdict: "misread" }, // misread_introduced (CRITICAL REGRESSION)
    { id: "c7", verdict: "correct" }, // misread_eliminated
    { id: "c8", verdict: "correct" }, // flagged
  ];

  const res = classifyGenerationRevisit(older, newer, { olderLabel: "0.4.0", newerLabel: "0.5.0" });
  assert.equal(res.totalCases, 8);
  assert.equal(res.hasRegression, true);
  assert.deepEqual(res.counts, {
    stable_pass: 1,
    stable_miss: 1,
    revealed: 1,
    appeared: 1,
    vanished: 1,
    misread_introduced: 1,
    misread_eliminated: 1,
    flagged: 1,
  });
  assert.equal(res.regressions.length, 2);

  // Benchmark summary comparator detects regression cleanly and flags quick-vs-full mismatch
  const sumOld = { engineVersion: "0.4.0", quick: false, results: [{ id: "case_a", status: "PASS", metrics: { misreads: 0 } }, { id: "case_b", status: "PASS", metrics: { misreads: 0 } }] };
  const sumNewOk = { engineVersion: "0.5.0", quick: false, results: [{ id: "case_a", status: "PASS", metrics: { misreads: 0 } }, { id: "case_b", status: "PASS", metrics: { misreads: 0 } }] };
  const sumNewReg = { engineVersion: "0.5.0", quick: false, results: [{ id: "case_a", status: "PASS", metrics: { misreads: 0 } }, { id: "case_b", status: "FAIL", metrics: { misreads: 0 } }] };
  const sumQuick = { engineVersion: "0.5.0", quick: true, results: [{ id: "case_a", status: "SMOKE", metrics: { misreads: 0 } }] };

  const cmpOk = compareBenchmarkRuns(sumOld, sumNewOk);
  assert.equal(cmpOk.hasRegression, false);
  assert.equal(cmpOk.counts.stable_pass, 2);

  const cmpReg = compareBenchmarkRuns(sumOld, sumNewReg);
  assert.equal(cmpReg.hasRegression, true);
  assert.equal(cmpReg.counts.vanished, 1);

  const cmpMismatch = compareBenchmarkRuns(sumOld, sumQuick);
  assert.equal(cmpMismatch.modeMismatch, true);
  assert.equal(cmpMismatch.counts.flagged, 2);
});
