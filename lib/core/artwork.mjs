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
  }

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
