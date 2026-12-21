import test from "node:test";
import assert from "node:assert/strict";
import {
  computePpm,
  computeMotionBlurOtf,
  computeCascadeLatency,
  computeBlurMetrics,
  decode1DMultiRowConsensus,
  decode1DAngularFan,
  evaluateAimLineCross,
  selectSingleAimLineBarcode,
  FrameConsensusGate,
  runVisionCascade,
  encodeCode128Optimal,
  validateAndApproveLabel,
  toGray255,
  degRotate,
  degMotionBlur,
} from "../lib/core/index.mjs";

test("Optical physics & cascade latency formulas match verified report math", () => {
  assert.equal(computePpm(1920, 0.375, 180).ppm, 4);
  assert.equal(computePpm(640, 0.25, 200).status, "NYQUIST_COLLAPSE");

  assert.equal(computeMotionBlurOtf(0.5, 1.0).otfPct, 90.03);
  assert.equal(computeMotionBlurOtf(1.0, 1.0).otfPct, 63.66);
  assert.equal(computeMotionBlurOtf(2.0, 1.0).otfPct, 0);
  assert.equal(computeMotionBlurOtf(2.0, 1.0).regime, "SPECTRAL_NULL_UNRECOVERABLE");

  const lat = computeCascadeLatency();
  assert.equal(lat.expectedMs, 4.1);
  assert.equal(lat.speedupVsAlwaysTier3, 10.98);
});

test("Laplacian Blur Gate disables deblur on sharp frames and enables on blurred frames", async () => {
  const res = await validateAndApproveLabel({ payload: "BLURGATE01", moduleDots: 3, renderSvg: false });
  const sharp = toGray255(res.artifact.bitmap);
  const w = res.artifact.widthDots;
  const h = res.artifact.heightDots;

  const mSharp = computeBlurMetrics(sharp, w, h);
  assert.equal(mSharp.blurState, "sharp");
  assert.equal(mSharp.shouldInvokeDeblur, false);

  // Heavy multi-pass blur lowers Laplacian variance
  let blurred = degMotionBlur(sharp, w, h, 9);
  blurred = degMotionBlur(blurred, w, h, 9);
  const mBlur = computeBlurMetrics(blurred, w, h);
  assert.ok(mBlur.laplacianVariance < mSharp.laplacianVariance);
  assert.equal(mBlur.shouldInvokeDeblur, true);
});

test("Tier 2 15-Line Angular Fan rescues 12-degree tilted 1D barcode where fixed horizontal scan fails", async () => {
  const payload = "TILT2026";
  const enc = encodeCode128Optimal(payload);
  const k = 3, q = 40, w = enc.columns * k + 2 * q, h = 130;
  const bmp = new Uint8Array(w * h);
  for (let col = 0; col < enc.columns; col++) {
    if (enc.symbols.bits[col]) {
      for (let y = 42; y < h - 42; y++) { // 46px tall bars -> at 12 deg, tan(12)*330 = 70px > 46px so horizontal line CANNOT span!
        for (let dx = 0; dx < k; dx++) bmp[y * w + q + col * k + dx] = 1;
      }
    }
  }
  const rotated = degRotate(toGray255(bmp), w, h, 12.0);
  const tier1 = decode1DMultiRowConsensus(rotated, w, h, { invertLuminance: false, minAgreement: 2 });
  assert.equal(tier1, null, "Fixed horizontal scanlines must miss 12-deg rotated barcode");

  const fan = decode1DAngularFan(rotated, w, h, { invertLuminance: false, minAgreement: 2 });
  assert.equal(fan?.ok, true);
  assert.equal(fan?.text, payload);
  assert.equal(fan?.tier, 2);

  const cascade = await runVisionCascade({ gray: rotated, width: w, height: h, invertLuminance: false, minAgreement: 2 });
  assert.equal(cascade.ok, true);
  assert.equal(cascade.text, payload);
  assert.equal(cascade.tier, 2);
});

test("Multi-barcode side-by-side collision is rejected as AMBIGUOUS_MULTI_BARCODE", () => {
  const e1 = encodeCode128Optimal("AAA111");
  const e2 = encodeCode128Optimal("BBB222");
  const k = 2, gap = 36, pad = 24;
  const w = pad + e1.columns * k + gap + e2.columns * k + pad;
  const h = 40;
  const bmp = new Uint8Array(w * h);
  const paint = (enc, xOff) => {
    for (let col = 0; col < enc.columns; col++) {
      if (enc.symbols.bits[col]) {
        for (let y = 4; y < h - 4; y++) {
          for (let dx = 0; dx < k; dx++) bmp[y * w + xOff + col * k + dx] = 255;
        }
      }
    }
  };
  paint(e1, pad);
  paint(e2, pad + e1.columns * k + gap);

  const res = decode1DMultiRowConsensus(bmp, w, h, { invertLuminance: false });
  assert.equal(res?.ambiguous, true);
  assert.equal(res?.code, "AMBIGUOUS_MULTI_BARCODE");
});

test("Aim-line polygon crossing, 2-frame distinct consensus, and Tier-3 timeout budget work strictly", async () => {
  const frame = { x: 100, y: 100, w: 600, h: 300 }; // lineY = 250
  assert.equal(evaluateAimLineCross([{ x: 200, y: 200 }, { x: 400, y: 200 }, { x: 400, y: 300 }, { x: 200, y: 300 }], frame), true);
  assert.equal(evaluateAimLineCross([{ x: 200, y: 120 }, { x: 400, y: 120 }, { x: 400, y: 180 }, { x: 200, y: 180 }], frame), false);

  const two = selectSingleAimLineBarcode([
    { rawValue: "A", format: "code_128", boundingBox: { x: 150, y: 200, width: 150, height: 100 } },
    { rawValue: "B", format: "code_128", boundingBox: { x: 400, y: 200, width: 150, height: 100 } },
  ], frame);
  assert.equal(two?.ambiguous, true);

  const gate = new FrameConsensusGate();
  assert.equal(gate.observe({ text: "LOT1", kind: "CODE128", frameId: 10, nowMs: 100 }).status, "CANDIDATE_BUFFERED");
  // Duplicate frozen frame must NOT confirm
  assert.equal(gate.observe({ text: "LOT1", kind: "CODE128", frameId: 10, nowMs: 150 }).status, "WAITING_NEXT_FRAME");
  // Ambiguous frame resets candidate so [A, MANY, A] cannot confirm
  assert.equal(gate.observe({ ambiguous: true, frameId: 11, nowMs: 200 }).status, "AMBIGUOUS_MULTI_BARCODE");
  assert.equal(gate.observe({ text: "LOT1", kind: "CODE128", frameId: 12, nowMs: 250 }).status, "CANDIDATE_BUFFERED");
  assert.equal(gate.observe({ text: "LOT1", kind: "CODE128", frameId: 13, nowMs: 320 }).confirmed, true);

  // Tier 3 timeout budget prevents UI lockup
  const slow = await runVisionCascade({
    gray: new Uint8Array(64 * 20),
    width: 64,
    height: 20,
    budgetMs: 25,
    tier3Decoder: () => new Promise((r) => setTimeout(() => r({ text: "LATE" }), 120)),
  });
  assert.equal(slow.ok, false);
  assert.equal(slow.code, "TIER3_TIMEOUT");
});
