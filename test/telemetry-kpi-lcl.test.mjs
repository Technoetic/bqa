import test from "node:test";
import assert from "node:assert/strict";
import {
  IdempotentScanStore,
  validateIsoVerifierRecord,
  clopperPearsonMinSamples,
  clopperPearsonLowerBound,
  BarcodeTelemetryTracker,
} from "../lib/core/index.mjs";

test("IdempotentScanStore enforces 4-tuple idempotency and rejects void/mismatched labels", () => {
  const store = new IdempotentScanStore();
  store.addLabel({ labelId: "LBL-1", payloadHex: "303031", reissueGeneration: 1 });
  const req = { operationId: "OP-10", labelId: "LBL-1", operationType: "ASSY", operationGeneration: 1, rawPayloadHex: "303031", labelGeneration: 1 };
  const r1 = store.registerScan(req);
  const r2 = store.registerScan(req);
  assert.equal(r1.duplicate, false);
  assert.equal(r2.duplicate, true);
  assert.equal(r1.committedId, r2.committedId);

  const r3 = store.registerScan({ ...req, operationGeneration: 2 });
  assert.equal(r3.duplicate, false);
  assert.notEqual(r3.committedId, r1.committedId);

  store.voidLabel("LBL-1", "DAMAGED_REISSUE");
  assert.throws(() => store.registerScan({ ...req, operationGeneration: 3 }), /LABEL_MISMATCH_OR_VOID/);

  // Colons in operationId/labelId must NOT collide across distinct 4-tuples
  store.addLabel({ labelId: "B:C", payloadHex: "31", reissueGeneration: 1 });
  store.addLabel({ labelId: "C", payloadHex: "31", reissueGeneration: 1 });
  const c1 = store.registerScan({ operationId: "A", labelId: "B:C", operationType: "T", operationGeneration: 1, rawPayloadHex: "31", labelGeneration: 1 });
  const c2 = store.registerScan({ operationId: "A:B", labelId: "C", operationType: "T", operationGeneration: 1, rawPayloadHex: "31", labelGeneration: 1 });
  assert.equal(c1.duplicate, false);
  assert.equal(c2.duplicate, false);
  assert.notEqual(c1.committedId, c2.committedId);
});

test("validateIsoVerifierRecord enforces ISO 29158 always-round-down and blocks synthetic decode impersonation", () => {
  assert.throws(
    () => validateIsoVerifierRecord({ standard: "ISO/IEC 15416:2025", overallGrade: 4.0, isSyntheticDecode: true }),
    /SYNTHETIC_DECODE_CANNOT_CLAIM_ISO_GRADE/,
  );
  const dpm = validateIsoVerifierRecord({ standard: "ISO/IEC 29158:2025", overallGrade: 3.49, verifierModel: "ISO-15426-2-Calibrated" });
  assert.equal(dpm.overallGrade, 3.4); // Always round down!
  assert.equal(dpm.letterGrade, "B");

  const r15416 = validateIsoVerifierRecord({ standard: "ISO/IEC 15416:2025", overallGrade: 3.56, verifierModel: "ISO-15426-1-Calibrated" });
  assert.equal(r15416.overallGrade, 3.6);
  assert.equal(r15416.letterGrade, "A");
});

test("Clopper-Pearson exact binomial sample sizes match all 12 verified cells (c=0,1,2)", () => {
  assert.deepEqual([0, 1, 2].map((c) => clopperPearsonMinSamples(0.99, c, 0.05)), [299, 473, 628]);
  assert.deepEqual([0, 1, 2].map((c) => clopperPearsonMinSamples(0.999, c, 0.05)), [2995, 4742, 6294]);
  assert.deepEqual([0, 1, 2].map((c) => clopperPearsonMinSamples(0.9999, c, 0.05)), [29956, 47437, 62956]);
  assert.deepEqual([0, 1, 2].map((c) => clopperPearsonMinSamples(0.99999, c, 0.05)), [299572, 474385, 629578]);

  assert.ok(clopperPearsonLowerBound(2995, 0, 0.05) >= 0.999);
  assert.ok(clopperPearsonLowerBound(2994, 0, 0.05) < 0.999);
  // Regression for non-zero failure bisection direction (c=1, c=2 exact boundaries)
  assert.ok(clopperPearsonLowerBound(473, 1, 0.05) >= 0.99, "473 trials with 1 failure must meet 99% LCL");
  assert.ok(clopperPearsonLowerBound(472, 1, 0.05) < 0.99, "472 trials with 1 failure must be below 99% LCL");
  assert.ok(clopperPearsonLowerBound(4742, 1, 0.05) >= 0.999, "4742 trials with 1 failure must meet 99.9% LCL");
  assert.ok(clopperPearsonLowerBound(4741, 1, 0.05) < 0.999, "4741 trials with 1 failure must be below 99.9% LCL");
  assert.ok(clopperPearsonLowerBound(6294, 2, 0.05) >= 0.999, "6294 trials with 2 failures must meet 99.9% LCL");
  assert.ok(clopperPearsonLowerBound(6293, 2, 0.05) < 0.999, "6293 trials with 2 failures must be below 99.9% LCL");
});

test("BarcodeTelemetryTracker computes all 8 KPIs and failure-layer counters accurately", () => {
  const tr = new BarcodeTelemetryTracker();
  for (let i = 0; i < 98; i++) {
    tr.recordFirstAttempt({ outcome: "PASS", e2eCommitted: true, latencyMs: 5 + (i % 20), stratumKey: `P1|SHIFT${(i % 2) + 1}` });
  }
  tr.recordFirstAttempt({ outcome: "NO_READ", failureLayer: "OPTICAL_NO_READ", stratumKey: "P1|SHIFT1" });
  tr.recordFirstAttempt({ outcome: "PASS", e2eCommitted: false, rescanNeeded: true, latencyMs: 42, failureLayer: "API_COMMIT_FAIL", stratumKey: "P1|SHIFT2" });
  tr.recordNegativeAttempt({ falseAccepted: false });
  tr.recordNegativeAttempt({ falseAccepted: false });

  const rep = tr.computeKpis();
  assert.equal(rep.totalFirstTriggers, 100);
  assert.equal(rep.strataObserved, 2);
  assert.equal(rep.kpis.fprr, 0.99);
  assert.equal(rep.kpis.nrr, 0.01);
  assert.equal(rep.kpis.ser, 0);
  assert.equal(rep.kpis.far, 0);
  assert.equal(rep.kpis.rescanRate, 0.02);
  assert.equal(rep.kpis.e2eFirstPassCommitRate, 0.98);
  assert.equal(rep.failureLayers.OPTICAL_NO_READ, 1);
  assert.equal(rep.failureLayers.API_COMMIT_FAIL, 1);

  // Unknown or prototype-property layer names must be ignored cleanly (no NaN or prototype pollution)
  assert.equal(tr.recordLayerEvent("toString"), false);
  assert.equal(tr.recordLayerEvent("__proto__"), false);
  assert.equal(Object.hasOwn(tr.computeKpis().failureLayers, "toString"), false);
  assert.equal(Object.hasOwn(tr.computeKpis().failureLayers, "__proto__"), false);
});
