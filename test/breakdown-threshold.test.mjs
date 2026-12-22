import test from "node:test";
import assert from "node:assert/strict";
import {
  validateAndApproveLabel,
  buildDegradationSuite,
  buildBreakdownAxes,
  runBreakdownSuite,
} from "../lib/core/index.mjs";

test("frozen 13-case degradation suite is unchanged and breakdown exposes 14 opt-in axes", async () => {
  const res = await validateAndApproveLabel({ payload: "FROZEN13", moduleDots: 3, renderSvg: false });
  const ids = buildDegradationSuite(res.artifact.bitmap, res.artifact.widthDots, res.artifact.heightDots).map((i) => i.id);
  assert.deepEqual(ids, [
    "1.ink_spread_1px", "2.bar_shrink_1px", "3.low_density_0.6", "4.over_density_40",
    "5.motion_blur_3px", "6.noise_amp20", "7.missing_head_dot", "8.partial_occlusion_top",
    "9.rotate_4deg", "10.perspective_0.06", "11.fractional_scale_0.45", "12a.glare_top",
    "12b.quiet_zone_intrusion",
  ]);
  const axes = buildBreakdownAxes(res.artifact, res.artifact.widthDots, res.artifact.heightDots);
  assert.deepEqual(axes.map((a) => a.name), [
    "modulePx", "rotationDeg", "defocusSigma", "motionBlurPx", "noiseSigma", "contrast",
    "dotGain", "damageRatio", "jpegQuality", "planeTiltDeg", "cylinderArcDeg",
    "waveModules", "crumpleModules", "inverted",
  ]);
  for (const axis of axes) {
    assert.equal(axis.values[0], axis.nominal, `${axis.name} starts at nominal`);
    assert.equal(typeof axis.apply, "function");
  }
});

test("breakdown suite is seed-reproducible, reports 90% threshold and 0 misreads", async () => {
  const res = await validateAndApproveLabel({ payload: "DM01", symbology: "DATAMATRIX", moduleDots: 3, renderSvg: false });
  assert.equal(res.approved, true);
  const options = {
    axes: ["rotationDeg", "noiseSigma"],
    valueOverrides: { rotationDeg: [0, 15], noiseSigma: [0, 16] },
    framesPerPoint: 2,
    seed: 42,
    budgetMs: 600,
  };
  const a = await runBreakdownSuite(res.artifact, options);
  const b = await runBreakdownSuite(res.artifact, options);
  assert.deepEqual(a.axes, b.axes);
  assert.equal(a.misreads, 0);
  assert.equal(b.misreads, 0);
  assert.equal(a.totalFrames, 8);
  assert.ok(a.axes.rotationDeg.breakdown.value >= 15);
  assert.ok(a.axes.noiseSigma.breakdown.value >= 16);
  assert.equal(a.axes.rotationDeg.breakdown.exhaustedTestedRange, true);
  assert.equal(a.axes.rotationDeg.breakdown.frames, 2);
  assert.equal(a.axes.rotationDeg.unit, "deg");
});

test("breakdown stops at the first failing point and reports exhaustedTestedRange=false", async () => {
  const res = await validateAndApproveLabel({ payload: "DM02", symbology: "DATAMATRIX", moduleDots: 3, renderSvg: false });
  const report = await runBreakdownSuite(res.artifact, {
    axes: ["defocusSigma"],
    valueOverrides: { defocusSigma: [0, 6] },
    framesPerPoint: 1,
    budgetMs: 600,
  });
  const axis = report.axes.defocusSigma;
  assert.equal(axis.tested.length, 2);
  assert.equal(axis.tested[1].readRate, 0);
  assert.equal(axis.breakdown.value, 0);
  assert.equal(axis.breakdown.exhaustedTestedRange, false);
  assert.equal(report.misreads, 0);
});

test("breakdown suite rejects malformed input and empty axis selection", async () => {
  const res = await validateAndApproveLabel({ payload: "DM03", symbology: "DATAMATRIX", moduleDots: 3, renderSvg: false });
  await assert.rejects(() => runBreakdownSuite({ bitmap: new Uint8Array(4), widthDots: 2, heightDots: 2 }), /INVALID_BREAKDOWN_INPUT/);
  await assert.rejects(() => runBreakdownSuite(res.artifact, { axes: ["noSuchAxis"] }), /INVALID_BREAKDOWN_AXES/);
  await assert.rejects(() => runBreakdownSuite(res.artifact, { framesPerPoint: 0 }), /INVALID_BREAKDOWN_INPUT/);
});
