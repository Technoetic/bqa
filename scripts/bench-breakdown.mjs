#!/usr/bin/env node
/**
 * Offline breakdown-threshold floor check (v0.3.0).
 * Uses representative points per axis (not the full grid) so CI stays fast.
 * Synthetic data only; no device, network or MES connection.
 */
import * as B from "../lib/core/index.mjs";

const check = process.argv.includes("--check");
const payload = "BQA-DM-036";
const framesPerPoint = 3;
const seed = 42;

const valueOverrides = {
  modulePx: [3, 2, 1.5, 1],
  rotationDeg: [0, 15, 30, 45],
  defocusSigma: [0, 1, 2],
  noiseSigma: [0, 16, 32, 48],
  contrast: [1, 0.5, 0.25, 0.1],
  dotGain: [0, 15, 30, -30, -55],
  damageRatio: [0, 0.01, 0.03, 0.07],
  jpegQuality: [100, 70, 40, 20],
  planeTiltDeg: [0, 20, 40],
  cylinderArcDeg: [0, 30, 60, 90],
  waveModules: [0, 0.5, 1, 2],
  crumpleModules: [0, 0.1, 0.3, 0.5],
  inverted: [0, 1],
};

await B.prepareOfflineReader();
const approved = await B.validateAndApproveLabel({
  payload, symbology: "DATAMATRIX", labelSpecId: "70x50",
  printerProfileId: "toshiba-bfv4-ts-300", moduleDots: 3, renderSvg: false,
});
if (!approved.approved) {
  console.error("Fixture approval failed:", approved.reasonCodes.join(","));
  process.exit(2);
}
const report = await B.runBreakdownSuite(approved.artifact, {
  framesPerPoint, seed, valueOverrides, budgetMs: 1000,
});

// Each predicate states the minimum degradation distance the built-in reader
// must still read at >= targetReadRate. Smaller-is-worse axes use <=.
const floors = {
  modulePx: { direction: "max", limit: 1.5, label: "<= 1.5 px/module" },
  rotationDeg: { direction: "min", limit: 30, label: ">= 30 deg" },
  defocusSigma: { direction: "min", limit: 1, label: ">= 1 px" },
  noiseSigma: { direction: "min", limit: 32, label: ">= 32 gray-levels" },
  contrast: { direction: "max", limit: 0.25, label: "<= 0.25 factor" },
  dotGain: { direction: "max", limit: -30, label: "<= -30% shrink" },
  damageRatio: { direction: "min", limit: 0.03, label: ">= 3% damage" },
  jpegQuality: { direction: "max", limit: 40, label: "<= 40 quality" },
  planeTiltDeg: { direction: "min", limit: 20, label: ">= 20 deg" },
  cylinderArcDeg: { direction: "min", limit: 60, label: ">= 60 deg arc" },
  waveModules: { direction: "min", limit: 0.5, label: ">= 0.5 modules" },
  crumpleModules: { direction: "min", limit: 0.3, label: ">= 0.3 modules" },
  inverted: { direction: "min", limit: 1, label: "inverted frame" },
};

const failures = [];
if (report.misreads !== 0) failures.push(`misreads=${report.misreads} (must be 0)`);
const thresholds = {};
for (const [name, floor] of Object.entries(floors)) {
  const axis = report.axes[name];
  const value = axis?.breakdown?.value;
  thresholds[name] = value ?? null;
  if (value == null) {
    failures.push(`${name}: no breakdown value (nominal below target)`);
    continue;
  }
  const ok = floor.direction === "min" ? value >= floor.limit : value <= floor.limit;
  if (!ok) failures.push(`${name}: breakdown ${value} does not meet ${floor.label}`);
}

const out = {
  engine: B.BQA_ENGINE_VERSION,
  fixture: "representative",
  framesPerPoint,
  seed,
  totalFrames: report.totalFrames,
  misreads: report.misreads,
  thresholds,
  pass: failures.length === 0,
  ...(failures.length ? { failures } : {}),
};
console.log(JSON.stringify(out, null, 2));
if (report.misreads > 0) process.exitCode = 2;
if (check && failures.length > 0) {
  console.error("BREAKDOWN FLOOR CHECK FAILED:");
  for (const f of failures) console.error("  -", f);
  process.exitCode = 2;
}
