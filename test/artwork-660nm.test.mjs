import test from "node:test";
import assert from "node:assert/strict";
import {
  validateAndApproveLabel,
  analyzeArtwork,
  sampleAtPhases,
  validateIsoVerifierRecord,
  toGray255,
} from "../lib/core/index.mjs";

function rgbaImage(width, height, inkAt, paperRgb, inkRgb) {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = (y * width + x) * 4;
      const rgb = inkAt(x, y) ? inkRgb : paperRgb;
      rgba[p] = rgb[0]; rgba[p + 1] = rgb[1]; rgba[p + 2] = rgb[2]; rgba[p + 3] = 255;
    }
  }
  return rgba;
}

test("analyzeArtwork measures geometry and forces predicted:true / isCertification:false", async () => {
  const res = await validateAndApproveLabel({ payload: "MES20261221", moduleDots: 3, renderSvg: false });
  assert.equal(res.approved, true);
  const a = res.artifact;
  const out = analyzeArtwork({
    pixels: toGray255(a.bitmap), width: a.widthDots, height: a.heightDots,
    dotsPerMm: 8, symbology: "CODE128",
  });
  assert.equal(out.predicted, true);
  assert.equal(out.isCertification, false);
  assert.equal(out.model, "srgb-r-channel-approx-660nm");
  assert.equal(out.contrast.passesMinContrast, true);
  assert.equal(out.contrast.symbolContrast, 1);
  assert.equal(out.geometry.modulePx, 3);
  assert.equal(out.geometry.xSizeMm, 0.375);
  assert.equal(out.geometry.quietZone.leftModules, 10);
  assert.equal(out.geometry.quietZone.rightModules, 10);
  assert.ok(out.geometry.barHeightMm >= 12.7);
  assert.equal(out.grade.standard, "ISO/IEC 15416:2025");
  assert.equal(out.grade.predicted, true);
  assert.equal(out.grade.isCertification, false);
  assert.equal(out.grade.letterGrade, "A");
  assert.deepEqual(out.findings, []);
  assert.match(out.notice, /not an ISO/i);
});

test("660nm approximation flags red/yellow ink and accepts cyan/black contrast", () => {
  const w = 90, h = 42;
  const bars = (x, y) => y >= 6 && y < 36 && x >= 24 && x < 66 && Math.floor((x - 24) / 3) % 2 === 0;
  const white = [255, 255, 255];

  const red = analyzeArtwork({
    pixels: rgbaImage(w, h, bars, white, [255, 0, 0]), width: w, height: h,
    dotsPerMm: 8, symbology: "CODE128", moduleDots: 3,
  });
  assert.ok(red.contrast.symbolContrast < 0.05);
  assert.ok(red.findings.some((f) => f.code === "LOW_660NM_CONTRAST"));
  assert.equal(red.grade.overallGrade, 0);
  assert.equal(red.grade.letterGrade, "F");

  const yellow = analyzeArtwork({
    pixels: rgbaImage(w, h, bars, white, [255, 255, 0]), width: w, height: h,
    dotsPerMm: 8, symbology: "CODE128", moduleDots: 3,
  });
  assert.ok(yellow.findings.some((f) => f.code === "LOW_660NM_CONTRAST"));

  const cyan = analyzeArtwork({
    pixels: rgbaImage(w, h, bars, white, [0, 255, 255]), width: w, height: h,
    dotsPerMm: 8, symbology: "CODE128", moduleDots: 3,
  });
  assert.ok(cyan.contrast.symbolContrast > 0.95);
  assert.ok(!cyan.findings.some((f) => f.code === "LOW_660NM_CONTRAST"));

  // Black ink on yellow paper: yellow paper reflects red light strongly; contrast passes.
  const blackOnYellow = analyzeArtwork({
    pixels: rgbaImage(w, h, bars, [255, 255, 0], [0, 0, 0]), width: w, height: h,
    dotsPerMm: 8, symbology: "CODE128", moduleDots: 3,
  });
  assert.ok(blackOnYellow.contrast.symbolContrast > 0.95);
  assert.ok(!blackOnYellow.findings.some((f) => f.code === "LOW_660NM_CONTRAST"));
});

test("artwork geometry detects truncated bar height and quiet-zone intrusion", async () => {
  const res = await validateAndApproveLabel({ payload: "GEOMETRY01", moduleDots: 3, renderSvg: false });
  const a = res.artifact;
  const w = a.widthDots, h = a.heightDots;
  const base = toGray255(a.bitmap);

  // Truncate the lower half of every bar -> measured bar height drops below 12.7 mm.
  const cut = base.slice();
  for (let y = Math.floor(h * 0.55); y < h; y++) cut.fill(0, y * w, (y + 1) * w);
  const cutOut = analyzeArtwork({ pixels: cut, width: w, height: h, dotsPerMm: 8, symbology: "CODE128", moduleDots: 3 });
  assert.ok(cutOut.geometry.barHeightMm < 12.7);
  assert.ok(cutOut.findings.some((f) => f.code === "BAR_HEIGHT_BELOW_MIN"));

  // Intrude ink into the left quiet zone.
  const intruded = base.slice();
  const qL = a.quietLeftDots;
  for (let y = 0; y < h; y++) for (let x = 0; x < qL; x++) intruded[y * w + x] = 255;
  const qzOut = analyzeArtwork({ pixels: intruded, width: w, height: h, dotsPerMm: 8, symbology: "CODE128", moduleDots: 3 });
  assert.equal(qzOut.geometry.quietZone.leftModules, 0);
  assert.ok(qzOut.findings.some((f) => f.code === "QUIET_ZONE_TOO_SMALL:LEFT"));
});

test("2D artwork predicts ISO/IEC 15415 and never enters validateIsoVerifierRecord", async () => {
  const qr = await validateAndApproveLabel({ payload: "ARTWORK-QR-2D", symbology: "QR", moduleDots: 3, renderSvg: false });
  assert.equal(qr.approved, true);
  const out = analyzeArtwork({
    pixels: toGray255(qr.artifact.bitmap), width: qr.artifact.widthDots, height: qr.artifact.heightDots,
    dotsPerMm: 8, symbology: "QR", moduleDots: 3,
  });
  assert.equal(out.grade.standard, "ISO/IEC 15415:2024");
  assert.equal(out.grade.predicted, true);
  assert.equal(out.grade.isCertification, false);
  assert.ok(out.geometry.quietZone.leftModules >= 4);

  assert.throws(
    () => validateIsoVerifierRecord({ ...out.grade, labelId: "L1", verifierModel: "CALIBRATED-15426" }),
    /PREDICTED_GRADE_CANNOT_BE_VERIFIER_RECORD/,
  );
  assert.throws(
    () => validateIsoVerifierRecord({ standard: "ISO/IEC 15416:2025", overallGrade: 4.0, verifierModel: "X", predicted: true }),
    /PREDICTED_GRADE_CANNOT_BE_VERIFIER_RECORD/,
  );
  assert.throws(
    () => validateIsoVerifierRecord({ standard: "ISO/IEC 15416:2025", overallGrade: 4.0, isSyntheticDecode: true }),
    /SYNTHETIC_DECODE_CANNOT_CLAIM_ISO_GRADE/,
  );
});

test("sampleAtPhases returns 0/0.25/0.5/0.75 sub-pixel samples and rejects bad input", async () => {
  const res = await validateAndApproveLabel({ payload: "PHASE01", moduleDots: 3, renderSvg: false });
  const gray = toGray255(res.artifact.bitmap);
  const w = res.artifact.widthDots, h = res.artifact.heightDots;
  const samples = sampleAtPhases(gray, w, h);
  assert.deepEqual(samples.map((s) => s.phase), [0, 0.25, 0.5, 0.75]);
  assert.deepEqual(samples[0].gray, gray);
  assert.deepEqual(samples[0].gray, Uint8Array.from(gray));
  assert.notDeepEqual(samples[1].gray, gray);
  assert.notDeepEqual(samples[2].gray, gray);
  assert.notDeepEqual(samples[3].gray, gray);
  for (const s of samples) {
    assert.equal(s.width, w);
    assert.equal(s.height, h);
    assert.equal(s.gray.length, gray.length);
  }
  const onlyX = sampleAtPhases(gray, w, h, { phases: [0.5], axis: "x" });
  assert.equal(onlyX.length, 1);
  assert.equal(onlyX[0].phase, 0.5);
  assert.throws(() => sampleAtPhases(gray, w, h, { phases: [1.5] }), /INVALID_PHASE_VALUES/);
  assert.throws(() => sampleAtPhases(gray, w, h, { axis: "z" }), /INVALID_PHASE_AXIS/);
  assert.throws(() => analyzeArtwork({ pixels: new Uint8Array(10), width: 5, height: 5 }), /INVALID_ARTWORK_INPUT/);
});
