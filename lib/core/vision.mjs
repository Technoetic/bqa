/**
 * 3-Tier Adaptive Camera & Grayscale Barcode Recognition Cascade:
 * - Optical physics calculators (PPM, linear motion blur OTF sinc, 3-tier expected latency)
 * - Tier 1 (Fast Path): Subpixel grayscale T-distance multi-row consensus + aim-line collision filter
 *   (plus native BarcodeDetector polygon-cross filter with multi-barcode collision rejection)
 * - Tier 2 (Geometry & Contrast Rescue): 15-line angular fan (-14..+14 deg), glare/scratch row skipping,
 *   local contrast stretching, Laplacian variance Blur Gate (prevents clean-frame degradation),
 *   and 2-frame distinct-frame consensus gate (requestVideoFrameCallback aware)
 * - Tier 3: local ZXing-C++ WASM reader or caller-provided decoder with a time budget
 */

import { decodeCode128EdgesTDistance, extractSubpixelEdgesFromLine } from "./code128.mjs";

import { decodeOfflineBarcode, formatAllowed, normalizeReaderHit, prepareOfflineReader } from "./offline-reader.mjs";
import { sampleAtPhases } from "./artwork.mjs";
import { sha256Sync } from "./approve.mjs";
import { readActiveFault, faultWarningMessage, makeFinding } from "./diagnostics.mjs";

// --- 1. Optical Physics & Cascade Latency Models ---

/** Modules-to-Pixels ratio: PPM = (sensorPixels * xMm) / fovMm */
export function computePpm(sensorPixels, xMm, fovMm) {
  if (!(sensorPixels > 0) || !(xMm > 0) || !(fovMm > 0)) throw new Error("INVALID_OPTICAL_INPUT");
  const ppm = (sensorPixels * xMm) / fovMm;
  return {
    ppm: Number(ppm.toFixed(3)),
    status: ppm < 1.0 ? "NYQUIST_COLLAPSE" : (ppm < 1.5 ? "SUBPIXEL_MARGINAL" : (ppm < 3.0 ? "MINIMUM_READABLE" : "RECOMMENDED_INDUSTRIAL")),
  };
}

/**
 * Linear motion blur Optical Transfer Function at 1X fundamental frequency f0 = 1 / (2X):
 * H(f0) = sinc(0.5 * L_blur / X) = sin(pi * L_blur / (2X)) / (pi * L_blur / (2X))
 */
export function computeMotionBlurOtf(blurLengthMm, xMm) {
  if (!(xMm > 0) || blurLengthMm < 0) throw new Error("INVALID_BLUR_INPUT");
  const ratio = blurLengthMm / xMm;
  if (ratio === 0) return { blurRatio: 0, otf: 1, otfPct: 100, regime: "SHARP" };
  const arg = Math.PI * 0.5 * ratio;
  const otf = Math.abs(Math.sin(arg) / arg);
  const regime = ratio <= 0.5 ? "CLASSICAL_EDGE_OK" : (ratio < 1.95 ? "DEBLUR_RECOVERABLE" : "SPECTRAL_NULL_UNRECOVERABLE");
  return {
    blurRatio: Number(ratio.toFixed(4)),
    otf: Number(otf.toFixed(6)),
    otfPct: Number((otf * 100).toFixed(2)),
    regime,
  };
}

/** 3-tier adaptive cascade expected latency E[L] = L1 + p2*L2 + p3*L3 */
export function computeCascadeLatency({
  tier1Ms = 2.0,
  tier2AdditionalMs = 12.0,
  tier3AdditionalMs = 45.0,
  tier1SolveRate = 0.90,
  tier2SolveRate = 0.08,
} = {}) {
  const pEnter2 = Math.max(0, 1 - tier1SolveRate);
  const pEnter3 = Math.max(0, 1 - tier1SolveRate - tier2SolveRate);
  const expectedMs = tier1Ms + pEnter2 * tier2AdditionalMs + pEnter3 * tier3AdditionalMs;
  const alwaysTier3Ms = tier3AdditionalMs;
  return {
    expectedMs: Number(expectedMs.toFixed(2)),
    p50Ms: tier1Ms,
    p95Ms: Number((tier1Ms + tier2AdditionalMs).toFixed(2)),
    p99Ms: Number((tier1Ms + tier2AdditionalMs + tier3AdditionalMs).toFixed(2)),
    speedupVsAlwaysTier3: Number((alwaysTier3Ms / expectedMs).toFixed(2)),
  };
}

// --- 2. Fast Luminance Extraction & Laplacian Blur Gate ---

/** Converts RGBA ImageData buffer to 0..255 grayscale luminance: (R + 2G + B) >> 2 */
export function rgbaToGrayscale(rgba, width, height) {
  const out = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < out.length; i++, p += 4) {
    out[i] = (rgba[p] + (rgba[p + 1] << 1) + rgba[p + 2]) >> 2;
  }
  return out;
}

/**
 * Computes 2D discrete Laplacian variance Var(∇²I) and dynamic contrast on grayscale ROI.
 * This is a diagnostic hint for optional downstream processing. The engine
 * does not run a learned deblurring model.
 */
export function computeBlurMetrics(gray, width, height, { stride = 2, sharpThreshold = 180, severeThreshold = 25 } = {}) {
  if (width < 5 || height < 5) {
    return { laplacianVariance: 0, horizontalLaplacianVariance: 0, contrast: 0, glareRatio: 0, blurState: "low_contrast", shouldInvokeDeblur: false };
  }
  let count = 0;
  let sum = 0;
  let sumSq = 0;
  let hCount = 0;
  let hSum = 0;
  let hSumSq = 0;
  let minV = 255;
  let maxV = 0;
  let glareCount = 0;

  // Sample interior band (25%..75% height) for 1D horizontal sharpness so bar top/bottom borders don't mask horizontal motion blur
  const yStart = Math.max(1, Math.floor(height * 0.25));
  const yEnd = Math.min(height - 1, Math.ceil(height * 0.75));

  for (let y = 1; y < height - 1; y += stride) {
    const rowOff = y * width;
    const inMid = y >= yStart && y < yEnd;
    for (let x = 1; x < width - 1; x += stride) {
      const idx = rowOff + x;
      const c = gray[idx];
      if (c < minV) minV = c;
      if (c > maxV) maxV = c;
      if (c >= 250) glareCount++;
      const lap = -4 * c + gray[idx - 1] + gray[idx + 1] + gray[idx - width] + gray[idx + width];
      sum += lap;
      sumSq += lap * lap;
      count++;
      if (inMid) {
        const hLap = -2 * c + gray[idx - 1] + gray[idx + 1];
        hSum += hLap;
        hSumSq += hLap * hLap;
        hCount++;
      }
    }
  }
  if (count === 0) {
    return { laplacianVariance: 0, horizontalLaplacianVariance: 0, contrast: 0, glareRatio: 0, blurState: "low_contrast", shouldInvokeDeblur: false };
  }
  const mean = sum / count;
  const variance = Math.max(0, sumSq / count - mean * mean);
  const hMean = hCount ? hSum / hCount : 0;
  const hVariance = hCount ? Math.max(0, hSumSq / hCount - hMean * hMean) : variance;
  const effectiveSharpness = Math.min(variance, hVariance);
  const contrast = maxV - minV;
  const glareRatio = glareCount / count;

  let blurState = "sharp";
  if (contrast < 28) blurState = "low_contrast";
  else if (effectiveSharpness < severeThreshold) blurState = "severe_blur";
  else if (effectiveSharpness < sharpThreshold) blurState = "mild_blur";

  return {
    laplacianVariance: Number(variance.toFixed(2)),
    horizontalLaplacianVariance: Number(hVariance.toFixed(2)),
    contrast,
    glareRatio: Number(glareRatio.toFixed(4)),
    blurState,
    // Blur Gate: only allow Tier-3 deblurring when frame is actually blurred, never on sharp images
    shouldInvokeDeblur: blurState === "mild_blur" || blurState === "severe_blur",
  };
}

// --- 3. Local Contrast Normalization & Bilinear Angular Fan Sampling ---

/** 1D local window contrast normalization (handles uneven lighting and low-contrast labels) */
export function normalizeScanlineContrast(line, windowRadius = 12) {
  const n = line.length;
  const out = new Float32Array(n);
  for (let x = 0; x < n; x++) {
    let mn = 255;
    let mx = 0;
    const x0 = Math.max(0, x - windowRadius);
    const x1 = Math.min(n - 1, x + windowRadius);
    for (let k = x0; k <= x1; k++) {
      const v = line[k];
      if (v < mn) mn = v;
      if (v > mx) mx = v;
    }
    const span = mx - mn;
    out[x] = span >= 16 ? ((line[x] - mn) / span) * 255 : line[x];
  }
  return out;
}

/** Extracts a 1D scanline rotated by angleDeg around (cx, cy) via bilinear interpolation */
export function sampleRotatedScanline(gray, width, height, angleDeg, { cy = height * 0.5, length = width } = {}) {
  const rad = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const cx = width * 0.5;
  const half = length * 0.5;
  const line = new Float32Array(length);

  for (let i = 0; i < length; i++) {
    const t = i - half;
    const sx = cx + t * cos;
    const sy = cy + t * sin;
    const x0 = Math.floor(sx);
    const y0 = Math.floor(sy);
    if (x0 < 0 || x0 >= width - 1 || y0 < 0 || y0 >= height - 1) {
      line[i] = 0;
      continue;
    }
    const fx = sx - x0;
    const fy = sy - y0;
    const idx = y0 * width + x0;
    const v00 = gray[idx];
    const v10 = gray[idx + 1];
    const v01 = gray[idx + width];
    const v11 = gray[idx + width + 1];
    line[i] = (v00 * (1 - fx) + v10 * fx) * (1 - fy) + (v01 * (1 - fx) + v11 * fx) * fy;
  }
  return line;
}

/**
 * Checks whether a single 1D scanline contains two distinct side-by-side Code 128 barcodes.
 * Splits edges on wide whitespace gaps (>= 6 * estimatedModulePx) to detect adjacent labels.
 */
function detectSideBySideCollision(edges, firstHit, allowReverse) {
  if (!firstHit || !edges || edges.length < 40) return false;
  const mod = firstHit.estimatedModulePx || 2;
  const minGap = Math.max(8, mod * 6);

  // Check edges strictly to the right of firstHit.x1
  const rightStart = edges.findIndex((x, idx) => idx % 2 === 0 && x >= firstHit.x1 + minGap);
  if (rightStart >= 0) {
    const rightHit = decodeCode128EdgesTDistance(edges.slice(rightStart), { allowReverse });
    if (rightHit) return true;
  }
  // Check edges strictly to the left of firstHit.x0
  let leftEnd = -1;
  for (let idx = edges.length - 1; idx >= 0; idx--) {
    if (idx % 2 === 1 && edges[idx] <= firstHit.x0 - minGap) {
      leftEnd = idx + 1;
      break;
    }
  }
  if (leftEnd >= 20) {
    const leftHit = decodeCode128EdgesTDistance(edges.slice(0, leftEnd), { allowReverse });
    if (leftHit) return true;
  }
  return false;
}

/**
 * Tier 1: Multi-row horizontal T-distance consensus scanner with edge-clipping guard
 * and side-by-side multi-barcode collision rejection.
 */
export function decode1DMultiRowConsensus(
  gray,
  width,
  height,
  {
    invertLuminance = false,
    allowReverse = true,
    rowFractions = [0.5, 0.44, 0.56, 0.36, 0.64, 0.28, 0.72],
    minAgreement = 2,
    edgeMarginRatio = 0.02,
    localNormalizeFallback = false,
  } = {},
) {
  const votes = new Map();
  const minX = width * edgeMarginRatio;
  const maxX = width * (1 - edgeMarginRatio);

  for (const frac of rowFractions) {
    const ry = Math.floor(height * frac);
    if (ry < 0 || ry >= height) continue;
    const rawRow = gray.subarray(ry * width, (ry + 1) * width);

    const tryRow = (line) => {
      const { edges, contrast } = extractSubpixelEdgesFromLine(line, { invertLuminance, adaptiveThreshold: true });
      if (contrast < 20 && !localNormalizeFallback) return null;
      const hit = decodeCode128EdgesTDistance(edges, { allowReverse });
      if (!hit) return null;
      // Reject edge-clipped codes (prevents truncated partial reads)
      if (hit.x0 < minX || hit.x1 > maxX) return null;
      // Detect adjacent side-by-side barcode collision on the same scanline
      if (detectSideBySideCollision(edges, hit, allowReverse)) {
        return { ambiguous: true };
      }
      return { hit, contrast, ry };
    };

    let res = tryRow(rawRow);
    if (!res && localNormalizeFallback) {
      res = tryRow(normalizeScanlineContrast(rawRow, 14));
    }
    if (!res) continue;
    if (res.ambiguous) {
      return { ok: false, ambiguous: true, code: "AMBIGUOUS_MULTI_BARCODE", tier: 1 };
    }
    const key = `${res.hit.kind}:${res.hit.text}`;
    const entry = votes.get(key) ?? { count: 0, hit: res.hit, rows: [] };
    entry.count++;
    entry.rows.push(res.ry);
    votes.set(key, entry);

    if (votes.size > 1) {
      // Two different barcodes crossed the aim band vertically
      return { ok: false, ambiguous: true, code: "AMBIGUOUS_MULTI_BARCODE", tier: 1 };
    }
    if (entry.count >= minAgreement) {
      return {
        ok: true,
        ambiguous: false,
        tier: 1,
        kind: entry.hit.kind,
        text: entry.hit.text,
        bytes: entry.hit.bytes,
        reversed: entry.hit.reversed,
        agreedRows: entry.rows,
        x0: entry.hit.x0,
        x1: entry.hit.x1,
        decoder: "bqa-t-distance-tier1",
      };
    }
  }
  return null;
}

/**
 * Tier 2: 15-Line Angular Fan Scanner (-14 deg to +14 deg in 2-deg steps)
 * with optional local contrast rescue. Recovers tilted 1D barcodes where
 * fixed horizontal scanlines fail, while still enforcing 2-line consensus.
 */
export function decode1DAngularFan(
  gray,
  width,
  height,
  {
    invertLuminance = false,
    allowReverse = true,
    angles = [0, -2, 2, -4, 4, -6, 6, -8, 8, -10, 10, -12, 12, -14, 14],
    cyFractions = [0.5, 0.42, 0.58],
    minAgreement = 2,
    edgeMarginRatio = 0.015,
  } = {},
) {
  const votes = new Map();
  const minX = width * edgeMarginRatio;
  const maxX = width * (1 - edgeMarginRatio);

  for (const angle of angles) {
    for (const cyFrac of cyFractions) {
      const cy = height * cyFrac;
      const line = sampleRotatedScanline(gray, width, height, angle, { cy, length: width });
      const { edges } = extractSubpixelEdgesFromLine(line, { invertLuminance, adaptiveThreshold: true });
      let hit = decodeCode128EdgesTDistance(edges, { allowReverse });
      let usedEdges = edges;
      if (!hit) {
        const normLine = normalizeScanlineContrast(line, 14);
        const normEx = extractSubpixelEdgesFromLine(normLine, { invertLuminance, adaptiveThreshold: true });
        hit = decodeCode128EdgesTDistance(normEx.edges, { allowReverse });
        usedEdges = normEx.edges;
      }
      if (!hit) continue;
      if (hit.x0 < minX || hit.x1 > maxX) continue;
      if (detectSideBySideCollision(usedEdges, hit, allowReverse)) {
        return { ok: false, ambiguous: true, code: "AMBIGUOUS_MULTI_BARCODE", tier: 2 };
      }

      const key = `${hit.kind}:${hit.text}`;
      const entry = votes.get(key) ?? { count: 0, hit, angles: [] };
      entry.count++;
      entry.angles.push(angle);
      votes.set(key, entry);

      if (votes.size > 1) {
        return { ok: false, ambiguous: true, code: "AMBIGUOUS_MULTI_BARCODE", tier: 2 };
      }
      if (entry.count >= minAgreement) {
        return {
          ok: true,
          ambiguous: false,
          tier: 2,
          kind: entry.hit.kind,
          text: entry.hit.text,
          bytes: entry.hit.bytes,
          reversed: entry.hit.reversed,
          matchedAngles: entry.angles,
          decoder: "bqa-angular-fan-tier2",
        };
      }
    }
  }
  return null;
}

// --- 4. Native BarcodeDetector Aim-Line Crossing & Collision Filter ---

/**
 * Evaluates whether a BarcodeDetector result polygon strictly crosses the horizontal
 * aim line across >= 80% of the barcode's horizontal width inside the visible frame.
 */
export function evaluateAimLineCross(points, frame) {
  if (!Array.isArray(points) || points.length < 3 || !frame) return false;
  const lineY = frame.y + frame.h / 2;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const q of points) {
    if (typeof q?.x !== "number" || typeof q?.y !== "number" || !Number.isFinite(q.x) || !Number.isFinite(q.y)) return false;
    if (q.x < x0) x0 = q.x;
    if (q.x > x1) x1 = q.x;
    if (q.y < y0) y0 = q.y;
    if (q.y > y1) y1 = q.y;
  }
  if (x0 < frame.x - 1 || x1 > frame.x + frame.w + 1 || y0 < frame.y - 1 || y1 > frame.y + frame.h + 1) return false;
  const wd = x1 - x0;
  if (!(wd > 0)) return false;
  if (y1 - y0 < wd * 0.06) return Math.abs((y0 + y1) / 2 - lineY) <= Math.max(3, frame.h * 0.03);
  const xs = [];
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    if (a.y === b.y) continue;
    if ((a.y - lineY) * (b.y - lineY) <= 0) {
      xs.push(a.x + ((lineY - a.y) * (b.x - a.x)) / (b.y - a.y));
    }
  }
  if (xs.length < 2) return false;
  return Math.max(...xs) - Math.min(...xs) >= wd * 0.8;
}

export function selectSingleAimLineBarcode(detectedList, frame) {
  if (!Array.isArray(detectedList) || detectedList.length === 0) return null;
  const hits = [];
  for (const b of detectedList) {
    if (!b || !b.rawValue) continue;
    let pts = Array.isArray(b.cornerPoints) && b.cornerPoints.length >= 3 ? b.cornerPoints : null;
    if (!pts && b.boundingBox) {
      const bb = b.boundingBox;
      pts = [
        { x: bb.x, y: bb.y },
        { x: bb.x + bb.width, y: bb.y },
        { x: bb.x + bb.width, y: bb.y + bb.height },
        { x: bb.x, y: bb.y + bb.height },
      ];
    }
    if (pts && evaluateAimLineCross(pts, frame)) {
      hits.push(b);
    }
  }
  if (hits.length > 1) return { ok: false, ambiguous: true, code: "AMBIGUOUS_MULTI_BARCODE", tier: 1 };
  if (hits.length === 0) return null;
  return {
    ok: true,
    ambiguous: false,
    tier: 1,
    kind: String(hits[0].format || "UNKNOWN").toUpperCase(),
    text: hits[0].rawValue,
    bytes: new TextEncoder().encode(hits[0].rawValue),
    decoder: "native-barcode-detector",
  };
}

// --- 5. Distinct-Frame 2-Pass Consensus Gate (requestVideoFrameCallback aware) ---

export class FrameConsensusGate {
  constructor({ maxWindowMs = 1200, minFallbackGapMs = 400 } = {}) {
    this.maxWindowMs = maxWindowMs;
    this.minFallbackGapMs = minFallbackGapMs;
    this.reset();
  }
  reset() {
    this.candText = "";
    this.candKind = "";
    this.candTime = 0;
    this.candFrameId = -1;
  }
  /**
   * Feeds one frame's decode outcome into the 2-frame consensus filter.
   * Rejects duplicate-frame confirmation when frameId is unchanged (frozen camera frame),
   * and immediately clears the candidate on AMBIGUOUS_MULTI_BARCODE so [A, MANY, A] cannot confirm A.
   */
  observe({ text = null, kind = "", ambiguous = false, frameId = -1, nowMs = Date.now(), lastDecodeMs = 0 } = {}) {
    if (ambiguous) {
      this.reset();
      return { confirmed: false, status: "AMBIGUOUS_MULTI_BARCODE" };
    }
    if (!text) {
      return { confirmed: false, status: "NO_READ" };
    }
    const windowLimit = this.maxWindowMs + 2 * Math.max(0, lastDecodeMs);
    if (text === this.candText && kind === this.candKind && nowMs - this.candTime <= windowLimit) {
      const distinctFrame = frameId < 0
        ? (nowMs - this.candTime >= this.minFallbackGapMs)
        : frameId !== this.candFrameId;
      if (distinctFrame) {
        this.reset();
        return { confirmed: true, status: "CONFIRMED", text, kind };
      }
      return { confirmed: false, status: "WAITING_NEXT_FRAME" };
    }
    this.candText = text;
    this.candKind = kind;
    this.candTime = nowMs;
    this.candFrameId = frameId;
    return { confirmed: false, status: "CANDIDATE_BUFFERED" };
  }
}

// --- 5b. Opt-in Tier 2.5: Multi-Stage Adaptive Binarization Vote & Closed Set ---

export const CLOSED_SET_LIMITATION =
  "목록 밖 코드 거부만 수행하며, 목록에 잘못 등록된 코드의 진위·정품 여부는 증명하지 않습니다.";

export const BINARIZATION_METHODS = Object.freeze(["clahe", "adaptiveGaussian", "adaptiveMean", "otsu"]);

function otsuFromHistogram(hist, total) {
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0, wB = 0, best = -1, threshold = 127;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) { best = between; threshold = t; }
  }
  return threshold;
}

function integralImage(gray, w, h) {
  const integral = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let rowSum = 0;
    for (let x = 0; x < w; x++) {
      rowSum += gray[y * w + x];
      integral[(y + 1) * (w + 1) + (x + 1)] = integral[y * (w + 1) + (x + 1)] + rowSum;
    }
  }
  return integral;
}

function boxMeanAt(integral, w, h, x, y, radius) {
  const x0 = Math.max(0, x - radius);
  const y0 = Math.max(0, y - radius);
  const x1 = Math.min(w - 1, x + radius);
  const y1 = Math.min(h - 1, y + radius);
  const stride = w + 1;
  const sum = integral[(y1 + 1) * stride + (x1 + 1)] - integral[y0 * stride + (x1 + 1)] -
    integral[(y1 + 1) * stride + x0] + integral[y0 * stride + x0];
  return sum / ((x1 - x0 + 1) * (y1 - y0 + 1));
}

function boxBlurFast(gray, w, h, radius) {
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let acc = 0, cnt = 0;
      for (let k = -radius; k <= radius; k++) {
        const nx = Math.max(0, Math.min(w - 1, x + k));
        acc += gray[y * w + nx]; cnt++;
      }
      tmp[y * w + x] = acc / cnt;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let acc = 0, cnt = 0;
      for (let k = -radius; k <= radius; k++) {
        const ny = Math.max(0, Math.min(h - 1, y + k));
        acc += tmp[ny * w + x]; cnt++;
      }
      out[y * w + x] = acc / cnt;
    }
  }
  return out;
}

function claheEnhanced(gray, w, h, { tileSize, clipLimit = 2.0 } = {}) {
  const ts = tileSize ?? Math.max(8, Math.round(Math.min(w, h) / 8));
  const cols = Math.max(1, Math.ceil(w / ts));
  const rows = Math.max(1, Math.ceil(h / ts));
  const luts = [];
  for (let ty = 0; ty < rows; ty++) {
    for (let tx = 0; tx < cols; tx++) {
      const hist = new Uint32Array(256);
      let count = 0;
      const x0 = tx * ts, y0 = ty * ts;
      const x1 = Math.min(w, x0 + ts), y1 = Math.min(h, y0 + ts);
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) { hist[gray[y * w + x]]++; count++; }
      }
      const clip = Math.max(1, Math.floor((clipLimit * count) / 256));
      let excess = 0;
      for (let v = 0; v < 256; v++) {
        if (hist[v] > clip) { excess += hist[v] - clip; hist[v] = clip; }
      }
      let i = 0;
      while (excess > 0 && i < 256 * 4) { hist[i % 256]++; excess--; i++; }
      const lut = new Uint8Array(256);
      let acc = 0;
      let cdfMin = 0;
      const lutsAcc = [];
      for (let v = 0; v < 256; v++) { acc += hist[v]; lutsAcc.push(acc); }
      cdfMin = lutsAcc.find((v) => v > 0) ?? 0;
      const denom = Math.max(1, count - cdfMin);
      for (let v = 0; v < 256; v++) {
        lut[v] = Math.max(0, Math.min(255, Math.round(((lutsAcc[v] - cdfMin) / denom) * 255)));
      }
      luts[ty * cols + tx] = lut;
    }
  }
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const gy = (y + 0.5) / ts - 0.5;
    const ty0 = Math.max(0, Math.min(rows - 1, Math.floor(gy)));
    const ty1 = Math.max(0, Math.min(rows - 1, ty0 + 1));
    const fy = Math.max(0, Math.min(1, gy - ty0));
    for (let x = 0; x < w; x++) {
      const gx = (x + 0.5) / ts - 0.5;
      const tx0 = Math.max(0, Math.min(cols - 1, Math.floor(gx)));
      const tx1 = Math.max(0, Math.min(cols - 1, tx0 + 1));
      const fx = Math.max(0, Math.min(1, gx - tx0));
      const v = gray[y * w + x];
      const top = luts[ty0 * cols + tx0][v] * (1 - fx) + luts[ty0 * cols + tx1][v] * fx;
      const bottom = luts[ty1 * cols + tx0][v] * (1 - fx) + luts[ty1 * cols + tx1][v] * fx;
      out[y * w + x] = Math.round(top * (1 - fy) + bottom * fy);
    }
  }
  return out;
}

/**
 * Produces four 1-bit masks (255 = dark ink, 0 = paper, BQA grayscale convention):
 * CLAHE-like local histogram equalization, adaptive Gaussian (box-blur mean),
 * adaptive Mean (integral window) and global Otsu.
 */
export function binarizeMultiStage(gray, width, height, {
  windowRadius = null,
  adaptiveC = 10,
  tileSize = null,
  clipLimit = 2.0,
} = {}) {
  if (!(gray instanceof Uint8Array || gray instanceof Uint8ClampedArray) ||
      !Number.isSafeInteger(width) || !Number.isSafeInteger(height) ||
      width < 1 || height < 1 || gray.length !== width * height) {
    throw new Error("INVALID_BINARIZE_INPUT");
  }
  const hist = new Uint32Array(256);
  for (let i = 0; i < gray.length; i++) hist[gray[i]]++;
  const otsuThreshold = otsuFromHistogram(hist, gray.length);
  const floor = Math.max(1, Math.round(otsuThreshold * 0.15));
  const radius = windowRadius ?? Math.max(3, Math.round(Math.min(width, height) / 16));

  const otsu = new Uint8Array(width * height);
  for (let i = 0; i < gray.length; i++) otsu[i] = gray[i] > otsuThreshold ? 255 : 0;

  const integral = integralImage(gray, width, height);
  const adaptiveMean = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const mean = boxMeanAt(integral, width, height, x, y, radius);
      const threshold = Math.max(mean - adaptiveC, floor);
      adaptiveMean[y * width + x] = gray[y * width + x] > threshold ? 255 : 0;
    }
  }

  const blurred = boxBlurFast(gray, width, height, Math.max(1, Math.round(radius / 2)));
  const adaptiveGaussian = new Uint8Array(width * height);
  for (let i = 0; i < gray.length; i++) {
    const threshold = Math.max(blurred[i] - adaptiveC, floor);
    adaptiveGaussian[i] = gray[i] > threshold ? 255 : 0;
  }

  const enhanced = claheEnhanced(gray, width, height, { tileSize, clipLimit });
  const enhHist = new Uint32Array(256);
  for (let i = 0; i < enhanced.length; i++) enhHist[enhanced[i]]++;
  const enhThreshold = otsuFromHistogram(enhHist, enhanced.length);
  const clahe = new Uint8Array(width * height);
  for (let i = 0; i < enhanced.length; i++) clahe[i] = enhanced[i] > enhThreshold ? 255 : 0;

  return { clahe, adaptiveGaussian, adaptiveMean, otsu };
}

function hitKey(hit) {
  let hex = "";
  for (let i = 0; i < hit.bytes.length; i++) hex += hit.bytes[i].toString(16).padStart(2, "0");
  return `${hit.kind}\u0000${hit.text}\u0000${hex}`;
}

/**
 * Decodes the four binarized masks and adopts a result only when at least 3 of 4
 * agree on (symbology, text, bytes). Otherwise returns CONFLICTING_BINARIZATION_RESULTS
 * (or null when no mask produced a readable symbol).
 */
export async function runBinarizationVote({
  gray, width, height, formats = null, code39Mod43 = false, invertLuminance = false,
  binarizeOptions = null, remainingMs = () => Infinity,
} = {}) {
  const masks = binarizeMultiStage(gray, width, height, binarizeOptions ?? {});
  const results = [];
  for (const method of BINARIZATION_METHODS) {
    if (remainingMs() <= 0) break;
    let hit = null;
    try {
      hit = await decodeOfflineBarcode({
        gray: masks[method], width, height, formats, code39Mod43, invertLuminance, recover: false,
      });
    } catch (err) {
      results.push({ method, hit: null, error: err instanceof Error ? err.message : String(err) });
      continue;
    }
    results.push({ method, hit });
  }
  const okResults = results.filter((r) => r.hit?.ok && !r.hit.ambiguous && r.hit.bytes && typeof r.hit.text === "string");
  if (okResults.length === 0) {
    const ambiguous = results.find((r) => r.hit?.ambiguous);
    return ambiguous ? { ...ambiguous.hit, tier: 2.5 } : null;
  }
  const groups = new Map();
  for (const r of okResults) {
    const key = hitKey(r.hit);
    const g = groups.get(key) ?? { hit: r.hit, methods: [] };
    g.methods.push(r.method);
    groups.set(key, g);
  }
  const ranked = [...groups.values()].sort((a, b) => b.methods.length - a.methods.length);
  const best = ranked[0];
  const vote = {
    majority: best.methods.length,
    total: BINARIZATION_METHODS.length,
    methods: best.methods,
    distinctResults: groups.size,
    decodedMethods: results.map((r) => ({ method: r.method, ok: Boolean(r.hit?.ok), code: r.hit?.code ?? r.error ?? null })),
  };
  if (best.methods.length >= 3) {
    return {
      ...best.hit,
      ok: true,
      ambiguous: false,
      tier: 2.5,
      decoder: "bqa-binarization-vote-tier2.5",
      binarizationVote: vote,
    };
  }
  return {
    ok: false,
    ambiguous: false,
    code: "CONFLICTING_BINARIZATION_RESULTS",
    tier: 2.5,
    binarizationVote: vote,
  };
}

/**
 * Sub-pixel phase sweep helper. `decode(sample)` is called for each phase-shifted
 * gray image. Distinct (kind, text) results are rejected as AMBIGUOUS_PHASE_RESULT.
 */
export async function runPhaseSweep({
  gray, width, height, phases = [0, 0.25, 0.5, 0.75], axis = "xy", decode,
} = {}) {
  if (typeof decode !== "function") throw new Error("INVALID_PHASE_DECODER");
  const samples = sampleAtPhases(gray, width, height, { phases, axis });
  const okHits = [];
  const ambiguousHits = [];
  for (const sample of samples) {
    const hit = await decode(sample);
    if (!hit) continue;
    if (hit.ambiguous) { ambiguousHits.push(hit); continue; }
    if (hit.ok) okHits.push({ ...hit, phase: sample.phase });
  }
  if (ambiguousHits.length > 0 && okHits.length === 0) return ambiguousHits[0];
  if (okHits.length === 0) return null;
  const distinct = new Map();
  for (const hit of okHits) distinct.set(`${hit.kind}\u0000${hit.text}`, hit);
  if (distinct.size > 1) {
    return {
      ok: false,
      ambiguous: true,
      code: "AMBIGUOUS_PHASE_RESULT",
      tier: 2,
      phaseResults: okHits.map((h) => ({ phase: h.phase, kind: h.kind })),
    };
  }
  const best = okHits[0];
  return {
    ...best,
    ok: true,
    ambiguous: false,
    tier: 2,
    baseDecoder: best.decoder ?? null,
    decoder: "bqa-phase-sweep",
    matchedPhase: best.phase,
    matchedPhases: okHits.map((h) => h.phase),
  };
}

// --- 6. Unified 3-Tier Adaptive Vision Cascade Runner ---

export async function runVisionCascadeCore({
  gray,
  width,
  height,
  invertLuminance = false,
  nativeDetections = null,
  nativeFrame = null,
  tier3Decoder = null,
  readerFrame = null,
  formats = null,
  code39Mod43 = false,
  useOfflineReader = true,
  recover = true,
  aimLine = false,
  budgetMs = 80,
  minAgreement = 2,
  phaseSweep = false,
  phases = [0, 0.25, 0.5, 0.75],
  binarizationVote = false,
  binarizeOptions = null,
  recordAttempts = false,
  faultHook = null,
} = {}) {
  const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
  const elapsed = () => (typeof performance !== "undefined" ? performance.now() : Date.now()) - t0;

  // Fail closed on any unrecognized fault hook before touching image buffers.
  const activeFault = readActiveFault(faultHook);
  const attempts = [];
  const findings = [];
  const warnings = [];
  if (activeFault) {
    const warnMsg = faultWarningMessage(activeFault);
    warnings.push(warnMsg);
    findings.push(makeFinding({
      kind: "warning",
      code: "fault.hook_active",
      message: warnMsg,
      where: "/faultHook",
      hint: "Unset BQA_TEST_FAULT outside deterministic fault-injection tests.",
      details: { hook: activeFault },
    }));
  }

  const pushAttempt = (stage, status, code = null, extra = null) => {
    if (!recordAttempts && !activeFault) return;
    attempts.push({
      stage,
      status,
      code: code ?? null,
      elapsedMs: Number(elapsed().toFixed(2)),
      ...(extra || {}),
    });
  };

  const decorate = (res, stageName = null) => {
    const out = { ...res };
    if (recordAttempts) {
      out.cascadeStage = stageName ?? (out.ok ? `tier${out.tier ?? 0}` : "none");
      out.cascadeAttempts = attempts.slice();
      if (out.ok && stageName && !stageName.startsWith("tier1")) {
        findings.push(makeFinding({
          kind: "info",
          code: "vision.cascade_fallback_used",
          message: `Fallback stage ${stageName} rescued decoding after ${Math.max(0, attempts.length - 1)} prior stage(s).`,
          where: "/cascadeStage",
          details: { stage: stageName, priorAttempts: Math.max(0, attempts.length - 1) },
        }));
      }
      out.findings = findings.slice();
    }
    if (activeFault) {
      out.testHookActive = true;
      out.testHook = activeFault;
      out.warnings = warnings.slice();
      if (!recordAttempts && findings.length > 0) out.findings = findings.slice();
    }
    return out;
  };

  if (gray && (!(gray instanceof Uint8Array || gray instanceof Uint8ClampedArray) || !Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 ||
      height < 1 || width * height > 4_000_000 || gray.length !== width * height)) {
    pushAttempt("input_validation", "rejected", "INVALID_DECODE_INPUT");
    return decorate({ ok: false, code: "INVALID_DECODE_INPUT", tier: 0 }, "input_validation");
  }
  if (activeFault === "ambiguous_multi_barcode") {
    pushAttempt("fault_injection", "fault_injected", "AMBIGUOUS_MULTI_BARCODE", { hook: activeFault });
    return decorate({ ok: false, ambiguous: true, code: "AMBIGUOUS_MULTI_BARCODE", tier: 0, elapsedMs: Number(elapsed().toFixed(2)) }, "fault_injection");
  }

  const allowed = hit => hit && (hit.ambiguous || formatAllowed(hit.kind, formats));
  const whole = readerFrame ?? (gray ? {gray, width, height} : null);
  // An early Code 128 or native hit says nothing about a second, different
  // symbology in the same frame. Check the original capture, without repair
  // or a format filter, before letting that hit enter the consensus gate.
  async function finishCandidate(candidate, stageName) {
    const finish = (hit, finalStage = stageName) => decorate({ ...hit, blurMetrics, elapsedMs: Number(elapsed().toFixed(2)) }, finalStage);
    if (!candidate.ok || !whole || !useOfflineReader) return finish(candidate);
    if (activeFault === "wasm_unavailable" || activeFault === "decode_error") {
      pushAttempt("tier3_cross_check", "fault_injected", "OFFLINE_READER_ERROR", { hook: activeFault });
      return finish({ ok: false, code: "OFFLINE_READER_ERROR", tier: 3, detail: `FAULT_INJECTED:${activeFault}` }, "tier3_cross_check");
    }
    let other;
    try {
      other = await decodeOfflineBarcode({...whole, invertLuminance, aimLine, code39Mod43,
        formats:null, recover:false});
    } catch (err) {
      pushAttempt("tier3_cross_check", "error", "OFFLINE_READER_ERROR");
      return finish({ok:false, code:"OFFLINE_READER_ERROR", tier:3, detail:err.message}, "tier3_cross_check");
    }
    if (!other) return finish(candidate);
    if (!other.ok) {
      pushAttempt("tier3_cross_check", other.ambiguous ? "ambiguous" : "rejected", other.code ?? "CROSS_CHECK_REJECTED");
      return finish({...other,tier:3}, "tier3_cross_check");
    }
    const sameBytes = candidate.bytes.length === other.bytes.length &&
      candidate.bytes.every((value,i) => value === other.bytes[i]);
    if (sameBytes && candidate.text === other.text) {
      if (candidate.kind === other.kind) {
        pushAttempt("tier3_cross_check", "accepted", "CROSS_CHECK_AGREED");
        return finish(candidate);
      }
      // A browser can omit the leading GS1 identifier. Keep the stronger
      // identification only when its entire body matches the native hit.
      if (candidate.decoder === "native-barcode-detector" &&
          formatAllowed(other.kind,[candidate.kind]) && formatAllowed(other.kind,formats)) {
        pushAttempt("tier3_cross_check", "accepted", "GS1_PREFIX_UPGRADED");
        return finish({...other,tier:3}, "tier3_cross_check");
      }
    }
    pushAttempt("tier3_cross_check", "ambiguous", "AMBIGUOUS_MULTI_BARCODE");
    return finish({ok:false, ambiguous:true, code:"AMBIGUOUS_MULTI_BARCODE", tier:3}, "tier3_cross_check");
  }
  // Compute blur metrics early for telemetry and Tier-3 Blur Gate
  const blurMetrics = gray ? computeBlurMetrics(gray, width, height) : null;

  // Tier 1a: Native BarcodeDetector aim-line filter (when supplied by browser host)
  if (nativeDetections && nativeFrame) {
    const nat = selectSingleAimLineBarcode(nativeDetections, nativeFrame);
    const hit = nat?.ambiguous ? nat : nat && normalizeReaderHit(nat, {formats, code39Mod43});
    if (hit) {
      pushAttempt("tier1a_native", hit.ambiguous ? "ambiguous" : "accepted", hit.code ?? "OK");
      return finishCandidate(hit, "tier1a_native");
    }
    pushAttempt("tier1a_native", "no_read", "NO_MATCH");
  }

  // Tier 1b: Fast horizontal multi-row subpixel T-distance consensus
  if (gray && width >= 20 && height >= 3 && formatAllowed("GS1_128", formats)) {
    const t1 = decode1DMultiRowConsensus(gray, width, height, {
      invertLuminance,
      minAgreement,
      localNormalizeFallback: false,
    });
    if (allowed(t1)) {
      pushAttempt("tier1b_1d_consensus", t1.ambiguous ? "ambiguous" : "accepted", t1.code ?? "OK");
      return finishCandidate(t1, "tier1b_1d_consensus");
    }
    pushAttempt("tier1b_1d_consensus", "no_read", t1?.code ?? "NO_READ");

    // Tier 2: Local-contrast rescue + 15-line angular fan (-14..+14 deg)
    if (elapsed() < budgetMs) {
      const t2Norm = decode1DMultiRowConsensus(gray, width, height, {
        invertLuminance,
        minAgreement,
        localNormalizeFallback: true,
        rowFractions: [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8, 0.15, 0.85],
      });
      if (allowed(t2Norm)) {
        pushAttempt("tier2_local_contrast", t2Norm.ambiguous ? "ambiguous" : "accepted", t2Norm.code ?? "OK");
        return finishCandidate({...t2Norm, tier:2, decoder:"bqa-local-contrast-tier2"}, "tier2_local_contrast");
      }
      pushAttempt("tier2_local_contrast", "no_read", t2Norm?.code ?? "NO_READ");
    } else {
      pushAttempt("tier2_local_contrast", "skipped_budget", "BUDGET_EXHAUSTED");
    }
    if (elapsed() < budgetMs) {
      const t2Fan = decode1DAngularFan(gray, width, height, {
        invertLuminance,
        minAgreement,
      });
      if (allowed(t2Fan)) {
        pushAttempt("tier2_angular_fan", t2Fan.ambiguous ? "ambiguous" : "accepted", t2Fan.code ?? "OK");
        return finishCandidate(t2Fan, "tier2_angular_fan");
      }
      pushAttempt("tier2_angular_fan", "no_read", t2Fan?.code ?? "NO_READ");
    } else {
      pushAttempt("tier2_angular_fan", "skipped_budget", "BUDGET_EXHAUSTED");
    }
  }

  // Opt-in sub-pixel phase sweep (orthogonal to the 15-line angular fan).
  if (phaseSweep && gray && elapsed() < budgetMs) {
    const swept = await runPhaseSweep({
      gray, width, height, phases,
      decode: async (sample) => {
        const t1 = decode1DMultiRowConsensus(sample.gray, width, height, {
          invertLuminance, minAgreement, localNormalizeFallback: true,
          rowFractions: [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8, 0.15, 0.85],
        });
        if (t1?.ambiguous) return t1;
        if (allowed(t1)) return t1;
        const fan = decode1DAngularFan(sample.gray, width, height, { invertLuminance, minAgreement });
        if (fan?.ambiguous) return fan;
        return allowed(fan) ? fan : null;
      },
    });
    if (swept) {
      if (swept.ambiguous) {
        pushAttempt("tier2_phase_sweep", "ambiguous", swept.code ?? "AMBIGUOUS_PHASE_RESULT");
        return finishCandidate(swept, "tier2_phase_sweep");
      }
      if (allowed(swept)) {
        pushAttempt("tier2_phase_sweep", "accepted", "OK");
        return finishCandidate(swept, "tier2_phase_sweep");
      }
    }
    pushAttempt("tier2_phase_sweep", "no_read", "NO_READ");
  }

  // A compact linear scan strip omits the top/bottom of a matrix code.
  // Use the full captured ROI for WASM. Never read a second video frame.
  if (tier3Decoder == null && useOfflineReader && whole) {
    if (activeFault === "binarization_conflict" && binarizationVote) {
      pushAttempt("tier3_offline_wasm", "skipped_fault", "DEFERRED_TO_TIER2_5", { hook: activeFault });
    } else if (activeFault === "tier3_timeout") {
      pushAttempt("tier3_offline_wasm", "fault_injected", "TIER3_TIMEOUT", { hook: activeFault });
      return decorate({ ok: false, code: "TIER3_TIMEOUT", tier: 3, blurMetrics, elapsedMs: Number(elapsed().toFixed(2)) }, "tier3_offline_wasm");
    } else if (activeFault === "wasm_unavailable" || activeFault === "decode_error") {
      pushAttempt("tier3_offline_wasm", "fault_injected", "OFFLINE_READER_ERROR", { hook: activeFault });
      return decorate({ ok: false, ambiguous: false, tier: 3, code: "OFFLINE_READER_ERROR", detail: `FAULT_INJECTED:${activeFault}`, blurMetrics, elapsedMs: Number(elapsed().toFixed(2)) }, "tier3_offline_wasm");
    } else if (elapsed() >= budgetMs) {
      pushAttempt("tier3_offline_wasm", "skipped_budget", "TIER3_TIMEOUT");
      return decorate({ok:false, code:"TIER3_TIMEOUT", tier:3, blurMetrics, elapsedMs:elapsed()}, "tier3_offline_wasm");
    } else {
      try {
        // Initial WASM compilation is a one-off startup cost. Call
        // prepareOfflineReader() while opening a camera to avoid a cold frame.
        await prepareOfflineReader();
        const hit = await decodeOfflineBarcode({...whole, formats, code39Mod43, invertLuminance,
          aimLine, recover, remainingMs:()=>budgetMs-elapsed()});
        if (hit) {
          pushAttempt("tier3_offline_wasm", hit.ok ? "accepted" : (hit.ambiguous ? "ambiguous" : "rejected"), hit.code ?? "OK", { recoveryUsed: Boolean(hit.recovered) });
          return decorate({ambiguous:false, ...hit, tier:3, blurMetrics, elapsedMs:Number(elapsed().toFixed(2))}, "tier3_offline_wasm");
        }
        pushAttempt("tier3_offline_wasm", "no_read", "NO_READ");
      } catch (err) {
        pushAttempt("tier3_offline_wasm", "error", "OFFLINE_READER_ERROR");
        return decorate({ok:false, ambiguous:false, tier:3, code:"OFFLINE_READER_ERROR",
          detail:err.message, blurMetrics, elapsedMs:Number(elapsed().toFixed(2))}, "tier3_offline_wasm");
      }
    }
  }

  // Opt-in Tier 2.5: multi-stage binarization vote after Tier 3 produced no read.
  if (binarizationVote && gray && useOfflineReader && elapsed() < budgetMs) {
    if (activeFault === "binarization_conflict") {
      pushAttempt("tier2_5_binarization_vote", "fault_injected", "CONFLICTING_BINARIZATION_RESULTS", { hook: activeFault });
      return decorate({ ok: false, ambiguous: false, code: "CONFLICTING_BINARIZATION_RESULTS", tier: 2.5, blurMetrics, elapsedMs: Number(elapsed().toFixed(2)) }, "tier2_5_binarization_vote");
    }
    try {
      await prepareOfflineReader();
      const voted = await runBinarizationVote({
        gray, width, height, formats, code39Mod43, invertLuminance,
        binarizeOptions, remainingMs: () => budgetMs - elapsed(),
      });
      if (voted) {
        if (!voted.ok) {
          pushAttempt("tier2_5_binarization_vote", voted.ambiguous ? "ambiguous" : "rejected", voted.code ?? "CONFLICTING_BINARIZATION_RESULTS");
          return decorate({ ...voted, blurMetrics, elapsedMs: Number(elapsed().toFixed(2)) }, "tier2_5_binarization_vote");
        }
        if (formatAllowed(voted.kind, formats)) {
          pushAttempt("tier2_5_binarization_vote", "accepted", "OK");
          return finishCandidate({ ...voted, blurMetrics }, "tier2_5_binarization_vote");
        }
      }
      pushAttempt("tier2_5_binarization_vote", "no_read", "NO_READ");
    } catch (err) {
      pushAttempt("tier2_5_binarization_vote", "error", "OFFLINE_READER_ERROR");
      return decorate({ ok: false, ambiguous: false, tier: 2.5, code: "OFFLINE_READER_ERROR",
        detail: err.message, blurMetrics, elapsedMs: Number(elapsed().toFixed(2)) }, "tier2_5_binarization_vote");
    }
  }
  // A custom decoder owns tier 3. Ignore results arriving after the deadline.
  const remaining = Math.max(0, budgetMs - elapsed());
  if (typeof tier3Decoder === "function" && remaining > 2) {
    let timerId = null;
    // Wrap tier3Promise so a late rejection after budgetMs timeout never triggers unhandledRejection
    const tier3Promise = Promise.resolve()
      .then(() => tier3Decoder({ gray, width, height, blurMetrics, remainingMs: remaining }))
      .catch((err) => ({ error: err instanceof Error ? err.message : String(err) }));
    const res = await Promise.race([
      tier3Promise,
      new Promise((resolve) => { timerId = setTimeout(() => resolve({ timedOut: true }), remaining); }),
    ]);
    if (timerId) clearTimeout(timerId);
    if (res?.error) {
      pushAttempt("tier3_custom", "error", `TIER3_ERROR:${res.error}`);
      return decorate({ ok: false, ambiguous: false, code: `TIER3_ERROR:${res.error}`, tier: 3, blurMetrics, elapsedMs: Number(elapsed().toFixed(2)) }, "tier3_custom");
    }
    if (res?.ambiguous) {
      pushAttempt("tier3_custom", "ambiguous", "AMBIGUOUS_MULTI_BARCODE");
      return decorate({ok:false, ambiguous:true, code:"AMBIGUOUS_MULTI_BARCODE",tier:3, blurMetrics,elapsedMs:elapsed()}, "tier3_custom");
    }
    if (res && !res.timedOut && res.ok !== false && typeof res.text === "string" && res.text) {
      const bytes = new TextEncoder().encode(res.text);
      if ((res.bytes != null && (res.bytes.length !== bytes.length ||
          !bytes.every((b,i) => b === res.bytes[i]))) ||
          new TextDecoder("utf-8",{ignoreBOM:true}).decode(bytes) !== res.text) {
        pushAttempt("tier3_custom", "rejected", "DECODE_BYTES_MISMATCH");
        return decorate({ok:false, code:"DECODE_BYTES_MISMATCH", tier:3, blurMetrics, elapsedMs:elapsed()}, "tier3_custom");
      }
      const hit = normalizeReaderHit({ok:true, ambiguous:false, kind:res.kind ?? "UNKNOWN",
        text:res.text, bytes, symbologyIdentifier:res.symbologyIdentifier,
        decoder:res.decoder ?? "tier3-custom"}, {formats, code39Mod43});
      if (!hit) {
        pushAttempt("tier3_custom", "rejected", "FORMAT_NOT_ALLOWED");
        return decorate({ok:false, code:"FORMAT_NOT_ALLOWED", tier:3, blurMetrics, elapsedMs:elapsed()}, "tier3_custom");
      }
      pushAttempt("tier3_custom", "accepted", "OK");
      return decorate({...hit, tier:3, blurMetrics, elapsedMs:Number(elapsed().toFixed(2))}, "tier3_custom");
    }
    if (res?.timedOut) {
      pushAttempt("tier3_custom", "error", "TIER3_TIMEOUT");
      return decorate({ ok: false, ambiguous: false, code: "TIER3_TIMEOUT", tier: 3, blurMetrics, elapsedMs: Number(elapsed().toFixed(2)) }, "tier3_custom");
    }
    pushAttempt("tier3_custom", "no_read", "NO_READ");
  }

  return decorate({ ok: false, ambiguous: false, code: "NO_READ", tier: 0, blurMetrics, elapsedMs: Number(elapsed().toFixed(2)) }, "none");
}

/**
 * Public cascade wrapper. Opt-in `closedSet` (array of lowercase SHA-256 hex
 * digests of approved payload bytes) rejects any decoded payload outside the
 * allowed list as NOT_IN_CLOSED_SET. It only rejects unregistered codes; it
 * never proves authenticity of a registered code.
 */
export async function runVisionCascade(options = {}) {
  const { closedSet = null } = options;
  let set = null;
  if (closedSet != null) {
    if (!Array.isArray(closedSet) || closedSet.length === 0 ||
        closedSet.some((d) => typeof d !== "string" || !/^[0-9a-f]{64}$/i.test(d))) {
      return { ok: false, ambiguous: false, code: "INVALID_CLOSED_SET", tier: 0 };
    }
    set = new Set(closedSet.map((d) => d.toLowerCase()));
  }
  const result = await runVisionCascadeCore(options);
  if (!set) return result;
  if (result?.ok && result.bytes instanceof Uint8Array) {
    const digest = sha256Sync(result.bytes);
    if (set.has(digest)) {
      if (Array.isArray(result.cascadeAttempts)) {
        result.cascadeAttempts.push({ stage: "closed_set_gate", status: "accepted", code: "CLOSED_SET_MATCH", elapsedMs: result.elapsedMs ?? 0 });
      }
      return { ...result, closedSet: { enforced: true, matched: true, evaluated: true, limitation: CLOSED_SET_LIMITATION } };
    }
    const attempts = Array.isArray(result.cascadeAttempts)
      ? [...result.cascadeAttempts, { stage: "closed_set_gate", status: "rejected", code: "NOT_IN_CLOSED_SET", elapsedMs: result.elapsedMs ?? 0 }]
      : undefined;
    return {
      ok: false,
      ambiguous: false,
      tier: result.tier ?? 0,
      code: "NOT_IN_CLOSED_SET",
      misread: false,
      decoder: result.decoder ?? null,
      closedSet: { enforced: true, matched: false, evaluated: true, limitation: CLOSED_SET_LIMITATION },
      blurMetrics: result.blurMetrics ?? null,
      elapsedMs: result.elapsedMs ?? null,
      ...(attempts ? { cascadeStage: "closed_set_gate", cascadeAttempts: attempts } : {}),
      ...(result.findings ? { findings: result.findings } : {}),
      ...(result.warnings ? { warnings: result.warnings, testHookActive: result.testHookActive } : {}),
    };
  }
  return { ...result, closedSet: { enforced: true, matched: false, evaluated: false, limitation: CLOSED_SET_LIMITATION } };
}

/** Convenience wrapper for the opt-in closed-set gate. */
export async function readClosedSet({ gray, width, height, approvedDigests, ...options } = {}) {
  return runVisionCascade({ ...options, gray, width, height, closedSet: approvedDigests });
}
