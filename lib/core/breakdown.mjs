/**
 * Opt-in DataMatrix / 2D breakdown-threshold stress axes (v0.3.0).
 *
 * The frozen 13-case suite in degradations.mjs is unchanged. This module adds
 * parametric degradation axes (including curved surface, wave, crumple and
 * extreme rotation) and reports the 90% read-rate breakdown threshold:
 * the farthest contiguous value from nominal where >= targetReadRate of the
 * deterministic frames are decoded correctly.
 *
 * Pure JS geometry, zero dependencies, offline. Synthetic results only.
 */

import { runVisionCascade } from "./vision.mjs";
import { prepareOfflineReader } from "./offline-reader.mjs";
import { toGray255 } from "./degradations.mjs";

function breakdownPrng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clampByte(v) {
  return v < 0 ? 0 : (v > 255 ? 255 : Math.round(v));
}

function sampleBilinear(gray, w, h, sx, sy) {
  const x0 = Math.floor(sx);
  const y0 = Math.floor(sy);
  const fx = sx - x0;
  const fy = sy - y0;
  const cx0 = x0 < 0 ? 0 : (x0 >= w ? w - 1 : x0);
  const cx1 = x0 + 1 < 0 ? 0 : (x0 + 1 >= w ? w - 1 : x0 + 1);
  const cy0 = y0 < 0 ? 0 : (y0 >= h ? h - 1 : y0);
  const cy1 = y0 + 1 < 0 ? 0 : (y0 + 1 >= h ? h - 1 : y0 + 1);
  const top = gray[cy0 * w + cx0] * (1 - fx) + gray[cy0 * w + cx1] * fx;
  const bottom = gray[cy1 * w + cx0] * (1 - fx) + gray[cy1 * w + cx1] * fx;
  return top * (1 - fy) + bottom * fy;
}

function transformGray(gray, w, h, mapFn) {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [sx, sy] = mapFn(x, y);
      out[y * w + x] = sx < 0 || sx > w - 1 || sy < 0 || sy > h - 1
        ? 0
        : clampByte(sampleBilinear(gray, w, h, sx, sy));
    }
  }
  return out;
}

export function gaussianBlur(gray, w, h, sigma) {
  if (!(sigma > 0)) return gray.slice();
  const radius = Math.max(1, Math.ceil(sigma * 3));
  const kernel = new Float32Array(radius * 2 + 1);
  let sum = 0;
  for (let i = -radius; i <= radius; i++) {
    const v = Math.exp(-(i * i) / (2 * sigma * sigma));
    kernel[i + radius] = v;
    sum += v;
  }
  for (let i = 0; i < kernel.length; i++) kernel[i] /= sum;
  const tmp = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let k = -radius; k <= radius; k++) {
        const nx = Math.max(0, Math.min(w - 1, x + k));
        acc += gray[y * w + nx] * kernel[k + radius];
      }
      tmp[y * w + x] = acc;
    }
  }
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let k = -radius; k <= radius; k++) {
        const ny = Math.max(0, Math.min(h - 1, y + k));
        acc += tmp[ny * w + x] * kernel[k + radius];
      }
      out[y * w + x] = clampByte(acc);
    }
  }
  return out;
}

export function motionBlurGray(gray, w, h, lengthPx) {
  const len = Math.max(1, Math.round(lengthPx));
  if (len <= 1) return gray.slice();
  const half = Math.floor(len / 2);
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let acc = 0;
      let cnt = 0;
      for (let dx = -half; dx < len - half; dx++) {
        acc += gray[y * w + Math.max(0, Math.min(w - 1, x + dx))];
        cnt++;
      }
      out[y * w + x] = clampByte(acc / cnt);
    }
  }
  return out;
}

export function addGaussianNoise(gray, sigma, seed = 42) {
  if (!(sigma > 0)) return gray.slice();
  const rnd = breakdownPrng(seed);
  const out = new Uint8Array(gray.length);
  let spare = null;
  for (let i = 0; i < gray.length; i++) {
    let g;
    if (spare !== null) {
      g = spare;
      spare = null;
    } else {
      const u1 = Math.max(1e-12, rnd());
      const u2 = rnd();
      const mag = Math.sqrt(-2 * Math.log(u1));
      g = mag * Math.cos(2 * Math.PI * u2);
      spare = mag * Math.sin(2 * Math.PI * u2);
    }
    out[i] = clampByte(gray[i] + g * sigma);
  }
  return out;
}

export function contrastScale(gray, factor) {
  const out = new Uint8Array(gray.length);
  for (let i = 0; i < gray.length; i++) out[i] = clampByte(gray[i] * factor);
  return out;
}

export function rotateGray(gray, w, h, angleDeg) {
  const deg = ((angleDeg % 360) + 360) % 360;
  if (deg === 0) return gray.slice();
  const rad = (deg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const cx = (w - 1) / 2;
  const cy = (h - 1) / 2;
  return transformGray(gray, w, h, (x, y) => {
    const dx = x - cx;
    const dy = y - cy;
    return [cx + dx * c + dy * s, cy - dx * s + dy * c];
  });
}

export function scaleGray(gray, w, h, scale) {
  if (Math.abs(scale - 1) < 1e-9) return gray.slice();
  const cx = (w - 1) / 2;
  const cy = (h - 1) / 2;
  return transformGray(gray, w, h, (x, y) => [cx + (x - cx) / scale, cy + (y - cy) / scale]);
}

export function dotGainGray(gray, w, h, radiusPx, gainDirection) {
  if (!(radiusPx > 0)) return gray.slice();
  const r = radiusPx;
  const r2 = r * r;
  const out = new Uint8Array(w * h);
  const grow = gainDirection > 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const center = gray[y * w + x] >= 128;
      let result = center;
      for (let dy = -Math.ceil(r); dy <= Math.ceil(r) && !(grow && result); dy++) {
        for (let dx = -Math.ceil(r); dx <= Math.ceil(r); dx++) {
          if (dx * dx + dy * dy > r2) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
          const v = gray[ny * w + nx] >= 128;
          if (grow && v) { result = true; break; }
          if (!grow && !v) { result = false; break; }
        }
      }
      out[y * w + x] = result ? 255 : 0;
    }
  }
  return out;
}

export function damageGray(gray, w, h, ratio, seed = 42) {
  if (!(ratio > 0)) return gray.slice();
  const out = gray.slice();
  const rnd = breakdownPrng(seed);
  // Find ink bounding box so damage is placed over the data region.
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (gray[y * w + x] >= 128) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) return out;
  const bw = x1 - x0 + 1;
  const bh = y1 - y0 + 1;
  const totalArea = ratio * bw * bh;
  // Three deterministic patches with the requested combined area.
  let remaining = totalArea;
  for (let p = 0; p < 3 && remaining > 0; p++) {
    const share = Math.max(1, Math.floor(remaining / (3 - p)));
    const aspect = 0.5 + rnd() * 1.5;
    const pw = Math.max(1, Math.min(bw, Math.round(Math.sqrt(share * aspect))));
    const ph = Math.max(1, Math.min(bh, Math.round(share / pw)));
    const px = x0 + Math.floor(rnd() * Math.max(1, bw - pw + 1));
    const py = y0 + Math.floor(rnd() * Math.max(1, bh - ph + 1));
    for (let y = py; y < Math.min(y1 + 1, py + ph); y++) {
      for (let x = px; x < Math.min(x1 + 1, px + pw); x++) out[y * w + x] = 0;
    }
    remaining -= pw * ph;
  }
  return out;
}

const JPEG_LUMA_QUANT = [
  16, 11, 10, 16, 24, 40, 51, 61,
  12, 12, 14, 19, 26, 58, 60, 55,
  14, 13, 16, 24, 40, 57, 69, 56,
  14, 17, 22, 29, 51, 87, 80, 62,
  18, 22, 37, 56, 68, 109, 103, 77,
  24, 35, 55, 64, 81, 104, 113, 92,
  49, 64, 78, 87, 103, 121, 120, 101,
  72, 92, 95, 98, 112, 100, 103, 99,
];

let dctCos = null;
function getDctCos() {
  if (dctCos) return dctCos;
  dctCos = new Float32Array(64);
  for (let u = 0; u < 8; u++) {
    for (let x = 0; x < 8; x++) {
      dctCos[u * 8 + x] = Math.cos(((2 * x + 1) * u * Math.PI) / 16);
    }
  }
  return dctCos;
}

/** Deterministic 8x8 luminance DCT quantisation simulation of JPEG at `quality`. */
export function jpegGray(gray, w, h, quality) {
  const q = Math.max(1, Math.min(100, quality));
  if (q >= 100) return gray.slice();
  const scale = q < 50 ? 5000 / q : 200 - 2 * q;
  const table = new Float32Array(64);
  for (let i = 0; i < 64; i++) table[i] = Math.max(1, Math.min(255, Math.round((JPEG_LUMA_QUANT[i] * scale + 50) / 100)));
  const cos = getDctCos();
  const paddedW = Math.ceil(w / 8) * 8;
  const paddedH = Math.ceil(h / 8) * 8;
  const out = new Uint8Array(w * h);
  const block = new Float32Array(64);
  const coeff = new Float32Array(64);
  const c = (u) => (u === 0 ? Math.SQRT1_2 : 1);
  for (let by = 0; by < paddedH; by += 8) {
    for (let bx = 0; bx < paddedW; bx += 8) {
      for (let y = 0; y < 8; y++) {
        for (let x = 0; x < 8; x++) {
          const sx = bx + x;
          const sy = by + y;
          block[y * 8 + x] = (sx < w && sy < h ? gray[sy * w + sx] : 0) - 128;
        }
      }
      for (let v = 0; v < 8; v++) {
        for (let u = 0; u < 8; u++) {
          let sum = 0;
          for (let y = 0; y < 8; y++) {
            for (let x = 0; x < 8; x++) sum += block[y * 8 + x] * cos[u * 8 + x] * cos[v * 8 + y];
          }
          const val = 0.25 * c(u) * c(v) * sum;
          coeff[v * 8 + u] = Math.round(val / table[v * 8 + u]) * table[v * 8 + u];
        }
      }
      for (let y = 0; y < 8; y++) {
        for (let x = 0; x < 8; x++) {
          let sum = 0;
          for (let v = 0; v < 8; v++) {
            for (let u = 0; u < 8; u++) sum += c(u) * c(v) * coeff[v * 8 + u] * cos[u * 8 + x] * cos[v * 8 + y];
          }
          const sx = bx + x;
          const sy = by + y;
          if (sx < w && sy < h) out[sy * w + sx] = clampByte(0.25 * sum + 128);
        }
      }
    }
  }
  return out;
}

export function planeTiltGray(gray, w, h, tiltDeg) {
  if (!(tiltDeg > 0)) return gray.slice();
  const k = Math.min(0.92, 0.65 * Math.sin((Math.min(tiltDeg, 85) * Math.PI) / 180));
  return transformGray(gray, w, h, (x, y) => {
    const u = w > 1 ? x / (w - 1) : 0;
    const su = (u * (1 - k)) / (1 - k * u + 1e-9);
    return [su * (w - 1), y];
  });
}

export function cylinderGray(gray, w, h, arcDeg) {
  if (!(arcDeg > 0)) return gray.slice();
  const half = (Math.min(arcDeg, 170) * Math.PI) / 360;
  const sinHalf = Math.sin(half) || 1;
  return transformGray(gray, w, h, (x, y) => {
    const xd = ((x + 0.5) / w) * 2 - 1;
    const theta = Math.asin(Math.max(-1, Math.min(1, xd * sinHalf)));
    const srcU = theta / (2 * half) + 0.5;
    return [srcU * w - 0.5, y];
  });
}

export function waveGray(gray, w, h, amplitudePx) {
  if (!(amplitudePx > 0)) return gray.slice();
  const cycles = 1.5;
  return transformGray(gray, w, h, (x, y) => [x, y - amplitudePx * Math.sin((2 * Math.PI * cycles * x) / w)]);
}

function triangleWave(t) {
  const f = t - Math.floor(t);
  return 1 - 4 * Math.abs(f - 0.5);
}

export function crumpleGray(gray, w, h, amplitudePx) {
  if (!(amplitudePx > 0)) return gray.slice();
  return transformGray(gray, w, h, (x, y) => [
    x - amplitudePx * 0.6 * triangleWave((x / w) * 2),
    y - amplitudePx * 0.4 * triangleWave((y / h) * 2 + 0.25),
  ]);
}

/**
 * Returns the built-in breakdown axis descriptors for an artifact (or bitmap + dots).
 * Axis values are ordered from nominal by increasing degradation severity.
 */
export function buildBreakdownAxes(input, width, height) {
  const moduleDots = Number.isFinite(input?.moduleDots) && input.moduleDots > 0
    ? input.moduleDots
    : 3;
  const moduleValues = [];
  for (let v = moduleDots; v >= 1 - 1e-9; v -= 0.5) moduleValues.push(Number(v.toFixed(2)));
  if (moduleValues[moduleValues.length - 1] !== 1) moduleValues.push(1);
  return [
    {
      name: "modulePx", unit: "px/module", nominal: moduleDots, values: moduleValues,
      apply: (gray, w, h, value) => scaleGray(gray, w, h, value / moduleDots),
    },
    {
      name: "rotationDeg", unit: "deg", nominal: 0,
      values: [0, 5, 10, 15, 20, 30, 45, 60, 90, 135, 180, 270],
      apply: (gray, w, h, value) => rotateGray(gray, w, h, value),
    },
    {
      name: "defocusSigma", unit: "px", nominal: 0,
      values: [0, 0.5, 1, 1.5, 2, 3, 4],
      apply: (gray, w, h, value) => gaussianBlur(gray, w, h, value),
    },
    {
      name: "motionBlurPx", unit: "px", nominal: 0,
      values: [0, 1, 2, 3, 4, 6, 8],
      apply: (gray, w, h, value) => motionBlurGray(gray, w, h, value),
    },
    {
      name: "noiseSigma", unit: "gray-levels", nominal: 0,
      values: [0, 4, 8, 16, 24, 32, 48],
      apply: (gray, w, h, value, ctx) => addGaussianNoise(gray, value, ctx.seed),
    },
    {
      name: "contrast", unit: "factor", nominal: 1,
      values: [1, 0.85, 0.7, 0.55, 0.45, 0.35, 0.25, 0.15, 0.08, 0.05],
      apply: (gray, w, h, value) => contrastScale(gray, value),
    },
    {
      name: "dotGain", unit: "percent", nominal: 0,
      values: [0, -15, 15, -30, 30, -45, 45, -55, 60, 70],
      apply: (gray, w, h, value, ctx) => dotGainGray(gray, w, h, (Math.abs(value) / 100) * ctx.modulePx, value),
    },
    {
      name: "damageRatio", unit: "ratio", nominal: 0,
      values: [0, 0.005, 0.01, 0.02, 0.04, 0.07, 0.1, 0.15, 0.2, 0.3],
      apply: (gray, w, h, value, ctx) => damageGray(gray, w, h, value, ctx.seed),
    },
    {
      name: "jpegQuality", unit: "quality", nominal: 100,
      values: [100, 95, 90, 80, 70, 60, 50, 40, 30, 20],
      apply: (gray, w, h, value) => jpegGray(gray, w, h, value),
    },
    {
      name: "planeTiltDeg", unit: "deg", nominal: 0,
      values: [0, 10, 20, 30, 40, 50, 60, 70],
      apply: (gray, w, h, value) => planeTiltGray(gray, w, h, value),
    },
    {
      name: "cylinderArcDeg", unit: "deg", nominal: 0,
      values: [0, 15, 30, 45, 60, 75, 90, 120],
      apply: (gray, w, h, value) => cylinderGray(gray, w, h, value),
    },
    {
      name: "waveModules", unit: "modules", nominal: 0,
      values: [0, 0.25, 0.5, 0.75, 1, 1.5, 2, 3],
      apply: (gray, w, h, value, ctx) => waveGray(gray, w, h, value * ctx.modulePx),
    },
    {
      name: "crumpleModules", unit: "modules", nominal: 0,
      values: [0, 0.05, 0.1, 0.2, 0.3, 0.5, 0.75],
      apply: (gray, w, h, value, ctx) => crumpleGray(gray, w, h, value * ctx.modulePx),
    },
    {
      name: "inverted", unit: "boolean", nominal: 0,
      values: [0, 1],
      apply: (gray, w, h, value) => (value ? gray.map((v) => 255 - v) : gray.slice()),
    },
  ];
}

/**
 * Runs the opt-in breakdown-threshold suite.
 *
 * @param {object} artifact A BQA-approved artifact (bitmap, widthDots, heightDots,
 *   expectedRawHex, symbology, code39Mod43, moduleDots)
 * @param {object} [options]
 * @param {Array<string|object>} [options.axes] axis names to select (or custom axis descriptors)
 * @param {number} [options.framesPerPoint=12]
 * @param {number} [options.targetReadRate=0.9]
 * @param {number} [options.seed=42]
 * @param {number} [options.budgetMs=1000]
 * @param {object} [options.valueOverrides] map axisName -> value array override
 */
export async function runBreakdownSuite(artifact, {
  axes,
  framesPerPoint = 12,
  targetReadRate = 0.9,
  seed = 42,
  budgetMs = 1000,
  valueOverrides = null,
} = {}) {
  const { bitmap, widthDots: width, heightDots: height, expectedRawHex, symbology, code39Mod43 } = artifact ?? {};
  if (!(bitmap instanceof Uint8Array) || !Number.isSafeInteger(width) || !Number.isSafeInteger(height) ||
      width < 1 || height < 1 || width * height > 4_000_000 || bitmap.length !== width * height ||
      typeof expectedRawHex !== "string" || !/^(?:[a-f0-9]{2})+$/.test(expectedRawHex) ||
      !Number.isInteger(framesPerPoint) || framesPerPoint < 1 || framesPerPoint > 64 ||
      !Number.isFinite(targetReadRate) || targetReadRate <= 0 || targetReadRate > 1) {
    throw new Error("INVALID_BREAKDOWN_INPUT");
  }
  await prepareOfflineReader();
  const expected = Uint8Array.from(expectedRawHex.match(/../g), (v) => Number.parseInt(v, 16));
  const moduleDots = Number.isFinite(artifact.moduleDots) && artifact.moduleDots > 0 ? artifact.moduleDots : 3;
  const modulePx = moduleDots;
  // Pad the working canvas so rotation/cylinder/wave transforms do not clip the
  // symbol against the tight approval bitmap boundary.
  const pad = Math.max(8, Math.ceil(Math.max(width, height) * 0.35));
  const canvasWidth = width + pad * 2;
  const canvasHeight = height + pad * 2;
  const baseGray = new Uint8Array(canvasWidth * canvasHeight);
  const tightGray = toGray255(bitmap);
  for (let y = 0; y < height; y++) {
    baseGray.set(tightGray.subarray(y * width, (y + 1) * width), (y + pad) * canvasWidth + pad);
  }
  const canvasW = canvasWidth;
  const canvasH = canvasHeight;

  const built = buildBreakdownAxes(artifact, width, height);
  let selected;
  if (axes == null) selected = built;
  else if (axes.every((a) => typeof a === "string")) {
    const set = new Set(axes);
    selected = built.filter((a) => set.has(a.name));
  } else selected = axes;
  if (selected.length === 0) throw new Error("INVALID_BREAKDOWN_AXES");

  const score = async (gray) => {
    const hit = await runVisionCascade({ gray, width: canvasW, height: canvasH, code39Mod43: !!code39Mod43, budgetMs });
    if (hit.code === "OFFLINE_READER_ERROR") throw new Error("BREAKDOWN_DECODE_INCOMPLETE");
    const same = hit.ok && hit.kind === symbology && hit.bytes?.length === expected.length &&
      hit.bytes.every((v, i) => v === expected[i]);
    return hit.ok ? (same ? "OK" : "MISREAD") : "NO_READ";
  };

  let totalFrames = 0;
  let misreads = 0;
  const axisResults = {};
  const shiftGray = (gray, frameIndex) => {
    if (frameIndex === 0) return gray;
    const dx = [0, 0.25, 0.125, 0.375][frameIndex % 4];
    const dy = [0, 0, 0.25, 0.125][frameIndex % 4];
    return transformGray(gray, canvasW, canvasH, (x, y) => [x - dx, y - dy]);
  };

  const evaluatePoint = async (axis, value, isNominal) => {
    const ctx = { seed: (seed + axis.name.length * 131 + Math.round(value * 1000)) >>> 0, moduleDots, modulePx };
    const degraded = axis.apply(baseGray, canvasW, canvasH, value, ctx);
    let ok = 0;
    let localMisreads = 0;
    for (let f = 0; f < framesPerPoint; f++) {
      const frame = isNominal || f === 0 ? degraded : shiftGray(degraded, f);
      const verdict = await score(frame);
      totalFrames++;
      if (verdict === "OK") ok++;
      else if (verdict === "MISREAD") { localMisreads++; misreads++; }
    }
    return { value, readRate: Number((ok / framesPerPoint).toFixed(4)), frames: framesPerPoint, misreads: localMisreads };
  };

  for (const axis of selected) {
    const values = (valueOverrides?.[axis.name] ?? axis.values).slice();
    // Ensure nominal is the first evaluated point.
    if (values[0] !== axis.nominal) {
      const idx = values.indexOf(axis.nominal);
      if (idx > 0) values.splice(idx, 1);
      values.unshift(axis.nominal);
    }
    const nominalResult = await evaluatePoint(axis, axis.nominal, true);
    const tested = [nominalResult];
    let lastPassing = nominalResult.readRate >= targetReadRate
      ? { value: axis.nominal, readRate: nominalResult.readRate }
      : null;
    let exhaustedTestedRange = false;
    if (lastPassing) {
      let stopped = false;
      for (let i = 1; i < values.length; i++) {
        const r = await evaluatePoint(axis, values[i], false);
        tested.push(r);
        if (r.readRate >= targetReadRate) {
          lastPassing = { value: values[i], readRate: r.readRate };
        } else {
          stopped = true;
          break;
        }
      }
      exhaustedTestedRange = !stopped;
    }
    axisResults[axis.name] = {
      name: axis.name,
      unit: axis.unit,
      nominal: axis.nominal,
      breakdown: {
        value: lastPassing ? lastPassing.value : null,
        unit: axis.unit,
        readRate: lastPassing ? lastPassing.readRate : nominalResult.readRate,
        frames: framesPerPoint,
        exhaustedTestedRange,
      },
      tested,
    };
  }

  return {
    engine: artifact.engineVersion ?? null,
    symbology: symbology ?? null,
    targetReadRate,
    framesPerPoint,
    seed,
    axes: axisResults,
    totalFrames,
    misreads,
    checkedAt: new Date().toISOString(),
    notice: "Synthetic parametric degradation only; not a field read rate or physical print grade.",
  };
}
