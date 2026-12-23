import test from "node:test";
import assert from "node:assert/strict";
import {
  BQA_ENGINE_VERSION,
  buildMatchedControlSample,
  queryMultiLayerStatus,
  detectLayerDisagreement,
  checkReaderFreshness,
  generationLadder,
  BarcodeTelemetryTracker,
  clopperPearsonLowerBound,
} from "../lib/core/index.mjs";

test("matchedControlSample is seed-reproducible, tolerance-bucketed and omits payloads", () => {
  const attempts = [];
  for (let i = 0; i < 5; i++) {
    attempts.push({ stratumKey: "P1|3|CODE128|high|low", outcome: i === 0 ? "NO_READ" : "PASS", arm: "treatment", covariates: { printerProfileId: "P1", moduleDots: 3, symbology: "CODE128", contrastBucket: "high", skewBucket: "low" } });
  }
  for (let i = 0; i < 8; i++) {
    attempts.push({ stratumKey: "P1|3|CODE128|high|low", outcome: i < 2 ? "NO_READ" : "PASS", arm: "control", covariates: { printerProfileId: "P1", moduleDots: 3.1, symbology: "CODE128", contrastBucket: "high", skewBucket: "low" } });
  }
  attempts.push({ stratumKey: "P1|2.5|CODE128|high|low", outcome: "PASS", arm: "control", covariates: { printerProfileId: "P1", moduleDots: 2.5, symbology: "CODE128", contrastBucket: "high", skewBucket: "low" } });

  const opts = {
    seed: 42, nPerKey: 3,
    tolerances: { moduleDots: 0.25 },
    matchKeys: ["printerProfileId", "moduleDots", "symbology", "contrastBucket", "skewBucket"],
  };
  const a = buildMatchedControlSample({ attempts }, opts);
  const b = buildMatchedControlSample({ attempts }, opts);
  assert.deepEqual(a, b);
  assert.equal(a.causalClaim, false);
  assert.equal(a.payloadOmitted, true);
  assert.equal(a.totals.treatment, 5);
  assert.equal(a.totals.controlSelected, 4);
  assert.equal(a.buckets.length, 2);
  // 3.0 and 3.1 fall into the same 0.2 tolerance bucket; 2.5 is separate.
  const same = a.buckets.find((x) => x.covariates.moduleDots === 3 || x.covariates.moduleDots === 3.1);
  assert.equal(same.control.available, 8);
  assert.equal(same.control.selected, 3);
  assert.equal(same.control.n, 3);
  assert.equal(same.control.lcl95, clopperPearsonLowerBound(3, same.control.n - same.control.pass));
  assert.equal(same.treatment.n, 5);
  assert.equal(same.treatment.fprr, 0.8);
  assert.ok(!/"payload"\s*:/.test(JSON.stringify(a)));
  const otherSeed = buildMatchedControlSample({ attempts }, { ...opts, seed: 7 });
  assert.equal(otherSeed.seed, 7);
  const many = buildMatchedControlSample({ attempts }, { ...opts, nPerKey: 8 });
  assert.equal(many.buckets.find((x) => x.control.available === 8).control.selected, 8);
  assert.throws(() => buildMatchedControlSample({}, opts), /INVALID_CONTROL_SNAPSHOT/);
});

test("multiLayerStatus never merges failed/timeout/error into miss and proves absence only when all answered miss", () => {
  const req = { payloadDigest: "a".repeat(64), gtin: "09506000134352", labelId: "L1" };
  const partial = queryMultiLayerStatus({
    ...req,
    layers: [
      { name: "approval", claimType: "same_bytes", query: () => ({ status: "hit" }) },
      { name: "store", query: () => "miss" },
      { name: "mes", query: () => { throw new Error("MES_DOWN"); } },
      { name: "oracle", query: () => ({ status: "timeout", reason: "slow" }) },
      { name: "legacy", query: () => ({ status: "not_applicable" }) },
    ],
  });
  assert.equal(partial.complete, false);
  assert.equal(partial.partial, true);
  assert.equal(partial.absentEverywhereProven, false);
  assert.deepEqual(partial.summary, { total: 5, applicable: 4, answered: 2, hit: 1, miss: 1, failed: 2, notApplicable: 1 });
  const mes = partial.layers.find((l) => l.name === "mes");
  assert.equal(mes.status, "error");
  assert.equal(mes.answered, false);
  assert.equal(mes.reason, "MES_DOWN");
  assert.equal(partial.layers.find((l) => l.name === "oracle").status, "timeout");

  const allMiss = queryMultiLayerStatus({
    ...req,
    layers: {
      approval: () => ({ status: "miss" }),
      store: () => ({ status: "miss" }),
      legacy: () => ({ status: "not_applicable" }),
    },
  });
  assert.equal(allMiss.complete, true);
  assert.equal(allMiss.absentEverywhereProven, true);
  assert.equal(allMiss.summary.miss, 2);
  assert.equal(allMiss.summary.notApplicable, 1);

  const withFailure = queryMultiLayerStatus({
    ...req,
    layers: [
      { name: "approval", query: () => ({ status: "miss" }) },
      { name: "store", query: () => ({ status: "unavailable", reason: "no store" }) },
    ],
  });
  assert.equal(withFailure.complete, false);
  assert.equal(withFailure.absentEverywhereProven, false);
  assert.equal(withFailure.summary.miss, 1);
  assert.equal(withFailure.summary.failed, 1);

  const asyncLayer = queryMultiLayerStatus({ ...req, layers: { a: async () => ({ status: "hit" }) } });
  assert.equal(asyncLayer.layers[0].status, "error");
  assert.equal(asyncLayer.layers[0].reason, "ASYNC_LAYER_NOT_SUPPORTED");
  assert.throws(() => queryMultiLayerStatus({ payloadDigest: "" }), /INVALID_PAYLOAD_DIGEST/);
});

test("detectLayerDisagreement finds CLI-significant drops only within equal covariates", () => {
  const tracker = new BarcodeTelemetryTracker();
  const record = (stratumKey, pass, total) => {
    for (let i = 0; i < total; i++) {
      tracker.recordFirstAttempt({ stratumKey, outcome: i < pass ? "PASS" : "NO_READ", failureLayer: i < pass ? null : "OPTICAL_NO_READ" });
    }
  };
  record("P1|high|SHIFT1", 40, 40); // fprr 1.0, LCL ~0.927
  record("P1|high|SHIFT2", 20, 40); // fprr 0.5, LCL ~0.38 -> drop
  record("P1|low|SHIFT1", 40, 40); // different covariate group, not compared with "high"
  record("P1|low|SHIFT2", 5, 5);    // excluded: below minPerStratum

  const report = detectLayerDisagreement(tracker, { confidenceAlpha: 0.05 });
  assert.equal(report.isIsoGrade, false);
  assert.match(report.notice, /실물 ISO 등급 대체가 아님/);
  assert.equal(report.signals.length, 1);
  const sig = report.signals[0];
  assert.equal(sig.code, "UNEXPLAINED_READ_RATE_DROP");
  assert.equal(sig.covariateGroup, "P1|high");
  assert.equal(sig.higher.stratumKey, "P1|high|SHIFT1");
  assert.equal(sig.lower.stratumKey, "P1|high|SHIFT2");
  assert.ok(sig.higher.lcl95 > sig.lower.fprr);
  assert.equal(sig.drop, 0.5);
  assert.ok(report.excluded.some((e) => e.stratumKey === "P1|low|SHIFT2" && e.reason === "INSUFFICIENT_SAMPLES"));
  assert.equal(report.failureLayers.OPTICAL_NO_READ, 20);

  // Small custom minimum admits the 5-sample stratum; identical covariates still compare separately.
  const withSmall = detectLayerDisagreement(tracker, { minPerStratum: 5 });
  assert.equal(withSmall.evaluatedStrata.length, 4);
  assert.ok(withSmall.signals.every((s) => s.covariateGroup !== "P1|high|SHIFT2"));
  // Covariate parser supports explicit name=value segments.
  const explicit = detectLayerDisagreement(tracker, { minPerStratum: 5, covariates: ["P1", "low"] });
  assert.equal(explicit.evaluatedStrata.length, 4);
  assert.throws(() => detectLayerDisagreement({}), /INVALID_TRACKER_SNAPSHOT/);
});

test("readerFreshnessGate reports fresh/stale/unknown layers offline, blocks only in strict mode, and structures the ladder", () => {
  const now = Date.UTC(2026, 11, 23, 0, 0, 0);
  const freshFacts = {
    embeddedReader: { retrievedAt: "2026-12-20T00:00:00Z", maxAgeHours: 168 },
    gs1Release: { observedVersion: "26.0", retrievedAt: "2026-12-01T00:00:00Z", maxAgeHours: 720 },
    profileGeneration: { observedVersion: "1.0.0", retrievedAt: "2026-12-01T00:00:00Z" },
    gs1OracleFixture: { retrievedAt: "2026-12-01T00:00:00Z" },
    standards: { retrievedAt: "2026-12-01T00:00:00Z" },
    engineLabel: { observedVersion: BQA_ENGINE_VERSION, retrievedAt: "2026-12-20T00:00:00Z" },
  };
  const fresh = checkReaderFreshness({ now, hostFacts: freshFacts, strict: true });
  assert.equal(fresh.layers.length, 6);
  assert.ok(fresh.layers.every((l) => l.status === "fresh"), JSON.stringify(fresh.layers));
  assert.equal(fresh.gate.blocked, false);
  assert.equal(fresh.gate.mode, "block");
  assert.equal(fresh.networkCalls, 0);
  assert.equal(fresh.backend.status, "wasm");

  const drift = checkReaderFreshness({
    now,
    hostFacts: { ...freshFacts, gs1Release: { observedVersion: "27.0", retrievedAt: "2026-12-01T00:00:00Z" } },
    strict: true,
  });
  const gs1 = drift.layers.find((l) => l.layer === "gs1Release");
  assert.equal(gs1.status, "stale");
  assert.equal(gs1.reason, "VERSION_DRIFT");
  assert.equal(drift.gate.blocked, true);
  assert.deepEqual(drift.staleLayers, ["gs1Release"]);

  const warnMode = checkReaderFreshness({ now, hostFacts: {}, strict: false });
  assert.ok(warnMode.layers.every((l) => l.status === "unknown"));
  assert.equal(warnMode.gate.blocked, false);
  assert.equal(warnMode.gate.mode, "warn");
  assert.deepEqual(warnMode.unknownLayers.length, 6);
  const strictUnknown = checkReaderFreshness({ now, hostFacts: {}, strict: true });
  assert.equal(strictUnknown.gate.blocked, true);

  const aged = checkReaderFreshness({
    now,
    hostFacts: { embeddedReader: { retrievedAt: "2026-12-01T00:00:00Z", maxAgeHours: 24 } },
  });
  assert.equal(aged.layers.find((l) => l.layer === "embeddedReader").status, "stale");
  assert.equal(aged.layers.find((l) => l.layer === "embeddedReader").reason, "AGE_EXCEEDED");

  const ladder = generationLadder();
  assert.equal(ladder.generations.length, 3);
  assert.deepEqual(ladder.generations.map((g) => g.version), ["0.1.0", "0.2.0", "0.2.1"]);
  assert.equal(ladder.generations[0].standard.degraded.correct, 326);
  assert.equal(ladder.generations[1].standard.degraded.correct, 981);
  assert.equal(ladder.generations[1].extended.degraded.correct, 1091);
  assert.equal(ladder.generations[2].oracleCrossCheck.cases, 30);
  assert.equal(ladder.pairs.length, 2);
  assert.ok(ladder.pairs.every((p) => p.bothLoaded && p.comparable));
  assert.equal(ladder.pairs[0].deltas.standardCleanCorrect, 60);
  assert.deepEqual(fresh.generationLadder.generations.map((g) => g.version), ["0.1.0", "0.2.0", "0.2.1"]);
});
