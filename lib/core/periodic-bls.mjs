/**
 * Opt-in v0.7.0 Periodic Box/Dip Detection (BLS, Sparse BLS, Robust 1-Norm L1),
 * Spatial Pixel/Column Defect Attribution, and Multi-Device Ensemble Drift &
 * Gapped Coherence Audit.
 *
 * Pure isomorphic JS, zero node:* imports, zero external runtime dependencies.
 * Conceptually informed by:
 * - Kovacs, Zucker & Mazeh (A&A 2002, arXiv:astro-ph/0206099) — Box-fitting Least Squares (BLS)
 * - Panahi & Zucker (2021, arXiv:2103.06193) — Sparse BLS (unbinned phase-independent scan)
 * - Hippke & Heller (A&A 2019, arXiv:1901.02015; hippke/tls MIT — concept only) — ramp/trapezoid dip profile
 * - Kunimoto et al. (2025, arXiv:2509.10619) & AstroQ GET /tess/pixels & POST /periodogram — spatial vetting & pre-execution grid budget
 * - Makarov et al. (2024, arXiv:2405.12324) — Robust 1-norm (L1) periodograms
 * - Basant et al. (2025, arXiv:2502.15074) — Ensemble instrumental drift calibration
 * - Dodson-Robinson & Haley (2025, arXiv:2505.06368) — Gapped multitaper/windowed coherence without gap interpolation
 *
 * Clean-room JavaScript implementation; no upstream code is copied or bundled.
 */

const _blsMaxSamples = 20_000;
const _blsMaxPeriods = 4_096;
const _blsMaxWorkUnits = 25_000_000;
const _blsMaxFrames = 64;
const _blsMaxDevices = 128;

function _blsParseTime(sample, fallbackIdx) {
  if (sample == null || typeof sample !== "object") return fallbackIdx;
  if (typeof sample.t === "number") return sample.t;
  if (typeof sample.timestamp === "number") return sample.timestamp;
  if (typeof sample.timestamp === "string") {
    const ms = Date.parse(sample.timestamp);
    return Number.isFinite(ms) ? ms / 1000 : NaN;
  }
  if (typeof sample.index === "number") return sample.index;
  return fallbackIdx;
}

function _blsParseValue(sample) {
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

function _blsMedian(arr) {
  if (!arr.length) return 0;
  const s = Float64Array.from(arr).sort();
  const m = s.length >> 1;
  return (s.length & 1) ? s[m] : 0.5 * (s[m - 1] + s[m]);
}

function _blsMadSigma(arr, med) {
  if (arr.length < 2) return 0;
  const dev = new Float64Array(arr.length);
  for (let i = 0; i < arr.length; i++) dev[i] = Math.abs(arr[i] - med);
  return 1.4826 * _blsMedian(dev);
}

function _blsWindowPowerAtFreq(times, freq) {
  const n = times.length;
  if (n === 0) return 0;
  const omega = 2 * Math.PI * freq;
  let cs = 0;
  let ss = 0;
  for (let i = 0; i < n; i++) {
    const a = omega * times[i];
    cs += Math.cos(a);
    ss += Math.sin(a);
  }
  return (cs * cs + ss * ss) / (n * n);
}

function _blsPrng(seed) {
  let a = (seed >>> 0) || 1;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function _blsBuildPeriodGrid(tArr, spanT, { minPeriod, maxPeriod, periods, nPeriods }) {
  if (periods != null) {
    if (!Array.isArray(periods) || periods.length === 0) throw new Error("INVALID_PERIODIC_SAMPLES");
    if (periods.length > _blsMaxPeriods) throw new Error("PERIODIC_GRID_LIMIT_EXCEEDED");
    const list = [];
    for (let i = 0; i < periods.length; i++) {
      const p = Number(periods[i]);
      if (!Number.isFinite(p) || !(p > 0)) throw new Error("INVALID_PERIODIC_SAMPLES");
      list.push(p);
    }
    list.sort((a, b) => a - b);
    const dedup = [list[0]];
    for (let i = 1; i < list.length; i++) {
      if (list[i] > list[i - 1] * (1 + 1e-12)) dedup.push(list[i]);
    }
    return Float64Array.from(dedup);
  }

  const sortedT = Float64Array.from(tArr).sort();
  const diffs = [];
  for (let i = 1; i < sortedT.length; i++) {
    const d = sortedT[i] - sortedT[i - 1];
    if (d > 1e-12) diffs.push(d);
  }
  const medDt = diffs.length ? _blsMedian(diffs) : spanT / Math.max(1, tArr.length - 1);
  const pMin = minPeriod != null ? Number(minPeriod) : Math.max(2 * medDt, spanT / 40);
  const pMax = maxPeriod != null ? Number(maxPeriod) : spanT / 2;
  if (!Number.isFinite(pMin) || !Number.isFinite(pMax) || !(pMin > 0) || !(pMax > pMin)) {
    throw new Error("INVALID_PERIODIC_SAMPLES");
  }
  const fMin = 1 / pMax;
  const fMax = 1 / pMin;
  const count = nPeriods != null ? Number(nPeriods) : Math.min(512, Math.max(32, Math.ceil((fMax - fMin) * spanT * 4)));
  if (!Number.isSafeInteger(count) || count < 4 || count > _blsMaxPeriods) {
    throw new Error("PERIODIC_GRID_LIMIT_EXCEEDED");
  }
  const grid = new Float64Array(count);
  const df = (fMax - fMin) / Math.max(1, count - 1);
  for (let i = 0; i < count; i++) {
    grid[count - 1 - i] = 1 / (fMin + i * df);
  }
  return grid;
}

/**
 * Evaluates binned BLS (Kovacs et al. 2002) at one period P across fractional durations q in qGrid.
 * `sign = +1` detects narrow positive bursts/spikes (failure rate spikes);
 * `sign = -1` detects narrow negative dips (reflectance/read-rate dropouts).
 */
function _blsEvalBinned(tArr, yCentered, yNorm2, P, nBins, qGrid, sign, rampEdge) {
  const N = tArr.length;
  const binSum = new Float64Array(nBins);
  const binCnt = new Int32Array(nBins);
  for (let i = 0; i < N; i++) {
    const ph = ((tArr[i] % P) + P) % P;
    const b = Math.min(nBins - 1, Math.floor((ph / P) * nBins));
    binSum[b] += yCentered[i];
    binCnt[b]++;
  }

  // Doubled circular prefix sums for O(nBins * |qGrid|) exact circular window evaluation
  const prefSum = new Float64Array(2 * nBins + 1);
  const prefCnt = new Int32Array(2 * nBins + 1);
  for (let i = 0; i < 2 * nBins; i++) {
    const b = i >= nBins ? i - nBins : i;
    prefSum[i + 1] = prefSum[i] + binSum[b];
    prefCnt[i + 1] = prefCnt[i] + binCnt[b];
  }

  let bestSr = 0;
  let bestPhase = 0;
  let bestQ = qGrid[0];
  let bestDepth = 0;
  let bestInCount = 0;

  for (let qi = 0; qi < qGrid.length; qi++) {
    const q = qGrid[qi];
    const widthBins = Math.max(1, Math.min(nBins - 1, Math.round(q * nBins)));
    for (let start = 0; start < nBins; start++) {
      const end = start + widthBins;
      const rCnt = prefCnt[end] - prefCnt[start];
      if (rCnt < 2 || rCnt >= N - 1) continue;
      const r = rCnt / N;
      const s = (prefSum[end] - prefSum[start]) / N;
      if (sign * s <= 0) continue;
      let sr = (s * s) / (r * (1 - r));
      if (rampEdge && widthBins >= 3) {
        // Exact OLS variance reduction against trapezoid template (w=0.5 on boundary bins, w=1 interior)
        const edgeS = (binSum[start % nBins] + binSum[(end - 1) % nBins]) / N;
        const edgeR = (binCnt[start % nBins] + binCnt[(end - 1) % nBins]) / N;
        const effS = s - 0.5 * edgeS;
        const m1 = r - 0.5 * edgeR;
        const m2 = r - 0.75 * edgeR; // 1^2 - 0.5^2 = 0.75
        const varW = m2 - m1 * m1;
        if (varW > 1e-12 && sign * effS > 0) {
          const srRamp = (effS * effS) / varW;
          if (srRamp > sr) sr = srRamp;
        }
      }
      if (sr > bestSr) {
        bestSr = sr;
        bestPhase = start / nBins;
        bestQ = widthBins / nBins;
        const inMean = (prefSum[end] - prefSum[start]) / rCnt;
        const outMean = -(prefSum[end] - prefSum[start]) / (N - rCnt);
        bestDepth = inMean - outMean;
        bestInCount = rCnt;
      }
    }
  }
  const power = yNorm2 > 1e-15 ? Math.min(1, bestSr / (yNorm2 / N)) : 0;
  return { sr: bestSr, power, phase: bestPhase, dutyCycle: bestQ, depth: bestDepth, inCount: bestInCount };
}

/**
 * Evaluates unbinned Sparse BLS (Panahi & Zucker 2021 arXiv:2103.06193) at period P.
 * Sorts exact folded phases and slides a two-pointer window of duration q*P without phase binning.
 */
function _blsEvalSparse(tArr, yCentered, yNorm2, P, qGrid, sign, rampEdge, orderBuf, phaseBuf) {
  const N = tArr.length;
  for (let i = 0; i < N; i++) {
    const ph = ((tArr[i] % P) + P) % P;
    phaseBuf[i] = ph / P;
    orderBuf[i] = i;
  }
  orderBuf.sort((a, b) => phaseBuf[a] - phaseBuf[b]);

  // Build circular doubled arrays of length 2N
  const ph2 = new Float64Array(2 * N);
  const prefY = new Float64Array(2 * N + 1);
  for (let i = 0; i < N; i++) {
    const idx = orderBuf[i];
    const pVal = phaseBuf[idx];
    const yVal = yCentered[idx];
    ph2[i] = pVal;
    ph2[i + N] = pVal + 1;
    prefY[i + 1] = prefY[i] + yVal;
  }
  for (let i = 0; i < N; i++) {
    prefY[N + i + 1] = prefY[N + i] + yCentered[orderBuf[i]];
  }

  let bestSr = 0;
  let bestPhase = 0;
  let bestQ = qGrid[0];
  let bestDepth = 0;
  let bestInCount = 0;

  for (let qi = 0; qi < qGrid.length; qi++) {
    const q = qGrid[qi];
    let right = 0;
    for (let left = 0; left < N; left++) {
      const limit = ph2[left] + q;
      if (right < left) right = left;
      while (right < left + N && ph2[right] <= limit) right++;
      const rCnt = right - left;
      if (rCnt < 2 || rCnt >= N - 1) continue;
      const sumIn = prefY[right] - prefY[left];
      const s = sumIn / N;
      if (sign * s <= 0) continue;
      const r = rCnt / N;
      let sr = (s * s) / (r * (1 - r));
      if (rampEdge && rCnt >= 3) {
        const edgeS = (yCentered[orderBuf[left % N]] + yCentered[orderBuf[(right - 1) % N]]) / N;
        const edgeR = 2 / N;
        const effS = s - 0.5 * edgeS;
        const m1 = r - 0.5 * edgeR;
        const m2 = r - 0.75 * edgeR;
        const varW = m2 - m1 * m1;
        if (varW > 1e-12 && sign * effS > 0) {
          const srRamp = (effS * effS) / varW;
          if (srRamp > sr) sr = srRamp;
        }
      }
      if (sr > bestSr) {
        bestSr = sr;
        bestPhase = ph2[left];
        bestQ = q;
        bestDepth = (sumIn / rCnt) - (-sumIn / (N - rCnt));
        bestInCount = rCnt;
      }
    }
  }
  const power = yNorm2 > 1e-15 ? Math.min(1, bestSr / (yNorm2 / N)) : 0;
  return { sr: bestSr, power, phase: bestPhase, dutyCycle: bestQ, depth: bestDepth, inCount: bestInCount };
}

/**
 * Box-fitting Least Squares (`method: "bls"`, Kovacs et al. 2002 arXiv:astro-ph/0206099)
 * and unbinned Sparse BLS (`method: "sbls"`, Panahi & Zucker 2021 arXiv:2103.06193)
 * with optional TLS-style trapezoid ingress/egress weighting (`rampEdge: true`,
 * Hippke & Heller 2019 arXiv:1901.02015) for narrow duty-cycle periodic hardware defects
 * (platen roller nick, ribbon splice bump, periodic head-dot dropout).
 *
 * Enforces an explicit AstroQ-style pre-execution grid budget without silently thinning grids.
 */
export function detectPeriodicDipBls(samples, {
  method = "bls",
  minPeriod = null,
  maxPeriod = null,
  periods = null,
  nPeriods = null,
  minDutyCycle = 0.02,
  maxDutyCycle = 0.25,
  nDurations = 8,
  nBins = 50,
  dipDirection = "auto",
  rampEdge = false,
  alpha = 0.05,
  sdeThreshold = 6.0,
  aliasWindowThreshold = 0.6,
  topK = 5,
} = {}) {
  const dirMap = { auto: "auto", high: "high", low: "low", up: "high", down: "low" };
  if (!["bls", "sbls"].includes(method)) throw new Error("INVALID_PERIODIC_SAMPLES");
  if (!Object.prototype.hasOwnProperty.call(dirMap, dipDirection)) throw new Error("INVALID_PERIODIC_SAMPLES");
  dipDirection = dirMap[dipDirection];
  if (!Array.isArray(samples)) throw new Error("INVALID_PERIODIC_SAMPLES");
  if (samples.length > _blsMaxSamples) throw new Error("PERIODIC_SAMPLE_LIMIT_EXCEEDED");
  if (!Number.isFinite(alpha) || !(alpha > 0 && alpha < 1)) throw new Error("INVALID_ALPHA");
  if (!Number.isFinite(minDutyCycle) || !Number.isFinite(maxDutyCycle) || !(minDutyCycle > 0) || !(maxDutyCycle < 0.5) || minDutyCycle > maxDutyCycle) {
    throw new Error("INVALID_PERIODIC_SAMPLES");
  }
  if (!Number.isSafeInteger(nDurations) || nDurations < 1 || nDurations > 64) throw new Error("INVALID_PERIODIC_SAMPLES");
  if (!Number.isSafeInteger(nBins) || nBins < 8 || nBins > 400) throw new Error("INVALID_PERIODIC_SAMPLES");
  if (!Number.isFinite(sdeThreshold) || sdeThreshold <= 0) throw new Error("INVALID_PERIODIC_SAMPLES");
  if (!Number.isFinite(aliasWindowThreshold) || !(aliasWindowThreshold > 0 && aliasWindowThreshold <= 1)) {
    throw new Error("INVALID_PERIODIC_SAMPLES");
  }
  if (!Number.isSafeInteger(topK) || topK < 1 || topK > 20) throw new Error("INVALID_PERIODIC_SAMPLES");

  const N = samples.length;
  const empty = (reason) => ({
    algorithm: method === "sbls" ? "sparse-box-least-squares" : "box-least-squares",
    method,
    rampEdge: Boolean(rampEdge),
    n: N,
    estimable: false,
    reason,
    dipDirection: dipDirection === "auto" ? "high" : dipDirection,
    dominantPeriod: null,
    bestFrequency: null,
    bestPhase: null,
    bestDutyCycle: null,
    dipDepth: 0,
    inBoxCount: 0,
    peakSr: 0,
    peakPower: 0,
    sde: 0,
    windowPower: 0,
    aliasingWarning: false,
    significant: false,
    rawSignificantBeforeAliasCheck: false,
    pValueApprox: 1,
    alpha,
    sdeThreshold,
    periodsEvaluated: 0,
    durationsEvaluated: nDurations,
    spectrumTopK: [],
    isIsoGrade: false,
    isCertification: false,
    means: "Periodic box/dip defect detector (BLS/SBLS) for narrow-duty-cycle mechanical faults; insufficient or degenerate samples.",
  });

  if (N < 8) return empty("INSUFFICIENT_SAMPLES");

  const tArr = new Float64Array(N);
  const yArr = new Float64Array(N);
  let tMin = Infinity;
  let tMax = -Infinity;
  let yMean = 0;
  let allBinary = true;
  for (let i = 0; i < N; i++) {
    const t = _blsParseTime(samples[i], i);
    const y = _blsParseValue(samples[i]);
    if (!Number.isFinite(t) || !Number.isFinite(y)) throw new Error("INVALID_PERIODIC_SAMPLE");
    tArr[i] = t;
    yArr[i] = y;
    if (t < tMin) tMin = t;
    if (t > tMax) tMax = t;
    yMean += y;
    if (y !== 0 && y !== 1) allBinary = false;
  }
  const spanT = tMax - tMin;
  if (!(spanT > 1e-12)) return empty("ZERO_TIME_SPAN");
  yMean /= N;
  for (let i = 0; i < N; i++) tArr[i] -= tMin;

  const yCentered = new Float64Array(N);
  let yNorm2 = 0;
  for (let i = 0; i < N; i++) {
    const c = yArr[i] - yMean;
    yCentered[i] = c;
    yNorm2 += c * c;
  }
  if (!(yNorm2 > 1e-15)) return empty("CONSTANT_SIGNAL");

  const periodGrid = _blsBuildPeriodGrid(tArr, spanT, { minPeriod, maxPeriod, periods, nPeriods });
  const nP = periodGrid.length;
  // AstroQ POST /periodogram pre-execution compute budget guard (never silently thin grid!)
  const workUnits = N * nP * nDurations;
  if (workUnits > _blsMaxWorkUnits) {
    throw new Error("PERIODIC_GRID_LIMIT_EXCEEDED");
  }

  const qGrid = new Float64Array(nDurations);
  if (nDurations === 1) {
    qGrid[0] = minDutyCycle;
  } else {
    const dq = (maxDutyCycle - minDutyCycle) / (nDurations - 1);
    for (let i = 0; i < nDurations; i++) qGrid[i] = minDutyCycle + i * dq;
  }

  // Decide direction: binary 0/1 defect streams look for positive spikes ("high") unless overridden;
  // continuous contrast/FPRR streams with skew < 0 look for downward dropouts ("low").
  let resolvedDir = dipDirection;
  if (resolvedDir === "auto") {
    if (allBinary) {
      resolvedDir = yMean <= 0.5 ? "high" : "low";
    } else {
      let m3 = 0;
      for (let i = 0; i < N; i++) m3 += yCentered[i] * yCentered[i] * yCentered[i];
      resolvedDir = m3 >= 0 ? "high" : "low";
    }
  }
  const sign = resolvedDir === "high" ? 1 : -1;

  const srVals = new Float64Array(nP);
  const powerVals = new Float64Array(nP);
  const metaList = new Array(nP);
  const orderBuf = method === "sbls" ? new Array(N) : null;
  const phaseBuf = method === "sbls" ? new Float64Array(N) : null;

  let bestIdx = 0;
  let bestSr = -1;
  for (let p = 0; p < nP; p++) {
    const P = periodGrid[p];
    const r = method === "sbls"
      ? _blsEvalSparse(tArr, yCentered, yNorm2, P, qGrid, sign, rampEdge, orderBuf, phaseBuf)
      : _blsEvalBinned(tArr, yCentered, yNorm2, P, nBins, qGrid, sign, rampEdge);
    srVals[p] = Math.sqrt(Math.max(0, r.sr));
    powerVals[p] = r.power;
    metaList[p] = r;
    if (srVals[p] > bestSr) {
      bestSr = srVals[p];
      bestIdx = p;
    }
  }

  // Signal Detection Efficiency (SDE) using both standard deviation and robust MAD sigma
  let srMean = 0;
  for (let i = 0; i < nP; i++) srMean += srVals[i];
  srMean /= nP;
  let srVar = 0;
  for (let i = 0; i < nP; i++) {
    const d = srVals[i] - srMean;
    srVar += d * d;
  }
  const srStd = Math.sqrt(srVar / Math.max(1, nP - 1));
  const srMed = _blsMedian(srVals);
  const srMad = _blsMadSigma(srVals, srMed);
  const sdeStd = srStd > 1e-12 ? (bestSr - srMean) / srStd : 0;
  const sdeRobust = srMad > 1e-12 ? (bestSr - srMed) / srMad : sdeStd;
  // Robust MAD-based SDE avoids strong P/2 & 2P harmonics inflating srStd and suppressing true detections
  const sde = Math.max(0, srMad > 1e-12 ? sdeRobust : sdeStd);

  const bestPeriod = periodGrid[bestIdx];
  const bestFreq = 1 / bestPeriod;
  const bestMeta = metaList[bestIdx];
  const winPow = _blsWindowPowerAtFreq(tArr, bestFreq);
  const aliasingWarning = winPow >= aliasWindowThreshold;

  // F-test / Beta-tail conservative Bonferroni p-value across effective independent trial count
  const df2 = Math.max(1, N - 2);
  const r2 = Math.max(0, Math.min(1 - 1e-15, bestMeta.power));
  const singleTail = Math.pow(1 - r2, df2 * 0.5);
  const nTrialsEff = Math.max(1, nP * Math.max(1, Math.round(1 / Math.max(minDutyCycle, 0.02))));
  const pValueApprox = Math.min(1, singleTail * nTrialsEff);

  const rawSignificant = sde >= sdeThreshold && pValueApprox <= alpha && bestMeta.inCount >= 2;
  const significant = rawSignificant && !aliasingWarning;

  const ranked = Array.from({ length: nP }, (_, i) => i)
    .sort((a, b) => srVals[b] - srVals[a])
    .slice(0, topK)
    .map((i) => ({
      period: Number(periodGrid[i].toFixed(6)),
      frequency: Number((1 / periodGrid[i]).toFixed(6)),
      sr: Number(srVals[i].toFixed(6)),
      power: Number(powerVals[i].toFixed(6)),
      phase: Number(metaList[i].phase.toFixed(4)),
      dutyCycle: Number(metaList[i].dutyCycle.toFixed(4)),
      depth: Number(metaList[i].depth.toFixed(6)),
    }));

  return {
    algorithm: method === "sbls" ? "sparse-box-least-squares" : "box-least-squares",
    method,
    rampEdge: Boolean(rampEdge),
    n: N,
    estimable: true,
    reason: null,
    dipDirection: resolvedDir,
    dominantPeriod: Number(bestPeriod.toFixed(6)),
    bestFrequency: Number(bestFreq.toFixed(6)),
    bestPhase: Number(bestMeta.phase.toFixed(4)),
    bestDutyCycle: Number(bestMeta.dutyCycle.toFixed(4)),
    dipDepth: Number(bestMeta.depth.toFixed(6)),
    inBoxCount: bestMeta.inCount,
    peakSr: Number(bestSr.toFixed(6)),
    peakPower: Number(bestMeta.power.toFixed(6)),
    sde: Number(sde.toFixed(4)),
    sdeStd: Number(sdeStd.toFixed(4)),
    sdeRobust: Number(sdeRobust.toFixed(4)),
    windowPower: Number(winPow.toFixed(6)),
    aliasingWarning,
    pValueApprox: Number(pValueApprox.toPrecision(6)),
    alpha,
    sdeThreshold,
    rawSignificantBeforeAliasCheck: rawSignificant,
    significant,
    periodsEvaluated: nP,
    durationsEvaluated: nDurations,
    workUnits,
    spectrumTopK: ranked,
    isIsoGrade: false,
    isCertification: false,
    means: "Periodic box/dip defect scan (BLS/SBLS) targeting narrow-duty-cycle mechanical defects such as platen roller nicks or ribbon splices; observational only, not an ISO grade.",
  };
}

/**
 * Robust 1-norm (L1) periodogram for noisy non-Gaussian irregular scan telemetry
 * (Makarov et al. 2024 arXiv:2405.12324).
 * Uses iteratively reweighted least squares (IRLS) L1 regression at each trial frequency
 * so isolated scanner-cradle outlier bursts do not corrupt periodic defect detection.
 */
export function detectPeriodic1Norm(samples, {
  minPeriod = null,
  maxPeriod = null,
  periods = null,
  nPeriods = null,
  irlsIterations = 8,
  alpha = 0.05,
  aliasWindowThreshold = 0.6,
  topK = 5,
} = {}) {
  if (!Array.isArray(samples)) throw new Error("INVALID_PERIODIC_SAMPLES");
  if (samples.length > _blsMaxSamples) throw new Error("PERIODIC_SAMPLE_LIMIT_EXCEEDED");
  if (!Number.isFinite(alpha) || !(alpha > 0 && alpha < 1)) throw new Error("INVALID_ALPHA");
  if (!Number.isSafeInteger(irlsIterations) || irlsIterations < 2 || irlsIterations > 25) {
    throw new Error("INVALID_PERIODIC_SAMPLES");
  }
  if (!Number.isFinite(aliasWindowThreshold) || !(aliasWindowThreshold > 0 && aliasWindowThreshold <= 1)) {
    throw new Error("INVALID_PERIODIC_SAMPLES");
  }
  if (!Number.isSafeInteger(topK) || topK < 1 || topK > 20) throw new Error("INVALID_PERIODIC_SAMPLES");

  const N = samples.length;
  if (N < 8) {
    return {
      algorithm: "robust-1norm-periodogram",
      n: N,
      estimable: false,
      reason: "INSUFFICIENT_SAMPLES",
      dominantPeriod: null,
      bestFrequency: null,
      peakL1Reduction: 0,
      windowPower: 0,
      aliasingWarning: false,
      significant: false,
      spectrumTopK: [],
      isIsoGrade: false,
      isCertification: false,
      means: "Robust 1-norm (L1) periodogram resistant to heavy-tailed outlier bursts; insufficient samples.",
    };
  }

  const tArr = new Float64Array(N);
  const yArr = new Float64Array(N);
  let tMin = Infinity;
  let tMax = -Infinity;
  for (let i = 0; i < N; i++) {
    const t = _blsParseTime(samples[i], i);
    const y = _blsParseValue(samples[i]);
    if (!Number.isFinite(t) || !Number.isFinite(y)) throw new Error("INVALID_PERIODIC_SAMPLE");
    tArr[i] = t;
    yArr[i] = y;
    if (t < tMin) tMin = t;
    if (t > tMax) tMax = t;
  }
  const spanT = tMax - tMin;
  if (!(spanT > 1e-12)) {
    return {
      algorithm: "robust-1norm-periodogram",
      n: N,
      estimable: false,
      reason: "ZERO_TIME_SPAN",
      dominantPeriod: null,
      bestFrequency: null,
      peakL1Reduction: 0,
      windowPower: 0,
      aliasingWarning: false,
      significant: false,
      spectrumTopK: [],
      isIsoGrade: false,
      isCertification: false,
      means: "Robust 1-norm periodogram; zero time span.",
    };
  }
  for (let i = 0; i < N; i++) tArr[i] -= tMin;

  const yMed = _blsMedian(yArr);
  let baseL1 = 0;
  for (let i = 0; i < N; i++) baseL1 += Math.abs(yArr[i] - yMed);
  if (!(baseL1 > 1e-12)) {
    return {
      algorithm: "robust-1norm-periodogram",
      n: N,
      estimable: true,
      reason: "CONSTANT_SIGNAL",
      dominantPeriod: null,
      bestFrequency: null,
      peakL1Reduction: 0,
      windowPower: 0,
      aliasingWarning: false,
      significant: false,
      spectrumTopK: [],
      isIsoGrade: false,
      isCertification: false,
      means: "Robust 1-norm periodogram; constant signal.",
    };
  }

  const periodGrid = _blsBuildPeriodGrid(tArr, spanT, { minPeriod, maxPeriod, periods, nPeriods });
  const nP = periodGrid.length;
  if (N * nP * irlsIterations > _blsMaxWorkUnits) throw new Error("PERIODIC_GRID_LIMIT_EXCEEDED");
  const eps = Math.max(1e-6, (baseL1 / N) * 1e-3);
  const cosBuf = new Float64Array(N);
  const sinBuf = new Float64Array(N);
  const wBuf = new Float64Array(N);
  const scores = new Float64Array(nP);
  const amps = new Float64Array(nP);

  let bestIdx = 0;
  let bestScore = -1;

  for (let p = 0; p < nP; p++) {
    const omega = (2 * Math.PI) / periodGrid[p];
    for (let i = 0; i < N; i++) {
      const a = omega * tArr[i];
      cosBuf[i] = Math.cos(a);
      sinBuf[i] = Math.sin(a);
      wBuf[i] = 1;
    }
    let c0 = yMed;
    let c1 = 0;
    let c2 = 0;
    for (let it = 0; it < irlsIterations; it++) {
      // Solve 3x3 weighted normal equations for y ~ c0 + c1*cos + c2*sin
      let s00 = 0, s01 = 0, s02 = 0, s11 = 0, s12 = 0, s22 = 0;
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < N; i++) {
        const w = wBuf[i];
        const ci = cosBuf[i];
        const si = sinBuf[i];
        const yi = yArr[i];
        s00 += w;
        s01 += w * ci;
        s02 += w * si;
        s11 += w * ci * ci;
        s12 += w * ci * si;
        s22 += w * si * si;
        b0 += w * yi;
        b1 += w * ci * yi;
        b2 += w * si * yi;
      }
      // Small ridge for numerical conditioning when phase coverage is sparse
      const reg = 1e-9 * s00;
      s11 += reg;
      s22 += reg;
      const d =
        s00 * (s11 * s22 - s12 * s12) -
        s01 * (s01 * s22 - s12 * s02) +
        s02 * (s01 * s12 - s11 * s02);
      if (Math.abs(d) < 1e-18) break;
      c0 = (b0 * (s11 * s22 - s12 * s12) - s01 * (b1 * s22 - s12 * b2) + s02 * (b1 * s12 - s11 * b2)) / d;
      c1 = (s00 * (b1 * s22 - s12 * b2) - b0 * (s01 * s22 - s12 * s02) + s02 * (s01 * b2 - b1 * s02)) / d;
      c2 = (s00 * (s11 * b2 - b1 * s12) - s01 * (s01 * b2 - b1 * s02) + b0 * (s01 * s12 - s11 * s02)) / d;
      for (let i = 0; i < N; i++) {
        const res = yArr[i] - (c0 + c1 * cosBuf[i] + c2 * sinBuf[i]);
        wBuf[i] = 1 / Math.max(eps, Math.abs(res));
      }
    }
    let fitL1 = 0;
    for (let i = 0; i < N; i++) {
      fitL1 += Math.abs(yArr[i] - (c0 + c1 * cosBuf[i] + c2 * sinBuf[i]));
    }
    const red = Math.max(0, Math.min(1, 1 - fitL1 / baseL1));
    scores[p] = red;
    amps[p] = Math.hypot(c1, c2);
    if (red > bestScore) {
      bestScore = red;
      bestIdx = p;
    }
  }

  const medScore = _blsMedian(scores);
  const madSigma = _blsMadSigma(scores, medScore);
  let meanScore = 0;
  for (let i = 0; i < nP; i++) meanScore += scores[i];
  meanScore /= nP;
  let varScore = 0;
  for (let i = 0; i < nP; i++) {
    const d = scores[i] - meanScore;
    varScore += d * d;
  }
  const stdScore = Math.sqrt(varScore / Math.max(1, nP - 1));
  const scale = madSigma > 1e-9 ? madSigma : stdScore;
  const center = madSigma > 1e-9 ? medScore : meanScore;
  const zScore = scale > 1e-9 ? (bestScore - center) / scale : 0;
  const bestPeriod = periodGrid[bestIdx];
  const bestFreq = 1 / bestPeriod;
  const winPow = _blsWindowPowerAtFreq(tArr, bestFreq);
  const aliasingWarning = winPow >= aliasWindowThreshold;

  // Deterministic permutation check scaled to caller's alpha (never silently relaxes alpha < 0.05)
  const rng = _blsPrng(20260701 ^ N);
  const nPerm = Math.min(2000, Math.max(40, Math.ceil(2 / alpha)));
  let geCount = 0;
  const yPerm = Float64Array.from(yArr);
  const bestOmega = (2 * Math.PI) / bestPeriod;
  for (let i = 0; i < N; i++) {
    cosBuf[i] = Math.cos(bestOmega * tArr[i]);
    sinBuf[i] = Math.sin(bestOmega * tArr[i]);
  }
  for (let r = 0; r < nPerm; r++) {
    for (let i = N - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = yPerm[i];
      yPerm[i] = yPerm[j];
      yPerm[j] = tmp;
    }
    // Single-pass L2-init + 3 IRLS steps at best frequency for fast null reference
    wBuf.fill(1);
    let c0 = yMed, c1 = 0, c2 = 0;
    for (let it = 0; it < 3; it++) {
      let s00 = 0, s01 = 0, s02 = 0, s11 = 0, s12 = 0, s22 = 0, b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < N; i++) {
        const w = wBuf[i], ci = cosBuf[i], si = sinBuf[i], yi = yPerm[i];
        s00 += w; s01 += w * ci; s02 += w * si; s11 += w * ci * ci; s12 += w * ci * si; s22 += w * si * si;
        b0 += w * yi; b1 += w * ci * yi; b2 += w * si * yi;
      }
      const d = s00 * (s11 * s22 - s12 * s12) - s01 * (s01 * s22 - s12 * s02) + s02 * (s01 * s12 - s11 * s02);
      if (Math.abs(d) < 1e-18) break;
      c0 = (b0 * (s11 * s22 - s12 * s12) - s01 * (b1 * s22 - s12 * b2) + s02 * (b1 * s12 - s11 * b2)) / d;
      c1 = (s00 * (b1 * s22 - s12 * b2) - b0 * (s01 * s22 - s12 * s02) + s02 * (s01 * b2 - b1 * s02)) / d;
      c2 = (s00 * (s11 * b2 - b1 * s12) - s01 * (s01 * b2 - b1 * s02) + b0 * (s01 * s12 - s11 * s02)) / d;
      for (let i = 0; i < N; i++) {
        wBuf[i] = 1 / Math.max(eps, Math.abs(yPerm[i] - (c0 + c1 * cosBuf[i] + c2 * sinBuf[i])));
      }
    }
    let fitL1 = 0;
    for (let i = 0; i < N; i++) fitL1 += Math.abs(yPerm[i] - (c0 + c1 * cosBuf[i] + c2 * sinBuf[i]));
    if (1 - fitL1 / baseL1 >= bestScore) geCount++;
  }
  const permP = (geCount + 1) / (nPerm + 1);
  const rawSignificant = zScore >= 5.0 && bestScore >= 0.15 && permP <= alpha;
  const significant = rawSignificant && !aliasingWarning;

  const ranked = Array.from({ length: nP }, (_, i) => i)
    .sort((a, b) => scores[b] - scores[a])
    .slice(0, topK)
    .map((i) => ({
      period: Number(periodGrid[i].toFixed(6)),
      frequency: Number((1 / periodGrid[i]).toFixed(6)),
      l1Reduction: Number(scores[i].toFixed(6)),
      amplitude: Number(amps[i].toFixed(6)),
    }));

  return {
    algorithm: "robust-1norm-periodogram",
    n: N,
    estimable: true,
    reason: null,
    dominantPeriod: Number(bestPeriod.toFixed(6)),
    bestFrequency: Number(bestFreq.toFixed(6)),
    peakL1Reduction: Number(bestScore.toFixed(6)),
    peakAmplitude: Number(amps[bestIdx].toFixed(6)),
    robustZ: Number(zScore.toFixed(4)),
    permutationPValue: Number(permP.toFixed(4)),
    windowPower: Number(winPow.toFixed(6)),
    aliasingWarning,
    alpha,
    rawSignificantBeforeAliasCheck: rawSignificant,
    significant,
    periodsEvaluated: nP,
    spectrumTopK: ranked,
    isIsoGrade: false,
    isCertification: false,
    means: "Robust 1-norm (L1) periodogram suppressing heavy-tailed single-scan outliers; observational only, not an ISO grade.",
  };
}

/**
 * Spatial pixel-/column-level defect attribution (conceptually informed by AstroQ
 * GET /tess/pixels and Kunimoto et al. 2025 arXiv:2509.10619 LEO-Vetter).
 *
 * Separates global symbol degradation from localized printhead dot-column defects
 * inside the target ROI vs off-target contamination (quiet-zone intrusion, neighboring
 * symbol bleed, or off-symbol specular glare).
 */
export function vetSpatialDefectAttribution(input, {
  targetRoi = null,
  period = null,
  tileCols = 8,
  localizationRatioThreshold = 2.5,
  minSignalStd = 3.0,
} = {}) {
  if (!input || typeof input !== "object") throw new Error("INVALID_SPATIAL_VET_INPUT");
  if (!Number.isSafeInteger(tileCols) || tileCols < 2 || tileCols > 64) throw new Error("INVALID_SPATIAL_VET_INPUT");
  if (targetRoi != null) {
    if (typeof targetRoi !== "object") throw new Error("INVALID_SPATIAL_VET_INPUT");
    for (const k of ["x0", "x1", "y0", "y1"]) {
      if (targetRoi[k] != null && !Number.isFinite(Number(targetRoi[k]))) throw new Error("INVALID_SPATIAL_VET_INPUT");
    }
    if (targetRoi.x0 != null && targetRoi.x1 != null && !(Number(targetRoi.x1) > Number(targetRoi.x0))) {
      throw new Error("INVALID_SPATIAL_VET_INPUT");
    }
    if (targetRoi.y0 != null && targetRoi.y1 != null && !(Number(targetRoi.y1) > Number(targetRoi.y0))) {
      throw new Error("INVALID_SPATIAL_VET_INPUT");
    }
  }

  // Support either 2D frames `{ frames: [{ gray, width, height, t? }] }` or 1D column profiles `{ profiles: number[][], times?: number[] }`
  let seriesByCol;
  let widthPx;
  let heightPx = 1;
  let times;
  let nFrames;
  let roiX0;
  let roiX1;

  if (Array.isArray(input.frames) && input.frames.length >= 2) {
    if (input.frames.length > _blsMaxFrames) throw new Error("LUCKY_STACK_FRAME_LIMIT_EXCEEDED");
    nFrames = input.frames.length;
    widthPx = input.frames[0]?.width;
    heightPx = input.frames[0]?.height;
    if (!Number.isSafeInteger(widthPx) || !Number.isSafeInteger(heightPx) || widthPx < tileCols || heightPx < 1) {
      throw new Error("INVALID_SPATIAL_VET_INPUT");
    }
    times = new Float64Array(nFrames);
    seriesByCol = Array.from({ length: tileCols }, () => new Float64Array(nFrames));
    const yStart = targetRoi ? Math.max(0, Math.min(heightPx - 1, Math.floor(targetRoi.y0 ?? 0))) : 0;
    const yEnd = targetRoi ? Math.max(yStart + 1, Math.min(heightPx, Math.ceil(targetRoi.y1 ?? heightPx))) : heightPx;

    for (let f = 0; f < nFrames; f++) {
      const fr = input.frames[f];
      if (!fr || fr.width !== widthPx || fr.height !== heightPx || !fr.gray || fr.gray.length !== widthPx * heightPx) {
        throw new Error("INVALID_SPATIAL_VET_INPUT");
      }
      times[f] = typeof fr.t === "number" && Number.isFinite(fr.t) ? fr.t : f;
      for (let c = 0; c < tileCols; c++) {
        const x0 = Math.floor((c * widthPx) / tileCols);
        const x1 = Math.max(x0 + 1, Math.floor(((c + 1) * widthPx) / tileCols));
        let sum = 0;
        let cnt = 0;
        for (let y = yStart; y < yEnd; y++) {
          const rowOff = y * widthPx;
          for (let x = x0; x < x1; x++) {
            sum += fr.gray[rowOff + x];
            cnt++;
          }
        }
        seriesByCol[c][f] = cnt > 0 ? sum / cnt : 0;
      }
    }
    roiX0 = targetRoi?.x0 != null ? Number(targetRoi.x0) : widthPx * 0.15;
    roiX1 = targetRoi?.x1 != null ? Number(targetRoi.x1) : widthPx * 0.85;
  } else if (Array.isArray(input.profiles) && input.profiles.length >= 2) {
    nFrames = input.profiles.length;
    if (nFrames > _blsMaxSamples) throw new Error("PERIODIC_SAMPLE_LIMIT_EXCEEDED");
    widthPx = input.profiles[0]?.length;
    if (!Number.isSafeInteger(widthPx) || widthPx < 2) throw new Error("INVALID_SPATIAL_VET_INPUT");
    const effectiveCols = Math.min(tileCols, widthPx);
    tileCols = effectiveCols;
    times = new Float64Array(nFrames);
    seriesByCol = Array.from({ length: tileCols }, () => new Float64Array(nFrames));
    for (let f = 0; f < nFrames; f++) {
      const row = input.profiles[f];
      if (!row || row.length !== widthPx) throw new Error("INVALID_SPATIAL_VET_INPUT");
      times[f] = Array.isArray(input.times) && Number.isFinite(input.times[f]) ? input.times[f] : f;
      for (let c = 0; c < tileCols; c++) {
        const x0 = Math.floor((c * widthPx) / tileCols);
        const x1 = Math.max(x0 + 1, Math.floor(((c + 1) * widthPx) / tileCols));
        let sum = 0;
        for (let x = x0; x < x1; x++) {
          const v = Number(row[x]);
          if (!Number.isFinite(v)) throw new Error("INVALID_SPATIAL_VET_INPUT");
          sum += v;
        }
        seriesByCol[c][f] = sum / (x1 - x0);
      }
    }
    roiX0 = targetRoi?.x0 != null ? Number(targetRoi.x0) : widthPx * 0.15;
    roiX1 = targetRoi?.x1 != null ? Number(targetRoi.x1) : widthPx * 0.85;
  } else {
    throw new Error("INVALID_SPATIAL_VET_INPUT");
  }

  const colMetrics = [];
  let maxEnergy = 0;
  let peakCol = 0;
  let weightedCenterNum = 0;
  let weightedCenterDen = 0;
  let insideSum = 0;
  let insideCount = 0;
  let outsideSum = 0;
  let outsideCount = 0;

  for (let c = 0; c < tileCols; c++) {
    const arr = seriesByCol[c];
    let mean = 0;
    for (let f = 0; f < nFrames; f++) mean += arr[f];
    mean /= nFrames;
    let varSum = 0;
    for (let f = 0; f < nFrames; f++) {
      const d = arr[f] - mean;
      varSum += d * d;
    }
    const std = Math.sqrt(varSum / Math.max(1, nFrames - 1));

    // Optional periodic harmonic amplitude at `period`
    let periodicAmplitude = null;
    let score = std;
    if (period != null && Number.isFinite(period) && period > 0) {
      const omega = (2 * Math.PI) / period;
      let rc = 0;
      let rs = 0;
      for (let f = 0; f < nFrames; f++) {
        const d = arr[f] - mean;
        rc += d * Math.cos(omega * times[f]);
        rs += d * Math.sin(omega * times[f]);
      }
      periodicAmplitude = (2 / nFrames) * Math.hypot(rc, rs);
      score = periodicAmplitude;
    }

    const x0 = Math.floor((c * widthPx) / tileCols);
    const x1 = Math.max(x0 + 1, Math.floor(((c + 1) * widthPx) / tileCols));
    const centerPx = 0.5 * (x0 + x1);
    const inTarget = centerPx >= roiX0 && centerPx <= roiX1;
    if (inTarget) {
      insideSum += score;
      insideCount++;
    } else {
      outsideSum += score;
      outsideCount++;
    }
    if (score > maxEnergy) {
      maxEnergy = score;
      peakCol = c;
    }
    weightedCenterNum += centerPx * score * score;
    weightedCenterDen += score * score;

    colMetrics.push({
      column: c,
      xRange: [x0, x1],
      centerPx: Number(centerPx.toFixed(2)),
      inTargetRoi: inTarget,
      mean: Number(mean.toFixed(4)),
      std: Number(std.toFixed(4)),
      ...(periodicAmplitude != null ? { periodicAmplitude: Number(periodicAmplitude.toFixed(4)) } : {}),
      score: Number(score.toFixed(4)),
    });
  }

  const allScores = colMetrics.map((m) => m.score);
  const medianScore = _blsMedian(allScores);
  const localizationRatio = medianScore > 1e-6 ? maxEnergy / medianScore : (maxEnergy > 0 ? 99 : 0);
  const targetCenterPx = 0.5 * (roiX0 + roiX1);
  const centroidPx = weightedCenterDen > 1e-12 ? weightedCenterNum / weightedCenterDen : targetCenterPx;
  const centroidOffsetPx = centroidPx - targetCenterPx;
  const peakInTarget = colMetrics[peakCol]?.inTargetRoi ?? true;
  const insideMean = insideCount > 0 ? insideSum / insideCount : 0;
  const outsideMean = outsideCount > 0 ? outsideSum / outsideCount : 0;

  let verdict;
  if (maxEnergy < minSignalStd) {
    verdict = "clean_no_defect";
  } else if (!peakInTarget && outsideMean > insideMean * 1.25) {
    verdict = "off_target_contamination";
  } else if (localizationRatio >= localizationRatioThreshold) {
    verdict = peakInTarget ? "localized_on_target_column" : "off_target_contamination";
  } else {
    verdict = "global_uniform_degradation";
  }

  return {
    algorithm: "spatial-pixel-column-vetting",
    nFrames,
    widthPx,
    heightPx,
    tileCols,
    targetRoiX: [Number(roiX0.toFixed(2)), Number(roiX1.toFixed(2))],
    period: period ?? null,
    verdict,
    peakColumn: peakCol,
    peakColumnRangePx: colMetrics[peakCol].xRange,
    peakInTargetRoi: peakInTarget,
    peakScore: Number(maxEnergy.toFixed(4)),
    medianScore: Number(medianScore.toFixed(4)),
    localizationRatio: Number(localizationRatio.toFixed(4)),
    centroidPx: Number(centroidPx.toFixed(2)),
    centroidOffsetPx: Number(centroidOffsetPx.toFixed(2)),
    columns: colMetrics,
    isIsoGrade: false,
    isCertification: false,
    means: "Spatial pixel-/column-level defect attribution separating global symbol degradation from localized printhead dot columns or off-target glare/neighbor contamination.",
  };
}

/**
 * Multi-device (multi-scanner or multi-printer) ensemble instrumental drift and
 * gapped coherence audit (Basant et al. 2025 arXiv:2502.15074; Dodson-Robinson &
 * Haley 2025 arXiv:2505.06368).
 *
 * Compares devices strictly across observed overlapping time windows WITHOUT
 * interpolating across missing gaps, separating `single_device_drift` (hardware
 * head/optics degradation) from `corroborated_common_shift` (shared media/lot/lighting).
 */
export function auditEnsembleDeviceDrift(samples, {
  deviceField = "deviceId",
  binSpan = null,
  minOverlapBins = 4,
  driftOffsetThreshold = 0.08,
  coherenceThreshold = 0.45,
} = {}) {
  if (!Array.isArray(samples)) throw new Error("INVALID_DRIFT_SAMPLES");
  if (samples.length > _blsMaxSamples) throw new Error("PERIODIC_SAMPLE_LIMIT_EXCEEDED");
  if (!Number.isSafeInteger(minOverlapBins) || minOverlapBins < 2) throw new Error("INVALID_DRIFT_SAMPLES");
  if (!Number.isFinite(driftOffsetThreshold) || driftOffsetThreshold <= 0) throw new Error("INVALID_DRIFT_SAMPLES");
  if (!Number.isFinite(coherenceThreshold) || coherenceThreshold <= 0 || coherenceThreshold > 1) {
    throw new Error("INVALID_DRIFT_SAMPLES");
  }

  const byDevice = new Map();
  let tMin = Infinity;
  let tMax = -Infinity;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    if (!s || typeof s !== "object") throw new Error("INVALID_DRIFT_SAMPLES");
    const devRaw = s[deviceField] ?? s.deviceId ?? s.scannerId ?? s.printerId;
    if (devRaw == null || String(devRaw).trim() === "") throw new Error("INVALID_DRIFT_SAMPLES");
    const dev = String(devRaw).trim();
    const t = _blsParseTime(s, NaN);
    const y = _blsParseValue(s);
    if (!Number.isFinite(t) || !Number.isFinite(y)) throw new Error("INVALID_DRIFT_SAMPLES");
    if (!byDevice.has(dev)) {
      if (byDevice.size >= _blsMaxDevices) throw new Error("INVALID_DRIFT_SAMPLES");
      byDevice.set(dev, []);
    }
    byDevice.get(dev).push({ t, y });
    if (t < tMin) tMin = t;
    if (t > tMax) tMax = t;
  }

  const devices = [...byDevice.keys()].sort();
  if (devices.length < 2 || !(tMax > tMin)) {
    return {
      algorithm: "ensemble-device-drift-gapped-coherence",
      nSamples: samples.length,
      deviceCount: devices.length,
      devices,
      estimable: false,
      classification: "insufficient_devices",
      warnings: [],
      driftingDevices: [],
      pairwiseCoherence: [],
      deviceSummaries: [],
      isIsoGrade: false,
      isCertification: false,
      means: "At least 2 distinct devices with non-zero time span are required to separate single-device drift from corroborated common shifts.",
    };
  }

  const spanT = tMax - tMin;
  const effBinSpan = binSpan != null ? Number(binSpan) : Math.max(spanT / 24, 1e-6);
  if (!Number.isFinite(effBinSpan) || !(effBinSpan > 0)) throw new Error("INVALID_DRIFT_SAMPLES");

  // Aggregate each device strictly into observed time bins (NO gap interpolation!)
  const devBins = new Map();
  const allBinKeys = new Set();
  for (const dev of devices) {
    const m = new Map();
    for (const pt of byDevice.get(dev)) {
      const b = Math.floor((pt.t - tMin) / effBinSpan);
      const cur = m.get(b) ?? { sum: 0, cnt: 0 };
      cur.sum += pt.y;
      cur.cnt++;
      m.set(b, cur);
      allBinKeys.add(b);
    }
    const meanMap = new Map();
    for (const [b, v] of m.entries()) meanMap.set(b, v.sum / v.cnt);
    devBins.set(dev, meanMap);
  }
  const sortedBins = [...allBinKeys].sort((a, b) => a - b);

  // Pairwise non-interpolated gapped coherence (Hann-windowed over contiguous observed overlaps)
  const pairwiseCoherence = [];
  for (let i = 0; i < devices.length; i++) {
    for (let j = i + 1; j < devices.length; j++) {
      const a = devBins.get(devices[i]);
      const b = devBins.get(devices[j]);
      const xs = [];
      const ys = [];
      const bs = [];
      for (const bk of sortedBins) {
        if (a.has(bk) && b.has(bk)) {
          xs.push(a.get(bk));
          ys.push(b.get(bk));
          bs.push(bk);
        }
      }
      const nOv = xs.length;
      if (nOv < minOverlapBins) {
        pairwiseCoherence.push({
          deviceA: devices[i],
          deviceB: devices[j],
          overlapBins: nOv,
          estimable: false,
          coherence: null,
          meanOffset: null,
        });
        continue;
      }
      let mx = 0, my = 0;
      for (let k = 0; k < nOv; k++) { mx += xs[k]; my += ys[k]; }
      mx /= nOv; my /= nOv;
      // Apply smooth Hann taper across observed overlap indices (gapped, zero fabricated points)
      let num = 0, dx2 = 0, dy2 = 0, diffSum = 0;
      for (let k = 0; k < nOv; k++) {
        const w = nOv > 2 ? 0.5 * (1 - Math.cos((2 * Math.PI * k) / (nOv - 1))) + 0.1 : 1;
        const ax = xs[k] - mx;
        const by = ys[k] - my;
        num += w * ax * by;
        dx2 += w * ax * ax;
        dy2 += w * by * by;
        diffSum += xs[k] - ys[k];
      }
      const r = (dx2 > 1e-12 && dy2 > 1e-12) ? num / Math.sqrt(dx2 * dy2) : 0;
      const msc = Math.max(0, Math.min(1, r * r));
      pairwiseCoherence.push({
        deviceA: devices[i],
        deviceB: devices[j],
        overlapBins: nOv,
        estimable: true,
        signedCorrelation: Number(r.toFixed(6)),
        coherence: Number(msc.toFixed(6)),
        meanOffset: Number((diffSum / nOv).toFixed(6)),
      });
    }
  }

  // Robust ensemble reference per device across shared bins (MAROON-X ensemble pattern).
  // For >= 3 observed devices in a bin, use the full-fleet median (50% breakdown point,
  // immune to 1 drifting device out of 3; leave-one-out on K=3 reduces to a 2-device mean
  // with 0% breakdown point). For K=2 observed devices, compare directly against the peer.
  const deviceSummaries = [];
  const driftingDevices = [];
  const sharedBins = [];

  for (const dev of devices) {
    const mine = devBins.get(dev);
    const residuals = [];
    const binTimes = [];
    const devVals = [];
    const ensVals = [];
    for (const bk of sortedBins) {
      if (!mine.has(bk)) continue;
      const others = [];
      for (const other of devices) {
        if (other !== dev && devBins.get(other).has(bk)) others.push(devBins.get(other).get(bk));
      }
      if (others.length === 0) continue;
      const myVal = mine.get(bk);
      const ensRef = others.length >= 2 ? _blsMedian([...others, myVal]) : others[0];
      residuals.push(myVal - ensRef);
      binTimes.push(bk * effBinSpan);
      devVals.push(myVal);
      ensVals.push(ensRef);
    }

    const nShared = residuals.length;
    if (nShared > 0) sharedBins.push(nShared);
    if (nShared < minOverlapBins) {
      deviceSummaries.push({
        deviceId: dev,
        observedBins: mine.size,
        sharedBins: nShared,
        estimable: false,
        meanEnsembleResidual: null,
        maxAbsResidual: null,
        driftSlopePerUnitTime: null,
        drifting: false,
      });
      continue;
    }

    let meanRes = 0;
    let maxAbs = 0;
    let tBar = 0;
    for (let k = 0; k < nShared; k++) {
      meanRes += residuals[k];
      if (Math.abs(residuals[k]) > maxAbs) maxAbs = Math.abs(residuals[k]);
      tBar += binTimes[k];
    }
    meanRes /= nShared;
    tBar /= nShared;
    let covT = 0;
    let varT = 0;
    for (let k = 0; k < nShared; k++) {
      const dt = binTimes[k] - tBar;
      covT += dt * (residuals[k] - meanRes);
      varT += dt * dt;
    }
    const slope = varT > 1e-12 ? covT / varT : 0;
    const totalDriftSpan = Math.abs(slope * (binTimes[nShared - 1] - binTimes[0]));
    const isDrifting = Math.abs(meanRes) >= driftOffsetThreshold || totalDriftSpan >= driftOffsetThreshold;
    if (isDrifting) driftingDevices.push(dev);

    deviceSummaries.push({
      deviceId: dev,
      observedBins: mine.size,
      sharedBins: nShared,
      estimable: true,
      meanEnsembleResidual: Number(meanRes.toFixed(6)),
      maxAbsResidual: Number(maxAbs.toFixed(6)),
      driftSlopePerUnitTime: Number(slope.toFixed(8)),
      totalDriftOverSpan: Number(totalDriftSpan.toFixed(6)),
      drifting: isDrifting,
    });
  }

  const estimablePairs = pairwiseCoherence.filter((p) => p.estimable);
  if (estimablePairs.length === 0) {
    return {
      algorithm: "ensemble-device-drift-gapped-coherence",
      nSamples: samples.length,
      deviceCount: devices.length,
      devices,
      binSpan: Number(effBinSpan.toFixed(6)),
      estimable: false,
      classification: "insufficient_overlap",
      warnings: [],
      driftingDevices: [],
      pairwiseCoherence,
      deviceSummaries,
      isIsoGrade: false,
      isCertification: false,
      means: "No pair of devices shared at least minOverlapBins observed time bins; missing gaps are never interpolated.",
    };
  }

  // Check whether ensemble median itself shifted significantly across time (common lot/lighting shift)
  const ensSeries = [];
  for (const bk of sortedBins) {
    const vals = [];
    for (const dev of devices) {
      if (devBins.get(dev).has(bk)) vals.push(devBins.get(dev).get(bk));
    }
    if (vals.length >= 2) ensSeries.push(_blsMedian(vals));
  }
  const ensRange = ensSeries.length >= 2 ? (Math.max(...ensSeries) - Math.min(...ensSeries)) : 0;
  const medianCoherence = _blsMedian(estimablePairs.map((p) => p.coherence));
  const warnings = [];

  let classification;
  if (driftingDevices.length > 0 && driftingDevices.length < devices.length) {
    classification = "single_device_drift";
    warnings.push("SINGLE_DEVICE_DRIFT");
  } else if (driftingDevices.length === devices.length) {
    // Either K=2 diverging devices or symmetric split-fleet divergence (e.g., 2-vs-2)
    classification = "device_divergence";
    warnings.push(devices.length === 2 ? "SINGLE_DEVICE_DRIFT" : "DEVICE_DIVERGENCE");
  } else if (medianCoherence >= coherenceThreshold && ensRange >= driftOffsetThreshold) {
    classification = "corroborated_common_shift";
  } else {
    classification = "consistent_fleet";
  }

  return {
    algorithm: "ensemble-device-drift-gapped-coherence",
    nSamples: samples.length,
    deviceCount: devices.length,
    devices,
    binSpan: Number(effBinSpan.toFixed(6)),
    estimable: true,
    classification,
    warnings,
    medianPairwiseCoherence: Number(medianCoherence.toFixed(6)),
    ensembleCommonRange: Number(ensRange.toFixed(6)),
    driftingDevices,
    pairwiseCoherence,
    deviceSummaries,
    isIsoGrade: false,
    isCertification: false,
    means: "Non-interpolated multi-device ensemble drift and gapped coherence audit separating single-device hardware drift from corroborated shared media/lighting shifts; not a physical calibration certificate.",
  };
}
