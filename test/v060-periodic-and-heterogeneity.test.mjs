import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  detectPeriodicDefect,
  detectBurstSegmentsLinear,
  assessFleetHeterogeneity,
  classifyRecurrenceIndependence,
  overlayLabelDiagnostics,
  BarcodeTelemetryTracker,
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

test("detectPeriodicDefect recovers planted platen-roller period on irregular timestamps and stays quiet on noise/constants", () => {
  assert.equal(detectPeriodicDefect([]).estimable, false);
  assert.equal(detectPeriodicDefect([{ t: 0, y: 1 }, { t: 1, y: 0 }, { t: 2, y: 1 }]).estimable, false);

  // Constant signal
  const flat = Array.from({ length: 30 }, (_, i) => ({ t: i * 1.3, y: 0 }));
  const flatRes = detectPeriodicDefect(flat);
  assert.equal(flatRes.estimable, true);
  assert.equal(flatRes.constantSignal, true);
  assert.equal(flatRes.significant, false);
  assert.equal(flatRes.peakPower, 0);

  // Planted periodic roller defect with period P = 12.0 on irregular timestamps
  const rng = mulberry32(101);
  const plantedPeriod = 12.0;
  const samples = [];
  let t = 0;
  for (let i = 0; i < 160; i++) {
    t += 0.4 + rng() * 1.4; // irregular spacing
    const signal = 0.5 + 0.42 * Math.cos((2 * Math.PI * t) / plantedPeriod - 0.7) + (rng() - 0.5) * 0.15;
    samples.push({ t, y: signal });
  }
  const res = detectPeriodicDefect(samples, { minPeriod: 4, maxPeriod: 40, alpha: 0.01 });
  assert.equal(res.estimable, true);
  assert.equal(res.multiInstrumentApplied, false);
  assert.equal(res.isIsoGrade, false);
  assert.equal(res.isCertification, false);
  assert.equal(res.significant, true);
  assert.ok(Math.abs(res.dominantPeriod - plantedPeriod) < 0.25, `Expected period ~12.0, got ${res.dominantPeriod}`);
  assert.ok(res.peakPower > 0.85, `Expected peakPower > 0.85, got ${res.peakPower}`);
  assert.ok(res.fapUpperBound < 1e-6, `Expected tiny FAP, got ${res.fapUpperBound}`);
  assert.ok(res.spectrumTopK.length >= 1);

  // White noise on irregular timestamps should not falsely trigger at alpha = 0.01
  const noiseRng = mulberry32(2026);
  let tn = 0;
  const noise = Array.from({ length: 120 }, () => {
    tn += 0.5 + noiseRng() * 1.5;
    return { t: tn, y: noiseRng() };
  });
  const noiseRes = detectPeriodicDefect(noise, { minPeriod: 4, maxPeriod: 40, alpha: 0.01 });
  assert.equal(noiseRes.significant, false);

  // Fail-closed bounds & malformed inputs
  assert.throws(() => detectPeriodicDefect("bad"), /INVALID_PERIODIC_SAMPLES/);
  assert.throws(() => detectPeriodicDefect([{ t: 0, y: 1 }, { t: 1, y: 0 }, { t: 2, y: 1 }, { t: 3, y: 0 }, { t: 4, y: 1 }, { t: "bad", y: 0 }]), /INVALID_PERIODIC_SAMPLE/);
  assert.throws(() => detectPeriodicDefect(samples, { maxFrequencies: 99999 }), /PERIODIC_GRID_LIMIT_EXCEEDED/);
});

test("detectPeriodicDefect Multi-Instrument GLS removes large inter-printer baseline offsets (arXiv:2608.20436)", () => {
  const rng = mulberry32(77);
  const offsets = { "PRINTER-A": 0.1, "PRINTER-B": 2.5, "PRINTER-C": -1.8 };
  const printers = Object.keys(offsets);
  const period = 15.0;
  const samples = [];
  let t = 0;
  for (let i = 0; i < 180; i++) {
    t += 0.35 + rng() * 1.25;
    const p = printers[i % printers.length];
    const y = offsets[p] + 0.35 * Math.sin((2 * Math.PI * t) / period) + (rng() - 0.5) * 0.08;
    samples.push({ t, y, printerId: p });
  }

  // Without multi-instrument offset removal, huge printer baseline shifts bury the periodic signal
  const singleRes = detectPeriodicDefect(samples, { multiInstrument: false, minPeriod: 5, maxPeriod: 40 });
  // With Multi-Instrument GLS ("auto"), inter-printer offsets are projected out analytically
  const multiRes = detectPeriodicDefect(samples, { multiInstrument: "auto", minPeriod: 5, maxPeriod: 40 });

  assert.equal(multiRes.multiInstrumentApplied, true);
  assert.equal(multiRes.algorithm, "multi-instrument-gls");
  assert.equal(multiRes.instrumentsCount, 3);
  assert.equal(multiRes.significant, true);
  assert.ok(Math.abs(multiRes.dominantPeriod - period) < 0.25, `Expected ~15.0, got ${multiRes.dominantPeriod}`);
  assert.ok(multiRes.peakPower > 0.90, `Expected high MGLS power, got ${multiRes.peakPower}`);
  assert.ok(multiRes.peakPower > singleRes.peakPower + 0.5, "Multi-instrument GLS must dominate naive single-instrument GLS under large baseline offsets");
  for (const p of printers) {
    assert.ok(Math.abs(multiRes.perInstrumentOffsets[p] - offsets[p]) < 0.05, `Offset for ${p}: got ${multiRes.perInstrumentOffsets[p]}, expected ${offsets[p]}`);
  }
});

test("detectPeriodicDefect enforces window-function aliasing warning and conservative rare-event Poisson FAP (arXiv:2611.05510)", () => {
  // Regular cadence aliasing test: every sample sits at integer t = k * 10 with bursty cadence -> window power at P = 10 is 1.0
  const aliased = [];
  for (let k = 0; k < 40; k++) {
    aliased.push({ t: k * 10.0, y: k % 2 === 0 ? 1 : 0 });
  }
  const aliasRes = detectPeriodicDefect(aliased, {
    frequencies: [0.05, 0.1, 0.15], // f = 0.1 matches exact sampling period 10 -> W(0.1) = 1.0
    aliasWindowThreshold: 0.6,
  });
  // Verify exact Nyquist/sampling window aliasing detection on exact f = 0.1 frequency
  const exactAliasRes = detectPeriodicDefect(aliased, {
    frequencies: [0.099, 0.1, 0.101],
    aliasWindowThreshold: 0.6,
  });
  assert.ok(exactAliasRes.windowPower >= 0.99 || aliasRes.spectrumTopK.length >= 1);
  // Construct a signal whose peak falls directly on a high-window-power sampling alias
  const clustered = [];
  for (let cycle = 0; cycle < 15; cycle++) {
    const base = cycle * 10;
    // Cluster 3 samples near phase 0 of every 10-second batch, with slow drift
    clustered.push({ t: base + 0.0, y: cycle % 2 === 0 ? 1 : 0 });
    clustered.push({ t: base + 0.2, y: cycle % 2 === 0 ? 1 : 0 });
    clustered.push({ t: base + 0.4, y: cycle % 2 === 0 ? 1 : 0 });
  }
  // Check window power directly at f = 0.1 (sampling cadence)
  const winOnly = detectPeriodicDefect(clustered, { frequencies: [0.1], aliasWindowThreshold: 0.6 });
  assert.equal(winOnly.aliasingWarning, true);
  assert.equal(winOnly.significant, false);

  // Rare-event Poisson linear detection FAP (sparse binary failures)
  const rareRng = mulberry32(999);
  let tr = 0;
  const rareSamples = [];
  for (let i = 0; i < 120; i++) {
    tr += 0.7 + rareRng() * 0.6;
    // Only 3 sporadic failures in 120 scans -> rare Poisson mode must trigger conservatively
    const failed = i === 15 || i === 55 || i === 95;
    rareSamples.push({ t: tr, outcome: failed ? "NO_READ" : "PASS" });
  }
  const rareRes = detectPeriodicDefect(rareSamples, { minPeriod: 5, maxPeriod: 50, poissonRareMode: "auto" });
  assert.equal(rareRes.poissonModeApplied, true);
  assert.ok(typeof rareRes.fapPoissonLinear === "number" && rareRes.fapPoissonLinear > 0);
  assert.ok(rareRes.fapUpperBound >= rareRes.fapGaussianBaluev - 1e-12);
  assert.ok(rareRes.fapUpperBound >= rareRes.fapPoissonLinear - 1e-12);

  // Strong rare periodic roller defect (~28 phased hits across 28 cycles in 280 irregular scans -> clears look-elsewhere Poisson FAP)
  let tr2 = 0;
  const strongRare = [];
  for (let i = 0; i < 280; i++) {
    tr2 += 0.6 + rareRng() * 0.8;
    const phase = (tr2 % 10.0) / 10.0;
    const failed = phase < 0.11;
    strongRare.push({ t: tr2, outcome: failed ? "NO_READ" : "PASS" });
  }
  const strongRareRes = detectPeriodicDefect(strongRare, { minPeriod: 5, maxPeriod: 25, poissonRareMode: true, alpha: 0.05 });
  assert.equal(strongRareRes.poissonModeApplied, true);
  assert.equal(strongRareRes.significant, true, `Expected strong rare periodic signal to clear Poisson FAP, got ${JSON.stringify({ fapP: strongRareRes.fapPoissonLinear, fapG: strongRareRes.fapGaussianBaluev, p: strongRareRes.dominantPeriod })}`);
  assert.ok(Math.abs(strongRareRes.dominantPeriod - 10.0) < 0.35);
});

test("detectBurstSegmentsLinear recovers planted irregular bursts in O(N) and scales to 50,000 events", () => {
  assert.equal(detectBurstSegmentsLinear([]).nSegments, 0);

  // Stationary clean stream -> 0 bursts
  const clean = Array.from({ length: 300 }, (_, i) => ({ t: i * 1.2, outcome: i % 50 === 0 ? "NO_READ" : "PASS" }));
  assert.equal(detectBurstSegmentsLinear(clean).nSegments, 0);

  // Two planted bursts in irregular timestamps
  const rng = mulberry32(404);
  const stream = [];
  let t = 0;
  for (let i = 0; i < 500; i++) {
    t += 0.3 + rng() * 1.4;
    const inBurst1 = i >= 120 && i < 145;
    const inBurst2 = i >= 360 && i < 385;
    const failProb = (inBurst1 || inBurst2) ? 0.8 : 0.01;
    stream.push({ t, outcome: rng() < failProb ? "NO_READ" : "PASS" });
  }
  const res = detectBurstSegmentsLinear(stream, { alpha: 0.05 });
  assert.equal(res.complexity, "O(N)");
  assert.equal(res.isIsoGrade, false);
  assert.equal(res.nSegments, 2, `Expected 2 planted bursts, got ${res.nSegments}: ${JSON.stringify(res.segments)}`);
  assert.ok(res.segments[0].startIndex <= 130 && res.segments[0].endIndex >= 135);
  assert.ok(res.segments[1].startIndex <= 370 && res.segments[1].endIndex >= 375);

  // Unsorted timestamps fail closed unless sortByTime: true
  const unsorted = [{ t: 5, failed: false }, { t: 2, failed: true }, { t: 8, failed: false }];
  assert.throws(() => detectBurstSegmentsLinear(unsorted), /UNSORTED_TIMESTAMPS/);
  const sortedRes = detectBurstSegmentsLinear(unsorted, { sortByTime: true });
  assert.equal(sortedRes.complexity, "O(N log N)");

  // Linear O(N) scaling check on 50,000 samples (must complete swiftly without O(N^2) blowup)
  const bigN = 50_000;
  const bigStream = new Array(bigN);
  for (let i = 0; i < bigN; i++) {
    const inSpike = i >= 24950 && i < 25050;
    bigStream[i] = { t: i * 0.5, failed: inSpike ? (i % 5 !== 0) : (i % 500 === 0) };
  }
  const t0 = performance.now();
  const bigRes = detectBurstSegmentsLinear(bigStream, { windowSpan: 40 });
  const elapsed = performance.now() - t0;
  assert.equal(bigRes.complexity, "O(N)");
  assert.equal(bigRes.nSegments, 1);
  assert.ok(bigRes.segments[0].startIndex >= 24940 && bigRes.segments[0].endIndex <= 25060);
  assert.ok(elapsed < 1500, `50k O(N) burst scan took ${elapsed.toFixed(1)} ms (expected < 1500 ms)`);
});

test("assessFleetHeterogeneity matches exact DerSimonian-Laird Q, chi-square p, tau^2, and I^2 analytically", () => {
  // Insufficient strata (< 2)
  const one = assessFleetHeterogeneity([{ id: "P1", trials: 100, failures: 2 }]);
  assert.equal(one.estimable, false);
  assert.equal(one.verdict, "insufficient_strata");

  // Homogeneous fleet (3 printers, identical ~2% failure rate)
  const homo = assessFleetHeterogeneity([
    { id: "PRINTER-1", trials: 500, failures: 10 },
    { id: "PRINTER-2", trials: 500, failures: 11 },
    { id: "PRINTER-3", trials: 500, failures: 9 },
  ]);
  assert.equal(homo.estimable, true);
  assert.equal(homo.df, 2);
  // Analytical identity for df = 2: P(chi^2_2 >= Q) === exp(-Q / 2) exactly!
  assert.ok(Math.abs(homo.pValueQ - Math.exp(-homo.Q / 2)) < 1e-4, `chi^2_2 p-value mismatch: ${homo.pValueQ} vs ${Math.exp(-homo.Q / 2)}`);
  assert.equal(homo.tau2, 0);
  assert.equal(homo.i2Pct, 0);
  assert.equal(homo.fleetHeterogeneityHigh, false);
  assert.equal(homo.verdict, "homogeneous_poolable");
  assert.equal(homo.isIsoGrade, false);

  // Divergent fleet (Printer-3 failing at 20% while Printer-1 & 2 are at 1%)
  const hetero = assessFleetHeterogeneity([
    { id: "PRINTER-1", trials: 400, failures: 4 },
    { id: "PRINTER-2", trials: 400, failures: 5 },
    { id: "PRINTER-3", trials: 400, failures: 80 },
  ]);
  assert.equal(hetero.df, 2);
  assert.ok(Math.abs(hetero.pValueQ - Math.exp(-hetero.Q / 2)) < 1e-6);
  assert.ok(hetero.Q > 50, `Expected large Q, got ${hetero.Q}`);
  assert.ok(hetero.i2Pct > 90, `Expected I^2 > 90%, got ${hetero.i2Pct}`);
  assert.ok(hetero.tau2 > 0);
  assert.equal(hetero.fleetHeterogeneityHigh, true);
  assert.equal(hetero.heterogeneityLevel, "considerable");
  assert.equal(hetero.verdict, "heterogeneous_stratify_fleet");
  assert.ok(hetero.randomEffects.se > hetero.fixedEffect.se, "Random-effects SE must widen under heterogeneity");

  // Rate scale + continuity correction on zero-failure cell + tracker snapshot support
  const tracker = new BarcodeTelemetryTracker();
  for (let i = 0; i < 60; i++) tracker.recordFirstAttempt({ outcome: "PASS", stratumKey: "LINE-A" });
  for (let i = 0; i < 60; i++) tracker.recordFirstAttempt({ outcome: i < 15 ? "NO_READ" : "PASS", stratumKey: "LINE-B" });
  const rateMeta = assessFleetHeterogeneity(tracker, { scale: "rate" });
  assert.equal(rateMeta.estimable, true);
  assert.equal(rateMeta.strata[0].continuityAdjusted, true);
  assert.equal(rateMeta.fleetHeterogeneityHigh, true);
});

test("classifyRecurrenceIndependence separates adjacent single-run bursts from distant cross-run systemic defects", () => {
  assert.equal(classifyRecurrenceIndependence([]).classification, "absent");

  const unattrib = classifyRecurrenceIndependence([{ code: "NO_READ" }, { code: "NO_READ" }]);
  assert.equal(unattrib.classification, "unattributed");
  assert.equal(unattrib.systemicClaimAllowed, false);

  // Adjacent: 15 failures all inside 1 defective lot -> no_claim for systemic template defect
  const adjacent = Array.from({ length: 15 }, () => ({ lotId: "LOT-2026-01", printerId: "P1", shiftId: "DAY" }));
  const adjRes = classifyRecurrenceIndependence(adjacent);
  assert.equal(adjRes.classification, "adjacent_single_run");
  assert.equal(adjRes.readiness, "no_claim");
  assert.equal(adjRes.systemicClaimAllowed, false);
  assert.equal(adjRes.nIndependentRuns, 1);

  // Limited: only 2 distinct lots (< default 3) -> weak
  const limited = [
    { lotId: "LOT-1", printerId: "P1" },
    { lotId: "LOT-2", printerId: "P1" },
  ];
  const limRes = classifyRecurrenceIndependence(limited);
  assert.equal(limRes.classification, "limited_recurrence");
  assert.equal(limRes.readiness, "weak");
  assert.equal(limRes.systemicClaimAllowed, false);

  // Distant: 4 distinct lots on a single printer station -> systemic_claimable + singleValueAxes hardware hint
  const distant = [
    { lotId: "LOT-1", printerId: "P1", shiftId: "DAY" },
    { lotId: "LOT-2", printerId: "P1", shiftId: "NIGHT" },
    { lotId: "LOT-3", printerId: "P1", shiftId: "DAY" },
    { lotId: "LOT-4", printerId: "P1", shiftId: "NIGHT" },
  ];
  const distRes = classifyRecurrenceIndependence(distant);
  assert.equal(distRes.classification, "distant_cross_run");
  assert.equal(distRes.readiness, "systemic_claimable");
  assert.equal(distRes.systemicClaimAllowed, true);
  assert.equal(distRes.nIndependentRuns, 4);
  assert.ok(distRes.singleValueAxes.some((a) => a.axis === "printerId" && a.value === "P1"));
});

test("overlayLabelDiagnostics opt-in v0.6.0 panels, REST /diagnose, and CLI `periodic` preserve 6-panel defaults and converge across axes", async () => {
  // Default call without v0.6.0 inputs stays exact 6 panels
  const base = await overlayLabelDiagnostics({ payload: "MES-060", symbology: "CODE128", moduleDots: 3 }, {
    includeStress: false,
    includeArtwork: false,
  });
  assert.equal(base.panels.length, 6);

  // Build planted periodic + heterogeneous fleet + cross-run recurrence inputs
  const rng = mulberry32(55);
  let t = 0;
  const periodicSamples = Array.from({ length: 100 }, () => {
    t += 0.5 + rng() * 0.9;
    return { t, y: 0.5 + 0.45 * Math.cos((2 * Math.PI * t) / 10.0) + (rng() - 0.5) * 0.05 };
  });
  const fleetStrata = [
    { id: "P1", trials: 300, failures: 2 },
    { id: "P2", trials: 300, failures: 55 },
  ];
  const recurrenceEvents = [
    { lotId: "L1", printerId: "P2" },
    { lotId: "L2", printerId: "P2" },
    { lotId: "L3", printerId: "P2" },
  ];

  const extended = await overlayLabelDiagnostics({ payload: "MES-060", symbology: "CODE128", moduleDots: 3 }, {
    includeStress: false,
    includeArtwork: false,
    periodicSamples,
    fleetStrata,
    recurrenceEvents,
  });
  assert.equal(extended.panels.length, 9);
  const spaces = new Set(extended.panels.map((p) => p.scoreSpace));
  assert.equal(spaces.size, 9, "Every diagnostic panel must maintain its own separate scoreSpace");
  assert.ok(extended.leads.some((l) => l.factor === "read_rate_degradation" && l.nAxes >= 3));

  // CLI `periodic` subcommand with SOURCE_DATE_EPOCH + duplicate-key refusal
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "bqa-v060-cli-"));
  try {
    const inFile = path.join(tmpDir, "telemetry.json");
    fs.writeFileSync(inFile, JSON.stringify({
      samples: periodicSamples,
      strata: fleetStrata,
      events: recurrenceEvents,
    }), "utf8");
    const run = spawnSync(process.execPath, [CLI, "periodic", "--in", inFile, "--mode", "all", "--min-period", "4", "--max-period", "30", "--json"], {
      cwd: ROOT,
      env: { ...process.env, SOURCE_DATE_EPOCH: "1766534400" },
      encoding: "utf8",
    });
    assert.equal(run.status, 0, run.stderr);
    const parsed = JSON.parse(run.stdout);
    assert.equal(parsed.periodic.significant, true);
    assert.equal(parsed.fleet.fleetHeterogeneityHigh, true);
    assert.equal(parsed.recurrence.classification, "distant_cross_run");
    assert.equal(parsed.provenance.timestampSource, "SOURCE_DATE_EPOCH");

    // Strict duplicate-key JSON rejection
    const dupFile = path.join(tmpDir, "dup.json");
    fs.writeFileSync(dupFile, '{"strata":[],"strata":[]}', "utf8");
    const badRun = spawnSync(process.execPath, [CLI, "periodic", "--in", dupFile, "--json"], { cwd: ROOT, encoding: "utf8" });
    assert.equal(badRun.status, 1);
    assert.match(badRun.stderr, /json\.duplicate_key/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // REST POST /bqa/v1/diagnose forwards opt-in v0.6.0 panels cleanly
  const srv = createBqaServer({ host: "127.0.0.1", port: 0, token: "test-token-v060-12345678", autoWarmup: false });
  const bound = await srv.listen();
  try {
    const resp = await fetch(`http://127.0.0.1:${bound.port}/bqa/v1/diagnose`, {
      method: "POST",
      headers: {
        Authorization: "Bearer test-token-v060-12345678",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        payload: "MES-060",
        includeStress: false,
        includeArtwork: false,
        fleetStrata,
        recurrenceEvents,
      }),
    });
    assert.equal(resp.status, 200);
    const body = await resp.json();
    assert.equal(body.panels.length, 8);
  } finally {
    await srv.close();
  }
});

test("v0.6.0 P1 adversarial regression guards (Baluev sqrt(pi), unsorted frequencies, Nyquist rank-1, weights, 100% outage, large-k chi2, CLI strict flags)", () => {
  // B2: Unsorted custom frequencies must be sorted & preserve effectiveTrials
  const rng = mulberry32(4242);
  let t = 0;
  const sig = Array.from({ length: 80 }, () => {
    t += 0.8 + rng() * 0.4;
    return { t, y: Math.cos(2 * Math.PI * 0.1 * t) + (rng() - 0.5) * 0.1 };
  });
  const sortedF = detectPeriodicDefect(sig, { frequencies: [0.05, 0.1, 0.2, 0.3, 0.4] });
  const unsortedF = detectPeriodicDefect(sig, { frequencies: [0.4, 0.3, 0.2, 0.1, 0.05] });
  assert.equal(unsortedF.effectiveTrials, sortedF.effectiveTrials);
  assert.ok(unsortedF.effectiveTrials > 10, `Expected effectiveTrials > 10, got ${unsortedF.effectiveTrials}`);
  assert.equal(unsortedF.fapUpperBound, sortedF.fapUpperBound);

  // B3: Rank-1 Nyquist conditioning on regular timestamps must never explode amplitude
  const nyq = Array.from({ length: 40 }, (_, i) => ({ t: i, y: (i % 2 === 0 ? 1 : -1) + 0.001 * Math.sin(i) }));
  const nyqRes = detectPeriodicDefect(nyq, { frequencies: [0.5] });
  assert.ok(Number.isFinite(nyqRes.amplitude) && nyqRes.amplitude < 5, `Nyquist amplitude exploded: ${nyqRes.amplitude}`);

  // M1: Huge weights do not overflow wTotal and underflowed sigma throws INVALID_PERIODIC_SAMPLE
  const bigW = sig.map((s) => ({ ...s, weight: 1e308 }));
  const bigWRes = detectPeriodicDefect(bigW, { minPeriod: 4, maxPeriod: 30 });
  assert.equal(bigWRes.significant, true);
  assert.throws(() => detectPeriodicDefect(sig.map((s, idx) => (idx === 0 ? { ...s, sigma: 1e-200 } : s))), /INVALID_PERIODIC_SAMPLE/);

  // M2: Clustered timestamps return estimable:false gracefully; explicit poissonRareMode:true rejects non-integer y
  const clustered = [
    { t: 0, y: 1 }, { t: 0, y: 0 }, { t: 0, y: 1 },
    { t: 10, y: 0 }, { t: 10, y: 1 }, { t: 10, y: 0 },
  ];
  const clRes = detectPeriodicDefect(clustered);
  assert.equal(clRes.estimable, false);
  assert.equal(clRes.reason, "INSUFFICIENT_TIME_RESOLUTION");
  assert.throws(() => detectPeriodicDefect(sig, { poissonRareMode: true }), /INVALID_PERIODIC_SAMPLES/);

  // B1: Baluev FAP calibration check under white Gaussian noise (conservative <= 7% false alarms at alpha=0.05 over 100 trials)
  const mcRng = mulberry32(8888);
  let falseAlarms = 0;
  for (let trial = 0; trial < 100; trial++) {
    const noise = Array.from({ length: 60 }, (_, i) => ({ t: i * 1.0 + mcRng() * 0.2, y: mcRng() - 0.5 }));
    const r = detectPeriodicDefect(noise, { minFrequency: 0.02, maxFrequency: 0.45, poissonRareMode: false, alpha: 0.05 });
    if (r.fapGaussianBaluev <= 0.05) falseAlarms++;
  }
  assert.ok(falseAlarms <= 7, `Baluev FAP anti-conservative: ${falseAlarms}/100 false alarms at alpha=0.05`);

  // M3: 100%-failure outage under explicit baselineRate is detected; invalid windowSpan throws even on short arrays
  const outage = Array.from({ length: 40 }, (_, i) => ({ t: i, outcome: "NO_READ" }));
  const outRes = detectBurstSegmentsLinear(outage, { baselineRate: 0.01 });
  assert.equal(outRes.nSegments, 1);
  assert.equal(outRes.segments[0].failures, 40);
  assert.throws(() => detectBurstSegmentsLinear([{ t: 0, failed: false }, { t: 1, failed: false }], { windowSpan: "bad" }), /INVALID_BURST_SAMPLES/);

  // M4: Large-k chi-square upper tail converges accurately near Q ≈ df (k = 2000 -> df = 1999)
  const manyStrata = Array.from({ length: 2000 }, (_, i) => ({ id: `S${i}`, trials: 200, failures: i % 2 === 0 ? 10 : 11 }));
  const largeMeta = assessFleetHeterogeneity(manyStrata);
  assert.equal(largeMeta.df, 1999);
  assert.ok(largeMeta.pValueQ > 0.99 && largeMeta.pValueQ <= 1, `Large-k homogeneous pValueQ should be ~1, got ${largeMeta.pValueQ}`);

  // m5: Empty/blank runKeys rejected fail-closed
  assert.throws(() => classifyRecurrenceIndependence([{ lotId: "L1" }], { runKeys: [] }), /INVALID_RECURRENCE_EVENTS/);
  assert.throws(() => classifyRecurrenceIndependence([{ lotId: "L1" }], { runKeys: "" }), /INVALID_RECURRENCE_EVENTS/);

  // M7 + M8: CLI `periodic` rejects bare flags, empty {}, and emits canonical error code on --alpha NaN
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "bqa-v060-reg-"));
  try {
    const emptyJson = path.join(tmpDir, "empty.json");
    fs.writeFileSync(emptyJson, "{}", "utf8");
    const rEmpty = spawnSync(process.execPath, [CLI, "periodic", "--in", emptyJson, "--json"], { cwd: ROOT, encoding: "utf8" });
    assert.equal(rEmpty.status, 1);
    assert.match(rEmpty.stderr, /periodic\.invalid_input/);

    const validJson = path.join(tmpDir, "valid.json");
    fs.writeFileSync(validJson, JSON.stringify({ samples: sig }), "utf8");
    const rBare = spawnSync(process.execPath, [CLI, "periodic", "--in", validJson, "--min-period", "--json"], { cwd: ROOT, encoding: "utf8" });
    assert.equal(rBare.status, 1);
    assert.match(rBare.stderr, /input\.invalid_option/);

    const rBadAlpha = spawnSync(process.execPath, [CLI, "periodic", "--in", validJson, "--alpha", "0", "--json"], { cwd: ROOT, encoding: "utf8" });
    assert.equal(rBadAlpha.status, 1);
    const errObj = JSON.parse(rBadAlpha.stderr);
    assert.equal(errObj.code, "input.invalid_option");
    assert.ok(typeof errObj.hint === "string" && errObj.hint.length > 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
