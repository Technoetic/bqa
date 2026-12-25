/**
 * All 12 Deterministic Barcode Degradation Simulators (Grayscale 0..255 ink polarity: 255=dark ink, 0=white)
 * plus Stress-Test Profile Runner.
 *
 * Uses seeded mulberry32 PRNG for 100% reproducible regression testing across Node.js & Browsers.
 */

import { runVisionCascade } from "./vision.mjs";
import { prepareOfflineReader } from "./offline-reader.mjs";
import { decodeCode128TDistance, decodeCode128Naive } from "./code128.mjs";

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function toGray255(binBitmap) {
  const out = new Uint8Array(binBitmap.length);
  for (let i = 0; i < binBitmap.length; i++) out[i] = binBitmap[i] ? 255 : 0;
  return out;
}

/** 1) Thermal ink spread / bar growth (1D horizontal dilation) */
export function degInkSpread(gray, w, h, radiusPx = 1) {
  const out = new Uint8Array(gray.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let mx = 0;
      for (let dx = -radiusPx; dx <= radiusPx; dx++) {
        const nx = Math.max(0, Math.min(w - 1, x + dx));
        const v = gray[y * w + nx];
        if (v > mx) mx = v;
      }
      out[y * w + x] = mx;
    }
  }
  return out;
}

/** 2) Bar shrink / under-inking (1D horizontal erosion) */
export function degBarShrink(gray, w, h, radiusPx = 1) {
  const out = new Uint8Array(gray.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let mn = 255;
      for (let dx = -radiusPx; dx <= radiusPx; dx++) {
        const nx = Math.max(0, Math.min(w - 1, x + dx));
        const v = gray[y * w + nx];
        if (v < mn) mn = v;
      }
      out[y * w + x] = mn;
    }
  }
  return out;
}

/** 3) Low contrast / faded ribbon / under-density */
export function degLowDensity(gray, factor = 0.6) {
  return Uint8Array.from(gray, (v) => Math.round(v * factor));
}

/** 4) Over-density / darkened background + saturation */
export function degOverDensity(gray, bias = 40) {
  return Uint8Array.from(gray, (v) => Math.min(255, Math.round(v * 1.15 + bias)));
}

/** 5) Linear horizontal motion blur (box PSF of length kernelLen) */
export function degMotionBlur(gray, w, h, kernelLen = 3) {
  const out = new Uint8Array(gray.length);
  const half = Math.floor(kernelLen / 2);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let acc = 0;
      let cnt = 0;
      for (let dx = -half; dx < kernelLen - half; dx++) {
        const nx = Math.max(0, Math.min(w - 1, x + dx));
        acc += gray[y * w + nx];
        cnt++;
      }
      out[y * w + x] = Math.round(acc / cnt);
    }
  }
  return out;
}

/** 6) Salt-and-pepper + additive uniform sensor noise (deterministic seed) */
export function degNoise(gray, amp = 20, spProb = 0.005, seed = 42) {
  const rnd = mulberry32(seed);
  return Uint8Array.from(gray, (v) => {
    const r = rnd();
    if (r < spProb / 2) return 0;
    if (r < spProb) return 255;
    return Math.max(0, Math.min(255, Math.round(v + (rnd() * 2 - 1) * amp)));
  });
}

/** 7) Thermal printhead missing dot (vertical dead column) */
export function degMissingHeadDot(gray, w, h, deadX) {
  const out = gray.slice();
  const cx = Math.max(0, Math.min(w - 1, Math.round(deadX)));
  for (let y = 0; y < h; y++) out[y * w + cx] = 0;
  return out;
}

/**
 * Opt-in thermal printhead dead-dot simulator comparing picket-fence (dead vertical streak
 * altering bar width) vs ladder (dead horizontal streak perpendicular across all bars).
 */
export function degDeadDotOrientation(gray, w, h, { orientation = "picket_fence", deadOffsetPx = null } = {}) {
  if (orientation !== "picket_fence" && orientation !== "ladder") {
    throw new Error(`INVALID_PRINT_ORIENTATION:${orientation}`);
  }
  const out = gray.slice();
  if (orientation === "picket_fence") {
    const cx = Math.max(0, Math.min(w - 1, Math.round(deadOffsetPx ?? Math.floor(w / 2))));
    for (let y = 0; y < h; y++) out[y * w + cx] = 0;
  } else {
    const cy = Math.max(0, Math.min(h - 1, Math.round(deadOffsetPx ?? Math.floor(h / 2))));
    for (let x = 0; x < w; x++) out[cy * w + x] = 0;
  }
  return out;
}

/**
 * Evaluates thermal transfer printhead dead-dot risk for a symbol orientation.
 * Picket-fence aligns linear bars with feed direction so 1 burned heating element can erase
 * or narrow an entire bar; ladder orientation limits a dead dot to a perpendicular void.
 */
export function assessThermalOrientationRisk({ symbology = "CODE128", moduleDots = 3, orientation = "picket_fence" } = {}) {
  if (orientation !== "picket_fence" && orientation !== "ladder") {
    throw new Error(`INVALID_PRINT_ORIENTATION:${orientation}`);
  }
  const isLinear = ["CODE128", "GS1_128", "CODE39", "ITF14", "EAN13"].includes(symbology);
  if (!isLinear) {
    return {
      symbology,
      moduleDots,
      orientation,
      riskLevel: moduleDots <= 2 ? "medium" : "low",
      code: moduleDots <= 2 ? "SMALL_2D_CELL_DEAD_DOT_RISK" : "LOW_ORIENTATION_RISK",
      recommendation: "2D matrix codes benefit from Reed-Solomon ECC; keep >= 3 dots/module and verify printhead health periodically.",
    };
  }
  if (orientation === "picket_fence") {
    const high = moduleDots <= 3;
    return {
      symbology,
      moduleDots,
      orientation,
      riskLevel: high ? "high" : "medium",
      code: "PICKET_FENCE_DEAD_DOT_RISK",
      oneDotBarWidthImpactPct: moduleDots > 0 ? Number(((1 / moduleDots) * 100).toFixed(1)) : null,
      recommendation: high
        ? "Rotate barcode to ladder (90 deg) orientation, add a solid horizontal printhead check bar above the symbol, or increase moduleDots >= 4."
        : "Add a periodic solid horizontal printhead check bar to detect burned heating elements early.",
    };
  }
  return {
    symbology,
    moduleDots,
    orientation,
    riskLevel: "low",
    code: "LADDER_ORIENTATION_TOLERANT",
    oneDotBarWidthImpactPct: 0,
    recommendation: "Ladder orientation turns a single dead heating element into a perpendicular void across bars rather than narrowing a single bar; verify print speed to minimize stepping edge roughness.",
  };
}

/** 8) Partial occlusion / label scratch patch */
export function degPartialOcclusion(gray, w, h, x0, y0, pw, ph) {
  const out = gray.slice();
  for (let y = Math.max(0, y0); y < Math.min(h, y0 + ph); y++) {
    for (let x = Math.max(0, x0); x < Math.min(w, x0 + pw); x++) {
      out[y * w + x] = 0;
    }
  }
  return out;
}

/** 9) Rotation / skew (angleDeg in degrees, bilinear sampling) */
export function degRotate(gray, w, h, angleDeg = 2.0) {
  const rad = (angleDeg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const cx = w / 2;
  const cy = h / 2;
  const out = new Uint8Array(gray.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const sx = Math.round(cx + (x - cx) * c + (y - cy) * s);
      const sy = Math.round(cy - (x - cx) * s + (y - cy) * c);
      out[y * w + x] = sx >= 0 && sx < w && sy >= 0 && sy < h ? gray[sy * w + sx] : 0;
    }
  }
  return out;
}

/** 10) Perspective foreshortening along X axis */
export function degPerspective(gray, w, h, tilt = 0.08) {
  const out = new Uint8Array(gray.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const su = (u * (1 - tilt)) / (1 - tilt * u);
      const sx = Math.min(w - 1, Math.max(0, Math.round(su * w)));
      out[y * w + x] = gray[y * w + sx];
    }
  }
  return out;
}

/** 11) Fractional browser/driver rescaling (downsampling + nearest upsampling) */
export function degFractionalScale(gray, w, h, scale = 0.5) {
  const sw = Math.max(1, Math.round(w * scale));
  const small = new Uint8Array(sw * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < sw; x++) {
      small[y * sw + x] = gray[y * w + Math.min(w - 1, Math.round(x / scale))];
    }
  }
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      out[y * w + x] = small[y * sw + Math.min(sw - 1, Math.round(x * scale))];
    }
  }
  return out;
}

/** 12a) Specular glare radial washout */
export function degGlare(gray, w, h, gx, gy, radius) {
  const out = gray.slice();
  const r2 = radius * radius;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const d2 = (x - gx) ** 2 + (y - gy) ** 2;
      if (d2 <= r2) out[y * w + x] = Math.round(out[y * w + x] * (d2 / r2));
    }
  }
  return out;
}

/** 12b) Quiet-zone intrusion bar (adjacent text/border/barcode) */
export function degQuietZoneIntrusion(gray, w, h, barX, barW = 4) {
  const out = gray.slice();
  for (let y = 0; y < h; y++) {
    for (let x = Math.max(0, barX); x < Math.min(w, barX + barW); x++) {
      out[y * w + x] = 255;
    }
  }
  return out;
}

/**
 * Generates all 13 deterministic degradation test variants (1..12a/12b) for a BQA-approved bitmap
 * and compares T-distance vs Naive (and optional custom cascade decoder) with zero-misread accounting.
 */
export function buildDegradationSuite(bitmap, w, h) {
  const base = toGray255(bitmap);
  return [
    { id: "1.ink_spread_1px", label: "Ink Spread (+1px each side)", image: degInkSpread(base, w, h, 1) },
    { id: "2.bar_shrink_1px", label: "Bar Shrink (-1px each side)", image: degBarShrink(base, w, h, 1) },
    { id: "3.low_density_0.6", label: "Low Density (60% contrast)", image: degLowDensity(base, 0.6) },
    { id: "4.over_density_40", label: "Over Density (+40 background)", image: degOverDensity(base, 40) },
    { id: "5.motion_blur_3px", label: "Horizontal Motion Blur (3px)", image: degMotionBlur(base, w, h, 3) },
    { id: "6.noise_amp20", label: "Sensor Noise (amp=20, s&p=0.2%)", image: degNoise(base, 20, 0.002, 42) },
    { id: "7.missing_head_dot", label: "Missing Thermal Head Dot", image: degMissingHeadDot(base, w, h, Math.floor(w / 2)) },
    { id: "8.partial_occlusion_top", label: "Partial Occlusion (top scratch)", image: degPartialOcclusion(base, w, h, Math.floor(w * 0.2), 0, Math.floor(w * 0.2), Math.floor(h * 0.3)) },
    { id: "9.rotate_4deg", label: "Rotation Skew (4.0 deg)", image: degRotate(base, w, h, 4.0) },
    { id: "10.perspective_0.06", label: "Perspective Foreshortening (6%)", image: degPerspective(base, w, h, 0.06) },
    { id: "11.fractional_scale_0.45", label: "Fractional Rescaling (0.45x)", image: degFractionalScale(base, w, h, 0.45) },
    { id: "12a.glare_top", label: "Specular Glare Washout", image: degGlare(base, w, h, Math.floor(w * 0.5), Math.floor(h * 0.18), Math.min(20, Math.floor(h * 0.25))) },
    { id: "12b.quiet_zone_intrusion", label: "Quiet-Zone Intrusion", image: degQuietZoneIntrusion(base, w, h, 4, 4) },
  ];
}

export function runDegradationStressSuite(bitmap, w, h, expectedPayload, { customDecoder = null } = {}) {
  const suite = buildDegradationSuite(bitmap, w, h);
  const results = [];
  let tOk = 0, naiveOk = 0, customOk = 0, misreads = 0;

  const classify = (res) => {
    if (!res) return "NO_READ";
    if (res.text === expectedPayload) return "OK";
    misreads++;
    return `MISREAD:${res.text}`;
  };

  for (const item of suite) {
    const rT = classify(decodeCode128TDistance(item.image, w, h, { strictQuietZone: true }));
    const rN = classify(decodeCode128Naive(item.image, w, h));
    const rC = customDecoder ? classify(customDecoder(item.image, w, h)) : null;
    if (rT === "OK") tOk++;
    if (rN === "OK") naiveOk++;
    if (rC === "OK") customOk++;
    results.push({
      id: item.id,
      label: item.label,
      tDistance: rT,
      naive: rN,
      ...(customDecoder ? { cascade: rC } : {}),
    });
  }

  return {
    totalCases: suite.length,
    tDistancePassed: tOk,
    naivePassed: naiveOk,
    ...(customDecoder ? { cascadePassed: customOk } : {}),
    misreads,
    results,
  };
}

// Evaluate the same production cascade across all supported symbologies.
// Bytes and kind are used only for scoring, never for recovery. No raw IDs
// or incorrect values are echoed in the report.
export async function runBarcodeStressSuite(artifact) {
  const {bitmap, widthDots:width, heightDots:height, expectedRawHex, symbology, code39Mod43} = artifact;
  if (!(bitmap instanceof Uint8Array) || !Number.isSafeInteger(width) || !Number.isSafeInteger(height) ||
    width < 1 || height < 1 || width * height > 4_000_000 || bitmap.length !== width*height ||
    typeof expectedRawHex !== "string" || !/^(?:[a-f0-9]{2})+$/.test(expectedRawHex)) {
    throw new Error("INVALID_STRESS_INPUT");
  }
  const expected = Uint8Array.from(expectedRawHex.match(/../g), value=>Number.parseInt(value,16));
  await prepareOfflineReader();
  const score = async gray => {
    const hit = await runVisionCascade({gray,width,height,code39Mod43:!!code39Mod43,budgetMs:1000});
    if (hit.code === "OFFLINE_READER_ERROR" || hit.code === "TIER3_TIMEOUT") {
      throw new Error("STRESS_DECODE_INCOMPLETE");
    }
    const same = hit.kind === symbology && hit.bytes?.length === expected.length &&
      hit.bytes.every((value,i)=>value===expected[i]);
    return {
      verdict: !hit.ok ? "NO_READ" : (same ? "OK" : "MISREAD"),
      ...(hit.code ? {code:hit.code} : {}),
      ...(hit.decoder ? {decoder:hit.decoder} : {}),
      ...(hit.recovery ? {recovery:hit.recovery} : {}),
    };
  };
  const base = await score(toGray255(bitmap));
  const results = [];
  for (const {id,label,image} of buildDegradationSuite(bitmap,width,height)) {
    results.push({id,label,...await score(image)});
  }
  return {
    symbology, base, baseCascadeOk:base.verdict === "OK", totalCases:results.length,
    cascadePassed:results.filter(r=>r.verdict === "OK").length,
    noReads:results.filter(r=>r.verdict === "NO_READ").length,
    misreads:results.filter(r=>r.verdict === "MISREAD").length, results,
  };
}
