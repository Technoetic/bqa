import test from "node:test";
import assert from "node:assert/strict";
import {
  buildTpclLabel,
  buildTpclGraphicDotmap,
  buildZplCode128Label,
  validateAndApproveLabel,
  runDegradationStressSuite,
  runVisionCascade,
} from "../lib/core/index.mjs";

test("TOSHIBA B-FV4 TPCL and ZPL II builders emit valid sequences and block command injection", async () => {
  const tpcl = buildTpclLabel({
    pitchMm: 33, printWidthMm: 70, printHeightMm: 30,
    xTenthMm: 40, yTenthMm: 30, narrowDots: 3, heightTenthMm: 130,
    data: "LOT20261221", copies: 1, includeHeadCheck: true,
  });
  assert.ok(tpcl.includes("\x1bHD\n\0"));
  assert.ok(tpcl.includes("\x1bXB00;0040,0030,9,1,03,0,0130"));
  assert.ok(tpcl.includes("\x1bRB00;LOT20261221\n\0"));
  assert.ok(tpcl.includes("\x1bXS;I,0001,"));
  assert.ok(tpcl.includes("\x1bWS\n\0"));

  // Raw ESC injection, '>' in TPCL text mode, NaN/non-finite parameters, and fractional dots must be blocked
  assert.throws(() => buildTpclLabel({ pitchMm: 33, printWidthMm: 70, printHeightMm: 30, data: "BAD\x1bXS" }), /PRINTER_UNSAFE_CONTROL_CHAR/);
  assert.throws(() => buildTpclLabel({ pitchMm: 33, printWidthMm: 70, printHeightMm: 30, data: "A>B" }), /PRINTER_UNSAFE_ESCAPE_CHAR_GT/);
  assert.throws(() => buildTpclLabel({ pitchMm: 33, printWidthMm: 70, printHeightMm: 30, narrowDots: 1.5, data: "OK" }), /PRINTER_INVALID_NARROWDOTS/);
  assert.throws(() => buildTpclLabel({ pitchMm: Number.NaN, printWidthMm: 70, printHeightMm: 30, data: "OK" }), /PRINTER_INVALID_PITCHMM/);
  assert.throws(() => buildTpclLabel({ pitchMm: 33, printWidthMm: 70, printHeightMm: 30, copies: Number.POSITIVE_INFINITY, data: "OK" }), /PRINTER_INVALID_COPIES/);

  // ZPL uses Automatic mode (A), ^FH\ hex escape for ^/~/\, and >0 for literal '>'
  const zpl = buildZplCode128Label({ moduleDots: 3, barHeightDots: 104, data: "A^B~C\\D>E", copies: 2 });
  assert.ok(zpl.includes("^BCN,104,Y,N,N,A"));
  assert.ok(zpl.includes("^FH\\"));
  assert.ok(zpl.includes("^FDA\\5EB\\7EC\\5CD>0E^FS"));
  assert.ok(zpl.includes("^PQ2,0,1,Y"));

  // GS1-128 in ZPL starts with >8 (FNC1) and maps 0x1D to >8
  const zplGs1 = buildZplCode128Label({ moduleDots: 3, barHeightDots: 104, data: "010950600013435210LOT\x1d17271231", gs1: true });
  assert.ok(zplGs1.includes("^FD>8010950600013435210LOT>817271231^FS"));

  // TPCL [ESC] SG 1-bit graphic dotmap packs MSB-first cleanly
  const approved = await validateAndApproveLabel({ payload: "DOTMAP01", moduleDots: 3, renderSvg: false });
  const gfx = buildTpclGraphicDotmap({
    bitmap: approved.artifact.bitmap,
    widthDots: approved.artifact.widthDots,
    heightDots: approved.artifact.heightDots,
    pitchMm: 33,
    printWidthMm: 70,
    printHeightMm: 30,
  });
  assert.ok(gfx.packet.includes("\x1bSG;"));
  assert.equal(gfx.totalGraphicBytes, Math.ceil(approved.artifact.widthDots / 8) * approved.artifact.heightDots);
});

test("All 13 deterministic degradation stress scenarios complete with 0 misreads and T-distance beats naive", async () => {
  const payload = "MES20261221";
  const approved = await validateAndApproveLabel({ payload, moduleDots: 3, renderSvg: false });
  assert.equal(approved.approved, true);
  const { bitmap, widthDots: w, heightDots: h } = approved.artifact;

  const summary = runDegradationStressSuite(bitmap, w, h, payload);
  assert.equal(summary.totalCases, 13);
  assert.equal(summary.misreads, 0);
  assert.ok(summary.tDistancePassed > summary.naivePassed, "T-distance must outperform naive decoder across degradations");

  const byId = Object.fromEntries(summary.results.map((r) => [r.id, r]));
  assert.equal(byId["1.ink_spread_1px"].naive, "NO_READ");
  assert.equal(byId["1.ink_spread_1px"].tDistance, "OK");
  assert.equal(byId["5.motion_blur_3px"].tDistance, "OK");
  assert.equal(byId["8.partial_occlusion_top"].tDistance, "OK");
  assert.equal(byId["12a.glare_top"].tDistance, "OK");

  // Also confirm 3-tier vision cascade decodes clean bitmap at Tier 1
  const cRes = await runVisionCascade({ gray: bitmap, width: w, height: h, invertLuminance: false, minAgreement: 1 });
  assert.equal(cRes.ok, true);
  assert.equal(cRes.text, payload);
});
