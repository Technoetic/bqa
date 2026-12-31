import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { runCompoundDriftBenchmark } from "../scripts/bench-compound-drift.mjs";

const CLI = fileURLToPath(new URL("../scripts/bench-compound-drift.mjs", import.meta.url));
const report = runCompoundDriftBenchmark();

test("fixed compound-drift benchmark accounts for all factorial cases and all outcomes", () => {
  assert.equal(report.syntheticOnly, true);
  assert.equal(report.fieldPerformanceVerified, false);
  assert.equal(report.isIsoGrade, false);
  assert.equal(report.isCertification, false);
  assert.equal(report.cases.length, 128);
  assert.equal(report.byCombination.length, 16);
  for (const group of [report.summary, ...report.byCombination]) {
    for (const m of ["ewma", "cusum"]) {
      const a = group.sequential[m];
      assert.equal(a.cleanCases + a.injectedCases, group.cases);
      assert.equal(a.injectedPostOnsetAlarms + a.injectedMisses, a.injectedCases);
      assert.equal(a.targetPostOnsetAlarms + a.targetMisses, a.targetCases);
      assert.equal(a.targetCases + a.variabilityOnlyCases, a.injectedCases);
      assert.ok(a.variabilityOnlyPostOnsetAlarms <= a.variabilityOnlyCases);
      assert.ok(a.cleanFalseAlarms <= a.cleanCases);
    }
    const p = group.periodic;
    assert.equal(p.plantedCases + p.nonPeriodicCases, group.cases);
    assert.equal(p.matched + p.missed + p.wrongPeriod + p.unmeasuredPlanted, p.plantedCases);
    assert.equal(p.nonPeriodicFalseAlarms + p.nonPeriodicNoAlarm + p.unmeasuredNonPeriodic, p.nonPeriodicCases);
  }
});

test("same seed pairs preserve sequential pre-onset behavior, and variability does not alter Bernoulli sample", () => {
  const clean = report.cases.filter((row) => row.mechanisms.length === 0);
  for (const base of clean) {
    const paired = report.cases.filter((row) => row.seed === base.seed);
    assert.equal(paired.length, 16);
    for (const row of paired) {
      for (const m of ["ewma", "cusum"]) {
        assert.equal(row.sequential[m].firstPreOnsetIndex, base.sequential[m].firstPreOnsetIndex);
      }
      if (row.mechanisms.includes("variability")) {
        const without = row.mechanisms.filter((m) => m !== "variability");
        const match = paired.find((r) => String(r.mechanisms) === String(without));
        assert.deepEqual(row.sequential.cusum, match.sequential.cusum);
      }
    }
  }
});

test("compound positive and negative controls exercise alarms, misses and period recovery without mislabeling", () => {
  const clean = report.byCombination.find((r) => r.mechanisms.length === 0);
  const compound = report.byCombination.find((r) => r.mechanisms.length === 4);
  assert.equal(clean.cases, 8);
  assert.ok(clean.sequential.ewma.cleanFalseAlarms < 8);
  assert.ok(clean.sequential.cusum.cleanFalseAlarms < 8);
  // Strong planted control ensures this report exercises detectors rather than an always-no-alarm stub.
  assert.equal(compound.sequential.ewma.targetPostOnsetAlarms, 8);
  assert.equal(compound.sequential.cusum.targetPostOnsetAlarms, 8);
  assert.equal(compound.periodic.matched, 8);
  assert.ok(report.summary.sequential.cusum.targetMisses > 0);
  for (const row of report.cases) {
    if (row.periodic.outcome === "matched") {
      assert.ok(row.mechanisms.includes("periodic") && row.periodic.significant);
      assert.ok(Math.abs(row.periodic.dominantPeriod - report.fixture.truePeriod) / report.fixture.truePeriod
        <= report.fixture.relativePeriodTolerance);
    }
  }
});

test("standalone CLI reproduces JSON report, and rejects unknown flags", () => {
  const good = spawnSync(process.execPath, [CLI], { encoding: "utf8", timeout: 30_000 });
  assert.equal(good.status, 0, good.stderr);
  assert.deepEqual(JSON.parse(good.stdout), report);
  const bad = spawnSync(process.execPath, [CLI, "--samples=999999999"], { encoding: "utf8", timeout: 10_000 });
  assert.equal(bad.status, 2);
  assert.equal(bad.stdout, "");
});
