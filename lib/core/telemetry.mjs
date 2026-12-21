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

/**
 * Atomic idempotent scan registration store enforcing 4-tuple uniqueness:
 * (operationId, labelId, operationType, operationGeneration)
 * plus active-label / payload-hex / reissue-generation verification.
 */
export class IdempotentScanStore {
  constructor({ maxLabels = 50000, maxCommits = 100000, maxVerifyRecords = 50000 } = {}) {
    this.labels = new Map();
    this.commits = new Map();
    this.verifyRecords = [];
    this.seq = 0;
    this.maxLabels = maxLabels;
    this.maxCommits = maxCommits;
    this.maxVerifyRecords = maxVerifyRecords;
  }

  addLabel(label) {
    if (!label?.labelId || !label?.payloadHex) throw new Error("INVALID_LABEL_RECORD");
    if (!this.labels.has(label.labelId) && this.labels.size >= this.maxLabels) {
      throw new Error("STORE_LABEL_CAPACITY_EXCEEDED");
    }
    this.labels.set(label.labelId, {
      active: true,
      reissueGeneration: 1,
      ...label,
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
    const label = this.labels.get(req.labelId);
    if (
      !label ||
      !label.active ||
      label.payloadHex !== req.rawPayloadHex ||
      label.reissueGeneration !== req.labelGeneration
    ) {
      throw new Error("LABEL_MISMATCH_OR_VOID");
    }
    // Use JSON array serialization so colons inside operationId/labelId never cause delimiter collisions
    const key = JSON.stringify([
      String(req.operationId ?? ""),
      String(req.labelId ?? ""),
      String(req.operationType ?? ""),
      req.operationGeneration,
    ]);
    if (this.commits.has(key)) {
      return { committedId: this.commits.get(key).id, duplicate: true, idempotencyKey: key };
    }
    if (this.commits.size >= this.maxCommits) {
      throw new Error("STORE_COMMIT_CAPACITY_EXCEEDED");
    }
    const id = ++this.seq;
    this.commits.set(key, { id, req, committedAt: new Date().toISOString() });
    return { committedId: id, duplicate: false, idempotencyKey: key };
  }

  recordVerifierResult(record) {
    const validated = validateIsoVerifierRecord(record);
    if (this.verifyRecords.length >= this.maxVerifyRecords) {
      this.verifyRecords.shift();
    }
    this.verifyRecords.push(validated);
    return validated;
  }
}

/**
 * Validates and normalizes physical ISO/IEC 15416:2025 / 15415:2024 / 29158:2025 verifier results.
 * Strictly rejects synthetic software decoding claiming to be an ISO certification grade.
 */
export function validateIsoVerifierRecord(rec) {
  if (!rec || typeof rec !== "object") throw new Error("INVALID_VERIFIER_RECORD");
  if (rec.isSyntheticDecode === true || rec.verifierModel === "synthetic") {
    throw new Error("SYNTHETIC_DECODE_CANNOT_CLAIM_ISO_GRADE");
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
  return {
    labelId: String(rec.labelId ?? ""),
    standard: rec.standard,
    verifierModel: String(rec.verifierModel ?? "UNSPECIFIED_ISO_15426_VERIFIER"),
    calibrationValidUntil: rec.calibrationValidUntil ?? null,
    apertureMil: rec.apertureMil ?? null,
    wavelengthNm: rec.wavelengthNm ?? 660,
    lightingAngle: rec.lightingAngle ?? "45Q",
    overallGrade: Number(normalizedGrade.toFixed(1)),
    letterGrade: letter,
    parameters: rec.parameters ?? {},
    recordedAt: rec.recordedAt ?? new Date().toISOString(),
  };
}

// --- Exact Clopper–Pearson One-Sided Binomial LCL Solver ---

function logFactorial(n) {
  // Exact sum of logs for n <= 400000 via Stirling for huge n, direct loop for exact small/medium
  if (n <= 1) return 0;
  if (n <= 2000) {
    let s = 0;
    for (let i = 2; i <= n; i++) s += Math.log(i);
    return s;
  }
  return n * Math.log(n) - n + 0.5 * Math.log(2 * Math.PI * n) + 1 / (12 * n) - 1 / (360 * n * n * n);
}

/** Exact log-domain binomial upper tail P(X <= c | n, failProb = 1 - p) */
export function binomialFailureCdf(n, c, pSuccess) {
  if (pSuccess >= 1) return c >= 0 ? 1 : 0;
  if (pSuccess <= 0) return c >= n ? 1 : 0;
  const q = 1 - pSuccess;
  const logN = logFactorial(n);
  let total = 0;
  for (let k = 0; k <= Math.min(c, n); k++) {
    const logProb = logN - logFactorial(k) - logFactorial(n - k) + k * Math.log(q) + (n - k) * Math.log(pSuccess);
    total += Math.exp(logProb);
  }
  return Math.min(1, total);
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
  if (!(targetRate > 0 && targetRate < 1)) throw new Error("INVALID_TARGET_RATE");
  if (!Number.isInteger(maxFailures) || maxFailures < 0) throw new Error("INVALID_MAX_FAILURES");
  if (maxFailures === 0) {
    return Math.ceil(Math.log(alpha) / Math.log(targetRate));
  }
  let lo = maxFailures + 1;
  let hi = Math.max(lo * 2, Math.ceil((Math.log(alpha) / Math.log(targetRate)) * (maxFailures + 3)));
  while (binomialFailureCdf(hi, maxFailures, targetRate) > alpha) hi *= 2;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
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
  if (!Number.isInteger(trials) || trials <= 0) return 0;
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
    this.maxAttempts = maxAttempts;
    this.maxStrata = maxStrata;
    this.reset();
  }
  reset() {
    this.firstAttempts = [];
    this.negativeAttempts = [];
    this.layerCounts = Object.create(null);
    for (const k of FAILURE_LAYERS) this.layerCounts[k] = 0;
    this.strata = new Set();
  }

  recordLayerEvent(layer) {
    if (typeof layer !== "string" || !FAILURE_LAYER_SET.has(layer)) return false;
    this.layerCounts[layer] = (this.layerCounts[layer] ?? 0) + 1;
    return true;
  }

  recordFirstAttempt({
    outcome,
    e2eCommitted = outcome === "PASS",
    rescanNeeded = outcome !== "PASS",
    latencyMs = null,
    failureLayer = null,
    stratumKey = null,
  }) {
    if (!["PASS", "NO_READ", "MISREAD"].includes(outcome)) throw new Error(`INVALID_OUTCOME:${outcome}`);
    if (this.firstAttempts.length >= this.maxAttempts) this.firstAttempts.shift();
    this.firstAttempts.push({ outcome, e2eCommitted: Boolean(e2eCommitted), rescanNeeded: Boolean(rescanNeeded), latencyMs });
    if (failureLayer) this.recordLayerEvent(failureLayer);
    if (typeof stratumKey === "string" && stratumKey.length > 0 && stratumKey.length <= 128 && this.strata.size < this.maxStrata) {
      this.strata.add(stratumKey);
    }
  }

  /** Records a negative-test attempt (wrong label/barcode presented); accepted=true means False Acceptance */
  recordNegativeAttempt({ falseAccepted = false } = {}) {
    if (this.negativeAttempts.length >= this.maxAttempts) this.negativeAttempts.shift();
    this.negativeAttempts.push({ falseAccepted: Boolean(falseAccepted) });
  }

  computeKpis({ confidenceAlpha = 0.05 } = {}) {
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
      strataObserved: this.strata.size,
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
      fprrOneSidedLcl95: n ? clopperPearsonLowerBound(n, n - pass, confidenceAlpha) : 0,
      negativeTestsTotal: negTotal,
      negativeTestsFalseAccepted: negAccepted,
      failureLayers: { ...this.layerCounts },
    };
  }
}
