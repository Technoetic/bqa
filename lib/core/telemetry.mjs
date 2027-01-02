/**
 * Atomic Idempotent MES Scan Store, 8-Layer Failure Telemetry, 8-KPI Calculator,
 * Exact Clopper–Pearson One-Sided 95% LCL Binomial Solver, and ISO Verifier Grade Logger.
 */

import { detectPeriodicDipBls, detectPeriodic1Norm } from "./periodic-bls.mjs";

export const FAILURE_LAYERS = Object.freeze([
  "OPTICAL_NO_READ",
  "HID_FOCUS_LOST",
  "HID_KOREAN_IME",
  "FRAMING_TRUNCATED",
  "GS1_PARSE_ERROR",
  "MULTI_BARCODE_COLLISION",
  "API_COMMIT_FAIL",
  "DUPLICATE_SCAN",
]);

function scanError(code, status = 400) {
  return Object.assign(new Error(code), { status });
}

function isScanId(x) {
  return typeof x === "string" && x.length <= 256 && x.trim().length > 0;
}
function isGeneration(x) {
  return Number.isSafeInteger(x) && x >= 1;
}
function isPayloadHex(x) {
  return typeof x === "string" && x.length > 0 && x.length <= 32768 && x.length % 2 === 0 && /^[0-9a-f]+$/i.test(x);
}
function scanOperationKey(req) {
  const { operationId, labelId, operationType, operationGeneration, labelGeneration } = req;
  if (![operationId, labelId, operationType].every(isScanId) ||
      ![operationGeneration, labelGeneration].every(isGeneration)) throw scanError("INVALID_SCAN_IDENTITY");
  return JSON.stringify([operationId, labelId, operationType, operationGeneration]);
}

/**
 * One first physical attempt per business operation. Retries can still commit
 * but cannot turn a previous failure into a first-pass success. The local
 * in-memory receipt is deliberately separate from a verified host MES result.
 */
export function recordScanAttempt(store, telemetry, req) {
  const key = scanOperationKey(req);
  const outcome = req.outcome ?? "PASS";
  const noRead = outcome === "NO_READ";
  if (!["NO_READ", "MISREAD", "PASS"].includes(outcome) ||
      (req.triggerId !== undefined && !isScanId(req.triggerId)) ||
      (req.symbology != null && !isScanId(req.symbology)) ||
      (req.latencyMs != null && (!Number.isFinite(req.latencyMs) || req.latencyMs < 0)) ||
      (req.e2eCommitted != null && typeof req.e2eCommitted !== "boolean") ||
      (req.rescanNeeded != null && typeof req.rescanNeeded !== "boolean") ||
      (noRead ? req.rawPayloadHex != null : !isPayloadHex(req.rawPayloadHex))) {
    throw scanError("INVALID_SCAN_EVENT");
  }
  const label = store.labels.get(req.labelId);
  if (!label?.active || label.reissueGeneration !== req.labelGeneration) {
    throw scanError("LABEL_MISMATCH_OR_VOID", 409);
  }
  const raw = req.rawPayloadHex?.toLowerCase() ?? null;
  const wrongFormat = label.symbology != null && req.symbology != null && label.symbology !== req.symbology;
  const mismatch = outcome === "MISREAD" || label.payloadHex !== raw || wrongFormat;
  // A missing format is a lack of evidence. Keep it in the denominator
  // without claiming that the scanner decoded a different value.
  const recorded = noRead ? "NO_READ" : mismatch ? "MISREAD" :
    label.requireSymbology && !req.symbology ? "UNVERIFIED" : "PASS";
  // Older clients send no triggerId. Collapse identical outcomes conservatively;
  // only an explicit scanner trigger can disambiguate repeated identical misses.
  const id = req.triggerId == null ? "legacy:" + recorded : "trigger:" + req.triggerId;
  const attemptId = JSON.stringify([key, id]);
  const prior = store.scanReceipts.get(attemptId);
  if (prior) {
    if (prior.recorded !== recorded || prior.raw !== raw || prior.generation !== req.labelGeneration)
      throw scanError("TRIGGER_RESULT_CONFLICT", 409);
    telemetry.recordLayerEvent("DUPLICATE_SCAN");
    return { ...prior.response, firstAttempt: false, duplicate: true };
  }
  if (store.scanReceipts.size >= store.maxAttempts) throw scanError("STORE_ATTEMPT_CAPACITY_EXCEEDED", 409);
  const firstAttempt = !store.startedOperations.has(key);
  const commit = recorded === "PASS" ? store.registerScan({ ...req, rawPayloadHex: raw }) : null;
  const response = {
    ok: recorded === "PASS" || noRead, ...commit, recorded, firstAttempt,
    duplicate: Boolean(commit?.duplicate),
    ...(recorded === "MISREAD" ? {error: "PAYLOAD_MISREAD"} : {}),
    ...(recorded === "UNVERIFIED" ? {error: "SCAN_SYMBOLOGY_REQUIRED"} : {}),
  };
  store.scanReceipts.set(attemptId, {raw, recorded, generation: req.labelGeneration, response});
  if (firstAttempt) {
    store.startedOperations.add(key);
    telemetry.recordFirstAttempt({
      outcome: recorded, e2eCommitted: recorded === "PASS" && req.e2eCommitted === true,
      latencyMs: req.latencyMs ?? null, rescanNeeded: recorded !== "PASS" || Boolean(req.rescanNeeded),
      failureLayer: noRead ? req.failureLayer ?? "OPTICAL_NO_READ" : null, stratumKey: req.stratumKey,
    });
  } else {
    telemetry.totalRetries++;
  }
  return { ...response };
}

/**
 * Atomic idempotent scan registration store enforcing 4-tuple uniqueness:
 * (operationId, labelId, operationType, operationGeneration)
 * plus active-label / payload-hex / reissue-generation verification.
 */
export class IdempotentScanStore {
  constructor({ maxLabels = 50000, maxCommits = 100000, maxAttempts = 200000, maxVerifyRecords = 50000 } = {}) {
    this.labels = new Map();
    this.commits = new Map();
    this.maxAttempts = maxAttempts;
    this.scanReceipts = new Map();
    this.startedOperations = new Set();
    this.verifyRecords = [];
    this.seq = 0;
    this.maxLabels = maxLabels;
    this.maxCommits = maxCommits;
    this.maxVerifyRecords = maxVerifyRecords;
  }

  addLabel(label) {
    const generation = label?.reissueGeneration ?? 1;
    if (!isScanId(label?.labelId) || !isPayloadHex(label.payloadHex) || !isGeneration(generation) ||
        (label.requireSymbology != null && typeof label.requireSymbology !== "boolean") ||
        (label.requireSymbology && !isScanId(label.symbology)))
      throw scanError("INVALID_LABEL_RECORD");
    const previous = this.labels.get(label.labelId);
    if (previous && generation <= previous.reissueGeneration) {
      if (previous.active && generation === previous.reissueGeneration &&
          previous.payloadHex === label.payloadHex.toLowerCase() && previous.sha256 === label.sha256 &&
          previous.symbology === label.symbology && previous.code39Mod43 === label.code39Mod43 &&
          Boolean(previous.requireSymbology) === Boolean(label.requireSymbology)) return;
      throw scanError("LABEL_GENERATION_CONFLICT", 409);
    }
    if (!this.labels.has(label.labelId) && this.labels.size >= this.maxLabels) {
      throw new Error("STORE_LABEL_CAPACITY_EXCEEDED");
    }
    this.labels.set(label.labelId, {
      active: true,
      ...label,
      payloadHex: label.payloadHex.toLowerCase(),
      reissueGeneration: generation,
    });
  }

  voidLabel(labelId, reason = "REISSUED") {
    const lbl = this.labels.get(labelId);
    if (!lbl) throw new Error("LABEL_NOT_FOUND");
    lbl.active = false;
    lbl.voidReason = reason;
    lbl.voidedAt = new Date().toISOString();
  }

  registerScan(req) {
    const key = scanOperationKey(req);
    const label = this.labels.get(req.labelId);
    if (
      !label ||
      !label.active ||
      !isPayloadHex(req.rawPayloadHex) || label.payloadHex !== req.rawPayloadHex.toLowerCase() ||
      (req.outcome != null && req.outcome !== "PASS") ||
      (label.requireSymbology && !req.symbology) ||
      (label.symbology != null && req.symbology != null && label.symbology !== req.symbology) ||
      label.reissueGeneration !== req.labelGeneration
    ) {
      throw new Error("LABEL_MISMATCH_OR_VOID");
    }
    const previous = this.commits.get(key);
    if (previous) {
      if (previous.req.labelGeneration !== req.labelGeneration) throw scanError("OPERATION_GENERATION_CONFLICT", 409);
      return { committedId: previous.id, duplicate: true, idempotencyKey: key };
    }
    if (this.commits.size >= this.maxCommits) {
      throw scanError("STORE_COMMIT_CAPACITY_EXCEEDED", 409);
    }
    const id = ++this.seq;
    this.commits.set(key, { id, req: { labelGeneration: req.labelGeneration }, committedAt: new Date().toISOString() });
    return { committedId: id, duplicate: false, idempotencyKey: key };
  }

  recordVerifierResult(record) {
    const validated = validateIsoVerifierRecord(record);
    if (!isScanId(record.labelId)) throw new Error("VERIFIER_LABEL_ID_REQUIRED");
    if (this.verifyRecords.length >= this.maxVerifyRecords) {
      this.verifyRecords.shift();
    }
    this.verifyRecords.push(validated);
    return validated;
  }
}

/**
 * Opt-in strict verifier parameter schema (v0.3.0).
 * BQA never computes ISO grades here; it only validates the shape and
 * consistency of parameters supplied by an external calibrated verifier.
 * Fields that are absent stay absent (unknown is never invented).
 */
export const VERIFIER_PARAMETER_SCHEMAS = Object.freeze({
  "ISO/IEC 15415:2024": Object.freeze({
    printGrowth: { kind: "number", min: -1, max: 1 },
    modulationReflectanceMargin: { kind: "number", min: 0, max: 100 },
    threshold: { kind: "number", min: 0, max: 100 },
    reflectance: { kind: "number", min: 0, max: 100 },
    symbolContrast: { kind: "number", min: 0, max: 100 },
  }),
  "ISO/IEC 15416:2025": Object.freeze({
    threshold: { kind: "number", min: 0, max: 100 },
    reflectance: { kind: "number", min: 0, max: 100 },
    symbolContrast: { kind: "number", min: 0, max: 100 },
    printGrowth: { kind: "number", min: -1, max: 1 },
    modulationReflectanceMargin: { kind: "number", min: 0, max: 100 },
  }),
  "ISO/IEC 29158:2025": Object.freeze({
    wavelengthNm: { kind: "number", positive: true },
    lightingAngle: { kind: "enum", values: [90, 45] },
    apertureMil: { kind: "number", positive: true },
    cellShapeVariance: { kind: "number", min: 0 },
    reflectanceHistogram: { kind: "histogramSummary" },
    dotConnectionUsed: { kind: "boolean" },
    linkedCode: { kind: "string", optional: true },
  }),
});

const HISTOGRAM_SUMMARY_KEYS = new Set(["bins", "min", "max", "mean"]);

/**
 * Validates ISO verifier parameters (opt-in strict schema).
 * Returns { ok, strict, standard, errors, warnings } without throwing for
 * schema violations; validateIsoVerifierRecord({ strict }) turns errors into
 * a rejection for new records.
 */
export function validateVerifierParameters(record, { strict = false } = {}) {
  const errors = [];
  const warnings = [];
  if (!record || typeof record !== "object") {
    return { ok: false, strict, standard: null, errors: [{ code: "INVALID_VERIFIER_RECORD", field: null, detail: "record must be an object" }], warnings };
  }
  const standard = record.standard;
  const schema = Object.hasOwn(VERIFIER_PARAMETER_SCHEMAS, standard) ? VERIFIER_PARAMETER_SCHEMAS[standard] : null;
  if (!schema) {
    return { ok: false, strict, standard: standard ?? null, errors: [{ code: "UNSUPPORTED_ISO_STANDARD", field: "standard", detail: String(standard) }], warnings };
  }
  const params = record.parameters && typeof record.parameters === "object" ? record.parameters : {};
  for (const [key, rule] of Object.entries(schema)) {
    let value = Object.hasOwn(params, key) ? params[key] : undefined;
    if (value === undefined && (key === "wavelengthNm" || key === "lightingAngle" || key === "apertureMil")) {
      value = record[key];
    }
    if (value === undefined || value === null) continue;
    if (rule.kind === "number") {
      if (typeof value !== "number" || !Number.isFinite(value)) {
        errors.push({ code: "VERIFIER_PARAMETER_TYPE_ERROR", field: key, detail: `${key} must be a finite number` });
      } else if (rule.positive && !(value > 0)) {
        errors.push({ code: "VERIFIER_PARAMETER_RANGE_ERROR", field: key, detail: `${key} must be > 0` });
      } else if ((rule.min != null && value < rule.min) || (rule.max != null && value > rule.max)) {
        errors.push({ code: "VERIFIER_PARAMETER_RANGE_ERROR", field: key, detail: `${key}=${value} outside [${rule.min}, ${rule.max}]` });
      }
    } else if (rule.kind === "enum") {
      if (!rule.values.includes(value)) {
        errors.push({ code: "VERIFIER_PARAMETER_ENUM_ERROR", field: key, detail: `${key}=${JSON.stringify(value)} not in ${rule.values.join("/")}` });
      }
    } else if (rule.kind === "boolean") {
      if (typeof value !== "boolean") {
        errors.push({ code: "VERIFIER_PARAMETER_TYPE_ERROR", field: key, detail: `${key} must be boolean` });
      }
    } else if (rule.kind === "string") {
      if (typeof value !== "string" || value.length === 0 || value.length > 256) {
        errors.push({ code: "VERIFIER_PARAMETER_TYPE_ERROR", field: key, detail: `${key} must be a non-empty string (<=256)` });
      }
    } else if (rule.kind === "histogramSummary") {
      if (Array.isArray(value) || typeof value !== "object") {
        errors.push({ code: "RAW_IMAGE_DATA_FORBIDDEN", field: key, detail: "reflectanceHistogram must be a summary object, not raw data" });
      } else {
        const keys = Object.keys(value);
        const badKeys = keys.filter((k) => !HISTOGRAM_SUMMARY_KEYS.has(k));
        if (badKeys.length || keys.length === 0) {
          errors.push({ code: "RAW_IMAGE_DATA_FORBIDDEN", field: key, detail: `reflectanceHistogram allows only bins/min/max/mean (found: ${keys.join(",") || "none"})` });
        } else {
          const { bins, min, max, mean } = value;
          const okBins = Number.isInteger(bins) && bins > 0 && bins <= 65536;
          const okNums = [min, max, mean].every((v) => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 255);
          if (!okBins || !okNums || min > max || mean < min || mean > max) {
            errors.push({ code: "VERIFIER_PARAMETER_RANGE_ERROR", field: key, detail: "reflectanceHistogram summary values are inconsistent" });
          }
        }
      }
    }
  }
  for (const key of Object.keys(params)) {
    if (!Object.hasOwn(schema, key)) warnings.push(`UNKNOWN_PARAMETER_KEY:${key}`);
  }
  return { ok: errors.length === 0, strict: Boolean(strict), standard, errors, warnings };
}

/**
 * Validates and normalizes physical ISO/IEC 15416:2025 / 15415:2024 / 29158:2025 verifier results.
 * Strictly rejects synthetic software decoding or predicted artwork grades claiming to be an ISO certification grade.
 */
export function validateIsoVerifierRecord(rec, { strict = false } = {}) {
  if (!rec || typeof rec !== "object") throw new Error("INVALID_VERIFIER_RECORD");
  if (rec.predicted === true || rec.isCertification === false || rec.grade?.predicted === true) {
    throw new Error("PREDICTED_GRADE_CANNOT_BE_VERIFIER_RECORD");
  }
  if (rec.isSyntheticDecode === true || /^synthetic(?:$|[-_\s])/i.test(String(rec.verifierModel).trim())) {
    throw new Error("SYNTHETIC_DECODE_CANNOT_CLAIM_ISO_GRADE");
  }
  if (!isScanId(rec.verifierModel)) throw new Error("VERIFIER_MODEL_REQUIRED");
  if (rec.isSyntheticDecode != null && typeof rec.isSyntheticDecode !== "boolean") throw new Error("INVALID_VERIFIER_RECORD");
  for (const option of [rec.wavelengthNm,rec.apertureMil]) {
    if (option!=null && (!Number.isFinite(option) || option<=0)) throw new Error("INVALID_VERIFIER_GEOMETRY");
  }
  const recordedAt = rec.recordedAt ?? new Date().toISOString();
  if (typeof recordedAt!=="string" || !Number.isFinite(Date.parse(recordedAt))) throw new Error("INVALID_RECORDED_AT");
  if (rec.calibrationValidUntil!=null) {
    const until=rec.calibrationValidUntil;
    if (typeof until !== "string" || !Number.isFinite(Date.parse(until))) throw new Error("INVALID_CALIBRATION");
    const expires = /^\d{4}-\d{2}-\d{2}$/.test(until) ? Date.parse(until+"T23:59:59.999Z") : Date.parse(until);
    if (expires < Date.parse(recordedAt)) throw new Error("VERIFIER_CALIBRATION_EXPIRED");
  }
  const allowedStandards = new Set(["ISO/IEC 15416:2025", "ISO/IEC 15415:2024", "ISO/IEC 29158:2025"]);
  if (!allowedStandards.has(rec.standard)) {
    throw new Error(`UNSUPPORTED_ISO_STANDARD:${rec.standard}`);
  }
  if (typeof rec.overallGrade !== "number" || !Number.isFinite(rec.overallGrade) || rec.overallGrade < 0 || rec.overallGrade > 4.0) {
    throw new Error("INVALID_ISO_CONTINUOUS_GRADE");
  }
  // ISO/IEC 29158:2025 mandates Always Round Down to 0.1
  const normalizedGrade = rec.standard === "ISO/IEC 29158:2025"
    ? Math.floor(rec.overallGrade * 10 + 1e-9) / 10
    : Math.round(rec.overallGrade * 10) / 10;

  const letter = normalizedGrade >= 3.5 ? "A" : (normalizedGrade >= 2.5 ? "B" : (normalizedGrade >= 1.5 ? "C" : (normalizedGrade >= 0.5 ? "D" : "F")));

  // Optional composite linkage metadata. A linkage flag with no linked code is
  // reported as a warning; records without composite metadata are unchanged.
  let composite = null;
  const warnings = [];
  if (rec.composite != null) {
    const c = rec.composite;
    if (typeof c !== "object" || Array.isArray(c) ||
        typeof c.linkageFlag !== "boolean" || typeof c.linkedCodePresent !== "boolean") {
      throw new Error("INVALID_COMPOSITE_METADATA");
    }
    composite = { linkageFlag: c.linkageFlag, linkedCodePresent: c.linkedCodePresent };
    if (c.linkageFlag && !c.linkedCodePresent) {
      warnings.push("COMPOSITE_LINKAGE_WITHOUT_LINKED_CODE");
    }
  }
  let parameterValidation = null;
  if (strict) {
    parameterValidation = validateVerifierParameters(rec, { strict: true });
    if (!parameterValidation.ok) {
      const first = parameterValidation.errors[0];
      throw new Error(`VERIFIER_PARAMETER_SCHEMA_ERROR:${first.code}${first.field ? ":" + first.field : ""}`);
    }
    warnings.push(...parameterValidation.warnings);
  }
  const out = {
    labelId: String(rec.labelId ?? ""),
    standard: rec.standard,
    verifierModel: rec.verifierModel.trim(),
    calibrationValidUntil: rec.calibrationValidUntil ?? null,
    apertureMil: rec.apertureMil ?? null,
    wavelengthNm: rec.wavelengthNm ?? null,
    lightingAngle: rec.lightingAngle ?? null,
    overallGrade: Number(normalizedGrade.toFixed(1)),
    letterGrade: letter,
    parameters: rec.parameters ?? {},
    recordedAt,
    warnings,
  };
  if (composite) out.composite = composite;
  if (strict && parameterValidation) out.strictParameterSchema = parameterValidation.standard;
  return out;
}

// --- Exact Clopper–Pearson One-Sided Binomial LCL Solver ---

function logFactorial(n) {
  // Sum small arguments directly and use a Stirling series for the rest.
  if (n <= 1) return 0;
  if (n <= 2000) {
    let s = 0;
    for (let i = 2; i <= n; i++) s += Math.log(i);
    return s;
  }
  return n * Math.log(n) - n + 0.5 * Math.log(2 * Math.PI * n) + 1 / (12 * n) - 1 / (360 * n * n * n);
}

function requireAlpha(alpha) {
  if (!Number.isFinite(alpha) || alpha <= 0 || alpha >= 1) throw new Error("INVALID_ALPHA");
}

// P(failures <= c). Start at the boundary nearest the mode and sum the
// shorter probability tail with adjacent-term ratios. This avoids repeated
// log-factorials and underflow from starting at zero on large field trials.
export function binomialFailureCdf(n, c, pSuccess) {
  if (!Number.isSafeInteger(n) || n < 0 || !Number.isSafeInteger(c) ||
      !Number.isFinite(pSuccess) || pSuccess < 0 || pSuccess > 1) throw new Error("INVALID_BINOMIAL_INPUT");
  if (c < 0) return 0;
  if (c >= n || pSuccess === 1) return 1;
  if (pSuccess === 0) return 0;
  if (c === 0) return Math.pow(pSuccess,n);
  const q = 1-pSuccess;
  const upper = c >= (n+1)*q;
  let k = upper ? c+1 : c;
  const m = Math.min(k,n-k);
  let logChoices = 0;
  if (m < 64) {
    for (let i=1;i<=m;i++) logChoices+=Math.log((n-i+1)/i);
  } else {
    logChoices=logFactorial(n)-logFactorial(k)-logFactorial(n-k);
  }
  let term = Math.exp(logChoices+k*Math.log1p(-pSuccess)+(n-k)*Math.log(pSuccess));
  let total=term;
  while (upper ? k<n : k>0) {
    term *= upper ? ((n-k)/(k+1))*(q/pSuccess) : (k/(n-k+1))*(pSuccess/q);
    if (term <= Number.EPSILON * total) break;
    total += term;
    k += upper ? 1 : -1;
  }
  return upper ? Math.max(0,1-total) : Math.min(1,total);
}

/**
 * Exact minimum independent first-pass sample size n to prove true success rate >= targetRate
 * at one-sided confidence (1 - alpha) (default 95%, alpha = 0.05) with up to c observed failures.
 * Verified matches:
 *   99.0%: c=0 -> 299, c=1 -> 473, c=2 -> 628
 *   99.9%: c=0 -> 2995, c=1 -> 4742, c=2 -> 6294
 *   99.99%: c=0 -> 29956, c=1 -> 47437, c=2 -> 62956
 *   99.999%: c=0 -> 299572, c=1 -> 474385, c=2 -> 629578
 */
export function clopperPearsonMinSamples(targetRate, maxFailures = 0, alpha = 0.05) {
  requireAlpha(alpha);
  if (!Number.isFinite(targetRate) || !(targetRate > 0 && targetRate < 1)) throw new Error("INVALID_TARGET_RATE");
  if (!Number.isSafeInteger(maxFailures) || maxFailures < 0) throw new Error("INVALID_MAX_FAILURES");
  if (maxFailures === 0) {
    const samples = Math.ceil(Math.log(alpha) / Math.log(targetRate));
    if (!Number.isSafeInteger(samples)) throw new Error("SAMPLE_COUNT_OUT_OF_RANGE");
    return samples;
  }
  let lo = maxFailures + 1;
  let hi = Math.max(lo * 2, Math.ceil((Math.log(alpha) / Math.log(targetRate)) * (maxFailures + 3)));
  if (!Number.isSafeInteger(hi)) throw new Error("SAMPLE_COUNT_OUT_OF_RANGE");
  while (binomialFailureCdf(hi, maxFailures, targetRate) > alpha) {
    hi *= 2;
    if (!Number.isSafeInteger(hi)) throw new Error("SAMPLE_COUNT_OUT_OF_RANGE");
  }
  while (lo < hi) {
    const mid = lo + Math.floor((hi - lo) / 2);
    if (binomialFailureCdf(mid, maxFailures, targetRate) <= alpha) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

/**
 * Computes exact one-sided (1 - alpha) Clopper–Pearson lower confidence bound on true success rate
 * given n independent trials and f observed failures.
 */
export function clopperPearsonLowerBound(trials, failures, alpha = 0.05) {
  requireAlpha(alpha);
  if (!Number.isSafeInteger(trials) || trials < 0) throw new Error("INVALID_TRIALS");
  if (trials === 0 && failures === 0) return 0;
  if (!Number.isInteger(failures) || failures < 0 || failures > trials) throw new Error("INVALID_FAILURES");
  // Always floor lower confidence bounds (never round up a conservative lower bound)
  const floor6 = (v) => Math.floor(v * 1e6 + 1e-12) / 1e6;
  if (failures === 0) return floor6(Math.pow(alpha, 1 / trials));
  if (failures === trials) return 0;
  // binomialFailureCdf(n, f, p) increases monotonically with success probability p:
  // lower bound p satisfies P(X <= failures | n, p) = alpha -> shrink hi when cdf > alpha, raise lo when cdf <= alpha.
  let lo = 0;
  let hi = 1;
  for (let iter = 0; iter < 60; iter++) {
    const mid = (lo + hi) / 2;
    if (binomialFailureCdf(trials, failures, mid) > alpha) hi = mid;
    else lo = mid;
  }
  return floor6((lo + hi) / 2);
}

// --- 8-KPI & Failure-Layer Telemetry Tracker ---

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(2));
}

const FAILURE_LAYER_SET = new Set(FAILURE_LAYERS);

export class BarcodeTelemetryTracker {
  constructor({ maxAttempts = 100000, maxStrata = 10000 } = {}) {
    if (!Number.isSafeInteger(maxAttempts) || maxAttempts < 1 ||
        !Number.isSafeInteger(maxStrata) || maxStrata < 0) throw new Error("INVALID_TELEMETRY_CAPACITY");
    this.maxAttempts = maxAttempts;
    this.maxStrata = maxStrata;
    this.reset();
  }
  reset() {
    this.firstAttempts = [];
    this.totalRetries = 0;
    this.negativeAttempts = [];
    this.layerCounts = Object.create(null);
    for (const k of FAILURE_LAYERS) this.layerCounts[k] = 0;
    this.strata = new Map();
    this.evictedFirstAttempts = 0;
  }

  recordLayerEvent(layer) {
    if (typeof layer !== "string" || !FAILURE_LAYER_SET.has(layer)) return false;
    this.layerCounts[layer] = (this.layerCounts[layer] ?? 0) + 1;
    return true;
  }

  recordFirstAttempt({
    outcome,
    e2eCommitted = false,
    rescanNeeded = outcome !== "PASS",
    latencyMs = null,
    failureLayer = null,
    stratumKey = null,
  }) {
    if (!["PASS", "NO_READ", "MISREAD", "UNVERIFIED"].includes(outcome)) throw new Error(`INVALID_OUTCOME:${outcome}`);
    if (this.firstAttempts.length >= this.maxAttempts) {
      const old = this.firstAttempts.shift();
      this.evictedFirstAttempts++;
      if (old?.stratumKey) {
        const left = this.strata.get(old.stratumKey) - 1;
        if (left) this.strata.set(old.stratumKey,left);
        else this.strata.delete(old.stratumKey);
      }
    }
    const usable = typeof stratumKey === "string" && stratumKey.trim() && stratumKey.length <= 128 &&
      (this.strata.has(stratumKey) || this.strata.size < this.maxStrata);
    const key = usable ? stratumKey : null;
    if (key) this.strata.set(key,(this.strata.get(key) ?? 0)+1);
    this.firstAttempts.push({
      outcome, e2eCommitted: outcome === "PASS" && e2eCommitted === true, stratumKey:key,
      rescanNeeded: Boolean(rescanNeeded), latencyMs:Number.isFinite(latencyMs) && latencyMs >= 0 ? latencyMs : null,
    });
    if (failureLayer) this.recordLayerEvent(failureLayer);
  }

  /** Records a negative-test attempt (wrong label/barcode presented); accepted=true means False Acceptance */
  recordNegativeAttempt({ falseAccepted } = {}) {
    if (this.negativeAttempts.length >= this.maxAttempts) this.negativeAttempts.shift();
    // Keep the legacy numeric KPI's coercion, but never treat an omitted or
    // non-boolean result as a measured negative-control outcome in evidence.
    this.negativeAttempts.push({ falseAccepted: Boolean(falseAccepted), explicitOutcome: typeof falseAccepted === "boolean" });
  }

  computeKpis({ confidenceAlpha = 0.05 } = {}) {
    requireAlpha(confidenceAlpha);
    const groups = new Map();
    for (const attempt of this.firstAttempts) {
      const key = attempt.stratumKey;
      if (!key) continue;
      if (!groups.has(key)) groups.set(key,{stratumKey:key,total:0,pass:0,noRead:0,misread:0,unverified:0,committed:0});
      const row = groups.get(key);
      row.total++;
      if (attempt.outcome === "PASS") row.pass++;
      if (attempt.outcome === "NO_READ") row.noRead++;
      if (attempt.outcome === "MISREAD") row.misread++;
      if (attempt.outcome === "UNVERIFIED") row.unverified++;
      if (attempt.e2eCommitted) row.committed++;
    }
    const n = this.firstAttempts.length;
    const pass = this.firstAttempts.filter((a) => a.outcome === "PASS").length;
    const noRead = this.firstAttempts.filter((a) => a.outcome === "NO_READ").length;
    const misread = this.firstAttempts.filter((a) => a.outcome === "MISREAD").length;
    const rescans = this.firstAttempts.filter((a) => a.rescanNeeded).length;
    const e2eOk = this.firstAttempts.filter((a) => a.e2eCommitted).length;
    const latencies = this.firstAttempts
      .filter((a) => a.outcome !== "NO_READ" && typeof a.latencyMs === "number" && Number.isFinite(a.latencyMs))
      .map((a) => a.latencyMs)
      .sort((a, b) => a - b);

    const negTotal = this.negativeAttempts.length;
    const negAccepted = this.negativeAttempts.filter((a) => a.falseAccepted).length;
    const meanLat = latencies.length ? Number((latencies.reduce((a, b) => a + b, 0) / latencies.length).toFixed(2)) : 0;
    const legacyKpis = {
      fprr: n ? Number((pass / n).toFixed(6)) : 0,
      nrr: n ? Number((noRead / n).toFixed(6)) : 0,
      ser: n ? Number((misread / n).toFixed(6)) : 0,
      far: negTotal ? Number((negAccepted / negTotal).toFixed(6)) : 0,
      rescanRate: n ? Number((rescans / n).toFixed(6)) : 0,
      meanDecodeMs: meanLat,
      p95DecodeMs: percentile(latencies, 95),
      p99DecodeMs: percentile(latencies, 99),
      e2eFirstPassCommitRate: n ? Number((e2eOk / n).toFixed(6)) : 0,
    };
    const explicitNegative = this.negativeAttempts.filter(a => a.explicitOutcome === true);
    const explicitNegativeAccepted = explicitNegative.filter(a => a.falseAccepted).length;
    const scopedKpis = {
      fprr: n ? legacyKpis.fprr : null,
      nrr: n ? legacyKpis.nrr : null,
      ser: n ? legacyKpis.ser : null,
      far: explicitNegative.length ? Number((explicitNegativeAccepted / explicitNegative.length).toFixed(6)) : null,
      rescanRate: n ? legacyKpis.rescanRate : null,
      meanDecodeMs: latencies.length ? legacyKpis.meanDecodeMs : null,
      p95DecodeMs: latencies.length ? legacyKpis.p95DecodeMs : null,
      p99DecodeMs: latencies.length ? legacyKpis.p99DecodeMs : null,
      e2eFirstPassCommitRate: n ? legacyKpis.e2eFirstPassCommitRate : null,
    };
    const latencyEligible = n - noRead;
    const scopedFirstAttempts = Array.from(groups.values()).reduce((sum, row) => sum + row.total, 0);

    return {
      totalFirstTriggers: n,
      unverifiedFirstTriggers: n - pass - noRead - misread,
      totalRetries: this.totalRetries,
      evictedFirstAttempts:this.evictedFirstAttempts,
      strataObserved: this.strata.size,
      strata: Array.from(groups.values(), row => ({...row,
        fprr:Number((row.pass/row.total).toFixed(6)),
        fprrOneSidedLcl95:clopperPearsonLowerBound(row.total,row.total-row.pass),
      })),
      kpis: legacyKpis,
      // The existing numeric fields above and below remain for compatibility.
      // This explicit evidence view distinguishes an observed zero from no
      // measurement and separates retained windows from population inference.
      kpiEvidence: {
        schemaVersion: 1,
        scope: "retained_attempts",
        kpis: scopedKpis,
        denominators: {
          firstAttempts: n,
          scopedFirstAttempts,
          unscopedFirstAttempts: n - scopedFirstAttempts,
          negativeAttempts: negTotal,
          explicitNegativeOutcomes: explicitNegative.length,
          explicitNegativeFalseAccepted: explicitNegativeAccepted,
          unknownNegativeOutcomes: negTotal - explicitNegative.length,
          latencyEligible,
          measuredDecodeLatencies: latencies.length,
          unmeasuredEligibleLatencies: latencyEligible - latencies.length,
        },
        farStatus: !explicitNegative.length ? "unmeasured" : explicitNegative.length === negTotal ? "measured" : "partial",
        latencyStatus: !latencies.length ? "unmeasured" : latencies.length === latencyEligible ? "measured" : "partial",
        confidence: {
          independentVerified: null,
          populationClaimAllowed: false,
          populationFprrOneSidedLcl95: null,
          populationFprrOneSidedLcl: null,
          legacyBounds: "conditional_arithmetic_only",
          reason: "Tracker counts do not establish independent physical labels, lot coverage, or sampling representativeness.",
        },
      },
      fprrOneSidedLcl95: n ? clopperPearsonLowerBound(n,n-pass) : 0,
      ...(confidenceAlpha === 0.05 ? {} : {confidenceAlpha, fprrOneSidedLcl:clopperPearsonLowerBound(n,n-pass,confidenceAlpha)}),
      negativeTestsTotal: negTotal,
      negativeTestsFalseAccepted: negAccepted,
      failureLayers: { ...this.layerCounts },
    };
  }
}

// --- v0.5.0 Opt-in Sequential Statistics, Change-Point & Readiness Contracts ---

const _telLogFactCache = [0, 0];
function _telLogFact(n) {
  while (_telLogFactCache.length <= n) {
    const k = _telLogFactCache.length;
    _telLogFactCache.push(_telLogFactCache[k - 1] + Math.log(k));
  }
  return _telLogFactCache[n];
}

function _telLogGammaInt(n) {
  // Exact for small/medium integers; Stirling series fallback for very large n
  if (n <= 100_000) return _telLogFact(n);
  return n * Math.log(n) - n + 0.5 * Math.log(2 * Math.PI * n) + 1 / (12 * n);
}

/**
 * Beta-Binomial mixture martingale log e-value testing H0: p = p0 against uniform Beta(1,1) mixture.
 * Under H0, E[exp(logE)] = 1 at all stopping times (Ramdas et al., Stat. Sci. 2023).
 */
export function anytimeBetaMartingaleLogE(trials, failures, p0) {
  if (!Number.isSafeInteger(trials) || trials < 0) throw new Error("INVALID_TRIALS");
  if (!Number.isSafeInteger(failures) || failures < 0 || failures > trials) throw new Error("INVALID_FAILURES");
  if (!Number.isFinite(p0) || !(p0 > 0 && p0 < 1)) throw new Error("INVALID_TARGET_RATE");
  if (trials === 0) return 0;
  const s = trials - failures;
  const logNum = _telLogGammaInt(s) + _telLogGammaInt(failures) - _telLogGammaInt(trials + 1);
  const logDen = s * Math.log(p0) + failures * Math.log(1 - p0);
  return logNum - logDen;
}

/**
 * Anytime-Valid (1 - alpha) lower confidence sequence for Bernoulli success rate (SAVi).
 * Remains valid under continuous monitoring / arbitrary stopping rules (unlike fixed-n Clopper-Pearson).
 * Strictly conservative: always <= clopperPearsonLowerBound(trials, failures, alpha).
 */
export function anytimeValidLowerBound(trials, failures, alpha = 0.05) {
  requireAlpha(alpha);
  if (!Number.isSafeInteger(trials) || trials < 0) throw new Error("INVALID_TRIALS");
  if (trials === 0 && failures === 0) return 0;
  if (!Number.isSafeInteger(failures) || failures < 0 || failures > trials) throw new Error("INVALID_FAILURES");
  if (failures === trials) return 0;
  const floor6 = (v) => Math.floor(v * 1e6 + 1e-12) / 1e6;
  const logThresh = Math.log(1 / alpha);
  if (failures === 0) {
    // Exact closed form: log(1/(n+1)) - n*log(p0) = log(1/alpha) -> p0 = (alpha / (n+1))^(1/n)
    return floor6(Math.pow(alpha / (trials + 1), 1 / trials));
  }
  const pHat = (trials - failures) / trials;
  // If even at p0 -> 0+ the e-value doesn't exceed 1/alpha, lower bound is 0
  if (anytimeBetaMartingaleLogE(trials, failures, 1e-12) < logThresh) return 0;
  let lo = 1e-12;
  let hi = pHat;
  for (let iter = 0; iter < 64; iter++) {
    const mid = (lo + hi) / 2;
    if (anytimeBetaMartingaleLogE(trials, failures, mid) >= logThresh) lo = mid;
    else hi = mid;
  }
  // Ensure strict conservatism relative to fixed-sample Clopper-Pearson
  return Math.min(floor6(lo), clopperPearsonLowerBound(trials, failures, alpha));
}

/**
 * Nonparametric E-detector sequential change-point monitor for downward FPRR shifts
 * (Shin, Ramdas & Rinaldo 2022, arXiv:2203.03532).
 * Given a stream of binary outcomes (1/true/"PASS" = success, 0/false/other = failure),
 * tests H0: p >= baselineRate vs H1: p <= alternativeRate using Shiryaev-Roberts e-detector.
 * Average run length under H0 is >= threshold (= 1/alpha).
 */
export function runEDetectorShift(outcomes, {
  baselineRate = 0.99,
  alternativeRate = 0.90,
  alpha = 0.05,
} = {}) {
  requireAlpha(alpha);
  if (!Array.isArray(outcomes)) throw new Error("INVALID_OUTCOMES_ARRAY");
  if (!Number.isFinite(baselineRate) || !(baselineRate > 0 && baselineRate < 1)) throw new Error("INVALID_BASELINE_RATE");
  if (!Number.isFinite(alternativeRate) || !(alternativeRate > 0 && alternativeRate < baselineRate)) {
    throw new Error("INVALID_ALTERNATIVE_RATE");
  }
  const threshold = 1 / alpha;
  let srStat = 0;
  let maxStat = 0;
  let alarmIndex = null;
  const ePass = alternativeRate / baselineRate;
  const eFail = (1 - alternativeRate) / (1 - baselineRate);

  for (let i = 0; i < outcomes.length; i++) {
    const raw = outcomes[i];
    const pass = raw === true || raw === 1 || raw === "PASS" || (raw && typeof raw === "object" && raw.outcome === "PASS");
    const eFactor = pass ? ePass : eFail;
    srStat = (1 + srStat) * eFactor;
    if (srStat > maxStat) maxStat = srStat;
    if (alarmIndex === null && srStat >= threshold) alarmIndex = i;
  }

  return {
    algorithm: "shiryaev-roberts-e-detector",
    n: outcomes.length,
    baselineRate,
    alternativeRate,
    alpha,
    threshold: Number(threshold.toFixed(4)),
    finalStat: Number(srStat.toFixed(6)),
    maxStat: Number(maxStat.toFixed(6)),
    alarmTriggered: alarmIndex !== null,
    alarmIndex,
    isIsoGrade: false,
    means: "Sequential e-detector alarm indicates sustained downward shift below baselineRate with ARL0 >= 1/alpha; observational only, not an ISO grade.",
  };
}

/**
 * Exact Bernoulli Bayesian Blocks piecewise-constant change-point segmentation
 * (Scargle et al., ApJ 2013, arXiv:1207.5578).
 * Partitions an ordered pass/fail stream without arbitrary sliding windows.
 */
export function detectBayesianBlocks(outcomes, {
  ncpPrior = null,
  confidenceAlpha = 0.05,
} = {}) {
  requireAlpha(confidenceAlpha);
  if (!Array.isArray(outcomes)) throw new Error("INVALID_OUTCOMES_ARRAY");
  const N = outcomes.length;
  if (N === 0) {
    return {
      algorithm: "bayesian-blocks-bernoulli",
      n: 0,
      ncpPrior: 0,
      changePoints: [],
      blocks: [],
      isIsoGrade: false,
      means: "Optimal piecewise-constant segmentation of observed pass/fail stream; empty input has 0 blocks.",
    };
  }
  if (N > 2000) throw new Error("BAYESIAN_BLOCKS_LIMIT_EXCEEDED");

  const prefixPass = new Int32Array(N + 1);
  for (let i = 0; i < N; i++) {
    const raw = outcomes[i];
    const pass = raw === true || raw === 1 || raw === "PASS" || (raw && typeof raw === "object" && raw.outcome === "PASS");
    prefixPass[i + 1] = prefixPass[i] + (pass ? 1 : 0);
  }

  // Default calibrated penalty: BIC-like 0.5*log(N) + 2.5 (prevents spurious splits under stationary Bernoulli)
  const prior = ncpPrior != null ? Number(ncpPrior) : Number((0.5 * Math.log(Math.max(2, N)) + 2.5).toFixed(4));
  if (!Number.isFinite(prior) || prior < 0) throw new Error("INVALID_NCP_PRIOR");

  const blockFitness = (start, endExcl) => {
    const n = endExcl - start;
    const s = prefixPass[endExcl] - prefixPass[start];
    const f = n - s;
    let ll = 0;
    if (s > 0) ll += s * Math.log(s / n);
    if (f > 0) ll += f * Math.log(f / n);
    return ll - prior;
  };

  const best = new Float64Array(N);
  const last = new Int32Array(N);
  for (let r = 0; r < N; r++) {
    let bestVal = -Infinity;
    let bestIdx = 0;
    for (let j = 0; j <= r; j++) {
      const prev = j === 0 ? 0 : best[j - 1];
      const val = prev + blockFitness(j, r + 1);
      if (val > bestVal) {
        bestVal = val;
        bestIdx = j;
      }
    }
    best[r] = bestVal;
    last[r] = bestIdx;
  }

  const starts = [];
  let idx = N - 1;
  while (idx >= 0) {
    const st = last[idx];
    starts.push(st);
    idx = st - 1;
  }
  starts.reverse();

  const blocks = [];
  for (let b = 0; b < starts.length; b++) {
    const start = starts[b];
    const endExcl = b + 1 < starts.length ? starts[b + 1] : N;
    const total = endExcl - start;
    const pass = prefixPass[endExcl] - prefixPass[start];
    blocks.push({
      start,
      end: endExcl - 1,
      total,
      pass,
      fprr: Number((pass / total).toFixed(6)),
      lcl95: clopperPearsonLowerBound(total, total - pass, confidenceAlpha),
    });
  }

  return {
    algorithm: "bayesian-blocks-bernoulli",
    n: N,
    ncpPrior: prior,
    changePoints: starts.slice(1),
    blocks,
    isIsoGrade: false,
    means: "Piecewise-constant rate regimes minimizing penalized negative log-likelihood; changePoints mark regime transitions (e.g. ribbon wear or head fouling).",
  };
}

/**
 * BioQ-inspired discovery/statistical readiness gate (`testable | weak | no_claim | absent`).
 * Prevents invalid population LCL claims when observations are non-independent duplicates,
 * heavily retried, or confined to a single lot/run.
 */
export function assessStatisticalReadiness({
  totalFirstTriggers = 0,
  totalRetries = 0,
  distinctLabels = null,
  distinctLots = null,
  independentVerified = null,
  minTestableSamples = 30,
} = {}) {
  const n = totalFirstTriggers;
  if (!Number.isSafeInteger(n) || n < 0) throw new Error("INVALID_TRIALS");
  if (!Number.isSafeInteger(totalRetries) || totalRetries < 0 ||
      !Number.isSafeInteger(minTestableSamples) || minTestableSamples < 1 ||
      [distinctLabels, distinctLots].some(value => value != null &&
        (!Number.isSafeInteger(value) || value < 0 || value > n)) ||
      (distinctLabels != null && distinctLots != null && distinctLots > distinctLabels)) {
    throw new Error("INVALID_READINESS_COUNTS");
  }
  if (independentVerified !== null && typeof independentVerified !== "boolean") {
    throw new Error("INVALID_READINESS_INDEPENDENCE");
  }
  const evidence = {
    independentVerified, distinctLabels: distinctLabels ?? null, distinctLots: distinctLots ?? null,
    evidenceScope: "caller_declared_not_independently_authenticated",
    representativenessVerified: false,
    isCertification: false,
  };
  if (n === 0) {
    return {
      verdict: "absent",
      claimAllowed: false,
      n: 0,
      ...evidence,
      reasons: ["NO_FIRST_ATTEMPT_RECORDS"],
      canDo: [],
      cannotDo: ["Cannot compute first-pass read rate or confidence bounds without observations."],
      means: "No first-attempt scan records exist in this scope.",
    };
  }
  const reasons = [];
  if (independentVerified !== true) {
    reasons.push(independentVerified === false ? "NON_INDEPENDENT_OBSERVATIONS" : "INDEPENDENCE_UNVERIFIED");
  }
  if (distinctLabels == null) {
    reasons.push("LABEL_COUNT_UNVERIFIED");
  } else if (distinctLabels < n) {
    reasons.push("NON_UNIQUE_LABELS");
    if (distinctLabels < Math.ceil(n * 0.5)) reasons.push("REPEATED_LABEL_DOMINANCE");
  }
  if (distinctLots == null || distinctLots === 0) {
    reasons.push("LOT_COUNT_UNVERIFIED");
  } else if (distinctLots < 2 && n >= 10) {
    reasons.push("SINGLE_LOT_CONCENTRATION");
  }
  if (reasons.length > 0) {
    return {
      verdict: "no_claim",
      claimAllowed: false,
      n,
      totalRetries,
      ...evidence,
      reasons,
      canDo: ["Describe observed counts inside the recorded batch only."],
      cannotDo: ["Do not use n as independent trials for population Clopper-Pearson LCL or line-wide certification."],
      means: "Independent unique physical labels and lot coverage are absent, unverified, or insufficient; population confidence claims are refused.",
    };
  }
  if (n < minTestableSamples) {
    return {
      verdict: "weak",
      claimAllowed: true,
      n,
      totalRetries,
      ...evidence,
      reasons: [`BELOW_MIN_TESTABLE_SAMPLES:${minTestableSamples}`],
      canDo: ["Report observed counts and conservative bounds conditional on caller-declared independence."],
      cannotDo: ["Do not claim a reliability target without an adequate conditional confidence bound and representative sampling."],
      means: "Small sample: conditional statistical arithmetic is allowed, but no sampling or system certification is established.",
    };
  }
  return {
    verdict: "testable",
    claimAllowed: true,
    n,
    totalRetries,
    ...evidence,
    reasons: [],
    canDo: ["Report observed FPRR, Clopper-Pearson LCL, and Anytime-Valid SAVi lower confidence sequence, conditional on the stated assumptions."],
    cannotDo: ["Never substitute statistical read rates for calibrated physical ISO/IEC 15426-1/-2 verifier grades or claim line-wide representativeness."],
    means: "Caller-declared independent, unique first-attempt labels and lot counts satisfy the minimum checks; independence and representativeness are not authenticated by BQA.",
  };
}

// --- v0.6.0 Periodic Hardware Defect Detection (GLS / Multi-Instrument GLS / Rare Poisson FAP) & O(N) Burst Segmentation ---

const MAX_PERIODIC_SAMPLES = 20_000;
const MAX_PERIODIC_FREQUENCIES = 16_384;
const MAX_LINEAR_BURST_SAMPLES = 200_000;

function _telParseTime(sample) {
  if (sample == null || typeof sample !== "object") return NaN;
  if (typeof sample.t === "number") return sample.t;
  if (typeof sample.timestamp === "number") return sample.timestamp;
  if (typeof sample.timestamp === "string") {
    const ms = Date.parse(sample.timestamp);
    return Number.isFinite(ms) ? ms / 1000 : NaN;
  }
  if (typeof sample.index === "number") return sample.index;
  return NaN;
}

function _telParseDefectValue(sample) {
  if (typeof sample === "boolean") return sample ? 0 : 1;
  if (typeof sample === "number") return sample;
  if (typeof sample === "string") return sample === "PASS" ? 0 : 1;
  if (!sample || typeof sample !== "object") return NaN;
  if (typeof sample.y === "number") return sample.y;
  if (typeof sample.value === "number") return sample.value;
  if (typeof sample.failed === "boolean") return sample.failed ? 1 : 0;
  if (sample.outcome != null) return sample.outcome === "PASS" ? 0 : 1;
  return NaN;
}

function _telMedianPositiveStep(times) {
  const sorted = Float64Array.from(times).sort();
  const diffs = [];
  for (let i = 1; i < sorted.length; i++) {
    const d = sorted[i] - sorted[i - 1];
    if (d > 1e-12) diffs.push(d);
  }
  if (diffs.length === 0) return 0;
  diffs.sort((a, b) => a - b);
  return diffs[Math.floor(diffs.length / 2)];
}

/**
 * Analytical Chernoff upper bound for a zero-mean signed linear detection statistic
 * L = sum_i a_i * y_i under independent Poisson null y_i ~ Poisson(lambda_i),
 * conceptually grounded in Soumagnac et al. (2026, arXiv:2611.05510) to avoid
 * anti-conservative Gaussian FAP approximations on rare binary/count defects.
 */
function _telPoissonLinearChernoffP(a, lambdas, sObs) {
  let mu = 0;
  let maxA = -Infinity;
  for (let i = 0; i < a.length; i++) {
    mu += lambdas[i] * a[i];
    if (lambdas[i] > 0 && a[i] > maxA) maxA = a[i];
  }
  if (!(sObs > mu + 1e-12) || !(maxA > 0)) return 1;
  // psi(theta) = sum_i lambda_i * (exp(theta * a_i) - 1) - theta * sObs is strictly convex;
  // its derivative psi'(theta) = sum_i lambda_i * a_i * exp(theta * a_i) - sObs increases strictly in theta >= 0.
  const dPsi = (theta) => {
    let s = -sObs;
    for (let i = 0; i < a.length; i++) {
      const li = lambdas[i];
      if (li <= 0) continue;
      const ai = a[i];
      const arg = Math.max(-60, Math.min(60, theta * ai));
      s += li * ai * Math.exp(arg);
    }
    return s;
  };
  let lo = 0;
  const hiMax = Math.min(40, 60 / Math.max(maxA, 1e-6));
  let hi = Math.min(hiMax, 1);
  while (hi < hiMax && dPsi(hi) < 0) hi = Math.min(hiMax, hi * 2);
  for (let iter = 0; iter < 52; iter++) {
    const mid = (lo + hi) * 0.5;
    if (dPsi(mid) < 0) lo = mid;
    else hi = mid;
  }
  const theta = (lo + hi) * 0.5;
  let kVal = 0;
  for (let i = 0; i < a.length; i++) {
    const li = lambdas[i];
    if (li <= 0) continue;
    const arg = Math.max(-60, Math.min(60, theta * a[i]));
    kVal += li * Math.expm1(arg);
  }
  const logP = kVal - theta * sObs;
  if (logP >= 0) return 1;
  return Math.max(0, Math.min(1, Math.exp(logP)));
}

/**
 * Generalized Lomb-Scargle (GLS, Zechmeister & Kuerster 2009 arXiv:0901.2573,
 * VanderPlas 2017 arXiv:1703.09824) and exact closed-form Multi-Instrument GLS
 * (Martos, Espinoza & Melendez 2026 arXiv:2608.20436) for detecting periodic
 * hardware defects (platen roller circumference wear, ribbon-feed chatter,
 * periodic conveyor vibration) on irregularly timestamped barcode scan streams.
 *
 * Includes sampling window-function aliasing detection and conservative rare-event
 * Poisson linear-detection FAP bounding (Soumagnac et al. 2026 arXiv:2611.05510).
 * Clean-room pure JS, zero dependencies, never claims ISO grade certification.
 */
export function detectPeriodicDefect(samples, {
  method = "gls",
  minPeriod = null,
  maxPeriod = null,
  minFrequency = null,
  maxFrequency = null,
  frequencies = null,
  samplesPerPeak = 5,
  maxFrequencies = 2048,
  multiInstrument = "auto",
  alpha = 0.05,
  poissonRareMode = "auto",
  aliasWindowThreshold = 0.6,
  topK = 5,
  ...extraOpts
} = {}) {
  if (method === "bls" || method === "sbls") {
    return detectPeriodicDipBls(samples, {
      method,
      minPeriod,
      maxPeriod,
      alpha,
      aliasWindowThreshold,
      topK,
      ...extraOpts,
    });
  }
  if (method === "l1") {
    return detectPeriodic1Norm(samples, {
      minPeriod,
      maxPeriod,
      alpha,
      aliasWindowThreshold,
      topK,
      ...extraOpts,
    });
  }
  if (method !== "gls") throw new Error("INVALID_PERIODIC_SAMPLES");
  requireAlpha(alpha);
  if (!Array.isArray(samples)) throw new Error("INVALID_PERIODIC_SAMPLES");
  if (samples.length > MAX_PERIODIC_SAMPLES) throw new Error("PERIODIC_SAMPLE_LIMIT_EXCEEDED");
  if (!Number.isSafeInteger(maxFrequencies) || maxFrequencies < 8 || maxFrequencies > MAX_PERIODIC_FREQUENCIES) {
    throw new Error("PERIODIC_GRID_LIMIT_EXCEEDED");
  }
  if (!Number.isFinite(samplesPerPeak) || samplesPerPeak < 1 || samplesPerPeak > 32) {
    throw new Error("INVALID_PERIODIC_SAMPLES");
  }
  if (!Number.isSafeInteger(topK) || topK < 1 || topK > 20) {
    throw new Error("INVALID_PERIODIC_SAMPLES");
  }
  if (!Number.isFinite(aliasWindowThreshold) || aliasWindowThreshold <= 0 || aliasWindowThreshold > 1) {
    throw new Error("INVALID_PERIODIC_SAMPLES");
  }
  if (!["auto", true, false].includes(multiInstrument) || !["auto", true, false].includes(poissonRareMode)) {
    throw new Error("INVALID_PERIODIC_SAMPLES");
  }

  const N = samples.length;
  const emptyResult = (reason, extra = {}) => ({
    algorithm: "generalized-lomb-scargle",
    multiInstrumentApplied: false,
    n: N,
    instrumentsCount: 0,
    estimable: false,
    reason,
    peakPower: 0,
    bestFrequency: null,
    dominantPeriod: null,
    windowPower: 0,
    aliasingWarning: false,
    fapGaussianBaluev: 1,
    fapPoissonLinear: null,
    poissonModeApplied: false,
    fapUpperBound: 1,
    alpha,
    significant: false,
    rawSignificantBeforeAliasCheck: false,
    perInstrumentOffsets: {},
    spectrumTopK: [],
    isIsoGrade: false,
    isCertification: false,
    means: "Periodic spectral scan on irregularly sampled telemetry; insufficient data or degenerate span to test periodicity.",
    ...extra,
  });

  if (N < 6) return emptyResult("INSUFFICIENT_SAMPLES");

  const tArr = new Float64Array(N);
  const yArr = new Float64Array(N);
  const wArr = new Float64Array(N);
  const instIds = new Int32Array(N);
  const instMap = new Map();
  const instNames = [];

  let tMin = Infinity;
  let tMax = -Infinity;
  let maxW = 0;
  let allNonNegInt = true;
  let ySum = 0;

  for (let i = 0; i < N; i++) {
    const s = samples[i];
    const t = _telParseTime(s);
    const y = _telParseDefectValue(s);
    if (!Number.isFinite(t) || !Number.isFinite(y)) {
      throw new Error("INVALID_PERIODIC_SAMPLE");
    }
    let w = 1;
    if (s && typeof s === "object") {
      if (s.weight != null) {
        w = Number(s.weight);
        if (!Number.isFinite(w) || !(w > 0)) throw new Error("INVALID_PERIODIC_SAMPLE");
      } else if (s.sigma != null) {
        const sig = Number(s.sigma);
        if (!Number.isFinite(sig) || !(sig > 0)) throw new Error("INVALID_PERIODIC_SAMPLE");
        w = 1 / (sig * sig);
        if (!Number.isFinite(w) || !(w > 0)) throw new Error("INVALID_PERIODIC_SAMPLE");
      }
    }
    const instRaw = (s && typeof s === "object")
      ? (s.instrument ?? s.printerId ?? s.scannerId ?? s.stratumKey ?? "__default__")
      : "__default__";
    const instKey = String(instRaw || "__default__");
    let g = instMap.get(instKey);
    if (g === undefined) {
      g = instNames.length;
      instMap.set(instKey, g);
      instNames.push(instKey);
    }
    tArr[i] = t;
    yArr[i] = y;
    wArr[i] = w;
    instIds[i] = g;
    if (w > maxW) maxW = w;
    if (t < tMin) tMin = t;
    if (t > tMax) tMax = t;
    if (!Number.isInteger(y) || y < 0) allNonNegInt = false;
    ySum += y;
  }

  if (poissonRareMode === true && !allNonNegInt) {
    throw new Error("INVALID_PERIODIC_SAMPLES");
  }

  const spanT = tMax - tMin;
  if (!(spanT > 1e-12)) return emptyResult("ZERO_TIME_SPAN");

  // Scale weights by maxW before summing to prevent floating-point overflow on huge weights
  let wTotal = 0;
  for (let i = 0; i < N; i++) {
    wArr[i] /= maxW;
    wTotal += wArr[i];
  }
  if (!Number.isFinite(wTotal) || !(wTotal > 0)) throw new Error("INVALID_PERIODIC_SAMPLE");

  // Normalize weights to sum to 1 and shift time origin by tMin for trig precision
  for (let i = 0; i < N; i++) {
    wArr[i] /= wTotal;
    tArr[i] -= tMin;
  }

  const useMulti = multiInstrument === true
    ? instNames.length >= 2
    : (multiInstrument === "auto" && instNames.length >= 2 && N >= instNames.length + 4);
  const K = useMulti ? instNames.length : 1;
  const groupIdx = useMulti ? instIds : new Int32Array(N); // all 0 when single instrument
  const dof = N - K - 2;
  if (dof < 2) {
    return emptyResult("INSUFFICIENT_DEGREES_OF_FREEDOM", {
      instrumentsCount: instNames.length,
    });
  }

  // Per-instrument weights & means (Frisch-Waugh-Lovell projection for Multi-Instrument GLS)
  const wGroup = new Float64Array(K);
  const yBarGroup = new Float64Array(K);
  const nGroup = new Int32Array(K);
  const ySumGroup = new Float64Array(K);
  for (let i = 0; i < N; i++) {
    const g = groupIdx[i];
    wGroup[g] += wArr[i];
    yBarGroup[g] += wArr[i] * yArr[i];
    nGroup[g]++;
    ySumGroup[g] += yArr[i];
  }
  for (let g = 0; g < K; g++) {
    if (wGroup[g] > 0) yBarGroup[g] /= wGroup[g];
  }

  const yTilde = new Float64Array(N);
  let yyWithin = 0;
  let tMean = 0;
  for (let i = 0; i < N; i++) {
    const yt = yArr[i] - yBarGroup[groupIdx[i]];
    yTilde[i] = yt;
    yyWithin += wArr[i] * yt * yt;
    tMean += wArr[i] * tArr[i];
  }
  let varT = 0;
  for (let i = 0; i < N; i++) {
    const dt = tArr[i] - tMean;
    varT += wArr[i] * dt * dt;
  }

  const algorithm = useMulti ? "multi-instrument-gls" : "generalized-lomb-scargle";

  if (!(yyWithin > 1e-15)) {
    const offsets = {};
    for (let g = 0; g < K; g++) offsets[useMulti ? instNames[g] : "__default__"] = Number(yBarGroup[g].toFixed(6));
    return {
      ...emptyResult("CONSTANT_SIGNAL", {
        algorithm,
        multiInstrumentApplied: useMulti,
        instrumentsCount: instNames.length,
        estimable: true,
        constantSignal: true,
        perInstrumentOffsets: offsets,
      }),
    };
  }

  // Construct frequency grid (always sorted ascending and deduplicated)
  let freqGrid;
  if (frequencies != null) {
    if (!Array.isArray(frequencies) || frequencies.length === 0) throw new Error("INVALID_PERIODIC_SAMPLES");
    if (frequencies.length > MAX_PERIODIC_FREQUENCIES) throw new Error("PERIODIC_GRID_LIMIT_EXCEEDED");
    const parsedFreqs = [];
    for (let m = 0; m < frequencies.length; m++) {
      const f = Number(frequencies[m]);
      if (!Number.isFinite(f) || !(f > 0)) throw new Error("INVALID_PERIODIC_SAMPLES");
      parsedFreqs.push(f);
    }
    parsedFreqs.sort((a, b) => a - b);
    const dedup = [];
    for (const f of parsedFreqs) {
      if (dedup.length === 0 || f - dedup[dedup.length - 1] > 1e-12) dedup.push(f);
    }
    freqGrid = Float64Array.from(dedup);
  } else {
    const medDt = _telMedianPositiveStep(tArr);
    if (!(medDt > 0)) return emptyResult("ZERO_TIME_SPAN");
    const hasCustomBounds = minFrequency != null || maxFrequency != null || minPeriod != null || maxPeriod != null;
    const fMin = minFrequency != null
      ? Number(minFrequency)
      : (maxPeriod != null ? 1 / Number(maxPeriod) : 1 / spanT);
    const fMax = maxFrequency != null
      ? Number(maxFrequency)
      : (minPeriod != null ? 1 / Number(minPeriod) : 0.5 / medDt);
    if (!Number.isFinite(fMin) || !Number.isFinite(fMax) || !(fMin > 0) || !(fMax > 0)) {
      throw new Error("INVALID_PERIODIC_SAMPLES");
    }
    if (!(fMax > fMin)) {
      if (hasCustomBounds) throw new Error("INVALID_PERIODIC_SAMPLES");
      return emptyResult("INSUFFICIENT_TIME_RESOLUTION", { instrumentsCount: instNames.length });
    }
    const df = 1 / (spanT * samplesPerPeak);
    const nFreq = Math.min(maxFrequencies, Math.max(16, Math.ceil((fMax - fMin) / df) + 1));
    freqGrid = new Float64Array(nFreq);
    const step = nFreq > 1 ? (fMax - fMin) / (nFreq - 1) : 0;
    for (let m = 0; m < nFreq; m++) freqGrid[m] = fMin + m * step;
  }

  const nFreq = freqGrid.length;
  const fMinEff = freqGrid[0];
  const fMaxEff = freqGrid[nFreq - 1];
  const powers = new Float64Array(nFreq);
  const winPowers = new Float64Array(nFreq);

  const cosVals = new Float64Array(N);
  const sinVals = new Float64Array(N);
  const cBarG = new Float64Array(K);
  const sBarG = new Float64Array(K);

  let bestIdx = 0;
  let bestPower = -1;
  let bestA = 0;
  let bestB = 0;
  let bestCBar = new Float64Array(K);
  let bestSBar = new Float64Array(K);

  for (let m = 0; m < nFreq; m++) {
    const omega = 2 * Math.PI * freqGrid[m];
    cBarG.fill(0);
    sBarG.fill(0);
    let cGlobal = 0;
    let sGlobal = 0;

    for (let i = 0; i < N; i++) {
      const arg = omega * tArr[i];
      const cv = Math.cos(arg);
      const sv = Math.sin(arg);
      cosVals[i] = cv;
      sinVals[i] = sv;
      const wi = wArr[i];
      const g = groupIdx[i];
      cBarG[g] += wi * cv;
      sBarG[g] += wi * sv;
      cGlobal += wi * cv;
      sGlobal += wi * sv;
    }
    for (let g = 0; g < K; g++) {
      if (wGroup[g] > 0) {
        cBarG[g] /= wGroup[g];
        sBarG[g] /= wGroup[g];
      }
    }

    let cc = 0;
    let ss = 0;
    let cs = 0;
    let yc = 0;
    let ys = 0;
    for (let i = 0; i < N; i++) {
      const g = groupIdx[i];
      const wi = wArr[i];
      const ct = cosVals[i] - cBarG[g];
      const st = sinVals[i] - sBarG[g];
      const yt = yTilde[i];
      cc += wi * ct * ct;
      ss += wi * st * st;
      cs += wi * ct * st;
      yc += wi * yt * ct;
      ys += wi * yt * st;
    }

    const det = cc * ss - cs * cs;
    const maxHarm = Math.max(cc, ss);
    let p = 0;
    let aHat = 0;
    let bHat = 0;
    if (maxHarm > 1e-12 && det > 1e-12 * maxHarm * maxHarm) {
      p = (ss * yc * yc + cc * ys * ys - 2 * cs * yc * ys) / (yyWithin * det);
      if (p < 0) p = 0;
      else if (p > 1) p = 1;
      aHat = (ss * yc - cs * ys) / det;
      bHat = (cc * ys - cs * yc) / det;
    } else if (cc > 1e-12 && cc >= ss) {
      // Rank-1 harmonic conditioning fallback (e.g. exact Nyquist on evenly spaced timestamps)
      aHat = yc / cc;
      bHat = 0;
      p = Math.max(0, Math.min(1, (yc * yc) / (yyWithin * cc)));
    } else if (ss > 1e-12) {
      aHat = 0;
      bHat = ys / ss;
      p = Math.max(0, Math.min(1, (ys * ys) / (yyWithin * ss)));
    }
    powers[m] = p;
    winPowers[m] = Math.min(1, cGlobal * cGlobal + sGlobal * sGlobal);

    if (p > bestPower) {
      bestPower = p;
      bestIdx = m;
      bestA = aHat;
      bestB = bHat;
      bestCBar = Float64Array.from(cBarG);
      bestSBar = Float64Array.from(sBarG);
    }
  }

  const peakPower = Math.max(0, bestPower);
  const bestFreq = freqGrid[bestIdx];
  const dominantPeriod = 1 / bestFreq;
  const windowPower = winPowers[bestIdx];
  const aliasingWarning = windowPower >= aliasWindowThreshold;
  const amplitude = Math.hypot(bestA, bestB);
  const phaseRad = Math.atan2(bestB, bestA);

  const perInstrumentOffsets = {};
  for (let g = 0; g < K; g++) {
    const key = useMulti ? instNames[g] : "__default__";
    const cHat = yBarGroup[g] - bestA * bestCBar[g] - bestB * bestSBar[g];
    perInstrumentOffsets[key] = Number(cHat.toFixed(6));
  }

  // Extract well-separated top-K local spectral maxima (minimum spacing 1 / spanT)
  const candidates = [];
  for (let m = 0; m < nFreq; m++) {
    const left = m > 0 ? powers[m - 1] : -1;
    const right = m + 1 < nFreq ? powers[m + 1] : -1;
    if (powers[m] >= left && powers[m] >= right && powers[m] > 0) {
      candidates.push(m);
    }
  }
  candidates.sort((a, b) => powers[b] - powers[a]);
  const minSep = 0.75 / spanT;
  const spectrumTopK = [];
  for (const idx of candidates) {
    const f = freqGrid[idx];
    if (spectrumTopK.some((pk) => Math.abs(pk.frequency - f) < minSep)) continue;
    spectrumTopK.push({
      frequency: Number(f.toFixed(8)),
      period: Number((1 / f).toFixed(6)),
      power: Number(powers[idx].toFixed(6)),
      windowPower: Number(winPowers[idx].toFixed(6)),
    });
    if (spectrumTopK.length >= topK) break;
  }

  // Analytical Gaussian/Baluev upper-bound FAP
  const deltaF = Math.max(1 / spanT, fMaxEff - fMinEff);
  const mEff = Math.max(1, Math.ceil(deltaF * spanT));
  const oneMinusP = Math.max(0, 1 - peakPower);
  const pSingle = Math.pow(oneMinusP, dof / 2);
  const fapSidak = pSingle >= 1 ? 1 : (pSingle < 0.5 ? -Math.expm1(mEff * Math.log1p(-pSingle)) : 1 - Math.pow(1 - pSingle, mEff));
  const sigmaT = Math.sqrt(Math.max(0, varT));
  const tauBaluev = Math.sqrt(2 * Math.PI * dof) * deltaF * sigmaT * Math.pow(oneMinusP, (dof - 1) / 2) * Math.sqrt(peakPower);
  const fapBaluev = Math.min(1, pSingle + tauBaluev);
  const fapGaussianBaluev = Math.min(1, Math.max(fapSidak, fapBaluev));

  // Conservative Rare-Event Poisson linear detection FAP (arXiv:2611.05510)
  const shouldRunPoisson = poissonRareMode === true
    ? (allNonNegInt && ySum > 0)
    : (poissonRareMode === "auto" && allNonNegInt && ySum > 0 && ySum <= 50 && (ySum / N) < 0.25);
  let fapPoissonLinear = null;
  if (shouldRunPoisson) {
    const aVec = new Float64Array(N);
    const lamVec = new Float64Array(N);
    const aMeanGroup = new Float64Array(K);
    const omegaStar = 2 * Math.PI * bestFreq;
    for (let i = 0; i < N; i++) {
      const rawCos = Math.cos(omegaStar * tArr[i] - phaseRad);
      aVec[i] = rawCos;
      aMeanGroup[groupIdx[i]] += rawCos;
    }
    for (let g = 0; g < K; g++) {
      if (nGroup[g] > 0) aMeanGroup[g] /= nGroup[g];
    }
    let sObs = 0;
    for (let i = 0; i < N; i++) {
      const g = groupIdx[i];
      const ai = aVec[i] - aMeanGroup[g];
      aVec[i] = ai;
      lamVec[i] = nGroup[g] > 0 ? ySumGroup[g] / nGroup[g] : 0;
      sObs += ai * yArr[i];
    }
    const pSinglePoisson = _telPoissonLinearChernoffP(aVec, lamVec, sObs);
    fapPoissonLinear = Math.min(1, 2 * mEff * pSinglePoisson);
  }

  const fapUpperBound = fapPoissonLinear != null
    ? Math.max(fapGaussianBaluev, fapPoissonLinear)
    : fapGaussianBaluev;
  const rawSignificantBeforeAliasCheck = peakPower > 0 && fapUpperBound <= alpha;
  const significant = rawSignificantBeforeAliasCheck && !aliasingWarning;

  return {
    algorithm,
    multiInstrumentApplied: useMulti,
    n: N,
    instrumentsCount: instNames.length,
    degreesOfFreedom: dof,
    frequencyCount: nFreq,
    timeSpan: Number(spanT.toFixed(6)),
    estimable: true,
    peakPower: Number(peakPower.toFixed(6)),
    bestFrequency: Number(bestFreq.toFixed(8)),
    dominantPeriod: Number(dominantPeriod.toFixed(6)),
    amplitude: Number(amplitude.toFixed(6)),
    phaseRad: Number(phaseRad.toFixed(6)),
    windowPower: Number(windowPower.toFixed(6)),
    aliasingWarning,
    fapGaussianBaluev: Number(fapGaussianBaluev.toPrecision(6)),
    fapPoissonLinear: fapPoissonLinear != null ? Number(fapPoissonLinear.toPrecision(6)) : null,
    poissonModeApplied: shouldRunPoisson,
    fapUpperBound: Number(fapUpperBound.toPrecision(6)),
    effectiveTrials: mEff,
    alpha,
    significant,
    rawSignificantBeforeAliasCheck,
    perInstrumentOffsets,
    spectrumTopK,
    isIsoGrade: false,
    isCertification: false,
    means: "Periodic defect scan using floating-mean GLS / Multi-Instrument GLS with window-aliasing and conservative rare-Poisson FAP guards; observational hardware diagnostic, never an ISO grade.",
  };
}

/**
 * Linear O(N) transient high-activity burst segmentation for irregularly sampled
 * scan timestamps (conceptually informed by Agrawal 2026 PDRS, arXiv:2605.02843).
 * Complements O(N^2) Bayesian Blocks on high-volume MES logs (up to 200,000 events).
 */
export function detectBurstSegmentsLinear(samples, {
  windowSpan = null,
  baselineRate = null,
  zThreshold = 2.5,
  zExtend = 1.5,
  minSegmentSamples = 3,
  mergeGap = null,
  alpha = 0.05,
  sortByTime = false,
} = {}) {
  requireAlpha(alpha);
  if (!Array.isArray(samples)) throw new Error("INVALID_BURST_SAMPLES");
  if (samples.length > MAX_LINEAR_BURST_SAMPLES) throw new Error("BURST_SAMPLE_LIMIT_EXCEEDED");
  if (!Number.isFinite(zThreshold) || zThreshold <= 0 || !Number.isFinite(zExtend) || zExtend < 0 || zExtend > zThreshold) {
    throw new Error("INVALID_BURST_SAMPLES");
  }
  if (!Number.isSafeInteger(minSegmentSamples) || minSegmentSamples < 1) {
    throw new Error("INVALID_BURST_SAMPLES");
  }
  if (baselineRate != null && (!Number.isFinite(baselineRate) || !(baselineRate > 0 && baselineRate < 1))) {
    throw new Error("INVALID_BASELINE_RATE");
  }
  if (windowSpan != null && (typeof windowSpan !== "number" || !Number.isFinite(windowSpan) || !(windowSpan > 0))) {
    throw new Error("INVALID_BURST_SAMPLES");
  }
  if (mergeGap != null && (typeof mergeGap !== "number" || !Number.isFinite(mergeGap) || mergeGap < 0)) {
    throw new Error("INVALID_BURST_SAMPLES");
  }

  const N = samples.length;
  if (N === 0) {
    return {
      algorithm: "pdrs-linear-burst-segmentation",
      complexity: "O(N)",
      n: 0,
      baselineRate: baselineRate ?? 0,
      windowSpan: 0,
      segments: [],
      nSegments: 0,
      isIsoGrade: false,
      isCertification: false,
      means: "Linear O(N) transient high-activity burst segmentation; empty input contains 0 bursts.",
    };
  }

  // Parse timestamps and binary failure indicator (1 = failure/defect, 0 = pass)
  let tArr = new Float64Array(N);
  let failArr = new Uint8Array(N);
  let origIdx = null;
  let needsSort = false;

  for (let i = 0; i < N; i++) {
    const s = samples[i];
    const t = (s && typeof s === "object") ? _telParseTime(s) : i;
    const v = _telParseDefectValue(s);
    if (!Number.isFinite(t) || !Number.isFinite(v)) throw new Error("INVALID_BURST_SAMPLES");
    if (i > 0 && t < tArr[i - 1]) needsSort = true;
    tArr[i] = t;
    failArr[i] = v > 0 ? 1 : 0;
  }

  if (needsSort) {
    if (!sortByTime) throw new Error("UNSORTED_TIMESTAMPS");
    const order = Array.from({ length: N }, (_, i) => i).sort((a, b) => tArr[a] - tArr[b] || a - b);
    const tSorted = new Float64Array(N);
    const fSorted = new Uint8Array(N);
    for (let i = 0; i < N; i++) {
      tSorted[i] = tArr[order[i]];
      fSorted[i] = failArr[order[i]];
    }
    tArr = tSorted;
    failArr = fSorted;
    origIdx = order;
  }

  const complexity = needsSort ? "O(N log N)" : "O(N)";
  let totalFails = 0;
  for (let i = 0; i < N; i++) totalFails += failArr[i];

  const spanT = tArr[N - 1] - tArr[0];
  if (N < minSegmentSamples || totalFails === 0 || (totalFails === N && baselineRate == null)) {
    return {
      algorithm: "pdrs-linear-burst-segmentation",
      complexity,
      n: N,
      baselineRate: Number((baselineRate ?? (totalFails / N)).toFixed(6)),
      windowSpan: Number((windowSpan ?? 0).toFixed(6)),
      segments: [],
      nSegments: 0,
      isIsoGrade: false,
      isCertification: false,
      means: "Linear O(N) transient high-activity burst segmentation; uniform or insufficient stream has 0 burst segments.",
    };
  }

  const avgDt = spanT > 0 ? spanT / Math.max(1, N - 1) : 1;
  const effWindow = windowSpan != null
    ? Number(windowSpan)
    : Math.max(avgDt * Math.max(minSegmentSamples, Math.min(25, Math.round(Math.sqrt(N)))), avgDt * 5);
  if (!Number.isFinite(effWindow) || !(effWindow > 0)) throw new Error("INVALID_BURST_SAMPLES");
  const halfWin = effWindow * 0.5;
  const effMergeGap = mergeGap != null ? Number(mergeGap) : effWindow * 0.5;
  if (!Number.isFinite(effMergeGap) || effMergeGap < 0) throw new Error("INVALID_BURST_SAMPLES");

  // Single O(N) two-pointer pass for local window counts and failure sums
  const winCount = new Int32Array(N);
  const winFail = new Int32Array(N);
  let left = 0;
  let right = 0;
  let runningFails = 0;
  for (let i = 0; i < N; i++) {
    const ti = tArr[i];
    while (right < N && tArr[right] - ti <= halfWin) {
      runningFails += failArr[right];
      right++;
    }
    while (left < i && ti - tArr[left] > halfWin) {
      runningFails -= failArr[left];
      left++;
    }
    winCount[i] = right - left;
    winFail[i] = runningFails;
  }

  const globalRate = totalFails / N;
  const p0 = baselineRate != null ? baselineRate : Math.max(1 / (N + 2), Math.min(1 - 1 / (N + 2), globalRate));
  const denomBase = Math.sqrt(p0 * (1 - p0));

  // Compute standardized excess z-scores in O(N)
  const zArr = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const nLoc = winCount[i];
    if (nLoc < 2) continue;
    const pLoc = winFail[i] / nLoc;
    zArr[i] = ((pLoc - p0) * Math.sqrt(nLoc)) / denomBase;
  }

  // Hysteresis region extraction in O(N): grow around seeds z >= zThreshold while z >= zExtend
  const active = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    if (zArr[i] >= zThreshold && !active[i]) {
      active[i] = 1;
      for (let l = i - 1; l >= 0 && !active[l] && zArr[l] >= zExtend; l--) active[l] = 1;
      for (let r = i + 1; r < N && !active[r] && zArr[r] >= zExtend; r++) active[r] = 1;
    }
  }

  // Extract raw intervals and trim leading/trailing pass-only padding inside each interval
  const rawSegs = [];
  let i = 0;
  while (i < N) {
    if (!active[i]) { i++; continue; }
    const s0 = i;
    while (i < N && active[i]) i++;
    const e0 = i - 1;
    rawSegs.push([s0, e0]);
  }

  // Single O(N) merge of adjacent segments separated by <= effMergeGap
  const merged = [];
  for (const seg of rawSegs) {
    if (merged.length > 0 && tArr[seg[0]] - tArr[merged[merged.length - 1][1]] <= effMergeGap) {
      merged[merged.length - 1][1] = seg[1];
    } else {
      merged.push([seg[0], seg[1]]);
    }
  }

  // Prefix sum of failures for O(1) segment evaluation
  const prefixFail = new Int32Array(N + 1);
  for (let k = 0; k < N; k++) prefixFail[k + 1] = prefixFail[k] + failArr[k];

  const mWindows = Math.max(1, Math.ceil(spanT / effWindow));
  const pCutoff = alpha / mWindows;
  const segments = [];

  for (let [s, e] of merged) {
    // Tighten boundaries to first/last actual failure in segment
    while (s < e && failArr[s] === 0) s++;
    while (e > s && failArr[e] === 0) e--;
    const segN = e - s + 1;
    if (segN < minSegmentSamples) continue;
    const segF = prefixFail[e + 1] - prefixFail[s];
    if (segF === 0) continue;
    const rate = segF / segN;
    const excessZ = ((rate - p0) * Math.sqrt(segN)) / denomBase;
    // Exact one-sided upper tail P(failures >= segF | segN, pSuccess = 1 - p0)
    const pVal = Math.max(0, 1 - binomialFailureCdf(segN, segF - 1, 1 - p0));
    if (excessZ < zThreshold || pVal > pCutoff) continue;

    segments.push({
      startIndex: s,
      endIndex: e,
      ...(origIdx ? { originalStartIndex: origIdx[s], originalEndIndex: origIdx[e] } : {}),
      startTime: Number(tArr[s].toFixed(6)),
      endTime: Number(tArr[e].toFixed(6)),
      trials: segN,
      failures: segF,
      failureRate: Number(rate.toFixed(6)),
      excessZ: Number(excessZ.toFixed(4)),
      pValue: Number(pVal.toPrecision(6)),
    });
  }

  return {
    algorithm: "pdrs-linear-burst-segmentation",
    complexity,
    n: N,
    baselineRate: Number(p0.toFixed(6)),
    windowSpan: Number(effWindow.toFixed(6)),
    effectiveWindows: mWindows,
    segments,
    nSegments: segments.length,
    isIsoGrade: false,
    isCertification: false,
    means: "Linear O(N) transient high-activity burst segmentation for irregular scan timestamps; observational only, not an ISO grade.",
  };
}
