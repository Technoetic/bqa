import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  validateAndApproveLabel,
  toGray255,
  runVisionCascade,
  analyzeArtwork,
  robustChauvenetFilter,
  robustReflectanceBounds,
  estimateShift1DProjection,
  luckyStackFrames,
  deconvolve1DScanline,
  estimateOrientationRadon,
} from "../lib/core/index.mjs";
import { createBqaServer } from "../lib/server/bqa-server.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const CLI = path.join(ROOT, "scripts", "barcode-bqa.mjs");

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

/** Shifts image so a feature at (x, y) moves to (x + dx, y + dy) using bilinear interpolation. */
function shiftImage(src, width, height, dx, dy, bg = 0) {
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

/** Rotates image clockwise by angleDeg (matching sampleRotatedScanline convention). */
function rotateImage(src, width, height, angleDeg, bg = 0) {
  const rad = (angleDeg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const cx = width * 0.5;
  const cy = height * 0.5;
  const out = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const dy = y - cy;
    for (let x = 0; x < width; x++) {
      const dx = x - cx;
      // Inverse rotation: sample source at R(-angle) * (dx, dy)
      const sx = cx + dx * c + dy * s;
      const sy = cy - dx * s + dy * c;
      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      if (x0 < 0 || x0 >= width - 1 || y0 < 0 || y0 >= height - 1) {
        out[y * width + x] = bg;
        continue;
      }
      const fx = sx - x0;
      const fy = sy - y0;
      const idx = y0 * width + x0;
      const top = src[idx] * (1 - fx) + src[idx + 1] * fx;
      const bot = src[idx + width] * (1 - fx) + src[idx + width + 1] * fx;
      out[y * width + x] = Math.round(top * (1 - fy) + bot * fy);
    }
  }
  return out;
}

function horizontalBoxBlur(src, width, height, radius) {
  const out = new Uint8Array(width * height);
  const len = 2 * radius + 1;
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      let sum = 0;
      for (let d = -radius; d <= radius; d++) {
        const cx = Math.max(0, Math.min(width - 1, x + d));
        sum += src[row + cx];
      }
      out[row + x] = Math.round(sum / len);
    }
  }
  return out;
}

function boxBlur2D(src, width, height, radius) {
  const tmp = horizontalBoxBlur(src, width, height, radius);
  const out = new Uint8Array(width * height);
  const len = 2 * radius + 1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0;
      for (let d = -radius; d <= radius; d++) {
        const cy = Math.max(0, Math.min(height - 1, y + d));
        sum += tmp[cy * width + x];
      }
      out[y * width + x] = Math.round(sum / len);
    }
  }
  return out;
}

function padCanvas(src, w, h, padX, padY, bg = 0) {
  const W = w + 2 * padX;
  const H = h + 2 * padY;
  const out = new Uint8Array(W * H);
  out.fill(bg);
  for (let y = 0; y < h; y++) {
    out.set(src.subarray(y * w, (y + 1) * w), (y + padY) * W + padX);
  }
  return { gray: out, width: W, height: H };
}

test("estimateShift1DProjection recovers exact sub-pixel shifts on sharp and defocused barcodes (DONUTS arXiv:1304.2405)", async () => {
  const approved = await validateAndApproveLabel({
    payload: "DM-SHIFT-060",
    symbology: "DATAMATRIX",
    printerProfileId: "toshiba-bfv4-ts-300",
    labelSpecId: "70x50",
    moduleDots: 4,
    renderSvg: false,
  });
  assert.equal(approved.approved, true);
  const a = approved.artifact;
  const padded = padCanvas(toGray255(a.bitmap), a.widthDots, a.heightDots, 24, 24, 0);

  // Test fractional sub-pixel shift + brightness offset invariance
  const trueDx = 3.25;
  const trueDy = -2.5;
  const shifted = shiftImage(padded.gray, padded.width, padded.height, trueDx, trueDy, 0);
  // Add global exposure shift (+15 clamped) to confirm zero-mean invariance
  const exposed = Uint8Array.from(shifted, (v) => Math.min(255, Math.round(v * 0.85 + 15)));
  const est = estimateShift1DProjection(padded.gray, exposed, padded.width, padded.height, { maxShiftX: 16, maxShiftY: 16 });
  assert.ok(Math.abs(est.dx - trueDx) <= 0.15, `dx=${est.dx} vs expected ${trueDx}`);
  assert.ok(Math.abs(est.dy - trueDy) <= 0.15, `dy=${est.dy} vs expected ${trueDy}`);
  assert.ok(est.corrX > 0.95 && est.corrY > 0.95);

  // Defocused barcode shift recovery (DONUTS core advantage)
  const blurRef = boxBlur2D(padded.gray, padded.width, padded.height, 3);
  const blurTgt = boxBlur2D(shiftImage(padded.gray, padded.width, padded.height, -4.5, 2.25, 0), padded.width, padded.height, 3);
  const estBlur = estimateShift1DProjection(blurRef, blurTgt, padded.width, padded.height, { maxShiftX: 16, maxShiftY: 16 });
  assert.ok(Math.abs(estBlur.dx - (-4.5)) <= 0.20, `blurred dx=${estBlur.dx} vs -4.5`);
  assert.ok(Math.abs(estBlur.dy - 2.25) <= 0.20, `blurred dy=${estBlur.dy} vs 2.25`);
});

test("luckyStackFrames suppresses motion blur, transient glare, and noise to rescue barcode decode with 0 misreads (arXiv:2012.05480)", async () => {
  const payload = "MES2026060";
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
  const padded = padCanvas(toGray255(a.bitmap), a.widthDots, a.heightDots, 16, 12, 0);
  const { gray: clean, width, height } = padded;
  const rng = mulberry32(606);

  // Build 8-frame burst: 3 severely blurred frames + 5 shifted noisy frames (each with a DIFFERENT horizontal glare stripe wiping out bars)
  const frames = [];
  for (let i = 0; i < 3; i++) {
    frames.push({ gray: horizontalBoxBlur(clean, width, height, 6), width, height });
  }
  const shifts = [[0, 0], [3, 1], [-2, -1], [4, 0], [-3, 1]];
  for (let k = 0; k < 5; k++) {
    const [dx, dy] = shifts[k];
    const sh = shiftImage(clean, width, height, dx, dy, 0);
    // Inject per-frame specular glare bar erasure at a unique horizontal zone + salt-and-pepper noise
    const glareX0 = Math.floor(width * (0.2 + k * 0.12));
    const glareX1 = glareX0 + 26;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = y * width + x;
        if (x >= glareX0 && x < glareX1) {
          sh[idx] = 0; // glare washes out dark bars in this frame
        } else {
          const n = Math.round((rng() - 0.5) * 40);
          sh[idx] = Math.max(0, Math.min(255, sh[idx] + n));
        }
      }
    }
    frames.push({ gray: sh, width, height });
  }

  // Confirm individual glare-damaged frames fail to decode cleanly
  const singleRes = await runVisionCascade({ gray: frames[3].gray, width, height, useOfflineReader: false, budgetMs: 120 });
  assert.equal(singleRes.ok, false, "Single glare-damaged frame should fail Tier 1/2 decode");

  // Lucky stacking selects the 5 sharp frames, aligns them, and median-rejects every transient glare band!
  const stacked = luckyStackFrames(frames, { topK: 5, combine: "median", align: true, maxShift: 12 });
  assert.equal(stacked.claimType, "multi_frame_stacked_bytes");
  assert.equal(stacked.isIsoGrade, false);
  assert.equal(stacked.stackedCount, 5);
  assert.ok(stacked.selectedIndices.every((idx) => idx >= 3), "Must reject all 3 severely blurred frames");

  const decoded = await runVisionCascade({ gray: stacked.gray, width, height, budgetMs: 250 });
  assert.equal(decoded.ok, true, `Lucky-stacked barcode failed decode: ${decoded.code}`);
  assert.equal(decoded.text, payload);
  assert.equal(decoded.kind, "CODE128");

  // Fail-closed frame count guard (> 64)
  const tooMany = Array.from({ length: 65 }, () => ({ gray: new Uint8Array(64), width: 8, height: 8 }));
  assert.throws(() => luckyStackFrames(tooMany), /LUCKY_STACK_FRAME_LIMIT_EXCEEDED/);
});

test("deconvolve1DScanline and opt-in deconvolve1D cascade recover motion-blurred Code 128 with 0 misreads (arXiv:1905.07096, arXiv:2411.00991)", async () => {
  const payload = "RL1D060TEST";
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
  const clean = toGray255(a.bitmap);

  // Apply linear horizontal motion blur (radius 2 => 5 px box kernel on 3-dot modules -> severe OTF attenuation!)
  const blurred = horizontalBoxBlur(clean, a.widthDots, a.heightDots, 2);

  // Direct 1D scanline deconvolution check
  const midRow = blurred.subarray(Math.floor(a.heightDots / 2) * a.widthDots, (Math.floor(a.heightDots / 2) + 1) * a.widthDots);
  const deconv = deconvolve1DScanline(midRow, { psfType: "box", blurRadiusPx: 2.0, maxIterations: 15, regularization: 0.02 });
  assert.equal(deconv.line.length, a.widthDots);
  assert.ok(deconv.iterationsRun >= 1 && deconv.iterationsRun <= 15);
  assert.ok(deconv.contrastAfter >= deconv.contrastBefore * 0.95);
  assert.ok(deconv.line.every((v) => Number.isFinite(v) && v >= 0 && v <= 255));

  // Verify opt-in cascade rescue via deconvolve1D: true (without relying on Tier 3 WASM recovery)
  const withoutRl = await runVisionCascade({
    gray: blurred,
    width: a.widthDots,
    height: a.heightDots,
    useOfflineReader: false,
    deconvolve1D: false,
    budgetMs: 250,
  });
  const withRl = await runVisionCascade({
    gray: blurred,
    width: a.widthDots,
    height: a.heightDots,
    useOfflineReader: false,
    deconvolve1D: true,
    recordAttempts: true,
    budgetMs: 300,
  });
  assert.equal(withRl.ok, true, `Expected RL deconvolution to rescue blurred Code 128, got ${withRl.code}`);
  assert.equal(withRl.text, payload);
  assert.equal(withRl.kind, "CODE128");
  if (!withoutRl.ok) {
    assert.equal(withRl.cascadeStage, "tier2_5_rl_deconvolve");
  }

  // Blur Gate check: clean sharp image must NOT invoke RL stage
  const sharpRes = await runVisionCascade({
    gray: clean,
    width: a.widthDots,
    height: a.heightDots,
    deconvolve1D: true,
    recordAttempts: true,
    budgetMs: 200,
  });
  assert.equal(sharpRes.ok, true);
  assert.ok(!sharpRes.cascadeAttempts.some((s) => s.stage === "tier2_5_rl_deconvolve"));

  // Fail-closed signal length limit
  assert.throws(() => deconvolve1DScanline(new Float32Array(20000)), /DECONVOLVE_SIGNAL_LIMIT_EXCEEDED/);
});

test("robustChauvenetFilter and opt-in artwork --robust-reflectance reject glare/dust without altering ISO defaults (arXiv:2301.07838)", async () => {
  // Pure RCR unit test: 85 clean Gaussian-like points around 10.0 + 15 extreme specular glare outliers at 200..255
  const rng = mulberry32(314);
  const data = [];
  for (let i = 0; i < 85; i++) data.push(10 + (rng() - 0.5) * 2.0);
  for (let i = 0; i < 15; i++) data.push(210 + i * 3);
  const rcr = robustChauvenetFilter(data, { mode: "two_sided", scaleEstimator: "mad" });
  assert.equal(rcr.nInput, 100);
  assert.equal(rcr.nOutliers, 15, `Expected all 15 glare outliers rejected, got ${rcr.nOutliers}`);
  assert.ok(Math.abs(rcr.inlierMean - 10.0) < 0.3, `Clean inlier mean should stay ~10.0, got ${rcr.inlierMean}`);
  assert.equal(rcr.converged, true);

  // Artwork integration: verify default analyzeArtwork() is 100% unchanged when robustReflectance is false
  const approved = await validateAndApproveLabel({
    payload: "RCR-ART-060",
    symbology: "CODE128",
    printerProfileId: "toshiba-bfv4-gs-203",
    labelSpecId: "70x30",
    moduleDots: 3,
    renderSvg: false,
  });
  const a = approved.artifact;
  const gray = toGray255(a.bitmap);
  // Inject mild pixel noise + 10% bright specular glare specks on dark ink bars
  const contaminated = Uint8Array.from(gray);
  let darkSeen = 0;
  for (let i = 0; i < contaminated.length; i++) {
    if (contaminated[i] > 128) {
      darkSeen++;
      if (darkSeen % 12 === 0) contaminated[i] = 160; // partial glare hit on ink (still above Otsu ~127, pulls raw dark reflectance up)
      else contaminated[i] = 245 + (darkSeen % 10);
    } else {
      contaminated[i] = i % 15 === 0 ? 70 : (i % 8); // dust specks on paper
    }
  }

  const defArt = analyzeArtwork({ pixels: contaminated, width: a.widthDots, height: a.heightDots, dotsPerMm: a.dotsPerMm, symbology: a.symbology, moduleDots: a.moduleDots });
  assert.equal("robustReflectance" in defArt, false, "Default analyzeArtwork must NOT emit robustReflectance");

  const robArt = analyzeArtwork({ pixels: contaminated, width: a.widthDots, height: a.heightDots, dotsPerMm: a.dotsPerMm, symbology: a.symbology, moduleDots: a.moduleDots, robustReflectance: true });
  assert.deepEqual(robArt.contrast, defArt.contrast, "Opt-in robustReflectance must never mutate default contrast");
  assert.deepEqual(robArt.grade, defArt.grade, "Opt-in robustReflectance must never mutate default predicted grade");
  assert.equal(robArt.robustReflectance.isIsoGrade, false);
  assert.equal(robArt.robustReflectance.isCertification, false);
  assert.ok(robArt.robustReflectance.darkOutliersRejected > 0 || robArt.robustReflectance.lightOutliersRejected > 0);
  assert.ok(robArt.robustReflectance.symbolContrastRobust > 0.7);

  // Standalone robustReflectanceBounds check
  const directBounds = robustReflectanceBounds(contaminated, a.widthDots, a.heightDots);
  assert.equal(directBounds.symbolContrastRobust, robArt.robustReflectance.symbolContrastRobust);

  // CLI `artwork --robust-reflectance` check
  const cliRun = spawnSync(process.execPath, [CLI, "artwork", "--payload", "RCR-ART-060", "--dots", "3", "--robust-reflectance"], {
    cwd: ROOT,
    encoding: "utf8",
  });
  assert.equal(cliRun.status, 0, cliRun.stderr);
  const cliJson = JSON.parse(cliRun.stdout);
  assert.ok(cliJson.robustReflectance && cliJson.robustReflectance.isCertification === false);
});

test("estimateOrientationRadon recovers steep barcode angles under specular glare and rescues 36-deg tilted decode (arXiv:2602.17816)", async () => {
  const payload = "RADON22DEG";
  const approved = await validateAndApproveLabel({
    payload,
    symbology: "CODE128",
    printerProfileId: "toshiba-bfv4-gs-203",
    labelSpecId: "70x30",
    moduleDots: 3,
    renderSvg: false,
  });
  const a = approved.artifact;
  const padded = padCanvas(toGray255(a.bitmap), a.widthDots, a.heightDots, 80, 120, 0);

  for (const trueAngle of [-22, 0, 18, 22]) {
    const rot = rotateImage(padded.gray, padded.width, padded.height, trueAngle, 0);
    // Inject a bright specular glare blob off-center to verify Modified Radon glare resistance
    const gx = Math.floor(padded.width * 0.22);
    const gy = Math.floor(padded.height * 0.25);
    for (let y = gy - 14; y <= gy + 14; y++) {
      for (let x = gx - 14; x <= gx + 14; x++) {
        if (x >= 0 && x < padded.width && y >= 0 && y < padded.height && ((x - gx) ** 2 + (y - gy) ** 2 <= 196)) {
          rot[y * padded.width + x] = 255;
        }
      }
    }
    const est = estimateOrientationRadon(rot, padded.width, padded.height);
    assert.equal(est.isIsoGrade, false);
    assert.ok(Math.abs(est.scanlineAngleDeg - trueAngle) <= 1.5, `Angle ${trueAngle}: estimated ${est.scanlineAngleDeg}`);
    assert.ok(est.confidence > 2.0, `Angle ${trueAngle}: low confidence ${est.confidence}`);
    assert.ok(est.orthogonalRatio < 0.35, `1D Code 128 should have low orthogonalRatio, got ${est.orthogonalRatio}`);
  }

  // 2D Data Matrix must exhibit significantly higher orthogonalRatio than 1D linear barcode
  const dm = await validateAndApproveLabel({
    payload: "RADON-DM-2D",
    symbology: "DATAMATRIX",
    printerProfileId: "toshiba-bfv4-ts-300",
    labelSpecId: "70x50",
    moduleDots: 4,
    renderSvg: false,
  });
  const dmPad = padCanvas(toGray255(dm.artifact.bitmap), dm.artifact.widthDots, dm.artifact.heightDots, 32, 32, 0);
  const dmOrient = estimateOrientationRadon(rotateImage(dmPad.gray, dmPad.width, dmPad.height, 15, 0), dmPad.width, dmPad.height);
  assert.ok(dmOrient.orthogonalRatio > 0.35, `2D Data Matrix should show orthogonal grid energy, got ${dmOrient.orthogonalRatio}`);

  // End-to-end Tier 2.5 Modified Radon rescue on a steep 36-degree tilted Code 128 (well outside default -14..+14 angular fan!)
  const tilted36 = rotateImage(padded.gray, padded.width, padded.height, 36, 0);
  const withoutRadon = await runVisionCascade({
    gray: tilted36,
    width: padded.width,
    height: padded.height,
    useOfflineReader: false,
    radonOrientation: false,
    budgetMs: 200,
  });
  assert.equal(withoutRadon.ok, false, "36-deg steep tilt exceeds default +-14 deg Tier-2 fan");

  const withRadon = await runVisionCascade({
    gray: tilted36,
    width: padded.width,
    height: padded.height,
    useOfflineReader: false,
    radonOrientation: true,
    recordAttempts: true,
    budgetMs: 300,
  });
  assert.equal(withRadon.ok, true, `Radon rescue failed on 36-deg tilt: ${withRadon.code}`);
  assert.equal(withRadon.text, payload);
  assert.equal(withRadon.cascadeStage, "tier2_5_radon_orientation");
});

test("Browser ESM bundle exports all 10 v0.6.0 functions and REST /decode validates opt-in flags strictly", async () => {
  const bundle = await import(pathToFileURL(path.join(ROOT, "dist", "mes-barcode-bqa.mjs")).href);
  const expectedExports = [
    "detectPeriodicDefect",
    "detectBurstSegmentsLinear",
    "assessFleetHeterogeneity",
    "classifyRecurrenceIndependence",
    "robustChauvenetFilter",
    "robustReflectanceBounds",
    "estimateShift1DProjection",
    "luckyStackFrames",
    "deconvolve1DScanline",
    "estimateOrientationRadon",
  ];
  for (const name of expectedExports) {
    assert.equal(typeof bundle[name], "function", `Missing browser bundle export: ${name}`);
  }

  // REST /bqa/v1/decode rejects non-boolean deconvolve1D / radonOrientation fail-closed
  const srv = createBqaServer({ host: "127.0.0.1", port: 0, token: "test-token-v060-rest-9999", autoWarmup: false });
  const bound = await srv.listen();
  try {
    const resp = await fetch(`http://127.0.0.1:${bound.port}/bqa/v1/decode`, {
      method: "POST",
      headers: {
        Authorization: "Bearer test-token-v060-rest-9999",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        grayBase64: Buffer.alloc(64).toString("base64"),
        width: 8,
        height: 8,
        deconvolve1D: "yes",
      }),
    });
    assert.equal(resp.status, 400);
  } finally {
    await srv.close();
  }
});

test("v0.6.0 P2 adversarial regression guards (blank RCR contrast, noiseless glare RCR, small-dim OOB, 2D misaligned stack, wide RL frame, Radon step bounds)", async () => {
  // B4: Blank all-white image must yield symbolContrastRobust === 0 (never 100%)
  const blank = new Uint8Array(100);
  const blankArt = analyzeArtwork({ pixels: blank, width: 10, height: 10, robustReflectance: true });
  assert.equal(blankArt.contrast.symbolContrast, 0);
  assert.equal(blankArt.robustReflectance.symbolContrastRobust, 0);
  assert.equal(blankArt.robustReflectance.symbolContrastRobustPct, 0);

  // m3: Quantized 85% exact zeros + 15% glare spikes rejected cleanly; non-numeric entries counted as nonFinite
  const quantized = [...Array.from({ length: 85 }, () => 0), ...Array.from({ length: 15 }, () => 0.9)];
  const qRcr = robustChauvenetFilter(quantized);
  assert.equal(qRcr.nOutliers, 15);
  assert.equal(qRcr.inlierMean, 0);
  const mixedTypes = [10, 10.1, 9.9, 10.2, 9.8, null, "", true, NaN];
  const mRcr = robustChauvenetFilter(mixedTypes);
  assert.equal(mRcr.nonFiniteCount, 4);
  assert.equal(mRcr.nInliers, 5);
  assert.equal(mRcr.nOutliers, 0);
  assert.deepEqual(mRcr.outlierIndices, []);
  assert.equal(mRcr.outlierFraction, 0);
  assert.equal(mRcr.nInliers + mRcr.nOutliers + mRcr.nonFiniteCount, mRcr.nInput);

  // B5: Small dimensions (<4) throw fail-closed; 4x4 with edgeMargin=0.35 never reads OOB
  assert.throws(() => estimateShift1DProjection(new Uint8Array(9), new Uint8Array(9), 3, 3), /INVALID_DECODE_INPUT/);
  const small4 = Uint8Array.from({ length: 16 }, (_, i) => (i % 4 < 2 ? 200 : 20));
  const smallEst = estimateShift1DProjection(small4, small4, 4, 4, { edgeMargin: 0.35 });
  assert.equal(smallEst.corrX, 1);

  // M5: Misaligned 2D frame (shifted vertically beyond maxShift) must be rejected by luckyStackFrames
  const base2d = new Uint8Array(40 * 40);
  for (let y = 10; y < 22; y++) {
    for (let x = 8; x < 32; x++) {
      base2d[y * 40 + x] = ((x + y) % 4 < 2) ? 240 : 10;
    }
  }
  const shiftedFarY = shiftImage(base2d, 40, 40, 0, 15, 0);
  const stackRes = luckyStackFrames(
    [{ gray: base2d, width: 40, height: 40 }, { gray: shiftedFarY, width: 40, height: 40 }],
    { keepFraction: 1, maxShift: 4, minCorrelation: 0.5 },
  );
  assert.equal(stackRes.stackedCount, 1, "Vertically misaligned 2D frame must not be stacked");
  assert.equal(stackRes.rejectedIndices.length, 1);

  // m2: maxShift validated up front and Float32Array clamped safely without Uint8 wraparound
  assert.throws(() => luckyStackFrames([{ gray: base2d, width: 40, height: 40 }], { maxShift: -1 }), /INVALID_DECODE_INPUT/);
  const f32 = new Float32Array(16).fill(300);
  const f32Stack = luckyStackFrames([{ gray: f32, width: 4, height: 4 }], { align: false });
  assert.equal(f32Stack.gray[0], 255);

  // M6: Wide frame (> 16,384 px) with deconvolve1D: true degrades gracefully without uncaught throw
  const wideGray = new Uint8Array(17000 * 10);
  for (let y = 0; y < 10; y++) {
    for (let x = 0; x < 17000; x++) wideGray[y * 17000 + x] = (x % 40 < 20) ? 140 : 100;
  }
  const wideRes = await runVisionCascade({
    gray: wideGray,
    width: 17000,
    height: 10,
    useOfflineReader: false,
    deconvolve1D: true,
    recordAttempts: true,
    budgetMs: 2000,
  });
  assert.equal(wideRes.ok, false);
  assert.ok(wideRes.cascadeAttempts.some((a) => a.stage === "tier2_5_rl_deconvolve" && a.status === "skipped_limit"));

  // m1: Radon rejects tiny steps (<0.5 coarse / <0.05 fine) and always outputs angle in (-90, 90]
  assert.throws(() => estimateOrientationRadon(base2d, 40, 40, { coarseStepDeg: 0.1 }), /INVALID_DECODE_INPUT/);
  assert.throws(() => estimateOrientationRadon(base2d, 40, 40, { fineStepDeg: 0.01 }), /INVALID_DECODE_INPUT/);
  const orient = estimateOrientationRadon(base2d, 40, 40);
  assert.ok(orient.scanlineAngleDeg > -90 && orient.scanlineAngleDeg <= 90);
});
