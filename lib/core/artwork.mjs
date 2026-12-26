/**
 * Opt-in artwork pre-check (v0.3.0):
 * - Approximate 660 nm red-light contrast from sRGB R-channel linearization
 *   (model: "srgb-r-channel-approx-660nm"; not a spectrometer or verifier)
 * - Geometry measurement from a binary/grayscale artwork (quiet zone in modules,
 *   bar height, module X size, margins)
 * - Predicted ISO/IEC 15416:2025 (linear) / 15415:2024 (2D) grade with
 *   `predicted: true` and `isCertification: false` forced on every result.
 *   A prediction can never be stored as an ISO verifier record.
 * - Sub-pixel phase sampling helper used by the opt-in phase sweep.
 *
 * Pure JS, zero dependencies, isomorphic. The default approval/print path never
 * calls this module.
 */

export const ARTWORK_MODEL = "srgb-r-channel-approx-660nm";
export const ARTWORK_NOTICE =
  "Artwork pre-check only. Predicted values are not an ISO/IEC 15416/15415 grade and cannot replace a calibrated verifier.";

/**
 * sRGB transfer function -> linear light reflectance (0..1).
 * The red channel is a first-order approximation of 660 nm illumination.
 */
export function srgbToLinear(channel) {
  if (!Number.isFinite(channel) || channel < 0 || channel > 255) throw new Error("INVALID_SRGB_CHANNEL");
  const v = channel / 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

function artworkPercentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor(p * (sorted.length - 1))));
  return sorted[idx];
}

function otsuThreshold(hist, total) {
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0;
  let wB = 0;
  let best = 0;
  let threshold = 127;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) {
      best = between;
      threshold = t;
    }
  }
  return threshold;
}

function estimateModulePx(ink, width, height, bbox, inkValue) {
  const runs = [];
  const rows = [];
  const step = Math.max(1, Math.floor((bbox.y1 - bbox.y0 + 1) / 12));
  for (let y = bbox.y0 + Math.floor(step / 2); y <= bbox.y1; y += step) rows.push(y);
  for (const y of rows) {
    let run = 1;
    let prev = ink[y * width + bbox.x0] === inkValue;
    for (let x = bbox.x0 + 1; x <= bbox.x1; x++) {
      const cur = ink[y * width + x] === inkValue;
      if (cur === prev) run++;
      else {
        runs.push(run);
        run = 1;
        prev = cur;
      }
    }
    runs.push(run);
  }
  if (runs.length < 4) return null;
  runs.sort((a, b) => a - b);
  // The narrowest common run is one module. Use a low percentile rather than
  // the absolute minimum so a single noisy pixel cannot collapse the estimate.
  return Math.max(1, artworkPercentile(runs, 0.15));
}

function gradeFromContrast(value, thresholds) {
  const [a, b, c, d] = thresholds;
  if (value >= a) return 4;
  if (value >= b) return 3 + (value - b) / (a - b);
  if (value >= c) return 2 + (value - c) / (b - c);
  if (value >= d) return 1 + (value - d) / (c - d);
  return Math.max(0, (value / d));
}

function letterFromGrade(grade) {
  if (grade >= 3.5) return "A";
  if (grade >= 2.5) return "B";
  if (grade >= 1.5) return "C";
  if (grade >= 0.5) return "D";
  return "F";
}

function round1(v) {
  return Math.round(v * 10) / 10;
}

export function gradePrintGrowthIso15415(pgPct) {
  if (!Number.isFinite(pgPct)) return 0.0;
  const a = Math.abs(pgPct);
  let raw = 0;
  if (a <= 10) raw = 4.0;
  else if (a <= 28) raw = 4.0 - (a - 10) / 18;
  else if (a <= 34) raw = 3.0 - (a - 28) / 6;
  else if (a <= 40) raw = 2.0 - (a - 34) / 6;
  else if (a <= 60) raw = 1.0 - (a - 40) / 20;
  else raw = 0.0;
  return Math.floor(Math.max(0, Math.min(4.0, raw)) * 10 + 1e-9) / 10;
}

function _artComputeIso2024Details(ink, width, height, bbox, modulePx, is2D, modulation) {
  // Measure dark-run widths across sample rows for Print Growth (PG) estimate
  const darkRuns = [];
  const step = Math.max(1, Math.floor(bbox.heightPx / 12));
  const rowCenters = [];
  for (let y = bbox.y0 + Math.floor(step / 2); y <= bbox.y1; y += step) {
    let run = 0;
    let firstInk = -1;
    for (let x = bbox.x0; x <= bbox.x1; x++) {
      if (ink[y * width + x] === 255) {
        if (firstInk < 0) firstInk = x;
        run++;
      } else if (run > 0) {
        darkRuns.push(run);
        run = 0;
      }
    }
    if (run > 0) darkRuns.push(run);
    if (firstInk >= 0) rowCenters.push(firstInk - bbox.x0);
  }
  const singleModDark = darkRuns.filter((r) => r >= 0.4 * modulePx && r <= 1.6 * modulePx);
  const meanDarkPx = singleModDark.length
    ? singleModDark.reduce((a, b) => a + b, 0) / singleModDark.length
    : modulePx;
  const printGrowthPct = Number((((meanDarkPx - modulePx) / modulePx) * 100).toFixed(2));
  const printGrowthGrade = gradePrintGrowthIso15415(printGrowthPct);

  // Axial Nonuniformity (ANU): |X_avg - Y_avg| / ((X_avg + Y_avg)/2) for square 2D symbols
  const anuPct = is2D
    ? Number(((Math.abs(bbox.widthPx - bbox.heightPx) / ((bbox.widthPx + bbox.heightPx) / 2)) * 100).toFixed(2))
    : 0;
  const anuGrade = anuPct <= 6 ? 4.0 : anuPct <= 8 ? 3.0 : anuPct <= 10 ? 2.0 : anuPct <= 12 ? 1.0 : 0.0;

  // Grid Nonuniformity (GNU): max edge jitter normalized by modulePx
  let maxJitterPx = 0;
  if (rowCenters.length > 1) {
    const sortedC = rowCenters.slice().sort((a, b) => a - b);
    const med = sortedC[Math.floor(sortedC.length / 2)];
    for (const c of rowCenters) {
      const diff = Math.abs(c - med);
      if (diff > maxJitterPx) maxJitterPx = diff;
    }
  }
  const gnuPct = Number(((maxJitterPx / modulePx) * 100).toFixed(2));
  const gnuGrade = gnuPct <= 38 ? 4.0 : gnuPct <= 50 ? 3.0 : gnuPct <= 63 ? 2.0 : gnuPct <= 75 ? 1.0 : 0.0;

  // ISO/IEC 15415:2024 combines Modulation and Reflectance Margin into a single measurement
  const modRmPct = Number((modulation * 100).toFixed(2));
  const modRmGrade = modRmPct >= 50 ? 4.0 : modRmPct >= 40 ? 3.0 : modRmPct >= 30 ? 2.0 : modRmPct >= 20 ? 1.0 : 0.0;

  return {
    standard: is2D ? "ISO/IEC 15415:2024" : "ISO/IEC 15416:2025",
    predicted: true,
    isCertification: false,
    printGrowthPct,
    printGrowthGrade,
    axialNonuniformityPct: anuPct,
    axialNonuniformityGrade: anuGrade,
    gridNonuniformityPct: gnuPct,
    gridNonuniformityGrade: gnuGrade,
    modulationReflectanceMarginPct: modRmPct,
    modulationReflectanceMarginGrade: modRmGrade,
    notice: ARTWORK_NOTICE,
  };
}

/**
 * Analyzes an artwork image without modifying or certifying it.
 *
 * @param {object} input
 * @param {Uint8Array|Uint8ClampedArray} input.pixels RGBA (4*w*h, normal sRGB)
 *   or grayscale (w*h, BQA convention: 255 = dark ink, 0 = paper)
 * @param {number} input.width
 * @param {number} input.height
 * @param {number} [input.dotsPerMm=8]
 * @param {string} [input.symbology] optional symbology for requirement lookup
 * @param {number} [input.moduleDots] optional known module pitch in dots
 * @param {number} [input.minQuietModules] override quiet zone requirement
 * @param {number} [input.minBarHmm] override linear minimum bar height mm
 * @param {number} [input.wavelengthNm=660]
 * @param {boolean} [input.iso2024Metrics=false] opt-in ISO/IEC 15415:2024 PG/ANU/GNU/MOD-RM breakdown
 */
export function analyzeArtwork({
  pixels,
  width,
  height,
  dotsPerMm = 8,
  symbology = null,
  moduleDots = null,
  minQuietModules = null,
  minBarHmm = null,
  wavelengthNm = 660,
  iso2024Metrics = false,
  robustReflectance = false,
} = {}) {
  if (!(pixels instanceof Uint8Array || pixels instanceof Uint8ClampedArray) ||
      !Number.isSafeInteger(width) || !Number.isSafeInteger(height) ||
      width < 1 || height < 1 || width * height > 4_000_000 ||
      (pixels.length !== width * height && pixels.length !== width * height * 4)) {
    throw new Error("INVALID_ARTWORK_INPUT");
  }
  if (!Number.isFinite(dotsPerMm) || dotsPerMm <= 0) throw new Error("INVALID_ARTWORK_DOTS_PER_MM");
  if (!Number.isFinite(wavelengthNm) || wavelengthNm <= 0) throw new Error("INVALID_WAVELENGTH");

  const isRgba = pixels.length === width * height * 4;
  const total = width * height;
  const gray = new Uint8Array(total); // BQA convention: 255 = dark ink
  const lin = new Float32Array(total);
  const hist = new Uint32Array(256);
  for (let i = 0, p = 0; i < total; i++, p += isRgba ? 4 : 1) {
    if (isRgba) {
      const r = pixels[p];
      const g = pixels[p + 1];
      const b = pixels[p + 2];
      const lum = (r + (g << 1) + b) >> 2;
      gray[i] = 255 - lum;
      lin[i] = srgbToLinear(r);
    } else {
      const v = pixels[p];
      gray[i] = v;
      lin[i] = srgbToLinear(255 - v);
    }
    hist[gray[i]]++;
  }

  // Reflectance percentiles with a 5% trim on each end.
  const sorted = Float32Array.from(lin).sort();
  const inkReflectance = artworkPercentile(sorted, 0.05);
  const paperReflectance = artworkPercentile(sorted, 0.95);
  const symbolContrast = Math.max(0, paperReflectance - inkReflectance);
  const printContrastRatio = paperReflectance + inkReflectance > 0
    ? symbolContrast / (paperReflectance + inkReflectance)
    : 0;
  const minContrastRequired = 0.20;
  const contrastPasses = symbolContrast >= minContrastRequired;
  const contrast = {
    model: ARTWORK_MODEL,
    wavelengthNm,
    inkReflectance: Number(inkReflectance.toFixed(4)),
    paperReflectance: Number(paperReflectance.toFixed(4)),
    symbolContrast: Number(symbolContrast.toFixed(4)),
    symbolContrastPct: Number((symbolContrast * 100).toFixed(2)),
    printContrastRatio: Number(printContrastRatio.toFixed(4)),
    minContrastRequired,
    passesMinContrast: contrastPasses,
    notice: "Approximate R-channel reflectance; actual spectral response requires a calibrated 660 nm verifier.",
  };

  // Binarize for geometry.
  const grayThreshold = otsuThreshold(hist, total);
  const ink = new Uint8Array(total);
  const inkValue = 255;
  let x0 = width, y0 = height, x1 = -1, y1 = -1, inkCount = 0;
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      if (gray[row + x] > grayThreshold) {
        ink[row + x] = inkValue;
        inkCount++;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }

  let geometry = null;
  const findings = [];
  const is2D = symbology != null && /QR|DATAMATRIX/i.test(symbology);
  const isLinear = symbology != null && !is2D;
  const requiredQuiet = minQuietModules != null
    ? minQuietModules
    : (symbology && /QR/i.test(symbology) ? 4 : (is2D ? 1 : (isLinear ? 10 : 1)));

  if (inkCount > 0) {
    const bbox = { x0, y0, x1, y1, widthPx: x1 - x0 + 1, heightPx: y1 - y0 + 1 };
    const modulePx = moduleDots != null && Number.isFinite(moduleDots) && moduleDots > 0
      ? moduleDots
      : estimateModulePx(ink, width, height, bbox, inkValue);
    const qLeftPx = x0;
    const qRightPx = width - 1 - x1;
    const qTopPx = y0;
    const qBottomPx = height - 1 - y1;
    const toModules = (px) => (modulePx ? Number((px / modulePx).toFixed(2)) : null);
    const barHeightMm = Number((bbox.heightPx / dotsPerMm).toFixed(4));
    geometry = {
      bboxPx: bbox,
      modulePx: modulePx ?? null,
      moduleSource: moduleDots != null ? "provided" : "measured",
      xSizeMm: modulePx ? Number((modulePx / dotsPerMm).toFixed(4)) : null,
      barHeightPx: bbox.heightPx,
      barHeightMm,
      quietZone: {
        leftModules: toModules(qLeftPx),
        rightModules: toModules(qRightPx),
        topModules: toModules(qTopPx),
        bottomModules: toModules(qBottomPx),
        leftMm: Number((qLeftPx / dotsPerMm).toFixed(4)),
        rightMm: Number((qRightPx / dotsPerMm).toFixed(4)),
        requiredModules: requiredQuiet,
      },
      margins: {
        leftMm: Number((qLeftPx / dotsPerMm).toFixed(4)),
        rightMm: Number((qRightPx / dotsPerMm).toFixed(4)),
        topMm: Number((qTopPx / dotsPerMm).toFixed(4)),
        bottomMm: Number((qBottomPx / dotsPerMm).toFixed(4)),
      },
    };
    if (modulePx) {
      if (qLeftPx / modulePx + 0.25 < requiredQuiet) {
        findings.push({
          code: "QUIET_ZONE_TOO_SMALL:LEFT", severity: "P0",
          detail: `Left quiet zone ~${(qLeftPx / modulePx).toFixed(2)} modules < required ${requiredQuiet}.`,
        });
      }
      if (qRightPx / modulePx + 0.25 < requiredQuiet) {
        findings.push({
          code: "QUIET_ZONE_TOO_SMALL:RIGHT", severity: "P0",
          detail: `Right quiet zone ~${(qRightPx / modulePx).toFixed(2)} modules < required ${requiredQuiet}.`,
        });
      }
    } else {
      findings.push({ code: "MODULE_SIZE_UNESTIMABLE", severity: "P1", detail: "Insufficient run lengths to estimate module pitch." });
    }
    if (isLinear || (minBarHmm != null && !is2D)) {
      const requiredH = minBarHmm != null ? minBarHmm : 12.7;
      if (barHeightMm < requiredH - 1e-6) {
        findings.push({
          code: "BAR_HEIGHT_BELOW_MIN", severity: "P1",
          detail: `Bar height ${barHeightMm.toFixed(2)} mm < ${requiredH.toFixed(2)} mm.`,
        });
      }
    }
  } else {
    findings.push({ code: "NO_INK_FOUND", severity: "P0", detail: "No ink pixels were detected." });
  }

  if (!contrastPasses) {
    findings.push({
      code: "LOW_660NM_CONTRAST", severity: "P0",
      detail: `Approximate 660 nm symbol contrast ${(symbolContrast * 100).toFixed(1)}% < ${minContrastRequired * 100}%.`,
    });
  }

  let grade = null;
  let iso2024 = null;
  if (inkCount > 0) {
    // Predicted modulation: local row contrast relative to global contrast.
    let modulationSum = 0;
    let modulationRows = 0;
    if (geometry?.bboxPx) {
      const b = geometry.bboxPx;
      const step = Math.max(1, Math.floor(b.heightPx / 12));
      for (let y = b.y0 + Math.floor(step / 2); y <= b.y1; y += step) {
        let mn = 1, mx = 0;
        for (let x = b.x0; x <= b.x1; x++) {
          const v = lin[y * width + x];
          if (v < mn) mn = v;
          if (v > mx) mx = v;
        }
        modulationSum += (mx - mn);
        modulationRows++;
      }
    }
    const localContrast = modulationRows ? modulationSum / modulationRows : symbolContrast;
    const modulation = symbolContrast > 1e-6 ? Math.max(0, Math.min(1, localContrast / symbolContrast)) : 0;
    const qzOk = geometry?.quietZone?.leftModules != null &&
      geometry.quietZone.leftModules + 0.25 >= requiredQuiet &&
      geometry.quietZone.rightModules + 0.25 >= requiredQuiet;

    const contrastGrade = gradeFromContrast(symbolContrast, [0.70, 0.55, 0.40, 0.20]);
    const modulationGrade = gradeFromContrast(modulation, [0.60, 0.45, 0.30, 0.15]);
    const quietGrade = qzOk ? 4 : 1;
    const overall = round1(Math.min(contrastGrade, modulationGrade, quietGrade));
    const standard = is2D ? "ISO/IEC 15415:2024" : "ISO/IEC 15416:2025";
    grade = {
      standard,
      predicted: true,
      isCertification: false,
      overallGrade: overall,
      letterGrade: letterFromGrade(overall),
      parameters: is2D
        ? { symbolContrast: Number(symbolContrast.toFixed(4)), modulation: Number(modulation.toFixed(4)), fixedPatternDamage: quietGrade }
        : { symbolContrast: Number(symbolContrast.toFixed(4)), edgeContrast: Number(symbolContrast.toFixed(4)), modulation: Number(modulation.toFixed(4)), defects: quietGrade, decodability: modulationGrade },
      model: "simplified-artwork-heuristic",
      notice: ARTWORK_NOTICE,
    };
    if (iso2024Metrics && geometry?.bboxPx && geometry.modulePx) {
      iso2024 = _artComputeIso2024Details(ink, width, height, geometry.bboxPx, geometry.modulePx, is2D, modulation);
    }
  }

  const robustBlock = robustReflectance
    ? robustReflectanceBounds(lin, width, height, { linearInput: true, inkMask: ink })
    : null;

  return {
    predicted: true,
    isCertification: false,
    model: ARTWORK_MODEL,
    wavelengthNm,
    contrast,
    geometry,
    grade,
    findings,
    notice: ARTWORK_NOTICE,
    ...(iso2024 ? { iso2024 } : {}),
    ...(robustBlock ? { robustReflectance: robustBlock } : {}),
  };
}

// --- v0.6.0 Robust Chauvenet Rejection (RCR, Konz & Reichart 2023 arXiv:2301.07838) ---
// Clean-room mathematical implementation directly from arXiv:2301.07838; zero code copied.

const _artSqrt2 = Math.SQRT2;
const MAX_RCR_VALUES = 1_000_000;

/** Abramowitz & Stegun 7.1.26 complementary error function erfc(x) (max error < 1.5e-7). */
function _artErfc(x) {
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const poly = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
  const res = poly * Math.exp(-ax * ax);
  return x >= 0 ? res : 2 - res;
}

function _artSortedMedian(sorted) {
  const n = sorted.length;
  if (n === 0) return 0;
  const mid = n >> 1;
  return (n & 1) === 1 ? sorted[mid] : 0.5 * (sorted[mid - 1] + sorted[mid]);
}

function _artSortedQuantile(sorted, q) {
  const n = sorted.length;
  if (n === 0) return 0;
  const pos = q * (n - 1);
  const lo = Math.floor(pos);
  const hi = Math.min(n - 1, lo + 1);
  const f = pos - lo;
  return sorted[lo] * (1 - f) + sorted[hi] * f;
}

/**
 * Iterative Robust Chauvenet Rejection (RCR, Konz & Reichart 2023 arXiv:2301.07838).
 * Replaces classical non-robust sample mean/std with median + MAD/IQR scale so heavily
 * contaminated pixel distributions (specular glare spikes, dust specks) cannot mask outliers.
 */
export function robustChauvenetFilter(values, {
  mode = "two_sided",
  scaleEstimator = "mad",
  chauvenetFactor = 0.5,
  maxIterations = 25,
  minRetained = 3,
} = {}) {
  const isTyped = ArrayBuffer.isView(values) && !(values instanceof DataView);
  if (!Array.isArray(values) && !isTyped) throw new Error("INVALID_RCR_INPUT");
  if (values.length > MAX_RCR_VALUES) throw new Error("RCR_LIMIT_EXCEEDED");
  if (!["two_sided", "upper", "lower"].includes(mode)) throw new Error("INVALID_RCR_INPUT");
  if (!["mad", "iqr"].includes(scaleEstimator)) throw new Error("INVALID_RCR_INPUT");
  if (!Number.isFinite(chauvenetFactor) || !(chauvenetFactor > 0)) throw new Error("INVALID_RCR_INPUT");
  if (!Number.isSafeInteger(maxIterations) || maxIterations < 1 || maxIterations > 200) throw new Error("INVALID_RCR_INPUT");
  if (!Number.isSafeInteger(minRetained) || minRetained < 1) throw new Error("INVALID_RCR_INPUT");

  const nInput = values.length;
  const inlierMask = new Uint8Array(nInput);
  const activeIndices = [];
  let nonFiniteCount = 0;
  for (let i = 0; i < nInput; i++) {
    const raw = values[i];
    if (typeof raw === "number" && Number.isFinite(raw)) {
      inlierMask[i] = 1;
      activeIndices.push(i);
    } else {
      nonFiniteCount++;
    }
  }

  if (activeIndices.length === 0) {
    return {
      algorithm: "robust-chauvenet-rejection",
      mode,
      scaleEstimator,
      nInput,
      nonFiniteCount,
      nInliers: 0,
      nOutliers: 0,
      outlierFraction: 0,
      iterations: 0,
      converged: true,
      location: null,
      scale: null,
      inlierMean: null,
      inlierMin: null,
      inlierMax: null,
      inlierMask,
      outlierIndices: [],
    };
  }

  let current = activeIndices;
  let iterations = 0;
  let converged = false;
  let location = 0;
  let scale = 0;

  for (let iter = 0; iter < maxIterations; iter++) {
    iterations = iter + 1;
    const m = current.length;
    const vals = new Float64Array(m);
    for (let i = 0; i < m; i++) vals[i] = Number(values[current[i]]);
    vals.sort();
    location = _artSortedMedian(vals);

    if (scaleEstimator === "iqr") {
      const iqr = _artSortedQuantile(vals, 0.75) - _artSortedQuantile(vals, 0.25);
      scale = 0.741301109252801 * iqr;
    } else {
      const absDevs = new Float64Array(m);
      for (let i = 0; i < m; i++) absDevs[i] = Math.abs(vals[i] - location);
      absDevs.sort();
      const mad = _artSortedMedian(absDevs);
      scale = 1.482602218505602 * mad;
      if (!(scale > 1e-12)) {
        const iqr = _artSortedQuantile(vals, 0.75) - _artSortedQuantile(vals, 0.25);
        scale = 0.741301109252801 * iqr;
      }
      // Fallback for heavily quantized distributions (>75% exact mode + <25% outliers): Gaussian-calibrated MeanAD
      if (!(scale > 1e-12) && vals[m - 1] - vals[0] > 1e-12) {
        let sumAbs = 0;
        for (let i = 0; i < m; i++) sumAbs += Math.abs(vals[i] - location);
        scale = 1.2533141373155001 * (sumAbs / m);
      }
    }

    if (m <= minRetained || !(scale > 1e-12)) {
      converged = true;
      break;
    }

    // Score each current point under Chauvenet probability m * p_tail < chauvenetFactor
    const flagged = [];
    for (let i = 0; i < m; i++) {
      const idx = current[i];
      const v = Number(values[idx]);
      let z;
      let pTail;
      if (mode === "upper") {
        z = (v - location) / scale;
        pTail = z > 0 ? 0.5 * _artErfc(z / _artSqrt2) : 1;
      } else if (mode === "lower") {
        z = (location - v) / scale;
        pTail = z > 0 ? 0.5 * _artErfc(z / _artSqrt2) : 1;
      } else {
        z = Math.abs(v - location) / scale;
        pTail = _artErfc(z / _artSqrt2);
      }
      if (m * pTail < chauvenetFactor) {
        flagged.push({ idx, z });
      }
    }

    if (flagged.length === 0) {
      converged = true;
      break;
    }

    // Never drop below minRetained; if excess points flagged, reject the most extreme first
    const maxDrop = Math.max(0, m - minRetained);
    if (maxDrop === 0) {
      converged = true;
      break;
    }
    if (flagged.length > maxDrop) {
      flagged.sort((a, b) => b.z - a.z);
      flagged.length = maxDrop;
    }
    const dropSet = new Set(flagged.map((f) => f.idx));
    const next = [];
    for (const idx of current) {
      if (dropSet.has(idx)) inlierMask[idx] = 0;
      else next.push(idx);
    }
    current = next;
  }

  let sum = 0;
  let mn = Infinity;
  let mx = -Infinity;
  for (const idx of current) {
    const v = Number(values[idx]);
    sum += v;
    if (v < mn) mn = v;
    if (v > mx) mx = v;
  }
  const outlierIndices = [];
  for (let i = 0; i < nInput; i++) {
    if (inlierMask[i] === 0 && typeof values[i] === "number" && Number.isFinite(values[i])) outlierIndices.push(i);
  }
  const validTotal = activeIndices.length;

  return {
    algorithm: "robust-chauvenet-rejection",
    mode,
    scaleEstimator,
    nInput,
    nonFiniteCount,
    nInliers: current.length,
    nOutliers: outlierIndices.length,
    outlierFraction: validTotal > 0 ? Number((outlierIndices.length / validTotal).toFixed(6)) : 0,
    iterations,
    converged,
    location: Number(location.toFixed(6)),
    scale: Number(scale.toFixed(6)),
    inlierMean: current.length > 0 ? Number((sum / current.length).toFixed(6)) : null,
    inlierMin: current.length > 0 ? Number(mn.toFixed(6)) : null,
    inlierMax: current.length > 0 ? Number(mx.toFixed(6)) : null,
    inlierMask,
    outlierIndices,
  };
}

/**
 * Glare- and dust-resistant dark/light reflectance estimator using Robust Chauvenet
 * Rejection separately on dark ink and light paper clusters (non-certification diagnostic).
 */
export function robustReflectanceBounds(pixels, width, height, {
  linearInput = false,
  invertLuminance = false,
  inkMask = null,
  maxClusterSamples = 16384,
} = {}) {
  const isTyped = pixels instanceof Uint8Array || pixels instanceof Uint8ClampedArray || pixels instanceof Float32Array;
  if (!isTyped || !Number.isSafeInteger(width) || !Number.isSafeInteger(height) ||
      width < 1 || height < 1 || width * height > 4_000_000) {
    throw new Error("INVALID_ARTWORK_INPUT");
  }
  const total = width * height;
  const isRgba = !linearInput && pixels.length === total * 4;
  if (!isRgba && pixels.length !== total) throw new Error("INVALID_ARTWORK_INPUT");

  let lin;
  let mask = inkMask;
  if (linearInput) {
    lin = pixels;
  } else {
    lin = new Float32Array(total);
    const hist = new Uint32Array(256);
    const grayInk = new Uint8Array(total);
    for (let i = 0, p = 0; i < total; i++, p += isRgba ? 4 : 1) {
      if (isRgba) {
        const r = pixels[p], g = pixels[p + 1], b = pixels[p + 2];
        const lum = (r + (g << 1) + b) >> 2;
        grayInk[i] = 255 - lum;
        lin[i] = srgbToLinear(r);
      } else {
        const v = pixels[p];
        grayInk[i] = invertLuminance ? 255 - v : v;
        lin[i] = srgbToLinear(invertLuminance ? v : 255 - v);
      }
      hist[grayInk[i]]++;
    }
    if (!mask) {
      const thr = otsuThreshold(hist, total);
      mask = new Uint8Array(total);
      for (let i = 0; i < total; i++) mask[i] = grayInk[i] > thr ? 255 : 0;
    }
  }

  if (!mask) {
    const sortedLin = Float32Array.from(lin).sort();
    const mid = _artSortedMedian(sortedLin);
    mask = new Uint8Array(total);
    for (let i = 0; i < total; i++) mask[i] = lin[i] < mid ? 255 : 0;
  }

  const stride = Math.max(1, Math.floor(total / (maxClusterSamples * 2)));
  const darkVals = [];
  const lightVals = [];
  for (let i = 0; i < total; i += stride) {
    if (mask[i] > 0) darkVals.push(lin[i]);
    else lightVals.push(lin[i]);
  }

  const darkRcr = darkVals.length >= 3
    ? robustChauvenetFilter(darkVals, { mode: "two_sided" })
    : null;
  const lightRcr = lightVals.length >= 3
    ? robustChauvenetFilter(lightVals, { mode: "two_sided" })
    : null;

  const meanOf = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null);
  const darkMean = darkRcr?.inlierMean ?? meanOf(darkVals);
  const lightMean = lightRcr?.inlierMean ?? meanOf(lightVals);

  let rMinRobust = 0;
  let rMaxRobust = 0;
  if (darkMean != null && lightMean != null) {
    rMinRobust = darkMean;
    rMaxRobust = lightMean;
  } else if (lightMean != null) {
    // No ink pixels present (e.g. blank white image) -> 0 symbol contrast
    rMinRobust = lightMean;
    rMaxRobust = lightMean;
  } else if (darkMean != null) {
    // No paper pixels present (solid dark image) -> 0 symbol contrast
    rMinRobust = darkMean;
    rMaxRobust = darkMean;
  }
  const symbolContrastRobust = Math.max(0, rMaxRobust - rMinRobust);
  const totalSampled = darkVals.length + lightVals.length;
  const totalOutliers = (darkRcr?.nOutliers ?? 0) + (lightRcr?.nOutliers ?? 0);

  return {
    algorithm: "rcr-reflectance-bounds",
    model: ARTWORK_MODEL,
    rMinRobust: Number(rMinRobust.toFixed(4)),
    rMaxRobust: Number(rMaxRobust.toFixed(4)),
    symbolContrastRobust: Number(symbolContrastRobust.toFixed(4)),
    symbolContrastRobustPct: Number((symbolContrastRobust * 100).toFixed(2)),
    darkSampled: darkVals.length,
    lightSampled: lightVals.length,
    darkOutliersRejected: darkRcr?.nOutliers ?? 0,
    lightOutliersRejected: lightRcr?.nOutliers ?? 0,
    outlierFraction: totalSampled > 0 ? Number((totalOutliers / totalSampled).toFixed(6)) : 0,
    predicted: true,
    isIsoGrade: false,
    isCertification: false,
    means: "Robust Chauvenet Rejection reflectance profile separating specular glare and dust outliers; diagnostic heuristic separate from strict ISO/IEC 15415/15416 percentile formulas.",
  };
}

/**
 * 3-stage multi-scale artwork export self-qualification (conceptually informed by
 * EvotecIT/CodeGlyphX `qr-scene-qualification.md`): verifies exact payload recovery on
 * (1) original pixels, (2) 50% area-downsampled copy, and (3) lightly blurred copy.
 */
export async function qualifyExportedArtwork({
  gray,
  width,
  height,
  expectedPayload,
  symbology = null,
  decodeFn,
} = {}) {
  if (!(gray instanceof Uint8Array || gray instanceof Uint8ClampedArray) ||
      !Number.isSafeInteger(width) || !Number.isSafeInteger(height) ||
      gray.length !== width * height || typeof decodeFn !== "function") {
    throw new Error("INVALID_QUALIFICATION_INPUT");
  }
  const halfW = Math.max(1, Math.floor(width / 2));
  const halfH = Math.max(1, Math.floor(height / 2));
  const halfGray = new Uint8Array(halfW * halfH);
  for (let y = 0; y < halfH; y++) {
    for (let x = 0; x < halfW; x++) {
      const s = gray[(2 * y) * width + (2 * x)] +
        gray[(2 * y) * width + (2 * x + 1)] +
        gray[(2 * y + 1) * width + (2 * x)] +
        gray[(2 * y + 1) * width + (2 * x + 1)];
      halfGray[y * halfW + x] = Math.round(s / 4);
    }
  }
  const blurGray = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let acc = 0, cnt = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= width) continue;
          acc += gray[ny * width + nx];
          cnt++;
        }
      }
      blurGray[y * width + x] = Math.round(acc / cnt);
    }
  }

  const evalStage = async (buf, w, h) => {
    const hit = await decodeFn({ gray: buf, width: w, height: h });
    const exact = Boolean(hit?.ok && hit.text === expectedPayload && (!symbology || hit.kind === symbology));
    const misread = Boolean(hit?.ok && !exact);
    return { ok: exact, decoded: Boolean(hit?.ok), misread, kind: hit?.kind ?? null, width: w, height: h };
  };

  const original = await evalStage(gray, width, height);
  const halfScale = await evalStage(halfGray, halfW, halfH);
  const lightBlur = await evalStage(blurGray, width, height);
  const misreads = [original, halfScale, lightBlur].filter((s) => s.misread).length;

  return {
    qualified: original.ok && halfScale.ok && lightBlur.ok && misreads === 0,
    misreads,
    checks: { original, halfScale, lightBlur },
    isCertification: false,
    means: "Software multi-scale export qualification (original, 50% downscale, 3x3 blur); physical print/scanner verification remains required.",
  };
}

/**
 * Generates sub-pixel shifted samples by bilinear resampling.
 * Returns `{ phase, gray, width, height }` entries; phase 0 is a copy.
 */
export function sampleAtPhases(gray, width, height, { phases = [0, 0.25, 0.5, 0.75], axis = "xy" } = {}) {
  if (!(gray instanceof Uint8Array || gray instanceof Uint8ClampedArray) ||
      !Number.isSafeInteger(width) || !Number.isSafeInteger(height) ||
      width < 1 || height < 1 || gray.length !== width * height) {
    throw new Error("INVALID_PHASE_INPUT");
  }
  if (!Array.isArray(phases) || phases.length === 0 ||
      !phases.every((p) => Number.isFinite(p) && p >= 0 && p < 1)) {
    throw new Error("INVALID_PHASE_VALUES");
  }
  if (!["x", "y", "xy"].includes(axis)) throw new Error("INVALID_PHASE_AXIS");
  return phases.map((phase) => {
    if (phase === 0) return { phase, gray: Uint8Array.from(gray), width, height };
    const dx = axis === "y" ? 0 : phase;
    const dy = axis === "x" ? 0 : phase;
    const out = new Uint8Array(width * height);
    for (let y = 0; y < height; y++) {
      const sy = y - dy;
      const y0 = Math.floor(sy);
      const fy = sy - y0;
      for (let x = 0; x < width; x++) {
        const sx = x - dx;
        const x0 = Math.floor(sx);
        const fx = sx - x0;
        // Sample at (x - dx, y - dy) with edge clamping.
        const cx0 = x0 < 0 ? 0 : (x0 >= width ? width - 1 : x0);
        const cx1 = x0 + 1 < 0 ? 0 : (x0 + 1 >= width ? width - 1 : x0 + 1);
        const cy0 = y0 < 0 ? 0 : (y0 >= height ? height - 1 : y0);
        const cy1 = y0 + 1 < 0 ? 0 : (y0 + 1 >= height ? height - 1 : y0 + 1);
        const v00 = gray[cy0 * width + cx0];
        const v10 = gray[cy0 * width + cx1];
        const v01 = gray[cy1 * width + cx0];
        const v11 = gray[cy1 * width + cx1];
        const top = v00 * (1 - fx) + v10 * fx;
        const bottom = v01 * (1 - fx) + v11 * fx;
        out[y * width + x] = Math.round(top * (1 - fy) + bottom * fy);
      }
    }
    return { phase, gray: out, width, height };
  });
}
