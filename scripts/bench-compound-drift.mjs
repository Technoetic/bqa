#!/usr/bin/env node
/**
 * Offline, paired synthetic injection/recovery check for existing SPC and BLS.
 * No learned model, device/network access, production telemetry, or score-to-grade inference.
 * The only inputs are the fixed fixture specification below.
 */
import { pathToFileURL } from "node:url";
import { ewmaChart, bernoulliCusum } from "../lib/core/spc.mjs";
import { detectPeriodicDipBls } from "../lib/core/periodic-bls.mjs";

const MECHANISMS = Object.freeze(["drift", "step", "periodic", "variability"]);
const SEEDS = Object.freeze([1001, 1002, 1003, 1004, 1005, 1006, 1007, 1008]);
const N = 240;
const ONSET = 48; // Same predeclared onset / scoring split for every case (including null).
const PERIOD = 17.5;
const PERIOD_TOLERANCE = 0.05;
const INJECTIONS = Object.freeze({
  driftMaxDrop: 0.35, driftMaxFailureIncrease: 0.10,
  stepDrop: 0.45, stepFailureIncrease: 0.15,
  notchDrop: 1.2, notchFailureIncrease: 0.25,
  notchPhaseStart: 0.40, notchPhaseEnd: 0.50,
  variabilityMultiplier: 3,
});
const BASELINE = Object.freeze({ center: 3.0, halfWidth: 0.16, failureProbability: 0.04 });
const EWMA = Object.freeze({ mu0: BASELINE.center, sigma: BASELINE.halfWidth / Math.sqrt(3), lambda: 0.2, k: 3 });
const CUSUM = Object.freeze({ p0: BASELINE.failureProbability, p1: 0.15, h: 4 });
const BLS = Object.freeze({ method: "bls", minPeriod: 8, maxPeriod: 35, nPeriods: 240, dipDirection: "down" });

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** All 16 presence/absence combinations reuse identical exogenous draws for a seed. */
function generateCase(seed, mechanisms) {
  const rng = mulberry32(seed);
  const active = new Set(mechanisms);
  const observations = [];
  for (let i = 0; i < N; i++) {
    // Always draw the same three uniforms, including in controls.
    const t = i * 1.13 + (rng() - 0.5) * 0.25;
    const noise = (2 * rng() - 1) * BASELINE.halfWidth;
    const u = rng();
    const enabled = i >= ONSET;
    const progress = (i - ONSET + 1) / (N - ONSET);
    const drift = enabled && active.has("drift") ? progress : 0;
    const step = enabled && active.has("step") ? 1 : 0;
    const phase = ((t % PERIOD) + PERIOD) % PERIOD / PERIOD;
    const notch = enabled && active.has("periodic") && phase >= INJECTIONS.notchPhaseStart && phase < INJECTIONS.notchPhaseEnd ? 1 : 0;
    const spread = enabled && active.has("variability") ? INJECTIONS.variabilityMultiplier : 1;
    const y = BASELINE.center + noise * spread - INJECTIONS.driftMaxDrop * drift - INJECTIONS.stepDrop * step - INJECTIONS.notchDrop * notch;
    // Independent uniform draw for Bernoulli failures; variability changes the optical subscore spread only.
    const p = BASELINE.failureProbability + INJECTIONS.driftMaxFailureIncrease * drift + INJECTIONS.stepFailureIncrease * step + INJECTIONS.notchFailureIncrease * notch;
    observations.push({ t, y, failed: u < p });
  }
  return observations;
}

function sequentialResult(alarmIndices) {
  const early = alarmIndices.find((i) => i < ONSET);
  const late = alarmIndices.find((i) => i >= ONSET);
  return {
    firstPreOnsetIndex: early ?? null,
    firstPostOnsetIndex: late ?? null,
    // Repeated alarms are not independent events; count cases, not alarm points.
    postOnsetAlarm: late !== undefined,
  };
}

function measureCase(seed, mechanisms) {
  const observations = generateCase(seed, mechanisms);
  const ewma = ewmaChart(observations.map((x) => x.y), EWMA);
  const cusum = bernoulliCusum(observations.map((x) => x.failed), CUSUM);
  const bls = detectPeriodicDipBls(observations.map(({ t, y }) => ({ t, y })), BLS);
  const periodicPresent = mechanisms.includes("periodic");
  const periodMatched = periodicPresent && bls.significant
    && Math.abs(bls.dominantPeriod - PERIOD) / PERIOD <= PERIOD_TOLERANCE;
  const periodicOutcome = !bls.estimable ? "unmeasured"
    : periodicPresent ? (periodMatched ? "matched" : bls.significant ? "wrong-period" : "missed")
      : bls.significant ? "false-alarm" : "no-alarm";
  return {
    seed,
    mechanisms,
    sequential: {
      ewma: sequentialResult(ewma.alarms),
      cusum: sequentialResult(cusum.points.filter((x) => x.alarm).map((x) => x.index)),
    },
    // BLS runs retrospectively over all observations. No alarm latency is inferred.
    periodic: {
      estimable: bls.estimable,
      significant: bls.significant,
      dominantPeriod: bls.dominantPeriod,
      outcome: periodicOutcome,
    },
  };
}

function summarize(cases) {
  const count = (predicate) => cases.filter(predicate).length;
  const sequential = {};
  for (const method of ["ewma", "cusum"]) {
    const preOnsetAlarms = count((row) => row.sequential[method].firstPreOnsetIndex !== null);
    const clean = (row) => row.mechanisms.length === 0;
    const alarm = (row) => row.sequential[method].postOnsetAlarm;
    // Both monitored mean and Bernoulli probability are shifted by these mechanisms;
    // variability-only changes spread, not either target. Report off-target alerts separately.
    const target = (row) => row.mechanisms.some((m) => m !== "variability");
    const anyAlarm = (row) => row.sequential[method].firstPreOnsetIndex !== null || alarm(row);
    sequential[method] = {
      preOnsetAlarms,
      cleanCases: count(clean),
      cleanFalseAlarms: count((row) => clean(row) && anyAlarm(row)),
      injectedCases: count((row) => !clean(row)),
      injectedPostOnsetAlarms: count((row) => !clean(row) && alarm(row)),
      injectedMisses: count((row) => !clean(row) && !alarm(row)),
      targetCases: count(target),
      targetPostOnsetAlarms: count((row) => target(row) && alarm(row)),
      targetMisses: count((row) => target(row) && !alarm(row)),
      variabilityOnlyCases: count((row) => !clean(row) && !target(row)),
      variabilityOnlyPostOnsetAlarms: count((row) => !clean(row) && !target(row) && alarm(row)),
    };
  }
  const periodic = {
    plantedCases: count((row) => row.mechanisms.includes("periodic")),
    matched: count((row) => row.periodic.outcome === "matched"),
    wrongPeriod: count((row) => row.periodic.outcome === "wrong-period"),
    missed: count((row) => row.periodic.outcome === "missed"),
    unmeasuredPlanted: count((row) => row.mechanisms.includes("periodic") && row.periodic.outcome === "unmeasured"),
    nonPeriodicCases: count((row) => !row.mechanisms.includes("periodic")),
    nonPeriodicFalseAlarms: count((row) => row.periodic.outcome === "false-alarm"),
    nonPeriodicNoAlarm: count((row) => row.periodic.outcome === "no-alarm"),
    unmeasuredNonPeriodic: count((row) => !row.mechanisms.includes("periodic") && row.periodic.outcome === "unmeasured"),
  };
  return { cases: cases.length, sequential, periodic };
}

/** Fixed fixture, bounded at 128 cases x 240 rows x 240 BLS periods, no user-configurable loops. */
export function runCompoundDriftBenchmark() {
  const cases = [];
  const byCombination = [];
  for (let mask = 0; mask < 2 ** MECHANISMS.length; mask++) {
    const mechanisms = MECHANISMS.filter((_, i) => mask & (1 << i));
    const rows = SEEDS.map((seed) => measureCase(seed, mechanisms));
    cases.push(...rows);
    byCombination.push({ mechanisms, ...summarize(rows) });
  }
  return {
    schemaVersion: 1,
    benchmark: "compound-drift-synthetic-v1",
    syntheticOnly: true,
    isIsoGrade: false,
    isCertification: false,
    fieldPerformanceVerified: false,
    fixture: {
      seeds: [...SEEDS],
      observationsPerCase: N,
      injectionStartIndex: ONSET,
      truePeriod: PERIOD,
      relativePeriodTolerance: PERIOD_TOLERANCE,
      mechanisms: [...MECHANISMS],
      baseline: BASELINE,
      injections: INJECTIONS,
      timestampModel: "i * 1.13 + uniform(-0.125, +0.125)",
      detectors: { ewma: EWMA, cusum: CUSUM, bls: BLS },
      design: "Full factorial; identical random draws reused within each seed across all 16 cases. Baselines and thresholds predeclared, no fitting on injected data.",
    },
    summary: summarize(cases),
    byCombination,
    cases,
    note: "Sequential alerts indicate process departure, not causal attribution. Variability-only changes optical spread but not mean or failure probability; its alerts are shown separately from target recovery and clean false alarms. A persistent pre-onset alert can continue post-onset; this is not an independent detection. BLS period match is retrospective and requires significant fundamental-period recovery within 5%, not merely a significant peak. Cases sharing a seed are paired, not independent field observations. These controls imply no real scanner, printer, or MES performance.",
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === "--help") {
    console.log("Usage: node scripts/bench-compound-drift.mjs\nFixed offline synthetic process-control benchmark; emits JSON.");
  } else if (args.length) {
    console.error("Unsupported argument: expected no arguments (or --help).");
    process.exitCode = 2;
  } else {
    console.log(JSON.stringify(runCompoundDriftBenchmark(), null, 2));
  }
}
