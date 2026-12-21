import test from "node:test";
import assert from "node:assert/strict";
import {
  encodeQrCode,
  verifyQrBitmap,
  encodeDataMatrix,
  verifyDataMatrixBitmap,
  encode1BitPng,
  encode1BitPngDataUrl,
  validateAndApproveLabel,
  auditRenderedBarcodeSpec,
  buildTpcl2dLabel,
  buildZpl2dLabel,
} from "../lib/core/index.mjs";
import { approveOptimalLabelBarcode } from "../lib/browser/mes-plugin.mjs";

test("ISO/IEC 18004 QR Code (L/M/Q/H, versions 1-8) encodes & passes independent RS syndrome verifier", async () => {
  for (const [payload, ecc] of [
    ["MES-QR-001", "L"],
    ["LOT202612210001_00123456_SN0099", "M"],
    ["https://example.invalid/lot/20261221/seq/42", "Q"],
    ["010950600013435210LOT99\x1d1727123121SN42", "H"],
    // Forces QR v7+ (version info + timing-line alignment pattern intersections at r=6 / c=6!)
    ["010950600013435210LOT20261221A\x1d1727123121SN000042-V8-ALIGNMENT-CHECK", "H"],
  ]) {
    const res = await validateAndApproveLabel({
      payload,
      symbology: "QR",
      printerProfileId: "toshiba-bfv4-gs-203",
      labelSpecId: "A6",
      moduleDots: 3,
      qrEcc: ecc,
      renderSvg: true,
      renderPng: true,
    });
    assert.equal(res.approved, true, `QR failed for ${payload} (${ecc}): ${res.reasonCodes}`);
    assert.deepEqual(res.decoderVersions, ["bqa-qr-rs-verifier", "zxing-cpp-wasm"]);
    assert.ok(res.artifact.svg.includes('shape-rendering="crispEdges"'));
    assert.ok(res.artifact.pngDataUrl.startsWith("data:image/png;base64,"));
    // Verify alignment pattern center (6, 24) is dark on v8
    if (res.artifact.version === 8) {
      const enc = encodeQrCode(payload, { ecc });
      const S = enc.rows;
      assert.equal(enc.symbols.bits[6 * S + 24], 1, "QR v8 alignment pattern at (6,24) center must be dark");
      assert.equal(enc.symbols.bits[5 * S + 24], 0, "QR v8 alignment pattern ring at (5,24) must be white");
      assert.equal(enc.symbols.bits[4 * S + 24], 1, "QR v8 alignment pattern outer border at (4,24) must be dark");
    }

    // Corrupt one data bit and verify RS syndrome verifier rejects it
    const badBmp = res.artifact.bitmap.slice();
    const mid = Math.floor(res.artifact.heightDots / 2) * res.artifact.widthDots + Math.floor(res.artifact.widthDots / 2);
    badBmp[mid] = badBmp[mid] ? 0 : 1;
    // Flip a full module center so sampling sees the error
    const k = res.artifact.moduleDots;
    const cx = res.artifact.widthDots - 5 * k - 1;
    const cy = res.artifact.heightDots - 5 * k - 1;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const idx = (cy + dy) * res.artifact.widthDots + (cx + dx);
      if (idx >= 0 && idx < badBmp.length) badBmp[idx] = badBmp[idx] ? 0 : 1;
    }
    assert.equal(verifyQrBitmap(badBmp, res.artifact.widthDots, res.artifact.heightDots), null);
  }
});

test("ISO/IEC 16022 Data Matrix ECC200 & GS1 DataMatrix (single & 2x2 multi-region) encode & verify RS syndromes", async () => {
  const cases = [
    { payload: "DM01", sym: "DATAMATRIX" },
    { payload: "900100-21-1001-01.01", sym: "DATAMATRIX" },
    { payload: "010950600013435210LOT009\x1d1727123121SN00042", sym: "GS1_DATAMATRIX" },
    // Long ASCII payload triggers 2x2 multi-region (32x32 or 36x36) ECC200 symbol!
    { payload: "LOT-20261221-STATION04-PART-00123456789-REV-C-SERIAL-000042-TRACEABLE", sym: "DATAMATRIX" },
  ];

  for (const tc of cases) {
    const res = await validateAndApproveLabel({
      payload: tc.payload,
      symbology: tc.sym,
      printerProfileId: "toshiba-bfv4-gs-203",
      labelSpecId: "70x50",
      sstPresetId: "mes-internal-2d-dm",
      moduleDots: 3,
      renderSvg: true,
      renderPng: true,
    });
    assert.equal(res.approved, true, `${tc.sym} failed for ${tc.payload}: ${res.reasonCodes}`);
    assert.deepEqual(res.decoderVersions, ["bqa-datamatrix-rs-verifier", "zxing-cpp-wasm"]);
    const rawCheck = verifyDataMatrixBitmap(res.artifact.bitmap, res.artifact.widthDots, res.artifact.heightDots);
    assert.equal(rawCheck?.text, tc.payload);
    assert.equal(rawCheck?.kind, tc.sym);
  }
});

test("All 5 1D symbologies (CODE128, GS1_128, CODE39, ITF14, EAN13) pass independent round-trip approval + 1-bit PNG", async () => {
  const cases = [
    { payload: "900100-21-1001-01.01", sym: "CODE128", label: "70x50", dots: 2, sst: "mes-internal-1d" },
    { payload: "010950600013435210LOT09\x1d17271231", sym: "GS1_128", label: "A6", dots: 2, sst: "mes-internal-1d" },
    { payload: "010950600013435210LOT99", sym: "GS1_128", label: "A6", dots: 3, sst: "mes-internal-1d" },
    { payload: "PART-01", sym: "CODE39", label: "70x50", dots: 2, sst: "mes-internal-1d" },
    { payload: "09506000134352", sym: "ITF14", label: "A6", dots: 4, sst: "gs1-sst2-general-distribution" },
    { payload: "5901234123457", sym: "EAN13", label: "70x50", dots: 3, sst: "gs1-sst1-pos-ean13" },
  ];
  for (const tc of cases) {
    const res = await validateAndApproveLabel({
      payload: tc.payload,
      symbology: tc.sym,
      printerProfileId: "toshiba-bfv4-gs-203",
      labelSpecId: tc.label,
      sstPresetId: tc.sst,
      moduleDots: tc.dots,
      renderPng: true,
    });
    assert.equal(res.approved, true, `${tc.sym} failed: ${res.reasonCodes}`);
    assert.ok(res.decoderVersions.length >= 1);
    const pngBytes = encode1BitPng(res.artifact.bitmap, res.artifact.widthDots, res.artifact.heightDots, { dotsPerMm: 8 });
    assert.deepEqual([...pngBytes.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
    assert.ok(encode1BitPngDataUrl(res.artifact.bitmap, res.artifact.widthDots, res.artifact.heightDots).startsWith("data:image/png;base64,"));
  }
});

test("auditRenderedBarcodeSpec catches 25.4/203 beat-drift, negative QZ clip, low bar height, and CODE39->CODE128 3-dot upgrade", async () => {
  // Exact geometry of a 70x50 label using 25.4/203 pitch + negative margin-left + unchecked CODE39
  const seqAudit = auditRenderedBarcodeSpec({
    payload: "900100-21-1001-01.01",
    symbology: "CODE128",
    viewBoxModules: 253,
    cssWidthMm: 63.3123,
    cssQuietMm: 2.5025,
    cssLeftOffsetMm: 1.65 - 2.5025,
    barHeightMm: 9.32,
    printerProfileId: "toshiba-bfv4-gs-203",
  });
  assert.equal(seqAudit.ok, false);
  const codes1 = seqAudit.issues.map((i) => i.code);
  assert.ok(codes1.includes("NOMINAL_DPI_BEAT_DRIFT"));
  assert.ok(codes1.includes("QUIET_ZONE_CLIPPED_NEGATIVE_MARGIN"));
  assert.ok(codes1.includes("BAR_HEIGHT_BELOW_INDUSTRIAL_MIN"));
  assert.equal(seqAudit.exactWidthMm, 63.25); // 253 * 2 / 8.0 = 63.2500 mm exact!

  const drwAudit = auditRenderedBarcodeSpec({
    payload: "10002000301",
    symbology: "CODE39",
    viewBoxModules: 227,
    cssWidthMm: 56.8059,
    cssQuietMm: 2.5025,
    cssLeftOffsetMm: 1.65 - 2.5025,
    barHeightMm: 9.32,
    printerProfileId: "toshiba-bfv4-gs-203",
  });
  assert.ok(drwAudit.issues.some((i) => i.code === "SUBOPTIMAL_CODE39_UPGRADEABLE_TO_CODE128"));
  assert.equal(drwAudit.upgradeOption.symbology, "CODE128");
  assert.ok(drwAudit.upgradeOption.moduleDots >= 3);

  // Optimal auto-selector picks 3-dot CODE128 for 11-digit drawing code and 2D ECC200 for ultra-long strings!
  const optNum = await approveOptimalLabelBarcode({ payload: "10002000301", labelSpecId: "70x50" });
  assert.equal(optNum.approved, true);
  assert.equal(optNum.artifact.symbology, "CODE128");
  assert.equal(optNum.artifact.moduleDots, 3);

  const optLong = await approveOptimalLabelBarcode({ payload: "VERY-LONG-SERIAL-ORDER-SEQUENCE-2026-12-21-UNIT-000123", labelSpecId: "70x50" });
  assert.equal(optLong.approved, true);
  assert.equal(optLong.artifact.symbology, "DATAMATRIX");
  assert.ok(optLong.artifact.moduleDots >= 3);

  // 2D native TPCL & ZPL packets emit cleanly (ZPL uses ^FH\ so _1 GS1 FNC1 never collides with ^FH hex!)
  assert.ok(buildTpcl2dLabel({ symbology: "QR", data: "TEST-QR" }).includes("\x1bXB00;"));
  assert.ok(buildTpcl2dLabel({ symbology: "DATAMATRIX", data: "TEST-DM" }).includes(",Q,20,"));
  const zplQr = buildZpl2dLabel({ symbology: "QR", data: "TEST^QR~1\\2" });
  assert.ok(zplQr.includes("^BQN,2,4"));
  assert.ok(zplQr.includes("^FH\\"));
  assert.ok(zplQr.includes("TEST\\5EQR\\7E1\\5C2"));
  const zplGs1Dm = buildZpl2dLabel({ symbology: "GS1_DATAMATRIX", data: "010950600013435210A_B\x1d17271231" });
  assert.ok(zplGs1Dm.includes("^FH\\"));
  assert.ok(zplGs1Dm.includes("^FD_1010950600013435210A__B_117271231^FS"));

  // encode1BitPng rejects 0x0 or non-positive dimensions
  assert.throws(() => encode1BitPng(new Uint8Array(0), 0, 0), /INVALID_PNG_BITMAP/);
  assert.throws(() => encode1BitPng(new Uint8Array(4), 2, 2, { dotsPerMm: 0 }), /INVALID_PNG_BITMAP/);
});
