import test from "node:test";
import assert from "node:assert/strict";
import {
  encodeCode128Optimal,
  decodeCode128TDistance,
  decodeCode128Naive,
  decodeCode128EdgesTDistance,
  extractSubpixelEdgesFromLine,
  encodeCode39,
  computeCode39Mod43,
  encodeItf14,
  encodeEan13,
  evaluateEan13PosCompliance,
  planQrSymbol,
  planDataMatrixSymbol,
  toGray255,
  degInkSpread,
} from "../lib/core/index.mjs";

function render1DBitmap(enc, k = 3, q = 30, h = 40) {
  const w = enc.columns * k + 2 * q;
  const bmp = new Uint8Array(w * h);
  for (let col = 0; col < enc.columns; col++) {
    if (enc.symbols.bits[col]) {
      for (let y = 0; y < h; y++) {
        for (let dx = 0; dx < k; dx++) bmp[y * w + q + col * k + dx] = 1;
      }
    }
  }
  return { bmp, w, h };
}

test("Code 128 DP encoder minimizes codewords across Set B/C switches and round-trips", () => {
  const payload = "LOT202612210001";
  const enc = encodeCode128Optimal(payload);
  assert.equal(enc.dataCodewordCount, 10);
  const { bmp, w, h } = render1DBitmap(enc, 3, 30, 40);
  // Code Set A control characters (0x1F) and Set B DEL (0x7F) round-trip cleanly
  const ctrlPayload = "A\x1fB\x7fC";
  const encCtrl = encodeCode128Optimal(ctrlPayload);
  const { bmp: b2, w: w2, h: h2 } = render1DBitmap(encCtrl, 3, 30, 40);
  assert.equal(decodeCode128TDistance(b2, w2, h2)?.text, ctrlPayload);
  assert.equal(decodeCode128Naive(b2, w2, h2)?.text, ctrlPayload);
});

test("Code 128 decoders preserve Code Set C digit pair '99' (regression for CODE_C===99)", () => {
  for (const payload of ["129934", "LOT20269901", "999999", "0109506000139952", "99AB99CD99"]) {
    const enc = encodeCode128Optimal(payload);
    const { bmp, w, h } = render1DBitmap(enc, 3, 30, 40);
    assert.equal(decodeCode128TDistance(bmp, w, h)?.text, payload, `T-distance failed on ${payload}`);
    assert.equal(decodeCode128Naive(bmp, w, h)?.text, payload, `Naive failed on ${payload}`);
  }
});

test("Code 128 GS1-128 preserves embedded 0x1D FNC1 across DP encode and both decoders", () => {
  const payload = "010950600013435210LOT99\x1d17271231";
  const enc = encodeCode128Optimal(payload, { gs1: true });
  const { bmp, w, h } = render1DBitmap(enc, 3, 30, 40);
  const dT = decodeCode128TDistance(bmp, w, h);
  const dN = decodeCode128Naive(bmp, w, h);
  assert.equal(dT?.kind, "GS1_128");
  assert.equal(dT?.text, payload);
  assert.equal(dN?.kind, "GS1_128");
  assert.equal(dN?.text, payload);
});

test("T-distance survives +0.67X ink spread where naive decoder breaks, and supports 180-deg reverse", () => {
  const payload = "AB123456";
  const enc = encodeCode128Optimal(payload);
  const { bmp, w, h } = render1DBitmap(enc, 3, 30, 40);
  const spread = degInkSpread(toGray255(bmp), w, h, 1);
  assert.equal(decodeCode128Naive(spread, w, h), null);
  assert.equal(decodeCode128TDistance(spread, w, h)?.text, payload);

  // Reverse row horizontally (upside-down camera orientation)
  const midRow = spread.subarray(20 * w, 21 * w);
  const revRow = Uint8Array.from(midRow).reverse();
  const { edges } = extractSubpixelEdgesFromLine(revRow);
  const revDecoded = decodeCode128EdgesTDistance(edges, { allowReverse: true });
  assert.equal(revDecoded?.text, payload);
  assert.equal(revDecoded?.reversed, true);
});

test("Code 128 T-distance rejects corrupted Stop pattern", () => {
  const enc = encodeCode128Optimal("STOPCHK99");
  const { bmp, w, h } = render1DBitmap(enc, 3, 30, 40);
  // Corrupt the last 6 columns of the symbol (Stop termination bar)
  const stopEnd = 30 + enc.columns * 3;
  for (let y = 0; y < h; y++) {
    for (let x = stopEnd - 15; x < stopEnd; x++) bmp[y * w + x] = 0;
  }
  assert.equal(decodeCode128TDistance(bmp, w, h), null);
});

test("Code 39 Mod-43, ITF-14 Mod-10, and EAN-13 POS 80% minimum rules enforce standards", () => {
  assert.equal(computeCode39Mod43("CODE39"), "W");
  const c39 = encodeCode39("MES-01", { mod43: true, wideRatio: 3 });
  assert.equal(c39.kind, "CODE39");
  assert.throws(() => encodeCode39("mes-01"), /CODE39_INVALID_CHAR/);
  assert.equal(encodeCode39("mes-01", { autoUppercase: true }).kind, "CODE39");
  assert.throws(() => encodeCode39("MES-01", { wideRatio: 2.5 }), /CODE39_NON_INTEGER_WIDE_RATIO/);

  const itf = encodeItf14("09506000134352", { wideRatio: 3 });
  assert.equal(itf.kind, "ITF14");
  assert.throws(() => encodeItf14("09506000134359"), /ITF14_CHECK_DIGIT_ERROR/);

  const ean = encodeEan13("5901234123457");
  assert.equal(ean.columns, 95);
  assert.equal(evaluateEan13PosCompliance(8, 2).compliant, false);
  assert.equal(evaluateEan13PosCompliance(8, 2).magnificationPct, 75.8);
  assert.equal(evaluateEan13PosCompliance(11.8, 3).compliant, false);
  assert.equal(evaluateEan13PosCompliance(11.8, 3).magnificationPct, 77.0);
  assert.equal(evaluateEan13PosCompliance(11.8, 4).compliant, true);
});

test("QR v1-v6 and Data Matrix ECC200 planners optimize without violating minXmm or label fit", () => {
  const qr = planQrSymbol({ payloadBytes: 32, dotsPerMm: 8, usableWmm: 66, usableHmm: 26, minXmm: 0.25, maxXmm: 0.5 });
  assert.ok(qr && qr.version >= 2 && qr.moduleDots >= 2 && qr.outerSizeMm <= 26);

  const dm = planDataMatrixSymbol({ payload: "LOT202612210001_00123456_SN01", dotsPerMm: 8, usableWmm: 66, usableHmm: 26, minXmm: 0.25, maxXmm: 0.5 });
  assert.ok(dm && dm.rows === dm.columns && dm.moduleDots >= 3 && dm.outerSizeMm <= 26);
});
