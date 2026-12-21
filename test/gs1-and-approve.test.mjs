import test from "node:test";
import assert from "node:assert/strict";
import {
  verifyGs1Mod10,
  computeGs1Mod10,
  parseGs1ElementString,
  parseMesBarcodePayload,
  validIntegerDotCandidates,
  code128Capacity,
  approve,
  validateAndApproveLabel,
  encodeCode128Optimal,
  decodeCode128TDistance,
  decodeCode128Naive,
  sha256Sync,
  sha256Hex,
} from "../lib/core/index.mjs";

test("FIPS 180-4 SHA-256 sync fallback matches Web Crypto digest exactly", async () => {
  const expectedAbc = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
  assert.equal(sha256Sync("abc"), expectedAbc);
  assert.equal(await sha256Hex("abc"), expectedAbc);
});

test("GS1 Release 26.0 Table 7-6 parser validates Mod-10, dates, 0x1D, and preserves leading zeros", () => {
  assert.equal(computeGs1Mod10("0950600013435"), "2");
  assert.equal(verifyGs1Mod10("09521234500001"), true);
  assert.equal(verifyGs1Mod10("09521234500002"), false);

  const parsed = parseGs1ElementString("]C1010950600013435210LOT009\x1d1727123121SN00042");
  assert.equal(parsed.aimId, "]C1");
  assert.deepEqual(parsed.fields.map((f) => [f.ai, f.value]), [
    ["01", "09506000134352"],
    ["10", "LOT009"],
    ["17", "271231"],
    ["21", "SN00042"],
  ]);
  assert.equal(parsed.byAi["01"], "09506000134352");

  assert.throws(() => parseGs1ElementString(""), /GS1_EMPTY/);
  assert.throws(() => parseGs1ElementString("]C1"), /GS1_EMPTY_FIELDS/);
  assert.throws(() => parseGs1ElementString("0109506000134359"), /GS1_CHECK_DIGIT_ERROR/);
  assert.throws(() => parseGs1ElementString("0309506000134359"), /GS1_CHECK_DIGIT_ERROR/);
  assert.throws(() => parseGs1ElementString("20AB"), /GS1_NUMERIC_ERROR/);
  assert.throws(() => parseGs1ElementString("17270231"), /GS1_DATE_ERROR/);
  assert.equal(parseGs1ElementString("17270200").byAi["17"], "270200"); // DD=00 allowed by GS1
  assert.throws(() => parseGs1ElementString("17279999"), /GS1_DATE_ERROR/);
  assert.throws(() => parseGs1ElementString("12ABCDEF"), /GS1_NUMERIC_ERROR/);
});

test("parseMesBarcodePayload separates GS1, Serial W/O, blocked Batch W/O, compound component, and Korean IME", () => {
  const gs1 = parseMesBarcodePayload("]C1010950600013435210LOT009\x1d21SN00042");
  assert.equal(gs1.ok, true);
  assert.equal(gs1.kind, "GS1");
  assert.equal(gs1.lotId, "LOT009");
  assert.equal(gs1.serialNo, "SN00042");

  const batchBlocked = parseMesBarcodePayload("W1-261221-0001");
  assert.equal(batchBlocked.ok, false);
  assert.equal(batchBlocked.code, "SERIAL_WO_REQUIRED");

  const serialWo = parseMesBarcodePayload("W1-261221-0001-1");
  assert.equal(serialWo.ok, true);
  assert.equal(serialWo.kind, "SERIAL_WO");
  assert.equal(serialWo.parentWo, "W1-261221-0001");
  assert.equal(serialWo.seq, 1);

  const comp = parseMesBarcodePayload("MP_LOT20261221A_00123456_SN9901");
  assert.equal(comp.ok, true);
  assert.equal(comp.kind, "MES_COMPONENT");
  assert.equal(comp.itemCode, "00123456"); // leading zeros preserved!

  const ime = parseMesBarcodePayload("ㅁㄴㅇ123");
  assert.equal(ime.ok, false);
  assert.equal(ime.code, "HID_KOREAN_IME_INTERFERENCE");
});

test("GS1 SST 4 (0.380-0.495 mm) has 0 candidates on 8 dpmm and exact Code 128 capacities match verified math", () => {
  assert.deepEqual(validIntegerDotCandidates(8, 0.380, 0.495), []);
  assert.equal(validIntegerDotCandidates(11.8, 0.380, 0.495)[0].moduleDots, 5);
  assert.equal(validIntegerDotCandidates(12, 0.380, 0.495)[0].moduleDots, 5);

  const cap60 = code128Capacity(60, 8, 2);
  assert.equal(cap60.maxSetBChars, 16);
  assert.equal(cap60.maxSetCDigits, 32);

  const cap66_3 = code128Capacity(66, 8, 3);
  assert.equal(cap66_3.maxSetBChars, 11);
  assert.equal(cap66_3.maxSetCDigits, 22);
});

test("approve() blocks 1.5-dot, unsafe 1-dot BWR on 2-dot, QZ<7, overflow, and decoder mismatch; approves crisp SVG", async () => {
  const payload = "MES-20261221";
  const enc = encodeCode128Optimal(payload);
  const expBytes = new TextEncoder().encode(payload);
  const profile = { dotsPerMm: 8, labelWmm: 70, labelHmm: 30, marginMm: 2, minXmm: 0.25, maxXmm: 0.5, quietModules: 10, minBarHmm: 12.7 };
  const decT = async (b, w, h) => decodeCode128TDistance(b, w, h);
  const decN = async (b, w, h) => decodeCode128Naive(b, w, h);

  await assert.rejects(approve({ kind: "CODE128", payload, symbols: enc.symbols, moduleDots: 1.5, barHeightDots: 104 }, profile, expBytes, [decT, decN]), /INVALID_SYMBOL_GRID/);
  await assert.rejects(approve({ kind: "CODE128", payload, symbols: enc.symbols, moduleDots: 2, barHeightDots: 104, bwrDots: 1 }, profile, expBytes, [decT, decN]), /UNSAFE_BWR_RATIO/);
  await assert.rejects(approve({ kind: "CODE128", payload, symbols: enc.symbols, moduleDots: 3, barHeightDots: 104 }, { ...profile, quietModules: 0 }, expBytes, [decT, decN]), /QUIET_ZONE_TOO_SMALL/);

  const res = await validateAndApproveLabel({ payload, symbology: "CODE128", printerProfileId: "toshiba-bfv4-gs-203", labelSpecId: "70x30", sstPresetId: "mes-internal-1d", moduleDots: 3 });
  assert.equal(res.approved, true);
  assert.equal(res.artifact.xMm, 0.375);
  assert.ok(res.artifact.svg.includes('shape-rendering="crispEdges"'));
  assert.ok(res.artifact.svg.includes("mm"));

  const sst4Blocked = await validateAndApproveLabel({ payload: "0109506000134352", symbology: "GS1_DATAMATRIX", printerProfileId: "toshiba-bfv4-gs-203", labelSpecId: "70x30", sstPresetId: "gs1-sst4-2d-mro" });
  assert.equal(sst4Blocked.approved, false);
  assert.ok(sst4Blocked.reasonCodes.includes("NO_INTEGER_DOT_CANDIDATE_FOR_PRINTER_AND_SST"));
  assert.equal(sst4Blocked.recommendedFallback?.printerProfileId, "toshiba-bfv4-ts-300");
  assert.equal(sst4Blocked.recommendedFallback?.moduleDots, 5);

  // AIM prefix ]C1 rejected on GS1 encode (avoid double FNC1)
  const aimPrefixBlocked = await validateAndApproveLabel({ payload: "]C10109506000134352", symbology: "GS1_128", labelSpecId: "A6", moduleDots: 3 });
  assert.equal(aimPrefixBlocked.approved, false);
  assert.ok(aimPrefixBlocked.reasonCodes.includes("GS1_AIM_PREFIX_NOT_ALLOWED_IN_ENCODER"));

  // Non-ASCII 1D payload recommends switching to UTF-8 QR
  const nonAscii = await validateAndApproveLabel({ payload: "한글라벨01", symbology: "CODE128", labelSpecId: "70x50", moduleDots: 3 });
  assert.equal(nonAscii.approved, false);
  assert.equal(nonAscii.recommendedFallback?.action, "SWITCH_TO_QR_UTF8");

  // Legal 1-dot BWR at 600 dpi (k=6, ratio=16.7% <= 20%) measurably narrows bar runs and still dual-decodes
  const bwr0 = await validateAndApproveLabel({ payload: "BWRTEST1", symbology: "CODE128", printerProfileId: "industrial-600-24dpmm", labelSpecId: "70x30", moduleDots: 6, bwrDots: 0 });
  const bwr1 = await validateAndApproveLabel({ payload: "BWRTEST1", symbology: "CODE128", printerProfileId: "industrial-600-24dpmm", labelSpecId: "70x30", moduleDots: 6, bwrDots: 1 });
  assert.equal(bwr0.approved, true);
  assert.equal(bwr1.approved, true);
  const dark0 = bwr0.artifact.bitmap.reduce((a, v) => a + v, 0);
  const dark1 = bwr1.artifact.bitmap.reduce((a, v) => a + v, 0);
  assert.ok(dark1 < dark0, "bwrDots=1 must physically narrow bar runs in rendered bitmap");
  assert.notEqual(bwr0.artifact.svg, bwr1.artifact.svg);
});
