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

function fprrStats(items) {
  const n = items.length;
  const pass = items.filter((a) => a.outcome === "PASS").length;
  return {
    n,
    pass,
    fprr: n ? Number((pass / n).toFixed(6)) : 0,
    lcl95: n ? clopperPearsonLowerBound(n, n - pass) : 0,
  };
}

function covariatesFromAttempt(attempt, matchKeys) {
  if (attempt && typeof attempt.covariates === "object" && attempt.covariates !== null) {
    return attempt.covariates;
  }
  const key = String(attempt?.stratumKey ?? "");
  const parts = key.split("|");
  const map = Object.create(null);
  if (matchKeys.length > 0 && parts.length > 0) {
    for (let i = 0; i < matchKeys.length; i++) {
      map[matchKeys[i]] = i < parts.length ? parts[i] : (i === matchKeys.length - 1 && parts.length > matchKeys.length ? parts.slice(i).join("|") : "na");
    }
  }
  return map;
}

/**
 * Deterministic matched-control sample plan.
 * @param {object|Array} trackerSnapshot BarcodeTelemetryTracker or {firstAttempts|attempts:[{stratumKey,outcome,arm?,covariates?}]}
 * @param {object} [options]
 * @returns {object} plan with counts, FPRR and exact Clopper-Pearson LCLs (no payloads/PII)
 */
export function buildMatchedControlSample(trackerSnapshot, {
  seed = 42,
  matchKeys = ["printerProfileId", "moduleDots", "symbology", "contrastBucket", "skewBucket"],
  tolerances = {},
  nPerKey = 3,
  treatmentArm = "treatment",
  controlArm = "control",
} = {}) {
  const attempts = Array.isArray(trackerSnapshot)
    ? trackerSnapshot
    : (trackerSnapshot?.firstAttempts ?? trackerSnapshot?.attempts);
  if (!Array.isArray(attempts) || !Number.isInteger(nPerKey) || nPerKey < 1) {
    throw new Error("INVALID_CONTROL_SNAPSHOT");
  }
  if (!Number.isFinite(seed)) throw new Error("INVALID_CONTROL_SEED");
  const buckets = new Map();
  attempts.forEach((attempt, idx) => {
    if (!attempt || typeof attempt !== "object") return;
    if (!["PASS", "NO_READ", "MISREAD", "UNVERIFIED"].includes(attempt.outcome)) return;
    const covariates = covariatesFromAttempt(attempt, matchKeys);
    const bucketParts = matchKeys.map((k) => {
      const value = covariates[k];
      if (typeof value === "number" && Number.isFinite(value) && Number.isFinite(tolerances[k]) && tolerances[k] > 0) {
        return `${k}:${Math.round(value / tolerances[k])}`;
      }
      return `${k}:${value ?? "na"}`;
    });
    const bucketKey = bucketParts.join("|");
    if (!buckets.has(bucketKey)) buckets.set(bucketKey, { bucketKey, covariates: { ...covariates }, treatment: [], control: [] });
    const arm = attempt.arm ?? treatmentArm;
    if (arm === controlArm) buckets.get(bucketKey).control.push({ idx, attempt });
    else if (arm === treatmentArm) buckets.get(bucketKey).treatment.push({ idx, attempt });
  });

  const rnd = contractPrng(seed);
  const orderedKeys = [...buckets.keys()].sort();
  const plan = [];
  let treatmentTotal = 0;
  let controlSelectedTotal = 0;
  let controlAvailableTotal = 0;
  for (const key of orderedKeys) {
    const bucket = buckets.get(key);
    const controls = bucket.control.slice();
    // Fisher-Yates shuffle with the seeded PRNG (deterministic per seed).
    for (let i = controls.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [controls[i], controls[j]] = [controls[j], controls[i]];
    }
    const selected = controls.slice(0, nPerKey);
    const treatmentStats = fprrStats(bucket.treatment.map((x) => x.attempt));
    const controlStats = fprrStats(selected.map((x) => x.attempt));
    plan.push({
      bucketKey: key,
      covariates: bucket.covariates,
      treatment: treatmentStats,
      control: {
        available: bucket.control.length,
        selected: selected.length,
        ...controlStats,
      },
      selectedControlIndices: selected.map((x) => x.idx),
    });
    treatmentTotal += treatmentStats.n;
    controlSelectedTotal += controlStats.n;
    controlAvailableTotal += bucket.control.length;
  }
  return {
    method: "observed-matched-control-plan",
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
    },
    payloadOmitted: true,
    causalClaim: false,
    notice: "관측 비교 계획이며 인과 증명이 아님. 페이로드·개인정보는 포함하지 않음.",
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
export function detectLayerDisagreement(tracker, {
  confidenceAlpha = 0.05,
  minPerStratum = null,
  covariates = null,
  targetRate = 0.9,
  covariateKey = null,
} = {}) {
  const kpis = typeof tracker?.computeKpis === "function" ? tracker.computeKpis({ confidenceAlpha }) : tracker;
  if (!Array.isArray(kpis?.strata)) throw new Error("INVALID_TRACKER_SNAPSHOT");
  if (!Number.isFinite(confidenceAlpha) || confidenceAlpha <= 0 || confidenceAlpha >= 1) throw new Error("INVALID_ALPHA");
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
        // One-sided 95% lower bound of the higher stratum exceeds the observed
        // rate of the lower stratum: the drop is not explained by covariates.
        if (higher.lcl95 > lower.fprr) {
          signals.push({
            code: "UNEXPLAINED_READ_RATE_DROP",
            covariateGroup: groupKey,
            drop: Number((higher.fprr - lower.fprr).toFixed(6)),
            higher: { stratumKey: higher.stratumKey, total: higher.total, pass: higher.pass, fprr: higher.fprr, lcl95: higher.lcl95 },
            lower: { stratumKey: lower.stratumKey, total: lower.total, pass: lower.pass, fprr: lower.fprr, lcl95: lower.lcl95 },
            reason: "하위 stratum의 관측 판독률이 상위 stratum의 단측 LCL 아래",
          });
        }
      }
    }
  }
  return {
    signals,
    isIsoGrade: false,
    notice: "관측 이상 신호이며 실물 ISO 등급 대체가 아님",
    confidenceAlpha,
    minPerStratum: minSamples,
    comparedPairs,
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
