import test from "node:test";
import { fixturePhysicalEvidence } from "./calibration-provenance-fixture.mjs";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  validateAndApproveLabel,
  toGray255,
  runVisionCascade,
  deconvolve1DScanline,
  rsDecodeWithErasures,
  detectGlareMaskLaplacian,
  mapGlareMaskToCodewordErasures,
  flattenIllumination2D,
  rectifyPerspective2D,
  estimateShift2DPhaseCorrelation,
  deconvolve1DBid,
} from "../lib/core/index.mjs";
import { createBqaServer } from "../lib/server/bqa-server.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

function encodeRsBlock(data, ecCount, { poly = 0x11d, fcr = 0 } = {}) {
  const exp = new Uint8Array(512);
  const log = new Uint8Array(256);
  let x = 1;
  for (let i = 0; i < 255; i++) {
    exp[i] = x;
    log[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= poly;
  }
  for (let i = 255; i < 512; i++) exp[i] = exp[i - 255];
  const mul = (a, b) => (a === 0 || b === 0 ? 0 : exp[log[a] + log[b]]);
  let gen = new Uint8Array([1]);
  for (let i = 0; i < ecCount; i++) {
    const root = exp[(fcr + i) % 255];
    const next = new Uint8Array(gen.length + 1);
    for (let j = 0; j < gen.length; j++) {
      next[j] ^= gen[j];
      next[j + 1] ^= mul(gen[j], root);
    }
    gen = next;
  }
  const out = new Uint8Array(data.length + ecCount);
  out.set(data);
  for (let i = 0; i < data.length; i++) {
    const coef = out[i];
    if (coef === 0) continue;
    for (let j = 1; j < gen.length; j++) out[i + j] ^= mul(gen[j], coef);
  }
  out.set(data);
  return out;
}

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

/** Shifts grayscale image so feature at (x, y) moves to (x + dx, y + dy). */
function shiftImage(src, width, height, dx, dy, bg = 240) {
  const out = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const sy = y - dy;
    const y0 = Math.floor(sy);
    const fy = sy - y0;
    for (let x = 0; x < width; x++) {
      const sx = x - dx;
      const x0 = Math.floor(sx);
      const fx = sx - x0;
      const at = (px, py) => (px < 0 || px >= width || py < 0 || py >= height ? bg : src[py * width + px]);
      const top = at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx;
      const bot = at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx;
      out[y * width + x] = Math.max(0, Math.min(255, Math.round(top * (1 - fy) + bot * fy)));
    }
  }
  return out;
}

/** Renders a clean luminance barcode (240 = matte white paper, 15 = black ink) padded on a canvas. */
function makeLuminanceCanvas(bitmap, w, h, padX, padY, paper = 235, ink = 20) {
  const W = w + 2 * padX;
  const H = h + 2 * padY;
  const gray = new Uint8Array(W * H).fill(paper);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (bitmap[y * w + x]) gray[(y + padY) * W + (x + padX)] = ink;
    }
  }
  return { gray, width: W, height: H };
}

/** Warps source (sw x sh) into a quadrilateral [tl, tr, br, bl] inside a canvas (cw x ch). */
function warpIntoQuad(src, sw, sh, cw, ch, corners, bg = 235) {
  // Solve inverse mapping dstCanvas(x,y) -> src(u,v) by calling rectifyPerspective2D? No, solve directly via forward bilinear via H^-1.
  // Use the exact projective map from source rectangle [0..sw-1, 0..sh-1] to quad corners via 8x8 solve of quad->src.
  const srcPts = [[0, 0], [sw - 1, 0], [sw - 1, sh - 1], [0, sh - 1]];
  // Build A*h = b mapping canvas (x,y) -> src (u,v)
  const A = [];
  const b = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = corners[i];
    const [u, v] = srcPts[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }
  const M = A.map((r, i) => [...r, b[i]]);
  for (let col = 0; col < 8; col++) {
    let pr = col;
    for (let r = col + 1; r < 8; r++) if (Math.abs(M[r][col]) > Math.abs(M[pr][col])) pr = r;
    [M[col], M[pr]] = [M[pr], M[col]];
    for (let r = col + 1; r < 8; r++) {
      const f = M[r][col] / M[col][col];
      for (let c = col; c <= 8; c++) M[r][c] -= f * M[col][c];
    }
  }
  const h = new Float64Array(8);
  for (let i = 7; i >= 0; i--) {
    let s = M[i][8];
    for (let j = i + 1; j < 8; j++) s -= M[i][j] * h[j];
    h[i] = s / M[i][i];
  }
  const out = new Uint8Array(cw * ch).fill(bg);
  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      const den = h[6] * x + h[7] * y + 1;
      const u = (h[0] * x + h[1] * y + h[2]) / den;
      const v = (h[3] * x + h[4] * y + h[5]) / den;
      if (u < 0 || v < 0 || u > sw - 1 || v > sh - 1) continue;
      const u0 = Math.floor(u), v0 = Math.floor(v);
      const u1 = Math.min(sw - 1, u0 + 1), v1 = Math.min(sh - 1, v0 + 1);
      const fu = u - u0, fv = v - v0;
      const top = src[v0 * sw + u0] * (1 - fu) + src[v0 * sw + u1] * fu;
      const bot = src[v1 * sw + u0] * (1 - fu) + src[v1 * sw + u1] * fu;
      out[y * cw + x] = Math.round(top * (1 - fv) + bot * fv);
    }
  }
  return out;
}

test("detectGlareMaskLaplacian: yields 0 false glare pixels on clean 0/255 binary barcode and isolates specular glare hotspots", async () => {
  const approved = await validateAndApproveLabel({
    payload: "GLARE-V070",
    symbology: "CODE128",
    printerProfileId: "toshiba-bfv4-gs-203",
    labelSpecId: "70x30",
    moduleDots: 3,
    renderSvg: false,
  });
  assert.equal(approved.approved, true);
  const a = approved.artifact;

  // Clean 0/255 binary 1D (bright + both) and 2D (QR + Data Matrix) barcodes must yield 0 false glare masks
  const cleanLum = Uint8Array.from(a.bitmap, (b) => (b ? 0 : 255));
  const cleanMask = detectGlareMaskLaplacian(cleanLum, a.widthDots, a.heightDots);
  assert.equal(cleanMask.maskedCount, 0, `Clean 0/255 CODE128 falsely masked ${cleanMask.maskedCount} pixels`);
  const cleanMaskBoth = detectGlareMaskLaplacian(cleanLum, a.widthDots, a.heightDots, { polarity: "both" });
  assert.equal(cleanMaskBoth.maskedCount, 0, `Clean 0/255 CODE128 (both) falsely masked ${cleanMaskBoth.maskedCount} pixels`);
  assert.equal(cleanMask.isIsoGrade, false);

  for (const sym of ["QR", "DATAMATRIX"]) {
    const app2d = await validateAndApproveLabel({
      payload: `CLEAN-${sym}-070`,
      symbology: sym,
      printerProfileId: "toshiba-bfv4-ts-300",
      labelSpecId: "70x50",
      moduleDots: 3,
      renderSvg: false,
    });
    assert.equal(app2d.approved, true);
    const lum2d = Uint8Array.from(app2d.artifact.bitmap, (b) => (b ? 0 : 255));
    const m2d = detectGlareMaskLaplacian(lum2d, app2d.artifact.widthDots, app2d.artifact.heightDots);
    assert.equal(m2d.maskedCount, 0, `Clean 0/255 ${sym} falsely masked ${m2d.maskedCount} pixels`);
  }

  // Diffuse matte paper (205) + dark ink (25) with 3 sharp specular glare pinholes (255)
  const matte = Uint8Array.from(a.bitmap, (b) => (b ? 25 : 205));
  const glarePts = [
    [Math.floor(a.widthDots * 0.35), Math.floor(a.heightDots * 0.5)],
    [Math.floor(a.widthDots * 0.55), Math.floor(a.heightDots * 0.45)],
    [Math.floor(a.widthDots * 0.70), Math.floor(a.heightDots * 0.55)],
  ];
  for (const [gx, gy] of glarePts) {
    matte[gy * a.widthDots + gx] = 255;
  }
  const detected = detectGlareMaskLaplacian(matte, a.widthDots, a.heightDots, { minGlareLevel: 230 });
  assert.ok(detected.maskedCount >= glarePts.length, `Expected >=${glarePts.length} glare pixels, got ${detected.maskedCount}`);
  for (const [gx, gy] of glarePts) {
    assert.equal(detected.mask[gy * a.widthDots + gx], 1, `Missed glare pixel at (${gx},${gy})`);
    assert.ok(detected.inpaintedGray[gy * a.widthDots + gx] < 245, "Inpainted pixel should be attenuated below specular saturation");
  }
});

test("mapGlareMaskToCodewordErasures -> rsDecodeWithErasures: end-to-end 2x erasure recovery of glare-occluded 2D codewords", () => {
  // 16 data codewords + 10 EC codewords (QR GF(256) poly=0x11d, fcr=0)
  // Standard error-only decoding fixes at most floor(10/2) = 5 errors;
  // with glare-derived erasure positions we recover up to s = 10 erasures (2x)!
  const data = Uint8Array.from({ length: 16 }, (_, i) => (i * 19 + 7) & 0xff);
  const ecCount = 10;
  const codeword = encodeRsBlock(data, ecCount, { poly: 0x11d, fcr: 0 });

  // Lay out 26 codewords on a 13x16 module grid (8 modules per codeword), rendered at 4 px/module
  const cols = 13;
  const rows = 16;
  const modPx = 4;
  const width = cols * modPx;
  const height = rows * modPx;
  const codewordMap = (r, c) => Math.floor(r / 8) * 13 + c; // 26 codewords (0..25)

  // Paint a clean 2D grayscale grid (matte 195 / ink 25) and corrupt 8 distinct codewords (> floor(ecCount/2)=5!) with 255 glare
  const corruptedCw = [1, 3, 5, 8, 11, 14, 18, 22];
  const mask = new Uint8Array(width * height);
  const damaged = Uint8Array.from(codeword);
  for (const cwIdx of corruptedCw) {
    damaged[cwIdx] ^= 0xa5; // flip bits inside glare-occluded codeword
    const r0 = Math.floor(cwIdx / 13) * 8;
    const c0 = cwIdx % 13;
    // Mark glare mask over 4 of the 8 modules of that codeword
    for (let r = r0; r < r0 + 4; r++) {
      for (let py = r * modPx; py < (r + 1) * modPx; py++) {
        for (let px = c0 * modPx; px < (c0 + 1) * modPx; px++) {
          mask[py * width + px] = 1;
        }
      }
    }
  }

  // Without erasures, 8 corrupted codewords exceed 5-error capacity -> fails closed
  const noErasure = rsDecodeWithErasures(damaged, ecCount, [], { poly: 0x11d, fcr: 0 });
  assert.equal(noErasure.ok, false, "8 unknown errors must exceed t=5 error-only RS capacity");

  // Map pixel glare mask -> RS codeword erasure indices -> exact recovery!
  const mapped = mapGlareMaskToCodewordErasures(mask, width, height, {
    modulePxX: modPx,
    modulePxY: modPx,
    cols,
    rows,
    codewordMap,
    cellGlareThreshold: 0.25,
    maxErasures: ecCount,
  });
  assert.deepEqual(mapped.erasurePositions, corruptedCw);

  const recovered = rsDecodeWithErasures(damaged, ecCount, mapped.erasurePositions, {
    poly: 0x11d,
    fcr: 0,
  });
  assert.equal(recovered.ok, true, `Expected 2x erasure recovery, got ${recovered.code}`);
  assert.deepEqual(Array.from(recovered.corrected), Array.from(codeword));
});

test("flattenIllumination2D: removes strong radial vignetting and linear shading gradient without clipping clean bars", async () => {
  const approved = await validateAndApproveLabel({
    payload: "ILLUM-V070",
    symbology: "CODE128",
    printerProfileId: "toshiba-bfv4-gs-203",
    labelSpecId: "70x30",
    moduleDots: 3,
    renderSvg: false,
  });
  assert.equal(approved.approved, true);
  const a = approved.artifact;
  const { gray: clean, width, height } = makeLuminanceCanvas(a.bitmap, a.widthDots, a.heightDots, 16, 12, 235, 20);

  // Multiply by severe left-to-right lighting gradient + radial vignetting (0.18x on left -> 1.0x on right)
  const shaded = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const ny = (y / height - 0.5) * 2;
    for (let x = 0; x < width; x++) {
      const gain = 0.20 + 0.80 * (x / (width - 1)) * (1 - 0.25 * ny * ny);
      shaded[y * width + x] = Math.max(0, Math.min(255, Math.round(clean[y * width + x] * gain)));
    }
  }

  const flat = flattenIllumination2D(shaded, width, height, { boxSize: 20, targetWhite: 235 });
  assert.equal(flat.algorithm, "sigma-clipped-2d-mesh-illumination");
  assert.equal(flat.isIsoGrade, false);
  assert.ok(flat.shadingRatio > 2.2, `Expected strong detected shadingRatio, got ${flat.shadingRatio}`);

  // Left and right paper quiet-zone means should converge closely after flattening
  let leftSum = 0, leftN = 0, rightSum = 0, rightN = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < 12; x++) { leftSum += flat.gray[y * width + x]; leftN++; }
    for (let x = width - 12; x < width; x++) { rightSum += flat.gray[y * width + x]; rightN++; }
  }
  const leftMean = leftSum / leftN;
  const rightMean = rightSum / rightN;
  assert.ok(Math.abs(leftMean - rightMean) < 25, `Flattened left=${leftMean.toFixed(1)} vs right=${rightMean.toFixed(1)}`);

  const dec = await runVisionCascade({ gray: flat.gray, width, height, invertLuminance: true, budgetMs: 1000 });
  assert.equal(dec.ok, true);
  assert.equal(dec.text, "ILLUM-V070");
});

test("runVisionCascade opt-in flattenIllumination + maskGlare + evidenceBlocks: rescues heavily shaded barcode in restoredDecode without collapsing directDecode", async () => {
  const payload = "SHADE-070";
  const approved = await validateAndApproveLabel({
    payload,
    symbology: "CODE128",
    printerProfileId: "toshiba-bfv4-gs-203",
    labelSpecId: "70x30",
    moduleDots: 3,
    renderSvg: false,
  });
  assert.equal(approved.approved, true);
  const a = approved.artifact;
  const { gray: clean, width, height } = makeLuminanceCanvas(a.bitmap, a.widthDots, a.heightDots, 16, 12, 235, 18);

  // Heavy non-uniform illumination drop (0.14x on dark side -> 1.0x on bright side)
  const shaded = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const gain = 0.14 + 0.86 * Math.pow(x / (width - 1), 1.6);
      shaded[y * width + x] = Math.round(clean[y * width + x] * gain);
    }
  }

  // Test non-merged evidenceBlocks on a clean direct read first
  const direct = await runVisionCascade({
    gray: clean,
    width,
    height,
    invertLuminance: true,
    evidenceBlocks: true,
    budgetMs: 1000,
  });
  assert.equal(direct.ok, true);
  assert.equal(direct.evidenceBlocks.separateScoreSpaces, true);
  assert.equal(direct.evidenceBlocks.directDecode.length, 1);
  assert.equal(direct.evidenceBlocks.restoredDecode.length, 0);

  // Test opt-in flattenIllumination + maskGlare on shaded barcode with useOfflineReader: false to exercise optical restore path cleanly
  const rescued = await runVisionCascade({
    gray: shaded,
    width,
    height,
    invertLuminance: true,
    useOfflineReader: false,
    flattenIllumination: true,
    maskGlare: true,
    evidenceBlocks: true,
    recordAttempts: true,
    budgetMs: 1000,
  });
  assert.equal(rescued.ok, true, `Expected cascade rescue on shaded image, got ${rescued.code}`);
  assert.equal(rescued.text, payload);
  assert.equal(rescued.evidenceBlocks.separateScoreSpaces, true);
  assert.equal(rescued.evidenceBlocks.directDecode.length + rescued.evidenceBlocks.restoredDecode.length, 1);

  // Fail-closed ambiguity preservation in Tier 2.5c: two shaded Data Matrix codes must report AMBIGUOUS_MULTI_BARCODE, never NO_READ
  const dmA = await validateAndApproveLabel({ payload: "DM-AMB-1", symbology: "DATAMATRIX", printerProfileId: "toshiba-bfv4-ts-300", labelSpecId: "70x50", moduleDots: 3, renderSvg: false });
  const dmB = await validateAndApproveLabel({ payload: "DM-AMB-2", symbology: "DATAMATRIX", printerProfileId: "toshiba-bfv4-ts-300", labelSpecId: "70x50", moduleDots: 3, renderSvg: false });
  const twoW = dmA.artifact.widthDots + dmB.artifact.widthDots + 48;
  const twoH = Math.max(dmA.artifact.heightDots, dmB.artifact.heightDots) + 32;
  const twoClean = new Uint8Array(twoW * twoH).fill(235);
  const blit = (art, ox, oy) => {
    for (let y = 0; y < art.heightDots; y++) {
      for (let x = 0; x < art.widthDots; x++) {
        if (art.bitmap[y * art.widthDots + x]) twoClean[(oy + y) * twoW + (ox + x)] = 15;
      }
    }
  };
  blit(dmA.artifact, 12, 16);
  blit(dmB.artifact, dmA.artifact.widthDots + 36, 16);
  const twoShaded = new Uint8Array(twoW * twoH);
  for (let y = 0; y < twoH; y++) {
    for (let x = 0; x < twoW; x++) {
      const gain = 0.14 + 0.86 * Math.pow(x / (twoW - 1), 1.6);
      twoShaded[y * twoW + x] = Math.round(twoClean[y * twoW + x] * gain);
    }
  }
  const ambRes = await runVisionCascade({
    gray: twoShaded,
    width: twoW,
    height: twoH,
    invertLuminance: true,
    flattenIllumination: true,
    budgetMs: 2000,
  });
  assert.equal(ambRes.ok, false);
  assert.equal(ambRes.ambiguous, true, `Expected AMBIGUOUS_MULTI_BARCODE, got code=${ambRes.code}`);
  assert.equal(ambRes.code, "AMBIGUOUS_MULTI_BARCODE");
});

test("rectifyPerspective2D: rectifies tilted trapezoidal 2D barcode quad to decodable bitmap and fails closed on non-convex or collinear quads", async () => {
  const payload = "HOMO-DM-070";
  const approved = await validateAndApproveLabel({
    payload,
    symbology: "DATAMATRIX",
    printerProfileId: "toshiba-bfv4-ts-300",
    labelSpecId: "70x50",
    moduleDots: 4,
    renderSvg: false,
  });
  assert.equal(approved.approved, true);
  const a = approved.artifact;
  const clean = makeLuminanceCanvas(a.bitmap, a.widthDots, a.heightDots, 12, 12, 240, 15);

  // Project clean Data Matrix into a strong perspective trapezoid inside a 240x240 canvas
  const cw = 240;
  const ch = 240;
  const corners = [
    [52, 34],   // top-left
    [194, 48],  // top-right
    [214, 198], // bottom-right
    [28, 182],  // bottom-left
  ];
  const warped = warpIntoQuad(clean.gray, clean.width, clean.height, cw, ch, corners, 235);

  const rect = rectifyPerspective2D(warped, cw, ch, corners, {
    outWidth: clean.width,
    outHeight: clean.height,
  });
  assert.equal(rect.algorithm, "projective-4pt-homography");
  assert.equal(rect.width, clean.width);
  assert.equal(rect.height, clean.height);
  assert.equal(rect.isIsoGrade, false);

  const dec = await runVisionCascade({
    gray: rect.gray,
    width: rect.width,
    height: rect.height,
    invertLuminance: true,
    budgetMs: 1000,
  });
  assert.equal(dec.ok, true, `Rectified Data Matrix failed decode: ${dec.code}`);
  assert.equal(dec.text, payload);
  assert.equal(dec.kind, "DATAMATRIX");

  // Fail-closed guards: bow-tie (non-convex) and collinear quads must throw INVALID_HOMOGRAPHY_QUAD
  assert.throws(
    () => rectifyPerspective2D(warped, cw, ch, [[20, 20], [180, 180], [180, 20], [20, 180]]),
    /INVALID_HOMOGRAPHY_QUAD/,
  );
  assert.throws(
    () => rectifyPerspective2D(warped, cw, ch, [[10, 10], [50, 50], [90, 90], [130, 130]]),
    /INVALID_HOMOGRAPHY_QUAD/,
  );
});

test("estimateShift2DPhaseCorrelation: achieves sub-pixel 2D registration accuracy (<= 0.15 px) on shifted barcode ROI", async () => {
  const approved = await validateAndApproveLabel({
    payload: "DFT2D-070",
    symbology: "DATAMATRIX",
    printerProfileId: "toshiba-bfv4-ts-300",
    labelSpecId: "70x50",
    moduleDots: 4,
    renderSvg: false,
  });
  assert.equal(approved.approved, true);
  const a = approved.artifact;
  const base = makeLuminanceCanvas(a.bitmap, a.widthDots, a.heightDots, 24, 24, 235, 20);

  const trueDx = 3.4;
  const trueDy = -2.3;
  const shifted = shiftImage(base.gray, base.width, base.height, trueDx, trueDy, 235);
  const est = estimateShift2DPhaseCorrelation(base.gray, shifted, base.width, base.height, {
    upsampleFactor: 20,
    maxSide: 128,
  });
  assert.equal(est.algorithm, "guizar-sicairos-2d-upsampled-dft");
  assert.equal(est.constantImage, false);
  assert.ok(Math.abs(est.dx - trueDx) <= 0.15, `2D DFT dx=${est.dx} vs ${trueDx}`);
  assert.ok(Math.abs(est.dy - trueDy) <= 0.15, `2D DFT dy=${est.dy} vs ${trueDy}`);
  assert.ok(est.peakCorrelation > 0.75, `peakCorrelation=${est.peakCorrelation}`);
});

test("deconvolve1DBid & deconvolve1DScanline({ autoStopMise: true }): recovers blurred 1D scanline with boundary correction and stops before ringing", () => {
  const n = 256;
  const clean = new Float64Array(n);
  // Synthetic 1D barcode bar transitions extending near edges (tests BID FOV boundary sensitivity)
  for (let i = 0; i < n; i++) {
    clean[i] = Math.floor(i / 6) % 2 === 0 ? 220 : 30;
  }
  // Convolve with sigma=1.8 Gaussian PSF + small deterministic noise
  const sigma = 1.8;
  const r = 5;
  const k = [];
  let ks = 0;
  for (let d = -r; d <= r; d++) { const w = Math.exp(-(d * d) / (2 * sigma * sigma)); k.push(w); ks += w; }
  const rng = mulberry32(710);
  const blurred = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let acc = 0, ws = 0;
    for (let d = -r; d <= r; d++) {
      const j = i + d;
      if (j >= 0 && j < n) { acc += clean[j] * (k[d + r] / ks); ws += k[d + r] / ks; }
    }
    blurred[i] = Math.max(0, Math.min(255, acc / ws + (rng() - 0.5) * 6));
  }

  const bid = deconvolve1DBid(blurred, { psfType: "gaussian", blurRadiusPx: 1.8, maxIterations: 15, autoStopMise: true });
  assert.equal(bid.algorithm, "basic-iterative-deconvolution-1d");
  assert.equal(bid.boundaryMode, "reflect");
  assert.equal(bid.line.length, n);
  assert.ok(bid.iterationsRun >= 1 && bid.iterationsRun <= 15);
  assert.ok(bid.contrastAfter >= bid.contrastBefore * 0.98);
  assert.ok(bid.line.every((v) => Number.isFinite(v) && v >= 0 && v <= 255));
  assert.equal(bid.isIsoGrade, false);

  // Quiet-zone edge stability in default reflect mode: flat 200 quiet-zone edges must not blow up to 255
  const flatEdgeSig = Float64Array.from({ length: 128 }, (_, i) => (i >= 40 && i < 88 && Math.floor(i / 6) % 2 === 0 ? 40 : 200));
  const bidReflect = deconvolve1DBid(flatEdgeSig, { psfType: "gaussian", blurRadiusPx: 1.5, maxIterations: 10 });
  assert.ok(Math.abs(bidReflect.line[0] - 200) < 10, `Reflect edge blew up: line[0]=${bidReflect.line[0]}`);

  // Zero-padded FOV scatter mode (fov_zero) recovers scattered edge intensity without offset distortion
  const fovScattered = new Float64Array(128);
  for (let i = 0; i < 128; i++) {
    let acc = 0;
    for (let d = -r; d <= r; d++) {
      const j = i + d;
      if (j >= 0 && j < 128) acc += flatEdgeSig[j] * (k[d + r] / ks);
    }
    fovScattered[i] = acc;
  }
  const bidFov = deconvolve1DBid(fovScattered, { psfType: "gaussian", blurRadiusPx: 1.8, maxIterations: 12, boundaryMode: "fov_zero", autoStopMise: false });
  assert.ok(bidFov.line[0] > 175 && bidFov.line[0] < 225, `FOV-zero edge recovery expected ~200, got ${bidFov.line[0]}`);

  // Opt-in autoStopMise on existing deconvolve1DScanline
  const rlMise = deconvolve1DScanline(blurred, { psfType: "gaussian", blurRadiusPx: 1.8, maxIterations: 20, autoStopMise: true });
  assert.equal(rlMise.line.length, n);
  assert.equal(typeof rlMise.stoppedByMise, "boolean");
  assert.ok(rlMise.iterationsRun >= 1 && rlMise.iterationsRun <= 20);
  assert.ok(rlMise.line.every((v) => Number.isFinite(v) && v >= 0 && v <= 255));
});

test("Browser bundle parity: built dist/mes-barcode-bqa.mjs exports all v0.7.0 core functions and VERIFICATION_BASIS_LADDER", async () => {
  const bundleUrl = pathToFileURL(path.join(ROOT, "dist", "mes-barcode-bqa.mjs")).href;
  const mod = await import(bundleUrl);
  const expected = [
    "detectPeriodicDipBls",
    "detectPeriodic1Norm",
    "vetSpatialDefectAttribution",
    "auditEnsembleDeviceDrift",
    "detectGlareMaskLaplacian",
    "mapGlareMaskToCodewordErasures",
    "flattenIllumination2D",
    "rectifyPerspective2D",
    "estimateShift2DPhaseCorrelation",
    "deconvolve1DBid",
    "VERIFICATION_BASIS_LADDER",
    "assessPredictorReliability",
    "classifyVerificationBasis",
    "analyzeFailureCooccurrence",
    "calibrateConformalGradeInterval",
  ];
  for (const name of expected) {
    assert.ok(mod[name] !== undefined, `dist/mes-barcode-bqa.mjs missing v0.7.0 export: ${name}`);
  }
  assert.equal(mod.BQA_ENGINE_VERSION, "0.11.0");
});

test("REST /bqa/v1/decode opt-in flattenIllumination, maskGlare, and evidenceBlocks flags preserve defaults and surface non-merged blocks", async () => {
  const token = "bqa-v070-decode-test-token-12345";
  const srv = createBqaServer({ host: "127.0.0.1", port: 0, token });
  const { port } = await srv.listen();
  try {
    const approved = await validateAndApproveLabel({
      payload: "REST-070",
      symbology: "CODE128",
      printerProfileId: "toshiba-bfv4-gs-203",
      labelSpecId: "70x30",
      moduleDots: 3,
      renderSvg: false,
    });
    assert.equal(approved.approved, true);
    const a = approved.artifact;
    const grayBase64 = Buffer.from(toGray255(a.bitmap)).toString("base64");

    const resp = await fetch(`http://127.0.0.1:${port}/bqa/v1/decode`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        grayBase64,
        width: a.widthDots,
        height: a.heightDots,
        flattenIllumination: true,
        maskGlare: true,
        evidenceBlocks: true,
        budgetMs: 500,
      }),
    });
    assert.equal(resp.status, 200);
    const body = await resp.json();
    assert.equal(body.ok, true);
    assert.equal(body.text, "REST-070");
    assert.equal(body.evidenceBlocks?.separateScoreSpaces, true);
    assert.equal(body.evidenceBlocks?.directDecode?.length, 1);
    assert.equal(body.evidenceBlocks?.restoredDecode?.length, 0);
  } finally {
    await srv.close();
  }
});

test("REST /bqa/v1/diagnose opt-in v0.7.0 calibrationPairs, verificationEvidence, ensembleSamples, and cooccurrenceSpec panels", async () => {
  const token = "bqa-v070-diagnose-test-token-6789";
  const srv = createBqaServer({ host: "127.0.0.1", port: 0, token });
  const { port } = await srv.listen();
  try {
    const calibrationPairs = Array.from({ length: 5 }, (_, i) => ({
      ...fixturePhysicalEvidence(i),
      symbology: "CODE128",
      moduleDots: 3,
      predictedGrade: 3.3,
      physicalIsoGrade: 3.2,
      measuredByVerifier: true,
    }));
    const ensembleSamples = [];
    for (let b = 0; b < 8; b++) {
      ensembleSamples.push({ t: b * 10, deviceId: "A", y: 0.01 });
      ensembleSamples.push({ t: b * 10, deviceId: "B", y: 0.01 });
      ensembleSamples.push({ t: b * 10, deviceId: "C", y: 0.01 + b * 0.05 });
    }
    const events = [];
    for (let r = 1; r <= 3; r++) {
      for (let i = 0; i < 6; i++) events.push({ eventId: `E${events.length}`, runId: `R${r}`, head: "H1", failed: i < 5 });
      for (let i = 0; i < 6; i++) events.push({ eventId: `E${events.length}`, runId: `R${r}`, head: "H2", failed: false });
    }

    const resp = await fetch(`http://127.0.0.1:${port}/bqa/v1/diagnose`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        payload: "REST-DIAG-070",
        symbology: "CODE128",
        printerProfileId: "toshiba-bfv4-gs-203",
        labelSpecId: "70x30",
        moduleDots: 3,
        includeStress: false,
        calibrationPairs,
        verificationEvidence: {
          claimedStatus: "iso_certified",
          records: [{ type: "artwork_prediction", predicted: true, overallGrade: 3.3 }],
        },
        ensembleSamples,
        cooccurrenceSpec: { events, withCondition: { head: "H1" }, assumeWithinRunExchangeability: true },
      }),
    });
    assert.equal(resp.status, 200);
    const body = await resp.json();
    assert.equal(body.version, "0.11.0");
    assert.equal(body.panels.length, 10);
    const byId = Object.fromEntries(body.panels.map((p) => [p.id, p]));
    assert.equal(byId.predictor_reliability.status, "ok");
    assert.equal(byId.predictor_reliability.metrics.reliability.verdict, "reliable");
    assert.equal(byId.verification_basis.metrics.weakBasisPromotion, true);
    assert.equal(byId.ensemble_device_drift.metrics.classification, "single_device_drift");
    assert.equal(byId.failure_cooccurrence.metrics.permutationNull.significant, true);
  } finally {
    await srv.close();
  }
});
