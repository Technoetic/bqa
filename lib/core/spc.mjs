/**
 * Opt-in SPC axis (v0.9.0): is the process drifting, beside the existing
 * anytime-valid LCL question "does it pass now?".
 *
 * - Laney p' chart: first-read subgroups are large, so binomial limits are
 *   too narrow and normal variation alarms. Laney's sigma-z overdispersion
 *   correction widens the limits by the observed between-subgroup spread.
 * - EWMA and Bernoulli CUSUM: catch small sustained shifts (printhead
 *   wear) sooner than a Shewhart chart.
 * - Percentile Ppk: one-sided grade specifications are not normal; the
 *   percentile method (ISO 22514-2 style) uses empirical quantiles.
 * - I-MR: for continuous subscores only. Grade letters must never be fed
 *   to X-bar/R style charts; this module rejects non-numeric input and
 *   documents the boundary instead of enforcing taste.
 *
 * All functions are pure, validate their ranges, and throw on out-of-range
 * input rather than folding it into a plausible-looking chart.
 */

import { clopperPearsonLowerBound } from "./telemetry.mjs";

function requireFiniteArray(values, name, minLength) {
  if (!Array.isArray(values) || values.length < minLength) {
    throw new RangeError(`${name} must be an array of at least ${minLength} numbers`);
  }
  for (const v of values) {
    if (typeof v !== "number" || !Number.isFinite(v)) {
      throw new RangeError(`${name} must contain only finite numbers`);
    }
  }
  return values;
}

function mean(values) {
  return values.reduce((a, b) => a + b, 0) / values.length;
}

function sampleStdev(values) {
  if (values.length < 2) return 0;
  const m = mean(values);
  return Math.sqrt(values.reduce((a, v) => a + (v - m) ** 2, 0) / (values.length - 1));
}

/** Empirical quantile, linear interpolation (type 7). */
export function empiricalQuantile(values, q) {
  requireFiniteArray(values, "values", 1);
  if (!Number.isFinite(q) || q < 0 || q > 1) throw new RangeError("q must be within [0, 1]");
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 1) return sorted[0];
  const pos = q * (sorted.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/**
 * Laney p' chart over subgroups [{trials, failures}] (or {n, defects}).
 * baselineCount subgroups establish p-bar and sigma-z; the rest are
 * monitored against the corrected limits. sigma-z below 1 is floored at 1
 * so limits never narrow past the binomial chart.
 */
export function laneyPChart(subgroups, { baselineCount = null, k = 3 } = {}) {
  if (!Array.isArray(subgroups) || subgroups.length < 2) {
    throw new RangeError("subgroups must be an array of at least 2 subgroups");
  }
  if (!Number.isFinite(k) || k <= 0) throw new RangeError("k must be a positive number");
  const norm = subgroups.map((s, i) => {
    const trials = s?.trials ?? s?.n;
    const failures = s?.failures ?? s?.defects;
    if (!Number.isInteger(trials) || trials <= 0) throw new RangeError(`subgroups[${i}].trials must be a positive integer`);
    if (!Number.isInteger(failures) || failures < 0 || failures > trials) {
      throw new RangeError(`subgroups[${i}].failures must be an integer within [0, trials]`);
    }
    return { trials, failures, p: failures / trials };
  });
  const base = baselineCount ?? norm.length;
  if (!Number.isInteger(base) || base < 2 || base > norm.length) {
    throw new RangeError("baselineCount must be an integer within [2, subgroups.length]");
  }
  const baseSlice = norm.slice(0, base);
  const pBar = baseSlice.reduce((a, s) => a + s.failures, 0) / baseSlice.reduce((a, s) => a + s.trials, 0);
  const zScores = baseSlice.map((s) => {
    const se = Math.sqrt((pBar * (1 - pBar)) / s.trials);
    return se === 0 ? 0 : (s.p - pBar) / se;
  });
  const baselineDegenerate = pBar === 0 || pBar === 1;
  const sigmaZRaw = baselineDegenerate ? null : sampleStdev(zScores);
  const sigmaZ = baselineDegenerate ? null : Math.max(1, sigmaZRaw);
  const points = norm.map((s, i) => {
    const se = Math.sqrt((pBar * (1 - pBar)) / s.trials);
    const ucl = baselineDegenerate ? null : Math.min(1, pBar + k * sigmaZ * se);
    const lcl = baselineDegenerate ? null : Math.max(0, pBar - k * sigmaZ * se);
    return { index: i, trials: s.trials, failures: s.failures, p: s.p, ucl, lcl, inBaseline: i < base, alarm: baselineDegenerate ? null : s.p > ucl || s.p < lcl };
  });
  return {
    method: "laney-p-prime",
    pBar,
    sigmaZ,
    sigmaZRaw,
    overdispersed: baselineDegenerate ? null : sigmaZRaw > 1,
    status: baselineDegenerate ? "degenerate_baseline" : "descriptive_chart",
    baselineCount: base,
    k,
    points,
    alarms: points.filter((pt) => pt.alarm && !pt.inBaseline).map((pt) => pt.index),
    note: "Laney p' widens binomial limits by observed between-subgroup spread (sigma-z, floored at 1). It judges process stability, not label quality or ISO grade.",
  };
}

/**
 * EWMA chart for a continuous subscore series. mu0/sigma default to the
 * series mean/stdev (Phase I style); pass them explicitly for Phase II
 * monitoring against a frozen baseline.
 */
export function ewmaChart(values, { lambda = 0.2, mu0 = null, sigma = null, k = 3 } = {}) {
  requireFiniteArray(values, "values", 2);
  if (!Number.isFinite(lambda) || lambda <= 0 || lambda > 1) throw new RangeError("lambda must be within (0, 1]");
  if (!Number.isFinite(k) || k <= 0) throw new RangeError("k must be a positive number");
  const center = mu0 ?? mean(values);
  const spread = sigma ?? sampleStdev(values);
  if (!Number.isFinite(center)) throw new RangeError("mu0 must be finite");
  if (!Number.isFinite(spread) || spread < 0) throw new RangeError("sigma must be a non-negative finite number");
  let z = center;
  const points = values.map((x, i) => {
    z = lambda * x + (1 - lambda) * z;
    const factor = Math.sqrt((lambda / (2 - lambda)) * (1 - (1 - lambda) ** (2 * (i + 1))));
    const half = k * spread * factor;
    return { index: i, x, ewma: z, ucl: center + half, lcl: center - half, alarm: z > center + half || z < center - half };
  });
  return {
    method: "ewma",
    lambda,
    mu0: center,
    sigma: spread,
    k,
    points,
    alarms: points.filter((pt) => pt.alarm).map((pt) => pt.index),
    note: "EWMA over continuous subscores only; do not chart grade letters. Limits use the exact time-varying EWMA variance factor.",
  };
}

/**
 * Bernoulli CUSUM over pass/fail outcomes (true/1 = failure event by
 * default; set eventIsFailure=false to count successes). Reference value
 * from the log-likelihood ratio between p0 (in control) and p1 (shift to
 * detect). One-sided upward by default; side:"down" mirrors it.
 */
export function bernoulliCusum(outcomes, { p0, p1, h = 4, side = "up" } = {}) {
  if (!Array.isArray(outcomes) || outcomes.length < 1) throw new RangeError("outcomes must be a non-empty array");
  for (const o of outcomes) {
    if (o !== true && o !== false && o !== 0 && o !== 1) throw new RangeError("outcomes must be boolean or 0/1");
  }
  if (!Number.isFinite(p0) || p0 <= 0 || p0 >= 1) throw new RangeError("p0 must be within (0, 1)");
  if (!Number.isFinite(p1) || p1 <= 0 || p1 >= 1) throw new RangeError("p1 must be within (0, 1)");
  if (p0 === p1) throw new RangeError("p1 must differ from p0");
  if (!Number.isFinite(h) || h <= 0) throw new RangeError("h must be a positive number");
  if (side !== "up" && side !== "down") throw new RangeError('side must be "up" or "down"');
  if (side === "up" && p1 < p0) throw new RangeError("upward CUSUM requires p1 > p0");
  if (side === "down" && p1 > p0) throw new RangeError("downward CUSUM requires p1 < p0");
  const scoreEvent = Math.log(p1 / p0);
  const scoreNone = Math.log((1 - p1) / (1 - p0));
  let s = 0;
  const points = outcomes.map((o, i) => {
    s = Math.max(0, s + (o === true || o === 1 ? scoreEvent : scoreNone));
    return { index: i, event: o === true || o === 1, cusum: s, alarm: s >= h };
  });
  const firstAlarm = points.find((pt) => pt.alarm)?.index ?? null;
  return {
    method: "bernoulli-cusum",
    p0,
    p1,
    h,
    side,
    scoreEvent,
    scoreNone,
    points,
    firstAlarmIndex: firstAlarm,
    note: "Log-likelihood-ratio Bernoulli CUSUM. h is in log-likelihood units; choose p1 as the smallest shift worth detecting, not the observed rate.",
  };
}

/**
 * Percentile Ppk (non-normal capability). Uses the 0.135 / 50 / 99.865
 * empirical percentiles in place of mu -/+ 3 sigma. One-sided specs are
 * supported; at least one limit is required.
 */
export function percentilePpk(values, { lsl = null, usl = null } = {}) {
  requireFiniteArray(values, "values", 10);
  if (lsl === null && usl === null) throw new RangeError("at least one of lsl/usl is required");
  if (lsl !== null && !Number.isFinite(lsl)) throw new RangeError("lsl must be finite");
  if (usl !== null && !Number.isFinite(usl)) throw new RangeError("usl must be finite");
  if (lsl !== null && usl !== null && usl <= lsl) throw new RangeError("usl must exceed lsl");
  const p00135 = empiricalQuantile(values, 0.00135);
  const median = empiricalQuantile(values, 0.5);
  const p99865 = empiricalQuantile(values, 0.99865);
  if (![p00135, median, p99865].every(Number.isFinite)) throw new RangeError("quantiles outside finite numeric range");
  const lowSpread = median - p00135;
  const highSpread = p99865 - median;
  const lower = lsl === null || lowSpread <= 0 ? null : (median - lsl) / lowSpread;
  const upper = usl === null || highSpread <= 0 ? null : (usl - median) / highSpread;
  const sideCount = Number(lsl !== null) + Number(usl !== null);
  // Chance of observing at least one tail event under independent sampling.
  // Bonferroni for two tails. This is a necessary sampling screen only,
  // not a confidence interval for Ppk or a declaration of stable process.
  const minTailSample = Math.ceil(Math.log(0.05 / sideCount) / Math.log1p(-0.00135));
  const degenerate = (lsl !== null && (!Number.isFinite(lowSpread) || lower === null || !Number.isFinite(lower)))
    || (usl !== null && (!Number.isFinite(highSpread) || upper === null || !Number.isFinite(upper)));
  const status = degenerate ? "degenerate_tail" : values.length < minTailSample ? "insufficient_tail_support" : "descriptive_only";
  const empiricalPpk = degenerate ? null : Math.min(...[lower, upper].filter(v => v !== null));
  return {
    method: "percentile-ppk", n: values.length, median, p00135, p99865, lsl, usl,
    ppl: status === "descriptive_only" ? lower : null,
    ppu: status === "descriptive_only" ? upper : null,
    ppk: status === "descriptive_only" ? empiricalPpk : null,
    empiricalPpk, status, minTailSample,
    capabilityEstablished: false,
    note: "Empirical 0.135/50/99.865 percentiles. A zero/undefined tail spread or insufficient tail sample withholds Ppk. The sampling screen assumes independence and only addresses observing at least one event in each required tail, not precision or stable capability. No process qualification.",
  };
}

/** Exact two-sided binomial interval for a declared independent trial set.
 * Without declaration report counts only; no inference for duplicate scans.
 */
export function rareEventInterval({ trials, failures, independentTrials = false, alpha = 0.05 } = {}) {
  if (!Number.isSafeInteger(trials) || trials < 0 || !Number.isSafeInteger(failures) || failures < 0 || failures > trials)
    throw new RangeError("invalid trials/failures");
  if (typeof independentTrials !== "boolean" || !Number.isFinite(alpha) || alpha <= 0 || alpha >= 1)
    throw new RangeError("invalid independentTrials/alpha");
  return {
    method: "rare-event-clopper-pearson", trials, failures, rate: trials ? failures / trials : null, alpha,
    independentTrialsDeclared: independentTrials,
    interval: trials && independentTrials ? {
      lower: clopperPearsonLowerBound(trials, trials - failures, alpha / 2),
      upper: 1 - clopperPearsonLowerBound(trials, failures, alpha / 2),
    } : null,
    note: "Fixed-sample two-sided interval conditional on declared independent Bernoulli trials. Not field certification or a sequential guarantee.",
  };
}

/** Geometric g chart: count non-events between successive observed failures.
 * p0 is frozen, externally supplied. Use exact discrete tail probabilities.
 * Incomplete first/tail gaps are not counted as completed intervals.
 */
export function geometricGChart(outcomes, { p0, alpha = 0.05, startsAfterEvent = false } = {}) {
  if (!Array.isArray(outcomes) || outcomes.length < 1 || outcomes.some(o => ![true, false, 0, 1].includes(o)))
    throw new RangeError("outcomes must be a non-empty boolean/0/1 array");
  if (!Number.isFinite(p0) || p0 <= 0 || p0 >= 1 || !Number.isFinite(alpha) || alpha <= 0 || alpha >= 1 || typeof startsAfterEvent !== "boolean")
    throw new RangeError("invalid p0/alpha/startsAfterEvent");
  let anchored = startsAfterEvent, gap = 0, initialCensored = null;
  const intervals = [];
  const logq = Math.log1p(-p0);
  for (const [index, outcome] of outcomes.entries()) {
    if (!(outcome === true || outcome === 1)) { gap++; continue; }
    if (anchored) {
      const shortTail = -Math.expm1((gap + 1) * logq);
      const longTail = Math.exp(gap * logq);
      intervals.push({ index, nonEvents: gap, shortTail, longTail,
        shortAlarm: shortTail <= alpha / 2, longAlarm: longTail <= alpha / 2 });
    } else initialCensored = gap;
    anchored = true;
    gap = 0;
  }
  return {
    method: "geometric-g-chart", p0, alpha, intervals,
    initialCensored, trailingCensored: gap, trailingAnchorKnown: anchored,
    shortAlarms: intervals.filter(x => x.shortAlarm).map(x => x.index),
    longAlarms: intervals.filter(x => x.longAlarm).map(x => x.index),
    note: "Counts non-events per completed gap. Exact geometric marginal tails under fixed independent Bernoulli p0; no multiple-testing or sequential false-alarm guarantee. Incomplete gaps do not trigger alarms.",
  };
}

/**
 * Individuals + moving-range chart for continuous subscores.
 * sigma-hat = MR-bar / d2 (d2 = 1.128 for span 2).
 */
export function individualsMovingRange(values, { k = 3 } = {}) {
  requireFiniteArray(values, "values", 3);
  if (!Number.isFinite(k) || k <= 0) throw new RangeError("k must be a positive number");
  const center = mean(values);
  const movingRanges = [];
  for (let i = 1; i < values.length; i++) movingRanges.push(Math.abs(values[i] - values[i - 1]));
  const mrBar = mean(movingRanges);
  const sigmaHat = mrBar / 1.128;
  const points = values.map((x, i) => ({
    index: i,
    x,
    movingRange: i === 0 ? null : movingRanges[i - 1],
    ucl: center + k * sigmaHat,
    lcl: center - k * sigmaHat,
    alarm: x > center + k * sigmaHat || x < center - k * sigmaHat,
  }));
  return {
    method: "individuals-moving-range",
    center,
    mrBar,
    sigmaHat,
    k,
    points,
    alarms: points.filter((pt) => pt.alarm).map((pt) => pt.index),
    note: "I-MR for continuous subscores only. Grade letters are ordinal categories, not measurements; chart the underlying subscore instead.",
  };
}
