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

import { validateIsoVerifierRecord } from "./telemetry.mjs";
import { isSourceReference } from "./export-check.mjs";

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

const _cbMatchKeys = Object.freeze(["symbology", "substrate", "moduleDots", "lighting", "printerId", "verifierDeviceId"]);
const _cbId = (v) => typeof v === "string" && v.length <= 256 && v === v.trim() && v.length > 0;
const _cbTime = (v) => typeof v === "string" && Number.isFinite(Date.parse(v));
const _cbGrade = (v) => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 4;

// This checks caller-supplied provenance, not the physical device or authenticity of its report.
function _cbPhysical(rec, grade) {
  const evidence = rec.verifierRecord ?? rec;
  if (!evidence || typeof evidence !== "object" || Array.isArray(evidence)) return null;
  if (rec.retracted === true || rec.valid === false || rec.predicted === true || rec.physicalIsPredicted === true ||
      rec.isCertification === false || rec.measuredByVerifier === false || evidence.valid === false || evidence.retracted === true ||
      evidence.measuredByVerifier === false || ![evidence.recordId, evidence.verifierDeviceId, evidence.labelId, evidence.runId].every(_cbId) ||
      !_cbTime(evidence.recordedAt) || !_cbTime(evidence.calibrationValidUntil) || !_cbGrade(grade) ||
      (evidence.overallGrade != null && evidence.overallGrade !== grade)) return null;
  try {
    const normalized = validateIsoVerifierRecord({ ...evidence, overallGrade: grade });
    if (normalized.overallGrade !== grade) return null; // precise canonical physical grade, not silent rounding
    return { recordId: evidence.recordId, verifierDeviceId: evidence.verifierDeviceId, labelId: evidence.labelId,
      runId: evidence.runId, recordedAt: new Date(evidence.recordedAt).toISOString(), grade };
  } catch { return null; }
}

function _cbAgreement(rec) {
  if (rec.readersAgreed !== true || !_cbId(rec.recordId) || !_cbId(rec.labelId) || !Array.isArray(rec.readerResults) || rec.readerResults.length !== 2) return false;
  const [a, b] = rec.readerResults;
  return [a, b].every(x => x && _cbId(x.readerId) && _cbId(x.runId) && x.labelId === rec.labelId && _cbTime(x.recordedAt) &&
    x.ok === true && x.retracted !== true && x.valid !== false && x.predicted !== true &&
    x.physicalIsPredicted !== true && typeof x.payloadDigest === "string" && /^[0-9a-f]{64}$/.test(x.payloadDigest)) &&
    a.readerId !== b.readerId && a.runId !== b.runId && a.payloadDigest === b.payloadDigest;
}

// Wrappers, different versions and separate runs of the same implementation
// cannot supply evidence of a second algorithm. New aliases need review.
const _cbFamilies = new Map([
  ["zxing", ["zxing", "zxing-java", "zxing-cpp", "zxing-wasm", "zxing-cpp-wasm",
    "zxing-cpp-python", "python-zxingcpp", "zxingcpp", "zxing-js"]],
  ["barcodeqa", ["barcodeqa", "bqa-naive", "naive", "bqa-t-distance", "t-distance",
    "bqa-code39-verifier", "bqa-itf14-verifier", "bqa-ean13-verifier",
    "bqa-qr-rs-verifier", "bqa-datamatrix-rs-verifier"]],
  ["zbar", ["zbar", "pyzbar", "zbar-wasm"]],
  ["quirc", ["quirc", "quirc-wasm"]],
  ["libdmtx", ["libdmtx", "pylibdmtx"]],
].flatMap(([family, engines]) => engines.map(engine => [engine, family])));

function _cbReaderPins(registry) {
  const pins = new Map();
  if (!Array.isArray(registry)) return pins;
  for (const pin of registry) {
    if (!_cbId(pin?.readerId)) continue;
    const family = _cbFamilies.get(pin.engine);
    const valid = family && family === pin.family && _cbId(pin.version) &&
      /^\d+(?:\.\d+){0,3}(?:[-+][a-zA-Z0-9.+-]+)?$/.test(pin.version);
    pins.set(pin.readerId, valid && !pins.has(pin.readerId) ? pin : null);
  }
  return pins;
}

function _cbDual(rec, pins, reference, unique) {
  const result = {agreement: false, independent: false, sourceMatch: "unverified", accepted: false};
  if (!unique || !_cbAgreement(rec)) return result;
  const [a,b] = rec.readerResults;
  result.agreement = true;
  if (isSourceReference(reference) && reference.labelId === rec.labelId) {
    result.sourceMatch = a.payloadDigest === reference.payloadDigest &&
      a.symbology === reference.symbology && b.symbology === reference.symbology ? "matched" : "mismatch";
  }
  const matchesPin = r => {
    const pin = pins.get(r.readerId);
    return pin && pin.engine === r.engine && pin.version === r.version;
  };
  result.independent = Boolean(matchesPin(a) && matchesPin(b) &&
    pins.get(a.readerId).family !== pins.get(b.readerId).family);
  result.accepted = result.independent && result.sourceMatch === "matched";
  return result;
}

function _cbStratum(query, matchKeys) {
  if (!query || typeof query !== "object" || Array.isArray(query) || !Array.isArray(matchKeys) ||
      matchKeys.some(k => !_cbMatchKeys.includes(k)) || Object.keys(query).some(k => !matchKeys.includes(k))) throw new Error("INVALID_CALIBRATION_RECORDS");
  return query;
}

// The same row selection is shared by descriptive reliability and conformal calibration.
// Repeated label or run IDs are retained for descriptive counts but prevent an independent-unit interval.
function _cbSelectPairs(records, query, matchKeys) {
  if (!Array.isArray(records)) throw new Error("INVALID_CALIBRATION_RECORDS");
  _cbStratum(query, matchKeys);
  const candidates = [];
  const ids = new Map(), measurements = new Map();
  for (const rec of records) {
    const e = rec?.verifierRecord ?? rec;
    if (_cbId(e?.recordId)) ids.set(e.recordId, (ids.get(e.recordId) ?? 0) + 1);
    if (_cbId(e?.verifierDeviceId) && _cbId(e?.labelId) && _cbTime(e?.recordedAt)) {
      const key = JSON.stringify([e.verifierDeviceId,e.labelId,new Date(e.recordedAt).toISOString()]);
      measurements.set(key,(measurements.get(key) ?? 0)+1);
    }
  }
  let rejectedNonMeasured = 0, rejectedProvenance = 0, excludedStratum = 0, duplicateRecords = 0;
  for (const rec of records) {
    if (!rec || typeof rec !== "object" || Array.isArray(rec)) throw new Error("INVALID_CALIBRATION_RECORDS");
    const evidence = rec.verifierRecord ?? rec;
    const scoped = { ...rec, verifierDeviceId: evidence?.verifierDeviceId };
    if (!_cbMatchQuery(scoped, query, matchKeys)) { excludedStratum++; continue; }
    if (rec.physicalIsPredicted === true || rec.predicted === true || rec.measuredByVerifier === false || rec.isCertification === false || rec.retracted === true || rec.valid === false) { rejectedNonMeasured++; continue; }
    const pred = _cbRequireFiniteNum(rec.predictedGrade, 0, 4, "INVALID_CALIBRATION_RECORDS");
    const phys = _cbRequireFiniteNum(rec.physicalIsoGrade, 0, 4, "INVALID_CALIBRATION_RECORDS");
    const source = rec.measuredByVerifier === true ? _cbPhysical(rec, rec.physicalIsoGrade) : null;
    if (!source || ["recordId", "labelId", "runId", "verifierDeviceId"].some(k => rec[k] != null && rec[k] !== source[k])) { rejectedProvenance++; continue; }
    candidates.push({ rec, pred, phys, source, measurementKey: JSON.stringify([source.verifierDeviceId, source.labelId, source.recordedAt]) });
  }
  // Exclude all colliding identities, rather than letting the first record win.
  const selected = candidates.filter(c => {
    if (ids.get(c.source.recordId) > 1 || measurements.get(c.measurementKey) > 1) { duplicateRecords++; return false; }
    return true;
  });
  const nDistinctRuns = new Set(selected.map(c => c.source.runId)).size;
  const nDistinctLabels = new Set(selected.map(c => c.source.labelId)).size;
  return { selected, rejectedNonMeasured, rejectedProvenance, excludedStratum, duplicateRecords, nDistinctRuns, nDistinctLabels,
    independentUnitsDeclared: nDistinctRuns === selected.length && nDistinctLabels === selected.length,
    evidenceScope: "caller_supplied_provenance_not_device_authenticated" };
}

function _cbSelectionInfo(selection) {
  const { selected, ...info } = selection;
  return info;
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
  matchKeys = _cbMatchKeys,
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

  const selection = _cbSelectPairs(pairedRecords, stratumQuery, matchKeys);
  const evidence = _cbSelectionInfo(selection);
  const validMatched = selection.selected.map(({ pred, phys }) => ({ pred, phys, err: pred - phys, absErr: Math.abs(pred - phys) }));

  const n = validMatched.length;
  if (n < minSamples || !selection.independentUnitsDeclared) {
    return {
      algorithm: "stratified-predictor-reliability",
      stratum: { ...stratumQuery },
      nMatched: n,
      minSamples,
      ...evidence,
      verdict: "unmeasured",
      informationValue: "none",
      mae: null,
      rmse: null,
      optimismBias: null,
      agreementRate: null,
      agreementTolerance,
      isIsoGrade: false,
      isCertification: false,
      means: "Insufficient unique, provenance-bearing paired physical-verifier records or repeated labels/runs in this stratum; reliability not established.",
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
    ...evidence,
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
  readerRegistry = [], sourceReference = null,
} = {}) {
  if (!Array.isArray(evidenceRecords)) throw new Error("INVALID_EVIDENCE_RECORDS");
  if (claimedStatus != null && !Object.hasOwn(_cbClaimMinRank, claimedStatus)) {
    throw new Error("INVALID_EVIDENCE_RECORDS");
  }

  const measuredRecords = [];
  const predictedRecords = [];
  const otherRecords = [];
  const countsByBasis = Object.fromEntries(VERIFICATION_BASIS_LADDER.map((b) => [b, 0]));
  let strongestBasis = "unverified";
  let strongestRank = 0;
  let rejectedProvenance = 0;
  const evidenceIds = new Map(), physicalIds = new Map();
  const pins = _cbReaderPins(readerRegistry), readerChecks = [], runCounts = new Map();
  const runKey = r => JSON.stringify([r?.readerId, r?.runId]);
  const physicalKey = r => _cbId(r?.verifierDeviceId) && _cbId(r?.labelId) && _cbTime(r?.recordedAt) ? JSON.stringify([r.verifierDeviceId,r.labelId,new Date(r.recordedAt).toISOString()]) : null;
  for (const r of evidenceRecords) {
    if (Array.isArray(r?.readerResults)) for (const item of r.readerResults) {
      const key = runKey(item);
      runCounts.set(key, (runCounts.get(key) ?? 0) + 1);
    }
    if (_cbId(r?.recordId)) evidenceIds.set(r.recordId, (evidenceIds.get(r.recordId) ?? 0) + 1);
    const key=physicalKey(r); if (key !== null) physicalIds.set(key,(physicalIds.get(key) ?? 0)+1);
  }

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
      rec.isCertification !== false && _cbPhysical(rec, rec.overallGrade) && evidenceIds.get(rec.recordId) === 1 && physicalIds.get(physicalKey(rec)) === 1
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
    } else if (rec.basis === "dual_independent_reader" || rec.type === "dual_reader") {
      const unique = evidenceIds.get(rec.recordId) === 1 && Array.isArray(rec.readerResults) &&
        rec.readerResults.every(r => runCounts.get(runKey(r)) === 1);
      const check = _cbDual(rec, pins, sourceReference, unique);
      readerChecks.push({index:i, ...check});
      if (check.accepted) {
        basis = "dual_independent_reader";
        measuredRecords.push(rec);
      } else {
        rejectedProvenance++;
        otherRecords.push(rec);
      }
    } else if (
      rec.basis === "embedded_wasm_decode" ||
      rec.type === "wasm_decode" ||
      rec.type === "offline_decode"
    ) {
      basis = "embedded_wasm_decode";
      otherRecords.push(rec);
    } else {
      if (["calibrated_iso_verifier", "dual_independent_reader"].includes(rec.basis) || ["iso_verifier", "dual_reader"].includes(rec.type)) rejectedProvenance++;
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
  const weakBasisPromotion = claimedStatus === "dual_verified"
    ? !countsByBasis.dual_independent_reader : claimedRank != null && claimedRank > strongestRank;

  return {
    algorithm: "verification-evidence-basis-ladder",
    ladder: VERIFICATION_BASIS_LADDER,
    strongestBasis,
    strongestRank,
    claimedStatus,
    weakBasisPromotion,
    readerChecks,
    countsByBasis,
    measuredCount: measuredRecords.length,
    predictedCount: predictedRecords.length,
    otherCount: otherRecords.length,
    rejectedProvenance,
    evidenceScope: "caller_supplied_provenance_not_device_authenticated",
    hasPhysicalIsoVerifier: countsByBasis.calibrated_iso_verifier > 0,
    isIsoGrade: false,
    isCertification: false,
    means: weakBasisPromotion && claimedStatus === "dual_verified"
      ? "No pair of independently registered reader families matched the separate source reference."
      : weakBasisPromotion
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
  assumeWithinRunExchangeability = false,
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

  if (!Number.isSafeInteger(minPerSide) || minPerSide < 1 || !Number.isSafeInteger(minDistinctRuns) || minDistinctRuns < 2 ||
      !Number.isSafeInteger(seed) || typeof assumeWithinRunExchangeability !== "boolean") throw new Error("INVALID_COOCCURRENCE_EVENTS");
  const outcome = (ev) => {
    if (typeof failurePredicate === "function") {
      const result = failurePredicate(ev);
      return typeof result === "boolean" ? result : null;
    }
    const explicit = ev.outcome === "PASS" ? false : ev.outcome === "FAIL" ? true : null;
    if (ev.outcome != null && explicit === null) return null;
    if (typeof ev.failed === "boolean" && explicit !== null && ev.failed !== explicit) return null;
    return explicit ?? (typeof ev.failed === "boolean" ? ev.failed : null);
  };
  const N = events.length;
  const runsTarget = new Set(), runsRest = new Set(), blocks = new Map();
  let nWith = 0, nWithout = 0, nBoth = 0, nOnlyWith = 0, nFailTotal = 0, nFailWith = 0, nFailOnlyWith = 0;
  let targetN = 0, targetFails = 0, restN = 0, unknownTarget = 0, unknownRest = 0, unknownMembership = 0, missingRunIds = 0, missingEventIds = 0, duplicateEventIds = 0;
  const eventIds = new Set(), factorKeys = [...new Set([...Object.keys(withCondition), ...Object.keys(withoutCondition ?? {})])];
  for (const ev of events) {
    if (!ev || typeof ev !== "object" || Array.isArray(ev)) throw new Error("INVALID_COOCCURRENCE_EVENTS");
    if (factorKeys.some(k => !Object.hasOwn(ev,k) || ev[k] == null)) { unknownMembership++; continue; }
    const a = _cbMatchFactor(ev, withCondition);
    const b = Boolean(withoutCondition && _cbMatchFactor(ev, withoutCondition));
    const target = a && !b;
    const f = outcome(ev);
    if (f === null) { if (target) unknownTarget++; else unknownRest++; continue; }
    if (target) { targetN++; if (f) targetFails++; } else restN++;
    if (a) { nWith++; if (b) nBoth++; else { nOnlyWith++; if (f) nFailOnlyWith++; } if (f) nFailWith++; }
    if (b) nWithout++;
    if (f) nFailTotal++;
    // A lot or shift ID is not silently substituted for the independent run ID.
    if (!_cbId(ev.eventId)) missingEventIds++;
    else if (eventIds.has(ev.eventId)) duplicateEventIds++;
    else eventIds.add(ev.eventId);
    if (!_cbId(ev.runId)) { missingRunIds++; continue; }
    if (target) runsTarget.add(ev.runId); else runsRest.add(ev.runId);
    let block = blocks.get(ev.runId);
    if (!block) { block = { target: [], rest: [] }; blocks.set(ev.runId, block); }
    (target ? block.target : block.rest).push(f ? 1 : 0);
  }
  const measuredN = targetN + restN;
  const restFails = nFailTotal - targetFails;
  const matchedBlocks = [...blocks.values()].filter(b => b.target.length && b.rest.length);
  const unmatchedRuns = blocks.size - matchedBlocks.length;
  const completeDesign = missingRunIds === 0 && missingEventIds === 0 && duplicateEventIds === 0 && unmatchedRuns === 0 && matchedBlocks.length >= minDistinctRuns;
  const sideReadiness = (count, runsSet) => {
    if (!count) return "absent";
    if (count < minPerSide || runsSet.size < minDistinctRuns || !completeDesign) return "no_claim";
    return count >= minPerSide * 2 ? "testable" : "weak";
  };
  const withReadiness = sideReadiness(targetN, runsTarget), restReadiness = sideReadiness(restN, runsRest);
  const order = { absent: 0, no_claim: 1, weak: 2, testable: 3 };
  const pairReadiness = order[withReadiness] <= order[restReadiness] ? withReadiness : restReadiness;
  const quotable = completeDesign && assumeWithinRunExchangeability && (pairReadiness === "testable" || pairReadiness === "weak");
  const observedFailRate = targetN ? targetFails / targetN : null;
  const restFailRate = restN ? restFails / restN : null;
  // Block-specific null expectation; never mix differently composed runs into a global null.
  const expectedFails = completeDesign ? matchedBlocks.reduce((sum, b) => sum + b.target.length * (b.target.reduce((x,y)=>x+y,0) + b.rest.reduce((x,y)=>x+y,0)) / (b.target.length+b.rest.length), 0) : null;
  const enrichmentRatio = expectedFails > 1e-9 ? targetFails / expectedFails : null;
  let permNullMeanFails = null, permPValue = null;
  if (quotable) {
    const rng = _cbPrng(seed ^ (measuredN * 2654435761));
    const perms = matchedBlocks.map(b => ({ targetSize: b.target.length, values: [...b.target, ...b.rest] }));
    let nullSum = 0, geCount = 0;
    for (let p=0;p<permutations;p++) {
      let pf=0;
      for (const { targetSize, values } of perms) {
        for (let i=values.length-1;i>0;i--) { const j=Math.floor(rng()*(i+1)); [values[i],values[j]]=[values[j],values[i]]; }
        for (let i=0;i<targetSize;i++) pf+=values[i];
      }
      nullSum+=pf; if(pf>=targetFails) geCount++;
    }
    permNullMeanFails=nullSum/permutations; permPValue=(geCount+1)/(permutations+1);
  }
  const significant = quotable && permPValue <= alpha && targetFails > permNullMeanFails;

  return {
    algorithm: "contrast-cooccurrence-permutation-null",
    universeCount: N,
    measuredCount: measuredN,
    unknownCount: unknownTarget + unknownRest + unknownMembership,
    unknownTarget, unknownRest, unknownMembership,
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
      targetFailureRate: observedFailRate == null ? null : Number(observedFailRate.toFixed(6)),
      restFailureRate: restFailRate == null ? null : Number(restFailRate.toFixed(6)),
    },
    enrichment: {
      expectedFails: expectedFails == null ? null : Number(expectedFails.toFixed(4)),
      observedOverExpected: quotable && enrichmentRatio != null ? Number(enrichmentRatio.toFixed(4)) : null,
      quotable,
    },
    readiness: {
      withSide: withReadiness,
      contrastSide: restReadiness,
      pair: pairReadiness,
      claimAllowed: quotable,
      missingRunIds, missingEventIds, duplicateEventIds, unmatchedRuns, matchedRuns: matchedBlocks.length,
      reason: !completeDesign ? "INCOMPLETE_RUN_DESIGN" : !assumeWithinRunExchangeability ? "EXCHANGEABILITY_NOT_DECLARED" : !quotable ? "INSUFFICIENT_MEASURED_OUTCOMES" : null,
    },
    permutationNull: {
      seed,
      permutations,
      method: "within_run_block_permutation",
      assumptionDeclared: assumeWithinRunExchangeability,
      nullMeanFails: permNullMeanFails == null ? null : Number(permNullMeanFails.toFixed(4)),
      pValue: permPValue == null ? null : Number(permPValue.toFixed(6)),
      alpha,
      significant,
    },
    causalClaim: false,
    isIsoGrade: false,
    isCertification: false,
    means: "Measured PASS/FAIL only; unknown outcomes excluded. Blocked permutation requires declared within-run exchangeability, not independently proven. Conditional diagnostic, never proof of causality.",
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
  stratum = {},
  matchKeys = _cbMatchKeys,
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

  const selection = _cbSelectPairs(calibrationPairs, stratum, matchKeys);
  const evidence = _cbSelectionInfo(selection);
  for (const { rec, pred: p, phys: y } of selection.selected) {
    const w = rec.weight != null ? _cbRequireFiniteNum(rec.weight, 1e-12, 1e12, "INVALID_CALIBRATION_RECORDS") : 1.0;
    if (w !== 1.0) anyWeighted = true;
    const me = rec.measurementError != null ? _cbRequireFiniteNum(rec.measurementError, 0, 4, "INVALID_CALIBRATION_RECORDS") : 0;
    if (me > 0) anyMeasErr = true;
    // Measurement-error inflated nonconformity score (arXiv:2412.10544)
    const residual = Math.abs(y - p) + me;
    scored.push({ score: residual, weight: w });
  }

  const n = scored.length;
  if (n < minCalibrationSamples || !selection.independentUnitsDeclared) {
    return {
      algorithm: anyWeighted ? "weighted-conformal-grade-interval" : "split-conformal-grade-interval",
      estimable: false,
      reason: n < minCalibrationSamples ? "INSUFFICIENT_CALIBRATION_SAMPLES" : "REPEATED_OBSERVATION_UNIT",
      stratum: { ...stratum },
      ...evidence,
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
    stratum: { ...stratum },
    ...evidence,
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
    means: "Conformal interval under exchangeability (or valid covariate-shift weights) and independent calibration units; those assumptions and physical provenance are not authenticated here. Software prediction, not ISO/IEC 15426 certification.",
  };
}
