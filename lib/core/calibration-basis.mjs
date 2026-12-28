/**
 * Opt-in v0.7.0 Predictor Reliability Envelope, Verification Evidence-Basis Ladder,
 * `with`/`without` Failure Co-Occurrence with Permutation Null, and Distribution-Free
 * Conformal Grade Interval Calibration.
 *
 * Pure isomorphic JS, zero node:* imports, zero external runtime dependencies.
 * Conceptually informed by:
 * - BioQ GET /abag_reliability — stratified predictor reliability verdict + information_value transferability
 * - BioQ GET /ot_stage_basis & /tox_measured vs /tox/predict — evidence-basis ladder preventing weak proxy promotion
 * - BioQ GET /cooccur (with/without) & /cell_neighbour — contrast co-occurrence + weaker-side readiness + permutation null
 * - Weighted Conformal Prediction (2026, arXiv:2609.11401) & Measurement-Error Conformal Prediction (2024, arXiv:2412.10544)
 *
 * Clean-room JavaScript implementation; no BioQ/AstroQ APIs or credentials are used.
 * Calibrated software prediction intervals NEVER replace calibrated ISO/IEC 15426-1/-2 verifier certification.
 */

export const VERIFICATION_BASIS_LADDER = Object.freeze([
  "calibrated_iso_verifier",
  "dual_independent_reader",
  "embedded_wasm_decode",
  "preprint_heuristic_prediction",
  "unverified",
]);

const _cbBasisRank = Object.freeze({
  calibrated_iso_verifier: 4,
  dual_independent_reader: 3,
  embedded_wasm_decode: 2,
  preprint_heuristic_prediction: 1,
  unverified: 0,
});

const _cbClaimMinRank = Object.freeze({
  iso_certified: 4,
  iso_graded: 4,
  dual_verified: 3,
  software_decoded: 2,
  artwork_predicted: 1,
  unverified: 0,
});

function _cbPrng(seed) {
  let a = (seed >>> 0) || 1;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function _cbRequireFiniteNum(val, min, max, errCode) {
  if (val === null || val === undefined || typeof val === "boolean" || (typeof val === "string" && val.trim() === "")) {
    throw new Error(errCode);
  }
  const n = Number(val);
  if (!Number.isFinite(n) || n < min || n > max) throw new Error(errCode);
  return n;
}

function _cbMatchQuery(rec, query, matchKeys) {
  if (!query || typeof query !== "object") return true;
  for (const k of matchKeys) {
    if (query[k] == null || query[k] === "") continue;
    if (rec[k] !== query[k]) return false;
  }
  return true;
}

/**
 * Stratified predictor reliability envelope (BioQ GET /abag_reliability pattern).
 * Evaluates historical paired `(predictedGrade, physicalIsoGrade)` calibration records
 * for a `(symbology, substrate, moduleDots, lighting)` stratum to judge whether the
 * software artwork predictor is `reliable`, `partial`, `unreliable`, or `unmeasured`.
 *
 * Follows BioQ's `information_value` discipline:
 * - `unreliable` -> `high_transferable_warning` (consistent model failure transfers across presets)
 * - `reliable`   -> `stratum_specific` (one passing regime is not a blank promise for untested substrates)
 */
export function assessPredictorReliability(stratumQuery = {}, pairedRecords = [], {
  matchKeys = ["symbology", "substrate", "moduleDots", "lighting"],
  agreementTolerance = 0.5,
  minSamples = 5,
  reliableMaeMax = 0.4,
  partialMaeMax = 0.8,
} = {}) {
  if (!Array.isArray(pairedRecords)) throw new Error("INVALID_CALIBRATION_RECORDS");
  if (!Number.isFinite(agreementTolerance) || agreementTolerance <= 0 || agreementTolerance > 4) {
    throw new Error("INVALID_CALIBRATION_RECORDS");
  }
  if (!Number.isSafeInteger(minSamples) || minSamples < 1) throw new Error("INVALID_CALIBRATION_RECORDS");

  const validMatched = [];
  let rejectedNonMeasured = 0;

  for (let i = 0; i < pairedRecords.length; i++) {
    const rec = pairedRecords[i];
    if (!rec || typeof rec !== "object") throw new Error("INVALID_CALIBRATION_RECORDS");
    // Strict measured-vs-predicted separation: never allow another prediction to act as ground truth
    if (rec.physicalIsPredicted === true || rec.measuredByVerifier === false || (rec.isCertification === false && rec.measuredByVerifier !== true)) {
      rejectedNonMeasured++;
      continue;
    }
    const pred = _cbRequireFiniteNum(rec.predictedGrade, 0, 4, "INVALID_CALIBRATION_RECORDS");
    const phys = _cbRequireFiniteNum(rec.physicalIsoGrade, 0, 4, "INVALID_CALIBRATION_RECORDS");
    if (_cbMatchQuery(rec, stratumQuery, matchKeys)) {
      validMatched.push({ pred, phys, err: pred - phys, absErr: Math.abs(pred - phys) });
    }
  }

  const n = validMatched.length;
  if (n < minSamples) {
    return {
      algorithm: "stratified-predictor-reliability",
      stratum: { ...stratumQuery },
      nMatched: n,
      minSamples,
      rejectedNonMeasured,
      verdict: "unmeasured",
      informationValue: "none",
      mae: null,
      rmse: null,
      optimismBias: null,
      agreementRate: null,
      agreementTolerance,
      isIsoGrade: false,
      isCertification: false,
      means: "Insufficient paired physical-verifier ground-truth records in this stratum to evaluate software predictor reliability.",
    };
  }

  let sumAbs = 0;
  let sumSq = 0;
  let sumSigned = 0;
  let agreed = 0;
  let maxOverPrediction = 0;
  for (const r of validMatched) {
    sumAbs += r.absErr;
    sumSq += r.err * r.err;
    sumSigned += r.err;
    if (r.absErr <= agreementTolerance + 1e-9) agreed++;
    if (r.err > maxOverPrediction) maxOverPrediction = r.err;
  }
  const mae = sumAbs / n;
  const rmse = Math.sqrt(sumSq / n);
  const optimismBias = sumSigned / n; // >0 means software predicted higher grade than physical verifier
  const agreementRate = agreed / n;

  let verdict;
  let informationValue;
  if (mae <= reliableMaeMax && agreementRate >= 0.8 && optimismBias <= 0.35) {
    verdict = "reliable";
    informationValue = "stratum_specific";
  } else if (mae <= partialMaeMax && agreementRate >= 0.5 && optimismBias < 0.75) {
    verdict = "partial";
    informationValue = "mixed_caution";
  } else {
    verdict = "unreliable";
    informationValue = "high_transferable_warning";
  }

  return {
    algorithm: "stratified-predictor-reliability",
    stratum: { ...stratumQuery },
    nMatched: n,
    minSamples,
    rejectedNonMeasured,
    verdict,
    informationValue,
    mae: Number(mae.toFixed(4)),
    rmse: Number(rmse.toFixed(4)),
    optimismBias: Number(optimismBias.toFixed(4)),
    maxOverPrediction: Number(maxOverPrediction.toFixed(4)),
    agreementRate: Number(agreementRate.toFixed(4)),
    agreementTolerance,
    isIsoGrade: false,
    isCertification: false,
    means: verdict === "unreliable"
      ? "Software artwork prediction diverged systematically from physical ISO verifier grades in this stratum; treat as a transferable warning."
      : (verdict === "reliable"
        ? "Historical software predictions aligned with physical ISO verifier grades within this specific stratum; do not extrapolate to untested substrates."
        : "Software predictions showed partial agreement; confirm on a calibrated physical ISO/IEC 15426 verifier."),
  };
}

/**
 * Evidence-basis ladder classifier (BioQ GET /ot_stage_basis + /tox_measured vs /tox/predict).
 * Decomposes what actually stands behind an `approved` or `graded` label status, keeps
 * physical measurements strictly separate from software predictions, and flags
 * `weakBasisPromotion` whenever a claimed status exceeds the strongest observed basis.
 */
export function classifyVerificationBasis(evidenceRecords = [], {
  claimedStatus = null,
} = {}) {
  if (!Array.isArray(evidenceRecords)) throw new Error("INVALID_EVIDENCE_RECORDS");
  if (claimedStatus != null && !(_cbClaimMinRank[claimedStatus] !== undefined)) {
    throw new Error("INVALID_EVIDENCE_RECORDS");
  }

  const measuredRecords = [];
  const predictedRecords = [];
  const otherRecords = [];
  const countsByBasis = Object.fromEntries(VERIFICATION_BASIS_LADDER.map((b) => [b, 0]));
  let strongestBasis = "unverified";
  let strongestRank = 0;

  for (let i = 0; i < evidenceRecords.length; i++) {
    const rec = evidenceRecords[i];
    if (!rec || typeof rec !== "object") throw new Error("INVALID_EVIDENCE_RECORDS");
    let basis = "unverified";
    if (rec.retracted === true || rec.valid === false) {
      basis = "unverified";
      otherRecords.push(rec);
    } else if (
      rec.predicted === true ||
      rec.type === "artwork_prediction" ||
      rec.basis === "preprint_heuristic_prediction"
    ) {
      basis = "preprint_heuristic_prediction";
      predictedRecords.push(rec);
    } else if (
      (rec.basis === "calibrated_iso_verifier" || (rec.type === "iso_verifier" && rec.overallGrade != null)) &&
      rec.isCertification !== false
    ) {
      basis = "calibrated_iso_verifier";
      measuredRecords.push(rec);
    } else if (
      (rec.basis === "calibrated_iso_verifier" || rec.type === "iso_verifier") &&
      rec.isCertification === false
    ) {
      if (rec.overallGrade != null) {
        basis = "preprint_heuristic_prediction";
        predictedRecords.push(rec);
      } else {
        basis = "unverified";
        otherRecords.push(rec);
      }
    } else if (
      (rec.basis === "dual_independent_reader" && rec.readersAgreed !== false && rec.isCertification !== false) ||
      (rec.type === "dual_reader" && rec.readersAgreed === true)
    ) {
      basis = "dual_independent_reader";
      measuredRecords.push(rec);
    } else if (
      rec.basis === "embedded_wasm_decode" ||
      rec.type === "wasm_decode" ||
      rec.type === "offline_decode"
    ) {
      basis = "embedded_wasm_decode";
      otherRecords.push(rec);
    } else {
      otherRecords.push(rec);
    }

    countsByBasis[basis]++;
    const rank = _cbBasisRank[basis];
    if (rank > strongestRank) {
      strongestRank = rank;
      strongestBasis = basis;
    }
  }

  const claimedRank = claimedStatus != null ? _cbClaimMinRank[claimedStatus] : null;
  const weakBasisPromotion = claimedRank != null && claimedRank > strongestRank;

  return {
    algorithm: "verification-evidence-basis-ladder",
    ladder: VERIFICATION_BASIS_LADDER,
    strongestBasis,
    strongestRank,
    claimedStatus,
    weakBasisPromotion,
    countsByBasis,
    measuredCount: measuredRecords.length,
    predictedCount: predictedRecords.length,
    otherCount: otherRecords.length,
    hasPhysicalIsoVerifier: countsByBasis.calibrated_iso_verifier > 0,
    isIsoGrade: false,
    isCertification: false,
    means: weakBasisPromotion
      ? `Claimed status '${claimedStatus}' exceeds the strongest observed evidence basis '${strongestBasis}'; weak proxy promotion blocked.`
      : `Strongest observed evidence basis is '${strongestBasis}' with measured (${measuredRecords.length}) and predicted (${predictedRecords.length}) records kept strictly separate.`,
  };
}

function _cbMatchFactor(ev, cond) {
  if (!cond || typeof cond !== "object") return false;
  const keys = Object.keys(cond);
  if (keys.length === 0) return false;
  for (const k of keys) {
    if (ev[k] !== cond[k]) return false;
  }
  return true;
}

/**
 * `with` / `without` failure co-occurrence contrast with weaker-side readiness gating
 * and seeded permutation null control (BioQ GET /cooccur & GET /cell_neighbour pattern).
 *
 * Tests whether failures cluster specifically under `withCondition` (and optionally
 * absent `withoutCondition`), returning exact 2x2 counts, observed/expected enrichment
 * (quotable ONLY when readiness passes on both sides), and permutation null mean/p-value.
 */
export function analyzeFailureCooccurrence(events = [], {
  withCondition,
  withoutCondition = null,
  failurePredicate = null,
  minPerSide = 5,
  minDistinctRuns = 2,
  seed = 42,
  permutations = 200,
  alpha = 0.05,
} = {}) {
  if (!Array.isArray(events)) throw new Error("INVALID_COOCCURRENCE_EVENTS");
  if (!withCondition || typeof withCondition !== "object" || Object.keys(withCondition).length === 0) {
    throw new Error("INVALID_COOCCURRENCE_EVENTS");
  }
  if (withoutCondition != null && (typeof withoutCondition !== "object" || Object.keys(withoutCondition).length === 0)) {
    throw new Error("INVALID_COOCCURRENCE_EVENTS");
  }
  if (!Number.isSafeInteger(permutations) || permutations < 10 || permutations > 2000) {
    throw new Error("INVALID_COOCCURRENCE_EVENTS");
  }
  if (!Number.isFinite(alpha) || !(alpha > 0 && alpha < 1)) throw new Error("INVALID_ALPHA");

  const isFail = typeof failurePredicate === "function"
    ? (ev) => Boolean(failurePredicate(ev))
    : (ev) => ev?.failed === true || (ev?.outcome != null && ev.outcome !== "PASS");

  const N = events.length;
  const inA = new Uint8Array(N);
  const inB = new Uint8Array(N);
  const fail = new Uint8Array(N);
  const targetMask = new Uint8Array(N);
  const runsTarget = new Set();
  const runsRest = new Set();

  let nWith = 0;
  let nWithout = 0;
  let nBoth = 0;
  let nOnlyWith = 0;
  let nFailTotal = 0;
  let nFailWith = 0;
  let nFailOnlyWith = 0;
  let targetN = 0;
  let targetFails = 0;

  for (let i = 0; i < N; i++) {
    const ev = events[i];
    if (!ev || typeof ev !== "object") throw new Error("INVALID_COOCCURRENCE_EVENTS");
    const a = _cbMatchFactor(ev, withCondition) ? 1 : 0;
    const b = withoutCondition ? (_cbMatchFactor(ev, withoutCondition) ? 1 : 0) : 0;
    const f = isFail(ev) ? 1 : 0;
    const t = withoutCondition ? (a && !b ? 1 : 0) : a;
    inA[i] = a;
    inB[i] = b;
    fail[i] = f;
    targetMask[i] = t;

    const runKey = ev.runId ?? ev.lotId ?? ev.shiftId ?? null;
    if (t) {
      targetN++;
      if (f) targetFails++;
      if (runKey != null) runsTarget.add(String(runKey));
    } else if (runKey != null) {
      runsRest.add(String(runKey));
    }
    if (a) {
      nWith++;
      if (b) nBoth++;
      else {
        nOnlyWith++;
        if (f) nFailOnlyWith++;
      }
      if (f) nFailWith++;
    }
    if (b) nWithout++;
    if (f) nFailTotal++;
  }

  const restN = N - targetN;
  const restFails = nFailTotal - targetFails;

  const sideReadiness = (count, runsSet) => {
    if (count === 0) return "absent";
    if (count < minPerSide) return "no_claim";
    if (runsSet.size > 0 && runsSet.size < minDistinctRuns) return "no_claim";
    return count >= minPerSide * 2 ? "testable" : "weak";
  };

  const withReadiness = sideReadiness(targetN, runsTarget);
  const restReadiness = sideReadiness(restN, runsRest);
  const order = { absent: 0, no_claim: 1, weak: 2, testable: 3 };
  const pairReadiness = order[withReadiness] <= order[restReadiness] ? withReadiness : restReadiness;
  const quotable = pairReadiness === "testable" || pairReadiness === "weak";

  const observedFailRate = targetN > 0 ? targetFails / targetN : 0;
  const restFailRate = restN > 0 ? restFails / restN : 0;
  const expectedFails = N > 0 ? (targetN * nFailTotal) / N : 0;
  const enrichmentRatio = expectedFails > 1e-9 ? targetFails / expectedFails : null;

  // Deterministic seeded permutation null keeping marginal failure count & target slice size fixed
  const rng = _cbPrng(seed ^ (N * 2654435761));
  const permFail = Uint8Array.from(fail);
  let nullSum = 0;
  let geCount = 0;
  for (let p = 0; p < permutations; p++) {
    for (let i = N - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = permFail[i];
      permFail[i] = permFail[j];
      permFail[j] = tmp;
    }
    let pf = 0;
    for (let i = 0; i < N; i++) {
      if (targetMask[i] && permFail[i]) pf++;
    }
    nullSum += pf;
    if (pf >= targetFails) geCount++;
  }
  const permNullMeanFails = nullSum / permutations;
  const permPValue = (geCount + 1) / (permutations + 1);
  const significant = quotable && permPValue <= alpha && targetFails > permNullMeanFails;

  return {
    algorithm: "contrast-cooccurrence-permutation-null",
    universeCount: N,
    withCondition,
    withoutCondition,
    counts: {
      nWith,
      nWithout,
      nBoth,
      nOnlyWith,
      targetN,
      targetFails,
      restN,
      restFails,
      nFailTotal,
      nFailWith,
      nFailOnlyWith,
    },
    rates: {
      targetFailureRate: Number(observedFailRate.toFixed(6)),
      restFailureRate: Number(restFailRate.toFixed(6)),
    },
    enrichment: {
      expectedFails: Number(expectedFails.toFixed(4)),
      observedOverExpected: quotable && enrichmentRatio != null ? Number(enrichmentRatio.toFixed(4)) : null,
      quotable,
    },
    readiness: {
      withSide: withReadiness,
      contrastSide: restReadiness,
      pair: pairReadiness,
      claimAllowed: quotable,
    },
    permutationNull: {
      seed,
      permutations,
      nullMeanFails: Number(permNullMeanFails.toFixed(4)),
      pValue: Number(permPValue.toFixed(6)),
      alpha,
      significant,
    },
    causalClaim: false,
    isIsoGrade: false,
    isCertification: false,
    means: "Observational with/without failure co-occurrence gated by weaker-side readiness and permutation null; correlation is never proof of root causality.",
  };
}

/**
 * Distribution-free finite-sample Split / Weighted Conformal Prediction interval
 * for software-predicted ISO grades (conceptually grounded in Weighted Conformal
 * Prediction arXiv:2609.11401 and Measurement-Error Conformal Prediction arXiv:2412.10544).
 *
 * Given paired historical `(predictedGrade, physicalIsoGrade)` calibration residuals
 * (optionally with `weight` and `measurementError`), constructs a finite-sample
 * `(1 - alpha)` coverage interval `[lowerGrade, upperGrade]` around a new `predictedGrade`.
 * Strictly preserves `predicted: true, isCertification: false`.
 */
export function calibrateConformalGradeInterval(predictedGrade, calibrationPairs = [], {
  alpha = 0.1,
  testWeight = 1.0,
  testMeasurementError = 0,
  minCalibrationSamples = 5,
} = {}) {
  const pred = _cbRequireFiniteNum(predictedGrade, 0, 4, "INVALID_CALIBRATION_RECORDS");
  if (!Array.isArray(calibrationPairs)) throw new Error("INVALID_CALIBRATION_RECORDS");
  if (!Number.isFinite(alpha) || !(alpha > 0 && alpha < 1)) throw new Error("INVALID_ALPHA");
  if (!Number.isFinite(testWeight) || !(testWeight > 0)) throw new Error("INVALID_CALIBRATION_RECORDS");
  if (!Number.isFinite(testMeasurementError) || testMeasurementError < 0 || testMeasurementError > 4) {
    throw new Error("INVALID_CALIBRATION_RECORDS");
  }
  if (!Number.isSafeInteger(minCalibrationSamples) || minCalibrationSamples < 1) {
    throw new Error("INVALID_CALIBRATION_RECORDS");
  }

  const scored = [];
  let anyWeighted = testWeight !== 1.0;
  let anyMeasErr = testMeasurementError > 0;

  for (let i = 0; i < calibrationPairs.length; i++) {
    const rec = calibrationPairs[i];
    if (!rec || typeof rec !== "object") throw new Error("INVALID_CALIBRATION_RECORDS");
    if (rec.physicalIsPredicted === true || rec.measuredByVerifier === false || (rec.isCertification === false && rec.measuredByVerifier !== true)) continue;
    const p = _cbRequireFiniteNum(rec.predictedGrade, 0, 4, "INVALID_CALIBRATION_RECORDS");
    const y = _cbRequireFiniteNum(rec.physicalIsoGrade, 0, 4, "INVALID_CALIBRATION_RECORDS");
    const w = rec.weight != null ? _cbRequireFiniteNum(rec.weight, 1e-12, 1e12, "INVALID_CALIBRATION_RECORDS") : 1.0;
    if (w !== 1.0) anyWeighted = true;
    const me = rec.measurementError != null ? _cbRequireFiniteNum(rec.measurementError, 0, 4, "INVALID_CALIBRATION_RECORDS") : 0;
    if (me > 0) anyMeasErr = true;
    // Measurement-error inflated nonconformity score (arXiv:2412.10544)
    const residual = Math.abs(y - p) + me;
    scored.push({ score: residual, weight: w });
  }

  const n = scored.length;
  if (n < minCalibrationSamples) {
    return {
      algorithm: anyWeighted ? "weighted-conformal-grade-interval" : "split-conformal-grade-interval",
      estimable: false,
      reason: "INSUFFICIENT_CALIBRATION_SAMPLES",
      nCalibration: n,
      minCalibrationSamples,
      targetCoverage: Number((1 - alpha).toFixed(4)),
      alpha,
      predictedGrade: Number(pred.toFixed(4)),
      qHat: null,
      lowerGrade: null,
      upperGrade: null,
      effectiveSampleSize: n,
      weighted: anyWeighted,
      measurementErrorAdjusted: anyMeasErr,
      predicted: true,
      isIsoGrade: false,
      isCertification: false,
      means: "Insufficient paired physical-verifier calibration records to form a finite-sample conformal interval.",
    };
  }

  scored.sort((a, b) => a.score - b.score);

  let sumW = 0;
  let sumW2 = 0;
  for (const s of scored) {
    sumW += s.weight;
    sumW2 += s.weight * s.weight;
  }
  const nEff = sumW2 > 0 ? (sumW * sumW) / sumW2 : n;
  const totalW = sumW + testWeight; // exact weighted conformal denominator including test point at +inf

  let cumW = 0;
  let qHat = 4.0;
  let reachedFinite = false;
  const targetMass = (1 - alpha) * totalW;
  for (let i = 0; i < n; i++) {
    cumW += scored[i].weight;
    if (cumW + 1e-12 >= targetMass) {
      qHat = scored[i].score;
      reachedFinite = true;
      break;
    }
  }
  // Add test-point measurement error margin if provided
  const halfWidth = qHat + testMeasurementError;
  const lowerGrade = Math.max(0, pred - halfWidth);
  const upperGrade = Math.min(4, pred + halfWidth);

  return {
    algorithm: anyWeighted ? "weighted-conformal-grade-interval" : "split-conformal-grade-interval",
    estimable: true,
    reason: reachedFinite ? null : "INFINITE_QUANTILE_CLAMPED_TO_GRADE_BOUNDS",
    nCalibration: n,
    effectiveSampleSize: Number(nEff.toFixed(2)),
    targetCoverage: Number((1 - alpha).toFixed(4)),
    alpha,
    predictedGrade: Number(pred.toFixed(4)),
    qHat: Number(qHat.toFixed(4)),
    halfWidth: Number(halfWidth.toFixed(4)),
    lowerGrade: Number(lowerGrade.toFixed(4)),
    upperGrade: Number(upperGrade.toFixed(4)),
    weighted: anyWeighted,
    measurementErrorAdjusted: anyMeasErr,
    predicted: true,
    isIsoGrade: false,
    isCertification: false,
    means: "Distribution-free finite-sample conformal interval around a software-predicted grade calibrated on historical physical verifier pairs; remains a software prediction and never replaces ISO/IEC 15426 certification.",
  };
}
