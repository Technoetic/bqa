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
  const sigmaZRaw = sampleStdev(zScores);
  const sigmaZ = Math.max(1, sigmaZRaw);
  const points = norm.map((s, i) => {
    const se = Math.sqrt((pBar * (1 - pBar)) / s.trials);
    const ucl = Math.min(1, pBar + k * sigmaZ * se);
    const lcl = Math.max(0, pBar - k * sigmaZ * se);
    return { index: i, trials: s.trials, failures: s.failures, p: s.p, ucl, lcl, inBaseline: i < base, alarm: s.p > ucl || s.p < lcl };
  });
  return {
    method: "laney-p-prime",
    pBar,
    sigmaZ,
    sigmaZRaw,
    overdispersed: sigmaZRaw > 1,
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
  const lower = lsl === null ? null : (median - lsl) / Math.max(median - p00135, Number.EPSILON);
  const upper = usl === null ? null : (usl - median) / Math.max(p99865 - median, Number.EPSILON);
  const ppk = Math.min(...[lower, upper].filter((v) => v !== null));
  return {
    method: "percentile-ppk",
    n: values.length,
    median,
    p00135,
    p99865,
    lsl,
    usl,
    ppl: lower,
    ppu: upper,
    ppk,
    note: "Percentile Ppk replaces mu-/+3sigma with empirical 0.135/50/99.865 percentiles. Tail percentiles from small samples are unstable; n>=100 is advisable before quoting capability.",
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
