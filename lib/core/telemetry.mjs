/**
 * Atomic Idempotent MES Scan Store, 8-Layer Failure Telemetry, 8-KPI Calculator,
 * Exact Clopper–Pearson One-Sided 95% LCL Binomial Solver, and ISO Verifier Grade Logger.
 */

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
  recordNegativeAttempt({ falseAccepted = false } = {}) {
    if (this.negativeAttempts.length >= this.maxAttempts) this.negativeAttempts.shift();
    this.negativeAttempts.push({ falseAccepted: Boolean(falseAccepted) });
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
      kpis: {
        fprr: n ? Number((pass / n).toFixed(6)) : 0,
        nrr: n ? Number((noRead / n).toFixed(6)) : 0,
        ser: n ? Number((misread / n).toFixed(6)) : 0,
        far: negTotal ? Number((negAccepted / negTotal).toFixed(6)) : 0,
        rescanRate: n ? Number((rescans / n).toFixed(6)) : 0,
        meanDecodeMs: meanLat,
        p95DecodeMs: percentile(latencies, 95),
        p99DecodeMs: percentile(latencies, 99),
        e2eFirstPassCommitRate: n ? Number((e2eOk / n).toFixed(6)) : 0,
      },
      fprrOneSidedLcl95: n ? clopperPearsonLowerBound(n,n-pass) : 0,
      ...(confidenceAlpha === 0.05 ? {} : {confidenceAlpha, fprrOneSidedLcl:clopperPearsonLowerBound(n,n-pass,confidenceAlpha)}),
      negativeTestsTotal: negTotal,
      negativeTestsFalseAccepted: negAccepted,
      failureLayers: { ...this.layerCounts },
    };
  }
}
