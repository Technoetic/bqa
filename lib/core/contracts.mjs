/**
 * Opt-in offline verification/observation contracts (v0.3.0).
 * Four structural patterns adapted from public OpenAPI contracts (BioQ v1.0.0,
 * AstroQ v1.25.1) to BQA's local, offline data:
 *   1. buildMatchedControlSample  - seed-reproducible matched control plan
 *   2. queryMultiLayerStatus      - multi-layer status with failed !== miss
 *   3. detectLayerDisagreement    - unexplained first-pass read-rate drop signal
 *   4. checkReaderFreshness       - offline freshness gate + generation ladder
 *
 * No BioQ/AstroQ data, models, catalogs or network APIs are used or called.
 * These are observational contracts; they never replace physical ISO grading
 * or prove causality.
 */

import {
  BQA_ENGINE_VERSION,
  GS1_RELEASE_DEFAULT,
} from "./profiles.mjs";
import {
  clopperPearsonLowerBound,
  clopperPearsonMinSamples,
} from "./telemetry.mjs";

function contractPrng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function fprrStats(items, allowBounds) {
  const n = items.length;
  const pass = items.filter((a) => a.outcome === "PASS").length;
  return {
    n,
    pass,
    fprr: n ? Number((pass / n).toFixed(6)) : null,
    lcl95: n && allowBounds ? clopperPearsonLowerBound(n, n - pass) : null,
  };
}

function record(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function covariatesFromAttempt(attempt, matchKeys) {
  if (Object.hasOwn(attempt, "covariates")) {
    if (attempt.covariates == null) return { reason: "missingCovariates" };
    if (!record(attempt.covariates)) return { reason: "invalidCovariates" };
    return { values: attempt.covariates, source: "explicit" };
  }
  // Legacy "|" encoding is only interpretable when its arity matches
  // exactly. Never concatenate extras, invent "na", or infer numeric types.
  if (attempt.stratumKey == null || attempt.stratumKey === "") return { reason: "missingCovariates" };
  if (typeof attempt.stratumKey !== "string") return { reason: "invalidCovariates" };
  const parts = attempt.stratumKey.split("|");
  if (parts.length !== matchKeys.length) return { reason: "ambiguousLegacyStratum" };
  return { values: Object.fromEntries(matchKeys.map((key, i) => [key, parts[i]])), source: "legacy" };
}

function matchedBucket(attempt, matchKeys, tolerances) {
  const parsed = covariatesFromAttempt(attempt, matchKeys);
  if (parsed.reason) return parsed;
  const parts = [];
  const entries = [];
  for (const key of matchKeys) {
    const value = Object.hasOwn(parsed.values, key) ? parsed.values[key] : undefined;
    if (value == null || (typeof value === "string" && !value.trim())) return { reason: "missingCovariates" };
    if (typeof value === "number" && Number.isFinite(value)) {
      if (Object.hasOwn(tolerances, key)) {
        const bin = Math.round(value / tolerances[key]);
        if (!Number.isSafeInteger(bin)) return { reason: "invalidCovariates" };
        parts.push([key, "number-bin", bin]);
      } else {
        parts.push([key, "number", value]);
      }
    } else if (typeof value === "string" || typeof value === "boolean") {
      parts.push([key, typeof value, value]);
    } else {
      return { reason: "invalidCovariates" };
    }
    entries.push([key, value]);
  }
  // A structured array encodes field boundaries, value types and bucket
  // representation; delimiter strings and numeric literals cannot collide.
  return { key: JSON.stringify(parts), covariates: Object.fromEntries(entries), source: parsed.source };
}

// These are caller-supplied opaque physical identities, not payload/GTIN.
// A numeric identifier and its exact decimal-string form denote the same ID;
// distinct aliases on a row are reserved together. Never emit the IDs.
function matchedIdentities(attempt, fields) {
  const ids = new Set();
  let invalid = false;
  for (const field of fields) {
    if (!Object.hasOwn(attempt, field) || attempt[field] == null) continue;
    const value = attempt[field];
    if ((typeof value === "string" && !!value && value.trim() === value && value.length <= 256) ||
        (typeof value === "number" && Number.isSafeInteger(value))) {
      ids.add(String(value));
    } else {
      invalid = true;
    }
  }
  return { ids, invalid };
}

function repeatedIdentityRows(rows, field) {
  const owners = new Map();
  rows.forEach((row, idx) => {
    for (const id of row[field].ids) {
      if (!owners.has(id)) owners.set(id, []);
      owners.get(id).push(idx);
    }
  });
  const duplicates = new Set();
  for (const indices of owners.values()) {
    if (indices.length > 1) for (const idx of indices) duplicates.add(idx);
  }
  return duplicates;
}

/**
 * Deterministic matched-control sample plan.
 * @param {object|Array} trackerSnapshot BarcodeTelemetryTracker or {firstAttempts|attempts:[{stratumKey,outcome,arm?,covariates?,eventId?,labelId?}]}
 * @param {object} [options]
 * @returns {object} descriptive plan with counts, FPRR and coverage (no physical IDs/payloads)
 * Only an explicit independent-representative-sampling declaration, complete
 * unique physical identities and clean explicit-arm rows permit conditional
 * one-sided Clopper-Pearson bounds. Matching itself proves neither assumption.
 */
export function buildMatchedControlSample(trackerSnapshot, {
  seed = 42,
  matchKeys = ["printerProfileId", "moduleDots", "symbology", "contrastBucket", "skewBucket"],
  tolerances = {},
  nPerKey = 3,
  treatmentArm = "treatment",
  controlArm = "control",
  assumeIndependentRepresentativeObservations = false,
} = {}) {
  const attempts = Array.isArray(trackerSnapshot)
    ? trackerSnapshot
    : (trackerSnapshot?.firstAttempts ?? trackerSnapshot?.attempts);
  if (!Array.isArray(attempts) || !Number.isSafeInteger(nPerKey) || nPerKey < 1) {
    throw new Error("INVALID_CONTROL_SNAPSHOT");
  }
  if (!Number.isFinite(seed)) throw new Error("INVALID_CONTROL_SEED");
  if (!Array.isArray(matchKeys) || !matchKeys.length ||
      Array.from(matchKeys).some(k => typeof k !== "string" || !k.trim()) ||
      new Set(matchKeys).size !== matchKeys.length ||
      !record(tolerances) || Object.keys(tolerances).some(k =>
        !matchKeys.includes(k) || !Number.isFinite(tolerances[k]) || tolerances[k] <= 0) ||
      typeof treatmentArm !== "string" || !treatmentArm.trim() ||
      typeof controlArm !== "string" || !controlArm.trim() || treatmentArm === controlArm ||
      typeof assumeIndependentRepresentativeObservations !== "boolean") {
    throw new Error("INVALID_CONTROL_OPTIONS");
  }

  const rows = Array.from(attempts, attempt => ({
    attempt,
    event: matchedIdentities(record(attempt) ? attempt : {}, ["eventId", "triggerId"]),
    label: matchedIdentities(record(attempt) ? attempt : {}, ["labelId", "physicalLabelId"]),
  }));
  // Detect duplicates before eligibility filtering. A valid row cannot
  // launder a colliding identity by hiding its duplicate in an invalid row.
  const duplicateEvents = repeatedIdentityRows(rows, "event");
  const duplicateLabels = repeatedIdentityRows(rows, "label");
  const exclusions = {
    invalidRows: 0, invalidOutcomes: 0, unknownArms: 0, invalidIdentities: 0,
    duplicateIdentities: 0, missingCovariates: 0, invalidCovariates: 0,
    ambiguousLegacyStratum: 0,
  };
  const buckets = new Map();
  let eligible = 0;
  let legacyTreatmentArmRows = 0;
  let legacyStratumRows = 0;
  let missingEventIdRows = 0;
  let missingLabelIdRows = 0;
  rows.forEach(({attempt, event, label}, idx) => {
    if (!record(attempt)) { exclusions.invalidRows++; return; }
    if (duplicateEvents.has(idx) || duplicateLabels.has(idx)) { exclusions.duplicateIdentities++; return; }
    if (event.invalid || label.invalid) { exclusions.invalidIdentities++; return; }
    if (!["PASS", "NO_READ", "MISREAD", "UNVERIFIED"].includes(attempt.outcome)) { exclusions.invalidOutcomes++; return; }
    const armAbsent = !Object.hasOwn(attempt, "arm");
    const arm = armAbsent ? treatmentArm : attempt.arm;
    if (arm !== controlArm && arm !== treatmentArm) { exclusions.unknownArms++; return; }
    const parsed = matchedBucket(attempt, matchKeys, tolerances);
    if (parsed.reason) { exclusions[parsed.reason]++; return; }
    if (!buckets.has(parsed.key)) buckets.set(parsed.key, { covariates: parsed.covariates, treatment: [], control: [] });
    buckets.get(parsed.key)[arm === controlArm ? "control" : "treatment"].push({ idx, attempt });
    eligible++;
    if (armAbsent) legacyTreatmentArmRows++;
    if (parsed.source === "legacy") legacyStratumRows++;
    if (!event.ids.size) missingEventIdRows++;
    if (!label.ids.size) missingLabelIdRows++;
  });

  const confidenceReasons = [];
  if (!assumeIndependentRepresentativeObservations) confidenceReasons.push("INDEPENDENT_REPRESENTATIVE_SAMPLING_NOT_DECLARED");
  if (missingEventIdRows || missingLabelIdRows) confidenceReasons.push("PHYSICAL_IDENTITIES_INCOMPLETE");
  if (eligible !== rows.length) confidenceReasons.push("EXCLUDED_ROWS");
  if (legacyTreatmentArmRows) confidenceReasons.push("ARMS_NOT_EXPLICIT");
  if (!eligible) confidenceReasons.push("NO_ELIGIBLE_ROWS");
  if (![...buckets.values()].some(b => b.treatment.length && b.control.length)) confidenceReasons.push("NO_COMPARABLE_BUCKETS");
  const allowBounds = confidenceReasons.length === 0;
  const rnd = contractPrng(seed);
  const orderedKeys = [...buckets.keys()].sort();
  const plan = [];
  let treatmentTotal = 0;
  let controlSelectedTotal = 0;
  let controlAvailableTotal = 0;
  let unmatchedTreatment = 0;
  let unmatchedControl = 0;
  let matchedControlSelected = 0;
  let matchedControlAvailable = 0;
  let matchedTreatment = 0;
  for (const key of orderedKeys) {
    const bucket = buckets.get(key);
    const controls = bucket.control.slice();
    // Fisher-Yates shuffle with the seeded PRNG (deterministic per seed).
    for (let i = controls.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [controls[i], controls[j]] = [controls[j], controls[i]];
    }
    // Retain legacy control-only sample selection, while explicitly marking
    // buckets that have no comparison counterpart.
    const selected = controls.slice(0, nPerKey);
    const comparisonEligible = !!(bucket.treatment.length && bucket.control.length);
    const treatmentStats = fprrStats(bucket.treatment.map((x) => x.attempt), allowBounds && comparisonEligible);
    const controlStats = fprrStats(selected.map((x) => x.attempt), allowBounds && comparisonEligible);
    plan.push({
      bucketKey: key,
      covariates: bucket.covariates,
      comparisonEligible,
      unmatchedTreatment: bucket.control.length ? 0 : bucket.treatment.length,
      unmatchedControl: bucket.treatment.length ? 0 : bucket.control.length,
      treatment: treatmentStats,
      control: {
        available: bucket.control.length,
        selected: selected.length,
        unselected: bucket.control.length - selected.length,
        ...controlStats,
      },
      selectedControlIndices: selected.map((x) => x.idx),
    });
    treatmentTotal += treatmentStats.n;
    controlSelectedTotal += controlStats.n;
    controlAvailableTotal += bucket.control.length;
    if (comparisonEligible) {
      matchedTreatment += treatmentStats.n;
      matchedControlSelected += controlStats.n;
      matchedControlAvailable += bucket.control.length;
    } else {
      unmatchedTreatment += treatmentStats.n;
      unmatchedControl += bucket.control.length;
    }
  }
  return {
    method: "observed-matched-control-plan",
    analysisVersion: 2,
    seed,
    matchKeys,
    tolerances,
    nPerKey,
    buckets: plan,
    totals: {
      buckets: plan.length,
      treatment: treatmentTotal,
      controlSelected: controlSelectedTotal,
      controlAvailable: controlAvailableTotal,
      matchedTreatment,
      matchedControlSelected,
      matchedControlAvailable,
      unmatchedTreatment,
      unmatchedControl,
      controlUnselected: controlAvailableTotal - controlSelectedTotal,
    },
    coverage: {
      providedRows: rows.length,
      eligibleRows: eligible,
      excludedRows: rows.length - eligible,
      exclusions,
      duplicateEventIdRows: duplicateEvents.size,
      duplicateLabelIdRows: duplicateLabels.size,
      missingEventIdRows,
      missingLabelIdRows,
      legacyTreatmentArmRows,
      legacyStratumRows,
    },
    confidence: {
      status: allowBounds ? "conditional_declared_sampling" : "descriptive_only",
      reasons: confidenceReasons,
      independenceVerified: false,
      representativenessVerified: false,
    },
    payloadOmitted: true,
    causalClaim: false,
    notice: "관측 비교 계획이며 인과 증명이 아님. 물리 식별자와 원본 페이로드 필드는 출력하지 않음. 매칭에 지정한 공변량은 출력되므로 비민감 값만 사용. 가정에 따른 구간은 독립성 또는 대표성의 입증이 아님.",
  };
}

/**
 * Multi-layer lookup status. Failed/timeout/error/unavailable layers are never
 * merged into "miss". `absentEverywhereProven` is true only when every
 * applicable layer answered and every answer was "miss".
 *
 * @param {object} req { payloadDigest, gtin?, labelId?, layers }
 *   layers: array of { name, claimType?, query(ctx) } or object map name -> fn/object
 */
export function queryMultiLayerStatus({ payloadDigest, gtin = null, labelId = null, layers = {} } = {}) {
  if (typeof payloadDigest !== "string" || payloadDigest.trim() === "") {
    throw new Error("INVALID_PAYLOAD_DIGEST");
  }
  const defs = Array.isArray(layers)
    ? layers.map((l) => [l?.name ?? l?.layer ?? "unnamed", l ?? {}])
    : Object.entries(layers ?? {}).map(([name, v]) => [name, typeof v === "function" ? { query: v } : (v ?? {})]);
  const STATUS_ALIASES = {
    hit: "hit", answered: "hit", found: "hit",
    miss: "miss", not_found: "miss",
    unavailable: "unavailable", failed: "unavailable", fail: "unavailable",
    timeout: "timeout",
    error: "error",
    not_applicable: "not_applicable", na: "not_applicable",
  };
  const normalized = [];
  for (const [name, def] of defs) {
    const claimType = def.claimType ?? "same_bytes";
    let raw;
    if (typeof def.query === "function") {
      try {
        raw = def.query({ payloadDigest, gtin, labelId });
        if (raw && typeof raw.then === "function") {
          raw = { status: "error", reason: "ASYNC_LAYER_NOT_SUPPORTED" };
        }
      } catch (err) {
        raw = { status: "error", reason: err instanceof Error ? err.message : String(err) };
      }
    } else {
      raw = { status: def.status, reason: def.reason };
    }
    const rawStatus = typeof raw === "string" ? raw : raw?.status;
    const status = STATUS_ALIASES[String(rawStatus).toLowerCase()] ?? null;
    if (!status) {
      normalized.push({ name, claimType, status: "error", answered: false, reason: `UNKNOWN_STATUS:${String(rawStatus)}` });
      continue;
    }
    const entry = { name, claimType, status, answered: status === "hit" || status === "miss" };
    const reason = typeof raw === "object" ? raw.reason : undefined;
    if (reason != null) entry.reason = String(reason);
    normalized.push(entry);
  }
  const applicable = normalized.filter((l) => l.status !== "not_applicable");
  const answered = applicable.filter((l) => l.answered);
  const hits = applicable.filter((l) => l.status === "hit").length;
  const misses = applicable.filter((l) => l.status === "miss").length;
  const failedLayers = applicable.filter((l) => !l.answered);
  const complete = applicable.length > 0 && answered.length === applicable.length;
  const absentEverywhereProven = complete && hits === 0 && misses === applicable.length;
  return {
    ok: true,
    payloadDigest,
    gtin,
    labelId,
    complete,
    partial: !complete && answered.length > 0,
    absentEverywhereProven,
    summary: {
      total: normalized.length,
      applicable: applicable.length,
      answered: answered.length,
      hit: hits,
      miss: misses,
      failed: failedLayers.length,
      notApplicable: normalized.length - applicable.length,
    },
    layers: normalized,
    limitation: "실패·시간초과·미분석 레이어는 없음(miss)으로 합치지 않음.",
  };
}

/**
 * Detects an unexplained first-pass read-rate drop between strata that share
 * the same covariates (e.g., shift/printer comparison within identical module
 * dots, contrast and skew buckets). Failed=miss separation and the exact
 * Clopper-Pearson lower bound are reused. Returns isIsoGrade:false always.
 *
 * @param {object} tracker BarcodeTelemetryTracker or {strata:[...], failureLayers?}
 */
function _ctLogChoose(n, k) {
  if (k < 0 || k > n) return -Infinity;
  let res = 0;
  const m = Math.min(k, n - k);
  for (let i = 1; i <= m; i++) {
    res += Math.log(n - m + i) - Math.log(i);
  }
  return res;
}

/**
 * Exact one-sided Fisher's exact test p-value for H0: p_higher <= p_lower
 * given 2x2 table (passH, failH) vs (passL, failL).
 */
function _ctFisherOneSidedP(passH, failH, passL, failL) {
  const nH = passH + failH;
  const nL = passL + failL;
  const N = nH + nL;
  const K = passH + passL;
  if (N === 0 || nH === 0 || nL === 0) return 1;
  const denom = _ctLogChoose(N, nH);
  const kMax = Math.min(nH, K);
  let p = 0;
  for (let x = passH; x <= kMax; x++) {
    const other = K - x;
    if (other < 0 || other > nL) continue;
    p += Math.exp(_ctLogChoose(K, x) + _ctLogChoose(N - K, nH - x) - denom);
  }
  return Math.min(1, Math.max(0, Number(p.toFixed(10))));
}

/**
 * Holm (1979) sequentially rejective step-down FWER adjustment.
 * Returns adjusted p-values in the original index order.
 */
export function holmBonferroniAdjust(pValues) {
  if (!Array.isArray(pValues)) throw new Error("INVALID_PVALUES");
  const m = pValues.length;
  if (m === 0) return [];
  const indexed = pValues.map((p, idx) => ({ p: Number.isFinite(p) ? Math.min(1, Math.max(0, p)) : 1, idx }));
  indexed.sort((a, b) => a.p - b.p || a.idx - b.idx);
  const adjusted = new Array(m);
  let runningMax = 0;
  for (let k = 0; k < m; k++) {
    const raw = (m - k) * indexed[k].p;
    runningMax = Math.min(1, Math.max(runningMax, raw));
    adjusted[indexed[k].idx] = Number(runningMax.toFixed(10));
  }
  return adjusted;
}

export function detectLayerDisagreement(tracker, {
  confidenceAlpha = 0.05,
  minPerStratum = null,
  covariates = null,
  targetRate = 0.9,
  covariateKey = null,
  holmCorrection = false,
  permutationTrials = 0,
  seed = 42,
} = {}) {
  const kpis = typeof tracker?.computeKpis === "function" ? tracker.computeKpis({ confidenceAlpha }) : tracker;
  if (!Array.isArray(kpis?.strata)) throw new Error("INVALID_TRACKER_SNAPSHOT");
  if (!Number.isFinite(confidenceAlpha) || confidenceAlpha <= 0 || confidenceAlpha >= 1) throw new Error("INVALID_ALPHA");
  if (!Number.isInteger(permutationTrials) || permutationTrials < 0 || permutationTrials > 5000) {
    throw new Error("INVALID_PERMUTATION_TRIALS");
  }
  const minSamples = minPerStratum ?? clopperPearsonMinSamples(targetRate, 0, confidenceAlpha);
  if (!Number.isInteger(minSamples) || minSamples < 1) throw new Error("INVALID_MIN_PER_STRATUM");

  const parsed = [];
  const excluded = [];
  for (const row of kpis.strata) {
    if (!Number.isSafeInteger(row.total) || row.total < 0) continue;
    const n = row.total;
    const pass = row.pass ?? 0;
    const fprr = n ? Number((pass / n).toFixed(6)) : 0;
    const lcl95 = n ? clopperPearsonLowerBound(n, n - pass, confidenceAlpha) : 0;
    if (n < minSamples) {
      excluded.push({ stratumKey: row.stratumKey, reason: "INSUFFICIENT_SAMPLES", total: n, minSamples });
      continue;
    }
    const key = covariateKey ? covariateKey(row.stratumKey)
      : defaultCovariateKey(row.stratumKey, covariates);
    parsed.push({ stratumKey: row.stratumKey, covariateGroup: key, total: n, pass, fprr, lcl95, row });
  }

  const groups = new Map();
  for (const item of parsed) {
    if (!groups.has(item.covariateGroup)) groups.set(item.covariateGroup, []);
    groups.get(item.covariateGroup).push(item);
  }
  const rawPairs = [];
  const signals = [];
  let comparedPairs = 0;
  for (const [groupKey, items] of groups) {
    if (items.length < 2) continue;
    for (let i = 0; i < items.length; i++) {
      for (let j = i + 1; j < items.length; j++) {
        const a = items[i], b = items[j];
        if (a.fprr === b.fprr) continue;
        comparedPairs++;
        const higher = a.fprr > b.fprr ? a : b;
        const lower = a.fprr > b.fprr ? b : a;
        const pValue = (holmCorrection || permutationTrials > 0)
          ? _ctFisherOneSidedP(higher.pass, higher.total - higher.pass, lower.pass, lower.total - lower.pass)
          : null;
        const pairObj = {
          code: "UNEXPLAINED_READ_RATE_DROP",
          covariateGroup: groupKey,
          drop: Number((higher.fprr - lower.fprr).toFixed(6)),
          higher: { stratumKey: higher.stratumKey, total: higher.total, pass: higher.pass, fprr: higher.fprr, lcl95: higher.lcl95 },
          lower: { stratumKey: lower.stratumKey, total: lower.total, pass: lower.pass, fprr: lower.fprr, lcl95: lower.lcl95 },
          reason: "하위 stratum의 관측 판독률이 상위 stratum의 단측 LCL 아래",
          _lclTriggered: higher.lcl95 > lower.fprr,
          _pValue: pValue,
        };
        rawPairs.push(pairObj);
        if (!holmCorrection && pairObj._lclTriggered) {
          const { _lclTriggered, _pValue, ...clean } = pairObj;
          signals.push(permutationTrials > 0 ? { ...clean, pValue: _pValue } : clean);
        }
      }
    }
  }

  let suppressedByHolm = 0;
  if (holmCorrection && rawPairs.length > 0) {
    const holmP = holmBonferroniAdjust(rawPairs.map((p) => p._pValue));
    for (let i = 0; i < rawPairs.length; i++) {
      const p = rawPairs[i];
      const adj = holmP[i];
      if (p._lclTriggered && adj <= confidenceAlpha) {
        const { _lclTriggered, _pValue, ...clean } = p;
        signals.push({ ...clean, pValue: _pValue, holmAdjustedP: adj, holmSignificant: true });
      } else if (p._lclTriggered) {
        suppressedByHolm++;
      }
    }
  }

  let permutationNull = null;
  if (permutationTrials > 0) {
    const rnd = contractPrng(seed);
    const observedMaxDrop = rawPairs.length ? Math.max(...rawPairs.map((p) => p.drop)) : 0;
    const nullDrops = [];
    for (let t = 0; t < permutationTrials; t++) {
      let maxDrop = 0;
      for (const items of groups.values()) {
        if (items.length < 2) continue;
        const totalN = items.reduce((s, x) => s + x.total, 0);
        const totalPass = items.reduce((s, x) => s + x.pass, 0);
        // Hypergeometric sequential draw without replacement across strata in the same covariate group
        let remN = totalN;
        let remPass = totalPass;
        let minRate = 1;
        let maxRate = 0;
        for (const item of items) {
          let drawnPass = 0;
          for (let k = 0; k < item.total; k++) {
            if (rnd() * remN < remPass) {
              drawnPass++;
              remPass--;
            }
            remN--;
          }
          const rate = item.total ? drawnPass / item.total : 0;
          if (rate < minRate) minRate = rate;
          if (rate > maxRate) maxRate = rate;
        }
        const diff = maxRate - minRate;
        if (diff > maxDrop) maxDrop = diff;
      }
      nullDrops.push(maxDrop);
    }
    nullDrops.sort((a, b) => a - b);
    const meanMaxDrop = nullDrops.reduce((a, b) => a + b, 0) / nullDrops.length;
    const p95Idx = Math.min(nullDrops.length - 1, Math.floor(0.95 * nullDrops.length));
    const geCount = nullDrops.filter((d) => d >= observedMaxDrop - 1e-12).length;
    permutationNull = {
      trials: permutationTrials,
      seed,
      observedMaxDrop: Number(observedMaxDrop.toFixed(6)),
      meanMaxDrop: Number(meanMaxDrop.toFixed(6)),
      p95MaxDrop: Number(nullDrops[p95Idx].toFixed(6)),
      empiricalP: Number(((geCount + 1) / (permutationTrials + 1)).toFixed(6)),
      means: "Permutation null distribution of maximum within-covariate drop under equal-rate H0.",
    };
  }

  return {
    signals,
    isIsoGrade: false,
    notice: "관측 이상 신호이며 실물 ISO 등급 대체가 아님",
    confidenceAlpha,
    minPerStratum: minSamples,
    comparedPairs,
    ...(holmCorrection ? { holmCorrection: true, suppressedByHolm } : {}),
    ...(permutationNull ? { permutationNull } : {}),
    evaluatedStrata: parsed.map((p) => ({
      stratumKey: p.stratumKey, covariateGroup: p.covariateGroup, total: p.total, pass: p.pass, fprr: p.fprr, lcl95: p.lcl95,
    })),
    excluded,
    failureLayers: kpis.failureLayers ?? null,
  };
}

function defaultCovariateKey(stratumKey, covariates) {
  const key = String(stratumKey);
  if (typeof covariates === "function") return covariates(key);
  const segs = key.split("|");
  if (Array.isArray(covariates) && covariates.length > 0 && covariates.every((c) => Number.isInteger(c))) {
    return covariates.map((i) => segs[i] ?? "").join("|");
  }
  if (Array.isArray(covariates) && covariates.length > 0 && covariates.every((c) => typeof c === "string") &&
      segs.some((s) => s.includes("="))) {
    const map = Object.fromEntries(segs.map((s) => {
      const idx = s.indexOf("=");
      return idx > 0 ? [s.slice(0, idx), s.slice(idx + 1)] : [s, ""];
    }));
    return covariates.map((k) => `${k}=${map[k] ?? ""}`).join("|");
  }
  // Default: all pipe segments except the last are covariates; the last segment
  // is the compared dimension (e.g. shift/printer). "P1|SHIFT1" -> covariate "P1".
  return segs.length > 1 ? segs.slice(0, -1).join("|") : segs[0];
}

const FRESHNESS_LAYERS = Object.freeze([
  {
    name: "embeddedReader", version: "zxing-wasm 3.1.9",
    detail: "commit 2c002980a06a7159f30965837ad8fe91ce060101", maxAgeHours: 2160,
    aliases: ["reader"],
  },
  {
    name: "gs1Release", version: GS1_RELEASE_DEFAULT,
    detail: "GS1 General Specifications", maxAgeHours: 8760,
    aliases: ["gs1"],
  },
  {
    name: "profileGeneration", version: "1.0.0",
    detail: `printer profiles + SST presets (GS1 ${GS1_RELEASE_DEFAULT})`, maxAgeHours: 8760,
    aliases: ["profiles", "profilesAndPresets"],
  },
  {
    name: "gs1OracleFixture", version: "b8c559a796b82f95343aa1769c383ac3debccab4/d8d212a56f1c11d50fdd1a43ed6bb5176f64554e",
    detail: "GS1 Barcode Syntax Engine oracle fixture pins", maxAgeHours: 8760,
    aliases: ["oracle", "gs1Oracle"],
  },
  {
    name: "standards", version: "ISO/IEC 15416:2025, 15415:2024, 29158:2025, 16022:2024, 18004:2024",
    detail: "edition references bundled in docs/standards-and-math.md", maxAgeHours: 8760,
    aliases: ["isoStandards"],
  },
  {
    name: "engineLabel", version: BQA_ENGINE_VERSION,
    detail: "BQA engine and embedded label version", maxAgeHours: 2160,
    aliases: ["engine", "dbLabel"],
  },
]);

/**
 * Structured generation ladder (0.1.0 -> 0.2.0 -> 0.2.1) from docs/verification.md.
 * Synthetic fixture results only.
 */
export function generationLadder() {
  const generations = [
    {
      version: "0.1.0",
      standard: { clean: { correct: 30, total: 90 }, degraded: { correct: 326, total: 1170 } },
      extended: null,
      notes: "baseline default path (Code 128 focused)",
    },
    {
      version: "0.2.0",
      standard: { clean: { correct: 90, total: 90 }, degraded: { correct: 981, total: 1170 } },
      extended: { clean: { correct: 96, total: 96 }, degraded: { correct: 1091, total: 1248 } },
      notes: "embedded ZXing-C++ verification and recognition cascade",
    },
    {
      version: "0.2.1",
      standard: { clean: { correct: 90, total: 90 }, degraded: { correct: 981, total: 1170 } },
      extended: { clean: { correct: 96, total: 96 }, degraded: { correct: 1091, total: 1248 } },
      notes: "GS1 syntax oracle cross-check: 30 synthetic cases / 60 verdicts; zero runtime dependency unchanged",
      oracleCrossCheck: { cases: 30, verdicts: 60, sameDecision: 23, differences: 7 },
    },
  ];
  const rateDiff = (a, b) => (a && b ? Number((b.correct / b.total - a.correct / a.total).toFixed(4)) : null);
  const pairs = [
    {
      from: "0.1.0", to: "0.2.0", bothLoaded: true, comparable: true,
      deltas: {
        standardCleanRate: rateDiff(generations[0].standard.clean, generations[1].standard.clean),
        standardDegradedRate: rateDiff(generations[0].standard.degraded, generations[1].standard.degraded),
        standardCleanCorrect: 60,
        standardDegradedCorrect: 655,
      },
    },
    {
      from: "0.2.0", to: "0.2.1", bothLoaded: true, comparable: true,
      deltas: { standardCleanRate: 0, standardDegradedRate: 0, extendedDegradedRate: 0, standardDegradedCorrect: 0 },
      basis: "oracle cross-check added; benchmark fixture unchanged",
    },
  ];
  return {
    source: "docs/verification.md",
    generations,
    pairs,
    notice: "합성 시험 수치는 현장 첫 판독률이나 인증이 아님",
  };
}

/**
 * Offline reader/standard/profile freshness gate. No network or auto-download:
 * statuses are fresh | stale | unknown based only on hostFacts timestamps and
 * observed versions. `strict: true` blocks when any layer is stale or unknown.
 */
export function checkReaderFreshness({
  now = Date.now(),
  hostFacts = {},
  strict = false,
  maxAgeHours = null,
} = {}) {
  if (!Number.isFinite(now)) throw new Error("INVALID_NOW");
  const layers = [];
  for (const layer of FRESHNESS_LAYERS) {
    let fact = hostFacts?.[layer.name];
    if (fact == null) {
      for (const alias of layer.aliases) {
        if (hostFacts?.[alias] != null) { fact = hostFacts[alias]; break; }
      }
    }
    if (fact == null) fact = hostFacts?.layers?.[layer.name] ?? null;
    const entry = {
      layer: layer.name,
      version: layer.version,
      detail: layer.detail,
      status: "unknown",
      ageHours: null,
      maxAgeHours: layer.maxAgeHours,
      source: fact ? "hostFacts" : "bundled",
    };
    if (fact && typeof fact === "object") {
      const observed = fact.observedVersion ?? fact.buildId ?? fact.release ?? (typeof fact.version === "string" ? fact.version : null);
      const tsRaw = fact.retrievedAt ?? fact.publishedAt ?? fact.checkedAt ?? fact.observedAt ?? null;
      if (tsRaw != null) {
        const ts = Date.parse(tsRaw);
        if (!Number.isFinite(ts)) {
          entry.reason = "INVALID_TIMESTAMP";
        } else {
          entry.ageHours = Number(Math.max(0, (now - ts) / 3_600_000).toFixed(2));
          entry.maxAgeHours = fact.maxAgeHours ?? (maxAgeHours && typeof maxAgeHours === "object" ? maxAgeHours[layer.name] : null) ?? maxAgeHours ?? layer.maxAgeHours;
        }
      }
      if (observed != null) entry.observedVersion = String(observed);
      const drift = observed != null && layer.version && String(observed) !== layer.version;
      if (drift) {
        entry.status = "stale";
        entry.reason = "VERSION_DRIFT";
      } else if (entry.ageHours != null) {
        entry.status = entry.ageHours <= entry.maxAgeHours ? "fresh" : "stale";
        if (entry.status === "stale") entry.reason = "AGE_EXCEEDED";
      } else if (!entry.reason) {
        entry.status = "unknown";
        entry.reason = "NO_TIMESTAMP";
      }
    } else if (fact == null) {
      entry.reason = "NO_HOST_FACT";
    }
    layers.push(entry);
  }
  const staleLayers = layers.filter((l) => l.status === "stale").map((l) => l.layer);
  const unknownLayers = layers.filter((l) => l.status === "unknown").map((l) => l.layer);
  const backend = {
    status: typeof globalThis.WebAssembly !== "undefined" ? "wasm" : "unavailable",
    wasmAvailable: typeof globalThis.WebAssembly !== "undefined",
    readerLoaded: hostFacts?.readerLoaded ?? hostFacts?.backend?.readerLoaded ?? null,
  };
  return {
    checkedAt: new Date(now).toISOString(),
    strict: Boolean(strict),
    layers,
    staleLayers,
    unknownLayers,
    gate: {
      mode: strict ? "block" : "warn",
      blocked: Boolean(strict) && (staleLayers.length > 0 || unknownLayers.length > 0),
    },
    backend,
    generationLadder: generationLadder(),
    networkCalls: 0,
    notice: "자동 다운로드·네트워크 갱신 없음. strict:true일 때만 stale/unknown 레이어가 승인을 막음(기본 warn).",
  };
}

/**
 * Pre-print readiness reliability gate conceptually informed by BioQ `/abag_reliability`
 * and `/chembl_potency` censored-measurement separation.
 * Evaluates historical physical verifier or stress observations for a
 * `(printerProfileId, symbology, moduleDots, labelSpecId)` tuple BEFORE printing.
 * Censored/incomplete records (timeout, blur, unverified) are reported separately and
 * never pooled into exact pass rates or mean ISO grades.
 */
export function assessPrintReadiness(request = {}, historyRecords = [], {
  minRecords = 5,
  reliableGrade = 2.5,
  partialGrade = 1.5,
  reliablePassRate = 0.98,
  partialPassRate = 0.90,
} = {}) {
  if (!request || typeof request !== "object") throw new Error("INVALID_READINESS_REQUEST");
  if (!Array.isArray(historyRecords)) throw new Error("INVALID_HISTORY_RECORDS");

  const key = {
    printerProfileId: request.printerProfileId ?? null,
    symbology: request.symbology ?? null,
    moduleDots: request.moduleDots ?? null,
    labelSpecId: request.labelSpecId ?? null,
  };

  const matched = historyRecords.filter((r) => {
    if (!r || typeof r !== "object") return false;
    if (key.printerProfileId && r.printerProfileId && r.printerProfileId !== key.printerProfileId) return false;
    if (key.symbology && r.symbology && r.symbology !== key.symbology) return false;
    if (key.moduleDots != null && r.moduleDots != null && Number(r.moduleDots) !== Number(key.moduleDots)) return false;
    if (key.labelSpecId && r.labelSpecId && r.labelSpecId !== key.labelSpecId) return false;
    return true;
  });

  const exactRecords = [];
  const censoredRecords = [];
  for (const r of matched) {
    if (r.censored === true || r.status === "timeout" || r.status === "blur_rejected" || r.status === "incomplete") {
      censoredRecords.push(r);
    } else {
      exactRecords.push(r);
    }
  }

  const isoGrades = exactRecords
    .filter((r) => typeof r.overallGrade === "number" && Number.isFinite(r.overallGrade) && r.predicted !== true && r.isCertification !== false)
    .map((r) => r.overallGrade);
  const exactPasses = exactRecords.filter((r) => r.passed === true || r.outcome === "PASS" || (typeof r.overallGrade === "number" && r.overallGrade >= partialGrade)).length;
  const exactMisreads = exactRecords.filter((r) => r.outcome === "MISREAD" || (typeof r.misreads === "number" && r.misreads > 0)).length;

  const nExact = exactRecords.length;
  const passRate = nExact > 0 ? Number((exactPasses / nExact).toFixed(6)) : null;
  const meanIsoGrade = isoGrades.length > 0 ? Number((isoGrades.reduce((a, b) => a + b, 0) / isoGrades.length).toFixed(2)) : null;

  let verdict = "unmeasured";
  let informationValue = "none";
  if (nExact === 0) {
    verdict = "unmeasured";
    informationValue = censoredRecords.length > 0 ? "censored_only" : "none";
  } else if (exactMisreads > 0) {
    verdict = "unreliable";
    informationValue = "hard_block_misread";
  } else if (nExact < minRecords) {
    verdict = "partial";
    informationValue = "low_sample_preliminary";
  } else {
    const gradeOk = meanIsoGrade == null ? true : meanIsoGrade >= reliableGrade;
    const gradePartial = meanIsoGrade == null ? true : meanIsoGrade >= partialGrade;
    if (passRate >= reliablePassRate && gradeOk) {
      verdict = "reliable";
      informationValue = isoGrades.length >= minRecords ? "calibrated_verifier_backed" : "scan_history_backed";
    } else if (passRate >= partialPassRate && gradePartial) {
      verdict = "partial";
      informationValue = "marginal_tolerance";
    } else {
      verdict = "unreliable";
      informationValue = "below_threshold";
    }
  }

  return {
    key,
    verdict,
    informationValue,
    matchedRecords: matched.length,
    exactRecords: nExact,
    censoredRecords: censoredRecords.length,
    exactMisreads,
    passRate,
    meanIsoGrade,
    physicalIsoRecordCount: isoGrades.length,
    isCertification: false,
    means: "Pre-print historical readiness summary (reliable | partial | unreliable | unmeasured). Censored measurements are kept separate; synthetic predictions are excluded from meanIsoGrade.",
    caveat: "Historical readiness guides pre-print review and never substitutes for per-lot physical ISO/IEC 15426-1/-2 verification.",
  };
}

/**
 * 8-class generational comparison conceptually informed by AstroQ `/revisit` and `/revisit/ladder`.
 * Prevents aggregate score gains from hiding per-case regressions (`vanished`, `misread_introduced`).
 *
 * Each case entry shape: `{ id, verdict: "correct" | "miss" | "misread" | "flagged", beyondOlderReach?: boolean }`.
 */
export function classifyGenerationRevisit(olderCases = [], newerCases = [], {
  olderLabel = "older",
  newerLabel = "newer",
} = {}) {
  if (!Array.isArray(olderCases) || !Array.isArray(newerCases)) {
    throw new Error("INVALID_REVISIT_CASES");
  }
  const oldMap = new Map(olderCases.map((c) => [String(c.id), c]));
  const newMap = new Map(newerCases.map((c) => [String(c.id), c]));
  const allIds = [...new Set([...oldMap.keys(), ...newMap.keys()])].sort();

  const classes = {
    stable_pass: [],
    stable_miss: [],
    revealed: [],
    appeared: [],
    vanished: [],
    misread_introduced: [],
    misread_eliminated: [],
    flagged: [],
  };

  for (const id of allIds) {
    const o = oldMap.get(id);
    const n = newMap.get(id);
    if (!o || !n || o.verdict === "flagged" || n.verdict === "flagged") {
      classes.flagged.push({ id, older: o?.verdict ?? "absent", newer: n?.verdict ?? "absent" });
      continue;
    }
    const ov = o.verdict;
    const nv = n.verdict;
    if (nv === "misread" && ov !== "misread") {
      classes.misread_introduced.push({ id, older: ov, newer: nv });
    } else if (ov === "misread" && nv !== "misread") {
      classes.misread_eliminated.push({ id, older: ov, newer: nv });
    } else if (ov === "correct" && nv === "correct") {
      classes.stable_pass.push({ id });
    } else if (ov === "miss" && nv === "miss") {
      classes.stable_miss.push({ id });
    } else if (ov === "miss" && nv === "correct") {
      if (n.beyondOlderReach === true || o.beyondOlderReach === true) {
        classes.revealed.push({ id, older: ov, newer: nv });
      } else {
        classes.appeared.push({ id, older: ov, newer: nv });
      }
    } else if (ov === "correct" && nv === "miss") {
      classes.vanished.push({ id, older: ov, newer: nv });
    } else {
      classes.flagged.push({ id, older: ov, newer: nv });
    }
  }

  const counts = Object.fromEntries(Object.entries(classes).map(([k, arr]) => [k, arr.length]));
  const hasRegression = counts.vanished > 0 || counts.misread_introduced > 0;
  return {
    olderLabel,
    newerLabel,
    totalCases: allIds.length,
    counts,
    hasRegression,
    regressions: [...classes.misread_introduced, ...classes.vanished],
    classes,
    classLegend: {
      stable_pass: "Exact match in both generations.",
      stable_miss: "Unreadable in both generations.",
      revealed: "Exact match only in newer generation on a case beyond older generation reach (expected gain).",
      appeared: "Exact match only in newer generation within older generation reach (improvement).",
      vanished: "Exact match in older generation lost in newer generation (REGRESSION).",
      misread_introduced: "Wrong payload accepted in newer generation where older did not misread (CRITICAL REGRESSION).",
      misread_eliminated: "Misread in older generation resolved in newer generation.",
      flagged: "Case absent or flagged invalid in either generation; excluded from regression delta.",
    },
    means: "Per-case generational exclusion classification ensuring aggregate gains never mask hidden `vanished` or `misread_introduced` regressions.",
  };
}

// --- v0.6.0 Fleet Heterogeneity Meta-Analysis (DerSimonian-Laird) & Independent-Run Recurrence Gate ---

const _ctLanczosCoef = [
  0.99999999999980993,
  676.5203681218851,
  -1259.1392167224028,
  771.32342877765313,
  -176.61502916214059,
  12.507343278686905,
  -0.13857109526572012,
  9.9843695780195716e-6,
  1.5056327351493116e-7,
];

function _ctLogGamma(z) {
  if (z < 0.5) {
    return Math.log(Math.PI / Math.sin(Math.PI * z)) - _ctLogGamma(1 - z);
  }
  const zm1 = z - 1;
  let x = _ctLanczosCoef[0];
  for (let i = 1; i < _ctLanczosCoef.length; i++) {
    x += _ctLanczosCoef[i] / (zm1 + i);
  }
  const t = zm1 + 7.5;
  return 0.5 * Math.log(2 * Math.PI) + (zm1 + 0.5) * Math.log(t) - t + Math.log(x);
}

/** Regularized upper incomplete gamma Q(a, x) = P(chi^2_{2a} >= 2x). */
function _ctGammaQ(a, x) {
  if (x <= 0) return 1;
  if (a <= 0) return 0;
  const logGa = _ctLogGamma(a);
  const maxIter = Math.max(300, Math.ceil(25 * Math.sqrt(a)) + 100);
  if (x < a + 1) {
    // Series representation for lower incomplete gamma P(a, x)
    let ap = a;
    let sum = 1 / a;
    let del = sum;
    for (let n = 1; n <= maxIter; n++) {
      ap += 1;
      del *= x / ap;
      sum += del;
      if (Math.abs(del) < Math.abs(sum) * 1e-13) break;
    }
    const pLower = sum * Math.exp(-x + a * Math.log(x) - logGa);
    return Math.max(0, Math.min(1, 1 - pLower));
  }
  // Modified Lentz continued fraction for Q(a, x)
  let b = x + 1 - a;
  let c = 1 / 1e-30;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i <= maxIter; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < 1e-30) d = 1e-30;
    c = b + an / c;
    if (Math.abs(c) < 1e-30) c = 1e-30;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 1e-13) break;
  }
  const qUpper = Math.exp(-x + a * Math.log(x) - logGa) * h;
  return Math.max(0, Math.min(1, qUpper));
}

function _ctNormalQuantile(p) {
  // Acklam rational approximation for standard normal quantile (error < 1.15e-9)
  const a1 = -3.969683028665376e1, a2 = 2.209460984245205e2, a3 = -2.759285104469687e2;
  const a4 = 1.383577518672690e2, a5 = -3.066479806614716e1, a6 = 2.506628277459239e0;
  const b1 = -5.447609879822406e1, b2 = 1.615858368580409e2, b3 = -1.556989798598866e2;
  const b4 = 6.680131188771972e1, b5 = -1.328068155288572e1;
  const c1 = -7.784894002430293e-3, c2 = -3.223964580411365e-1, c3 = -2.400758277161838e0;
  const c4 = -2.549732539343734e0, c5 = 4.374664141464968e0, c6 = 2.938163982698783e0;
  const d1 = 7.784695709041462e-3, d2 = 3.224671290700398e-1, d3 = 2.445134137142996e0, d4 = 3.754408661907416e0;
  const pLow = 0.02425;
  const pHigh = 1 - pLow;
  if (p < pLow) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (((((c1 * q + c2) * q + c3) * q + c4) * q + c5) * q + c6) / ((((d1 * q + d2) * q + d3) * q + d4) * q + 1);
  }
  if (p <= pHigh) {
    const q = p - 0.5;
    const r = q * q;
    return (((((a1 * r + a2) * r + a3) * r + a4) * r + a5) * r + a6) * q / (((((b1 * r + b2) * r + b3) * r + b4) * r + b5) * r + 1);
  }
  const q = Math.sqrt(-2 * Math.log(1 - p));
  return -(((((c1 * q + c2) * q + c3) * q + c4) * q + c5) * q + c6) / ((((d1 * q + d2) * q + d3) * q + d4) * q + 1);
}

function _ctSigmoid(x) {
  if (x >= 0) {
    const ez = Math.exp(-x);
    return 1 / (1 + ez);
  }
  const ez = Math.exp(x);
  return ez / (1 + ez);
}

/**
 * DerSimonian-Laird inverse-variance fixed & random-effects meta-analysis across
 * printers, scanners, shifts, or production lines (conceptually informed by BioQ
 * `/api/v1/tcga_survival` cross-cohort heterogeneity contract).
 *
 * Computes Cochran's Q, exact chi-square p-value, tau^2, Higgins-Thompson I^2,
 * and flags `fleetHeterogeneityHigh` when I^2 > highI2Threshold (default 50%) so
 * operators stratify by hardware/line instead of pooling heterogeneous failure rates.
 */
export function assessFleetHeterogeneity(strataInput, {
  scale = "logit",
  continuityCorrection = 0.5,
  alpha = 0.05,
  highI2Threshold = 50,
} = {}) {
  if (!["logit", "rate"].includes(scale)) throw new Error("INVALID_FLEET_STRATA");
  if (!Number.isFinite(continuityCorrection) || continuityCorrection <= 0 || continuityCorrection > 1) {
    throw new Error("INVALID_FLEET_STRATA");
  }
  if (!Number.isFinite(alpha) || alpha <= 0 || alpha >= 1) throw new Error("INVALID_ALPHA");
  if (!Number.isFinite(highI2Threshold) || highI2Threshold < 0 || highI2Threshold > 100) {
    throw new Error("INVALID_FLEET_STRATA");
  }

  let rawStrata;
  if (typeof strataInput?.computeKpis === "function") {
    rawStrata = strataInput.computeKpis().strata;
  } else if (Array.isArray(strataInput)) {
    rawStrata = strataInput;
  } else if (strataInput && Array.isArray(strataInput.strata)) {
    rawStrata = strataInput.strata;
  } else {
    throw new Error("INVALID_FLEET_STRATA");
  }
  if (rawStrata.length > 10_000) throw new Error("INVALID_FLEET_STRATA");

  const items = [];
  for (let i = 0; i < rawStrata.length; i++) {
    const s = rawStrata[i];
    if (!s || typeof s !== "object") throw new Error("INVALID_FLEET_STRATA");
    const trials = Number(s.trials ?? s.total);
    if (!Number.isSafeInteger(trials) || trials < 1) throw new Error("INVALID_FLEET_STRATA");
    let failures;
    if (s.failures != null) {
      failures = Number(s.failures);
    } else if (s.pass != null) {
      failures = trials - Number(s.pass);
    } else {
      throw new Error("INVALID_FLEET_STRATA");
    }
    if (!Number.isSafeInteger(failures) || failures < 0 || failures > trials) {
      throw new Error("INVALID_FLEET_STRATA");
    }
    const id = String(s.id ?? s.stratumKey ?? `stratum_${i}`);
    const boundary = failures === 0 || failures === trials;
    const fAdj = boundary ? failures + continuityCorrection : failures;
    const nAdj = boundary ? trials + 2 * continuityCorrection : trials;
    const sAdj = nAdj - fAdj;

    let effect;
    let variance;
    if (scale === "logit") {
      effect = Math.log(fAdj / sAdj);
      variance = (1 / fAdj) + (1 / sAdj);
    } else {
      const p = fAdj / nAdj;
      effect = p;
      variance = (p * (1 - p)) / nAdj;
    }
    items.push({
      id,
      trials,
      failures,
      observedFailureRate: Number((failures / trials).toFixed(6)),
      observedFprr: Number(((trials - failures) / trials).toFixed(6)),
      continuityAdjusted: boundary,
      effect,
      variance,
      weightFE: 1 / variance,
    });
  }

  const k = items.length;
  if (k < 2) {
    return {
      algorithm: "dersimonian-laird-meta",
      scale,
      k,
      estimable: false,
      verdict: "insufficient_strata",
      Q: 0,
      df: 0,
      pValueQ: 1,
      tau2: 0,
      tau: 0,
      i2Pct: 0,
      heterogeneityLevel: "unmeasured",
      fleetHeterogeneityHigh: false,
      highI2Threshold,
      fixedEffect: null,
      randomEffects: null,
      strata: items.map((it) => ({
        id: it.id,
        trials: it.trials,
        failures: it.failures,
        observedFailureRate: it.observedFailureRate,
        observedFprr: it.observedFprr,
        continuityAdjusted: it.continuityAdjusted,
      })),
      isIsoGrade: false,
      isCertification: false,
      means: "At least 2 independent strata (printers/scanners/lines) are required to estimate fleet heterogeneity.",
    };
  }

  let sumW = 0;
  let sumW2 = 0;
  let sumWY = 0;
  for (const it of items) {
    sumW += it.weightFE;
    sumW2 += it.weightFE * it.weightFE;
    sumWY += it.weightFE * it.effect;
  }
  const thetaFE = sumWY / sumW;
  const seFE = 1 / Math.sqrt(sumW);

  let Q = 0;
  for (const it of items) {
    const d = it.effect - thetaFE;
    Q += it.weightFE * d * d;
  }
  const df = k - 1;
  const pValueQ = _ctGammaQ(df * 0.5, Q * 0.5);
  const C = sumW - (sumW2 / sumW);
  const tau2 = C > 0 ? Math.max(0, (Q - df) / C) : 0;
  const tau = Math.sqrt(tau2);
  const i2Pct = Q > df && Q > 0 ? Math.min(100, ((Q - df) / Q) * 100) : 0;

  let sumWRE = 0;
  let sumWYRE = 0;
  for (const it of items) {
    const wRE = 1 / (it.variance + tau2);
    it.weightRE = wRE;
    sumWRE += wRE;
    sumWYRE += wRE * it.effect;
  }
  const thetaRE = sumWYRE / sumWRE;
  const seRE = 1 / Math.sqrt(sumWRE);

  const zCrit = _ctNormalQuantile(1 - alpha / 2);
  const summarizeEffect = (theta, se) => {
    const lo = theta - zCrit * se;
    const hi = theta + zCrit * se;
    const toRate = (v) => (scale === "logit" ? _ctSigmoid(v) : Math.max(0, Math.min(1, v)));
    const failRate = toRate(theta);
    const failLo = toRate(lo);
    const failHi = toRate(hi);
    return {
      estimate: Number(theta.toFixed(6)),
      se: Number(se.toFixed(6)),
      ciLow: Number(lo.toFixed(6)),
      ciHigh: Number(hi.toFixed(6)),
      pooledFailureRate: Number(failRate.toFixed(6)),
      failureRateCi: [Number(failLo.toFixed(6)), Number(failHi.toFixed(6))],
      pooledFprr: Number((1 - failRate).toFixed(6)),
      fprrCi: [Number((1 - failHi).toFixed(6)), Number((1 - failLo).toFixed(6))],
    };
  };

  const heterogeneityLevel = i2Pct >= 75
    ? "considerable"
    : (i2Pct >= 50 ? "substantial" : (i2Pct >= 25 ? "moderate" : "low"));
  const fleetHeterogeneityHigh = i2Pct > highI2Threshold;

  return {
    algorithm: "dersimonian-laird-meta",
    scale,
    continuityCorrection,
    alpha,
    k,
    estimable: true,
    verdict: fleetHeterogeneityHigh ? "heterogeneous_stratify_fleet" : "homogeneous_poolable",
    Q: Number(Q.toFixed(6)),
    df,
    pValueQ: Number(pValueQ.toPrecision(6)),
    tau2: Number(tau2.toFixed(6)),
    tau: Number(tau.toFixed(6)),
    i2Pct: Number(i2Pct.toFixed(2)),
    heterogeneityLevel,
    fleetHeterogeneityHigh,
    highI2Threshold,
    fixedEffect: summarizeEffect(thetaFE, seFE),
    randomEffects: summarizeEffect(thetaRE, seRE),
    strata: items.map((it) => ({
      id: it.id,
      trials: it.trials,
      failures: it.failures,
      observedFailureRate: it.observedFailureRate,
      observedFprr: it.observedFprr,
      continuityAdjusted: it.continuityAdjusted,
      weightFixedPct: Number(((it.weightFE / sumW) * 100).toFixed(2)),
      weightRandomPct: Number(((it.weightRE / sumWRE) * 100).toFixed(2)),
    })),
    isIsoGrade: false,
    isCertification: false,
    means: "DerSimonian-Laird fleet heterogeneity meta-analysis across printers/scanners/lines; high I^2 indicates hardware/line divergence and warns against pooling into a single plant-wide FPRR.",
  };
}

/**
 * Distinguishes single-run/single-lot co-occurrences (`adjacent_single_run` -> `no_claim`)
 * from independent cross-run/cross-lot recurrences (`distant_cross_run` -> `systemic_claimable`),
 * conceptually informed by BioQ `/api/v1/neighbourhood` & `/unexplored` independence gating.
 */
export function classifyRecurrenceIndependence(events, {
  runKeys = null,
  minIndependentRuns = 3,
} = {}) {
  if (!Array.isArray(events)) throw new Error("INVALID_RECURRENCE_EVENTS");
  if (!Number.isSafeInteger(minIndependentRuns) || minIndependentRuns < 2) {
    throw new Error("INVALID_RECURRENCE_EVENTS");
  }
  if (runKeys != null) {
    if (typeof runKeys === "string") {
      if (runKeys.trim() === "") throw new Error("INVALID_RECURRENCE_EVENTS");
    } else if (Array.isArray(runKeys)) {
      if (runKeys.length === 0 || runKeys.some((k) => typeof k !== "string" || k.trim() === "")) {
        throw new Error("INVALID_RECURRENCE_EVENTS");
      }
    } else if (typeof runKeys !== "function") {
      throw new Error("INVALID_RECURRENCE_EVENTS");
    }
  }

  const nEvents = events.length;
  if (nEvents === 0) {
    return {
      algorithm: "independent-run-recurrence-gate",
      nEvents: 0,
      attributedEvents: 0,
      unattributedEvents: 0,
      nIndependentRuns: 0,
      minIndependentRuns,
      classification: "absent",
      readiness: "absent",
      systemicClaimAllowed: false,
      runDistribution: [],
      axisCounts: {},
      singleValueAxes: [],
      isIsoGrade: false,
      isCertification: false,
      means: "No failure events supplied; systemic recurrence cannot be evaluated.",
    };
  }

  const trackedAxes = ["runId", "lotId", "ribbonId", "shiftId", "printerId", "lineId"];
  const axisSets = Object.fromEntries(trackedAxes.map((a) => [a, new Set()]));
  const runCounts = new Map();
  let unattributedEvents = 0;

  const extractRunId = (ev) => {
    if (!ev || typeof ev !== "object") return null;
    if (typeof runKeys === "function") {
      const v = runKeys(ev);
      return v != null && String(v).trim() !== "" ? String(v).trim() : null;
    }
    if (typeof runKeys === "string") {
      const v = ev[runKeys];
      return v != null && String(v).trim() !== "" ? `${runKeys}:${String(v).trim()}` : null;
    }
    if (Array.isArray(runKeys) && runKeys.length > 0) {
      const parts = [];
      for (const k of runKeys) {
        const v = ev[k];
        if (v != null && String(v).trim() !== "") parts.push(`${k}:${String(v).trim()}`);
      }
      return parts.length > 0 ? parts.join("|") : null;
    }
    // Auto priority: explicit runId -> lotId -> ribbonId -> composite (printerId|shiftId|lineId)
    for (const primary of ["runId", "lotId", "ribbonId"]) {
      const v = ev[primary];
      if (v != null && String(v).trim() !== "") return `${primary}:${String(v).trim()}`;
    }
    const fallback = [];
    for (const k of ["printerId", "shiftId", "lineId"]) {
      const v = ev[k];
      if (v != null && String(v).trim() !== "") fallback.push(`${k}:${String(v).trim()}`);
    }
    return fallback.length > 0 ? fallback.join("|") : null;
  };

  for (const ev of events) {
    if (!ev || typeof ev !== "object") {
      unattributedEvents++;
      continue;
    }
    for (const axis of trackedAxes) {
      const v = ev[axis];
      if (v != null && String(v).trim() !== "") axisSets[axis].add(String(v).trim());
    }
    const rk = extractRunId(ev);
    if (!rk) {
      unattributedEvents++;
      continue;
    }
    runCounts.set(rk, (runCounts.get(rk) ?? 0) + 1);
  }

  const attributedEvents = nEvents - unattributedEvents;
  const nIndependentRuns = runCounts.size;
  const axisCounts = {};
  const singleValueAxes = [];
  for (const axis of trackedAxes) {
    const cnt = axisSets[axis].size;
    if (cnt > 0) {
      axisCounts[axis] = cnt;
      if (cnt === 1 && attributedEvents >= 2) {
        singleValueAxes.push({ axis, value: [...axisSets[axis]][0] });
      }
    }
  }

  const runDistribution = [...runCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([run, count]) => ({ run, count }));

  let classification;
  let readiness;
  let systemicClaimAllowed = false;
  if (attributedEvents === 0) {
    classification = "unattributed";
    readiness = "no_claim";
  } else if (nIndependentRuns === 1) {
    classification = "adjacent_single_run";
    readiness = "no_claim";
  } else if (nIndependentRuns < minIndependentRuns) {
    classification = "limited_recurrence";
    readiness = "weak";
  } else {
    classification = "distant_cross_run";
    readiness = "systemic_claimable";
    systemicClaimAllowed = true;
  }

  return {
    algorithm: "independent-run-recurrence-gate",
    nEvents,
    attributedEvents,
    unattributedEvents,
    nIndependentRuns,
    minIndependentRuns,
    classification,
    readiness,
    systemicClaimAllowed,
    runDistribution,
    axisCounts,
    singleValueAxes,
    isIsoGrade: false,
    isCertification: false,
    means: "Separates adjacent single-lot/single-run failure bursts (`no_claim` for systemic defects) from distant recurrences across >= minIndependentRuns independent production runs (`systemic_claimable`).",
  };
}
