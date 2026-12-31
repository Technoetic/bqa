/**
 * Opt-in measurement-system analysis (MSA, v0.9.0).
 *
 * Scanners, the embedded ZXing reader and commercial verifiers are treated
 * as appraisers. Read success/failure (categorical) and grade (ordinal or
 * continuous) agreement are measured separately, and bias is always
 * reported beside agreement — a correlation alone cannot show that one
 * appraiser systematically grades 0.5 higher than another.
 *
 * AIAG MSA thresholds (%GRR, effectiveness >= 90%) are automotive industry
 * practice, not barcode standards; they are named as such wherever used.
 * Nothing here turns a heuristic grade into an ISO/IEC 15426 grade.
 */

import { clopperPearsonLowerBound } from "./telemetry.mjs";

function requirePairs(pairs, name = "pairs") {
  if (!Array.isArray(pairs) || pairs.length < 2) throw new RangeError(`${name} must be an array of at least 2 pairs`);
  return pairs;
}

/** Attribute agreement with order-independent repeat handling.
 * IDs denote physical labels and optional repeated measurement identities.
 * Without trial IDs repeats are unpaired; no inferred trial order.
 * Independent-label confidence intervals require an explicit caller declaration.
 */
export function attributeAgreement(records, { independentItems = false, alpha = 0.05 } = {}) {
  if (!Array.isArray(records) || records.length < 2) throw new RangeError("records must be an array of at least 2 records");
  if (typeof independentItems !== "boolean") throw new RangeError("independentItems must be boolean");
  if (!Number.isFinite(alpha) || alpha <= 0 || alpha >= 1) throw new RangeError("alpha must be within (0,1)");
  const byItem = new Map();
  const validId = (x) => (typeof x === "string" && x.trim().length > 0) || Number.isSafeInteger(x);
  for (const [i, r] of records.entries()) {
    if (!r || typeof r !== "object" || Array.isArray(r)) throw new RangeError(`records[${i}] must be an object`);
    if (!validId(r.itemId)) throw new RangeError(`records[${i}].itemId is required`);
    if (typeof r.appraiser !== "string" || !r.appraiser.trim()) throw new RangeError(`records[${i}].appraiser is required`);
    if (typeof r.verdict !== "boolean") throw new RangeError(`records[${i}].verdict must be boolean`);
    if (r.reference !== undefined && typeof r.reference !== "boolean") throw new RangeError(`records[${i}].reference must be boolean when present`);
    if (r.trialId !== undefined && !validId(r.trialId)) throw new RangeError(`records[${i}].trialId is invalid`);
    const key = String(r.itemId);
    if (!byItem.has(key)) byItem.set(key, { reference: undefined, byAppraiser: new Map() });
    const item = byItem.get(key);
    if (r.reference !== undefined) {
      if (item.reference !== undefined && item.reference !== r.reference) throw new RangeError(`conflicting reference values for item ${key}`);
      item.reference = r.reference;
    }
    if (!item.byAppraiser.has(r.appraiser)) item.byAppraiser.set(r.appraiser, { trials: [], ids: new Map() });
    const group = item.byAppraiser.get(r.appraiser);
    if (r.trialId !== undefined) {
      const id = String(r.trialId);
      if (group.ids.has(id)) throw new RangeError(`duplicate trialId for item ${key}, appraiser ${r.appraiser}`);
      group.ids.set(id, r.verdict);
    }
    group.trials.push(r.verdict);
  }
  const appraisers = [...new Set(records.map((r) => r.appraiser))].sort();
  const items = [...byItem.values()];
  for (const item of items) for (const group of item.byAppraiser.values()) {
    if (group.ids.size !== 0 && group.ids.size !== group.trials.length) throw new RangeError("mixed identified and unidentified trials within item/appraiser");
  }
  const fraction = (x, n) => n ? x / n : null;
  const interval = (x, n) => independentItems && n ? {
    lower: clopperPearsonLowerBound(n, n - x, alpha / 2),
    upper: 1 - clopperPearsonLowerBound(n, x, alpha / 2),
  } : null;
  const measure = (x, n) => ({ count: x, denominator: n, rate: fraction(x, n), interval: interval(x, n) });
  const within = new Map(), vsReference = new Map();
  for (const appraiser of appraisers) {
    let judged = 0, consistent = 0, refItems = 0, correct = 0;
    let goodItems = 0, badItems = 0, misses = 0, falseAccepts = 0;
    let goodTrials = 0, badTrials = 0, trialMisses = 0, trialFalseAccepts = 0, mixed = 0;
    let unverifiedRepeats = 0;
    for (const item of items) {
      const group = item.byAppraiser.get(appraiser);
      if (!group) continue;
      const trials = group.trials;
      if (trials.length >= 2) {
        judged++;
        if (trials.every(v => v === trials[0])) consistent++;
        if (!group.ids.size) unverifiedRepeats++;
      }
      if (item.reference === undefined) continue;
      refItems++;
      const accepted = trials.filter(Boolean).length;
      const rejected = trials.length - accepted;
      if (accepted && rejected) mixed++;
      if (item.reference) {
        goodItems++;
        goodTrials += trials.length;
        trialMisses += rejected;
        if (rejected) misses++;
        else correct++;
      } else {
        badItems++;
        badTrials += trials.length;
        trialFalseAccepts += accepted;
        if (accepted) falseAccepts++;
        else correct++;
      }
    }
    within.set(appraiser, {
      itemsWithRepeats: judged, consistentItems: consistent, agreement: fraction(consistent, judged),
      unidentifiedRepeatItems: unverifiedRepeats, confidenceInterval: interval(consistent, judged),
    });
    vsReference.set(appraiser, refItems === 0 ? null : {
      items: refItems, effectiveness: fraction(correct, refItems),
      missRate: fraction(misses, refItems), falseAcceptRate: fraction(falseAccepts, refItems),
      misses, falseAccepts, mixedVerdictItems: mixed,
      // Class-conditional, any failed trial per physical label. Never pool
      // good and bad denominators, and do not treat repeated rows as independent.
      missGivenGood: measure(misses, goodItems), falseAcceptGivenBad: measure(falseAccepts, badItems),
      effectivenessInterval: interval(correct, refItems),
      perTrial: {
        trials: goodTrials + badTrials,
        effectiveness: fraction(goodTrials + badTrials - trialMisses - trialFalseAccepts, goodTrials + badTrials),
        missGivenGood: { count: trialMisses, denominator: goodTrials, rate: fraction(trialMisses, goodTrials) },
        falseAcceptGivenBad: { count: trialFalseAccepts, denominator: badTrials, rate: fraction(trialFalseAccepts, badTrials) },
        interval: null,
      },
    });
  }
  let betweenJudged = 0, betweenAgree = 0, incompleteItems = 0;
  let alignedTrialSets = 0, alignedTrialAgreement = 0, unpairedTrialSlots = 0, unidentifiedTrialItems = 0;
  for (const item of items) {
    const groups = [...item.byAppraiser.values()];
    if (appraisers.length < 2 || groups.length !== appraisers.length) {
      incompleteItems++;
      continue;
    }
    betweenJudged++;
    const verdicts = groups.flatMap(g => g.trials);
    if (verdicts.every(v => v === verdicts[0])) betweenAgree++;
    if (groups.every(g => g.ids.size > 0)) {
      for (const id of new Set(groups.flatMap(g => [...g.ids.keys()]))) {
        if (!groups.every(g => g.ids.has(id))) { unpairedTrialSlots++; continue; }
        alignedTrialSets++;
        if (groups.every(g => g.ids.get(id) === groups[0].ids.get(id))) alignedTrialAgreement++;
      }
    } else {
      // Unknown number of comparable trials; count the item, not fake slots.
      unidentifiedTrialItems++;
    }
  }
  return {
    method: "attribute-agreement", analysisVersion: 2, items: items.length, appraisers,
    withinAppraiser: Object.fromEntries(within),
    betweenAppraisers: {
      itemsJudged: betweenJudged, agreement: fraction(betweenAgree, betweenJudged),
      incompleteItems, confidenceInterval: interval(betweenAgree, betweenJudged),
      perAlignedTrial: { sets: alignedTrialSets, matches: alignedTrialAgreement,
        agreement: fraction(alignedTrialAgreement, alignedTrialSets), unpairedTrialSlots, unidentifiedTrialItems,
        interval: null },
    },
    vsReference: Object.fromEntries(vsReference),
    confidence: { method: "clopper-pearson-two-sided", alpha, independentItemsDeclared: independentItems,
      status: independentItems ? "conditional_on_caller_declaration" : "not_computed" },
    note: "All-trials item agreement and per-trial rates are separate. missRate/falseAcceptRate use all referenced items; missGivenGood/falseAcceptGivenBad use class-specific items. Missing reference or denominator is null, not zero. Explicit trial IDs are required for aligned-trial agreement; repeated trials are not independent items. Caller independence and reference truth are not verified. Not an ISO barcode grade.",
  };
}

/**
 * Weighted Cohen's kappa for ordinal grade pairs [[a, b], ...].
 * weights: "quadratic" (default), "linear", or "none" (plain kappa).
 * categories defaults to the sorted union of observed values; pass the
 * full grade scale so unobserved categories still count in the weights.
 */
export function weightedKappa(pairs, { weights = "quadratic", categories = null } = {}) {
  requirePairs(pairs);
  if (!["quadratic", "linear", "none"].includes(weights)) throw new RangeError('weights must be "quadratic", "linear" or "none"');
  for (const [i, p] of pairs.entries()) {
    if (!Array.isArray(p) || p.length !== 2) throw new RangeError(`pairs[${i}] must be a [a, b] pair`);
  }
  const cats = categories ?? [...new Set(pairs.flat())].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  if (!Array.isArray(cats) || cats.length < 2) throw new RangeError("categories must contain at least 2 values");
  const idx = new Map(cats.map((c, i) => [c, i]));
  if (idx.size !== cats.length) throw new RangeError("categories must be unique");
  const n = cats.length;
  const observed = Array.from({ length: n }, () => new Array(n).fill(0));
  for (const [a, b] of pairs) {
    if (!idx.has(a) || !idx.has(b)) throw new RangeError("pair value outside declared categories");
    observed[idx.get(a)][idx.get(b)]++;
  }
  const total = pairs.length;
  const rowMarginal = observed.map((row) => row.reduce((x, y) => x + y, 0) / total);
  const colMarginal = cats.map((_, j) => observed.reduce((x, row) => x + row[j], 0) / total);
  const weight = (i, j) => {
    if (weights === "none") return i === j ? 1 : 0;
    const d = Math.abs(i - j) / (n - 1);
    return weights === "linear" ? 1 - d : 1 - d * d;
  };
  let po = 0;
  let pe = 0;
  let exact = 0;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      po += weight(i, j) * (observed[i][j] / total);
      pe += weight(i, j) * rowMarginal[i] * colMarginal[j];
      if (i === j) exact += observed[i][j];
    }
  }
  const kappa = pe === 1 ? null : (po - pe) / (1 - pe);
  return {
    method: "weighted-kappa",
    weights,
    categories: cats,
    pairs: total,
    exactAgreement: exact / total,
    weightedObserved: po,
    weightedExpected: pe,
    kappa,
    note: kappa === null
      ? "Kappa undefined: expected weighted agreement is 1 (single-category marginals). Report exact agreement instead."
      : "Quadratic weights penalize a two-grade disagreement four times a one-grade disagreement. Kappa is prevalence-sensitive; report exact agreement and the marginals beside it.",
  };
}

/**
 * ICC(2,1): two-way random effects, absolute agreement, single measurement.
 * matrix: rows = items, columns = appraisers, complete data required.
 * Returns variance components so bias between appraisers stays visible.
 */
export function intraclassCorrelation(matrix) {
  if (!Array.isArray(matrix) || matrix.length < 2) throw new RangeError("matrix must have at least 2 item rows");
  const k = Array.isArray(matrix[0]) ? matrix[0].length : 0;
  if (k < 2) throw new RangeError("matrix must have at least 2 appraiser columns");
  for (const [i, row] of matrix.entries()) {
    if (!Array.isArray(row) || row.length !== k) throw new RangeError(`matrix[${i}] must have ${k} columns`);
    for (const v of row) {
      if (typeof v !== "number" || !Number.isFinite(v)) throw new RangeError("matrix must contain only finite numbers");
    }
  }
  const n = matrix.length;
  const grand = matrix.flat().reduce((a, b) => a + b, 0) / (n * k);
  const rowMeans = matrix.map((row) => row.reduce((a, b) => a + b, 0) / k);
  const colMeans = Array.from({ length: k }, (_, j) => matrix.reduce((a, row) => a + row[j], 0) / n);
  const ssRows = k * rowMeans.reduce((a, m) => a + (m - grand) ** 2, 0);
  const ssCols = n * colMeans.reduce((a, m) => a + (m - grand) ** 2, 0);
  const ssTotal = matrix.flat().reduce((a, v) => a + (v - grand) ** 2, 0);
  const ssError = ssTotal - ssRows - ssCols;
  const msRows = ssRows / (n - 1);
  const msCols = ssCols / (k - 1);
  const msError = ssError / ((n - 1) * (k - 1));
  const denom = msRows + (k - 1) * msError + (k / n) * (msCols - msError);
  const icc = denom === 0 ? null : (msRows - msError) / denom;
  return {
    method: "icc-2-1",
    items: n,
    appraisers: k,
    icc,
    appraiserMeans: colMeans,
    meanSquare: { items: msRows, appraisers: msCols, error: msError },
    note: "ICC(2,1) absolute agreement penalizes systematic appraiser bias, unlike a consistency ICC or correlation. Complete item x appraiser data is required; missing cells are rejected, not imputed.",
  };
}

/**
 * Bland–Altman agreement for continuous grade pairs [[a, b], ...]:
 * mean bias and 95% limits of agreement (bias +/- 1.96 sd of differences).
 */
export function blandAltman(pairs) {
  requirePairs(pairs);
  const diffs = pairs.map((pair, i) => {
    if (!Array.isArray(pair) || pair.length !== 2) throw new RangeError(`pairs[${i}] must be a [a, b] pair`);
    const [a, b] = pair;
    if (typeof a !== "number" || !Number.isFinite(a) || typeof b !== "number" || !Number.isFinite(b)) {
      throw new RangeError(`pairs[${i}] must be finite numbers`);
    }
    return a - b;
  });
  const bias = diffs.reduce((x, y) => x + y, 0) / diffs.length;
  const sd = Math.sqrt(diffs.reduce((x, d) => x + (d - bias) ** 2, 0) / (diffs.length - 1));
  return {
    method: "bland-altman",
    pairs: pairs.length,
    bias,
    sdOfDifferences: sd,
    limitsOfAgreement: { lower: bias - 1.96 * sd, upper: bias + 1.96 * sd },
    note: "Bias is appraiser A minus B. Limits of agreement describe where 95% of differences fall; they are not a pass/fail specification unless the process owner declares one.",
  };
}
