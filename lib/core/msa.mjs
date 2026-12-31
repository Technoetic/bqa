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

function requirePairs(pairs, name = "pairs") {
  if (!Array.isArray(pairs) || pairs.length < 2) throw new RangeError(`${name} must be an array of at least 2 pairs`);
  return pairs;
}

/**
 * Attribute agreement analysis.
 * records: [{ itemId, appraiser, verdict: boolean, reference?: boolean }]
 * Multiple records per (item, appraiser) are repeat trials.
 * verdict true means "read/accept". Reference, when present on any record
 * for an item, is the known truth for that item.
 */
export function attributeAgreement(records) {
  if (!Array.isArray(records) || records.length < 2) throw new RangeError("records must be an array of at least 2 records");
  const byItem = new Map();
  for (const [i, r] of records.entries()) {
    if (!r || typeof r !== "object") throw new RangeError(`records[${i}] must be an object`);
    if (r.itemId === undefined || r.itemId === null || String(r.itemId) === "") throw new RangeError(`records[${i}].itemId is required`);
    if (typeof r.appraiser !== "string" || !r.appraiser) throw new RangeError(`records[${i}].appraiser is required`);
    if (typeof r.verdict !== "boolean") throw new RangeError(`records[${i}].verdict must be boolean`);
    if (r.reference !== undefined && typeof r.reference !== "boolean") throw new RangeError(`records[${i}].reference must be boolean when present`);
    const key = String(r.itemId);
    if (!byItem.has(key)) byItem.set(key, { reference: undefined, byAppraiser: new Map() });
    const item = byItem.get(key);
    if (r.reference !== undefined) {
      if (item.reference !== undefined && item.reference !== r.reference) {
        throw new RangeError(`conflicting reference values for item ${key}`);
      }
      item.reference = r.reference;
    }
    if (!item.byAppraiser.has(r.appraiser)) item.byAppraiser.set(r.appraiser, []);
    item.byAppraiser.get(r.appraiser).push(r.verdict);
  }
  const appraisers = [...new Set(records.map((r) => r.appraiser))].sort();
  const items = [...byItem.entries()];

  const within = {};
  for (const appraiser of appraisers) {
    let judged = 0;
    let consistent = 0;
    for (const [, item] of items) {
      const trials = item.byAppraiser.get(appraiser);
      if (!trials || trials.length < 2) continue;
      judged++;
      if (trials.every((v) => v === trials[0])) consistent++;
    }
    within[appraiser] = {
      itemsWithRepeats: judged,
      consistentItems: consistent,
      agreement: judged === 0 ? null : consistent / judged,
    };
  }

  let betweenJudged = 0;
  let betweenAgree = 0;
  for (const [, item] of items) {
    const verdicts = [];
    for (const appraiser of appraisers) {
      const trials = item.byAppraiser.get(appraiser);
      if (trials?.length) verdicts.push(trials[0]);
    }
    if (verdicts.length < 2) continue;
    betweenJudged++;
    if (verdicts.every((v) => v === verdicts[0])) betweenAgree++;
  }

  const vsReference = {};
  for (const appraiser of appraisers) {
    let judged = 0;
    let correct = 0;
    let misses = 0; // reference accept, appraiser reject (false alarm against good labels)
    let falseAccepts = 0; // reference reject, appraiser accept (the dangerous direction)
    for (const [, item] of items) {
      if (item.reference === undefined) continue;
      const trials = item.byAppraiser.get(appraiser);
      if (!trials?.length) continue;
      judged++;
      const v = trials[0];
      if (v === item.reference) correct++;
      else if (item.reference === true) misses++;
      else falseAccepts++;
    }
    vsReference[appraiser] = judged === 0 ? null : {
      items: judged,
      effectiveness: correct / judged,
      missRate: misses / judged,
      falseAcceptRate: falseAccepts / judged,
      misses,
      falseAccepts,
    };
  }

  return {
    method: "attribute-agreement",
    items: items.length,
    appraisers,
    withinAppraiser: within,
    betweenAppraisers: {
      itemsJudged: betweenJudged,
      agreement: betweenJudged === 0 ? null : betweenAgree / betweenJudged,
    },
    vsReference,
    note: "Effectiveness/miss/false-accept split follows AIAG MSA attribute-agreement practice (industry convention, not a barcode standard). Oversample boundary items (grades near the accept threshold); agreement on easy items proves little.",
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
  const diffs = pairs.map(([a, b], i) => {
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
