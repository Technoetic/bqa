import assert from "node:assert/strict";
import test from "node:test";
import {
  FAULT_HOOKS,
  BqaError,
  readActiveFault,
  validateAndApproveLabel,
  runVisionCascadeCore,
  toGray255,
} from "../lib/core/index.mjs";

async function makeFixtureGray(symbology = "DATAMATRIX", payload = "DM-TRACE-42") {
  const res = await validateAndApproveLabel({
    payload,
    symbology,
    labelSpecId: "70x50",
    moduleDots: 3,
    renderSvg: false,
  });
  assert.equal(res.approved, true);
  return {
    gray: toGray255(res.artifact.bitmap),
    width: res.artifact.widthDots,
    height: res.artifact.heightDots,
    payload,
    symbology,
  };
}

test("runVisionCascadeCore keeps default output unchanged when recordAttempts is false", async () => {
  const f = await makeFixtureGray("CODE128", "MES-01");
  const hit = await runVisionCascadeCore({ gray: f.gray, width: f.width, height: f.height });
  assert.equal(hit.ok, true);
  assert.equal(hit.text, "MES-01");
  assert.equal("cascadeStage" in hit, false);
  assert.equal("cascadeAttempts" in hit, false);
  assert.equal("findings" in hit, false);
});

test("runVisionCascadeCore records cascadeStage, cascadeAttempts[], and info fallback finding when recordAttempts: true", async () => {
  const f = await makeFixtureGray("DATAMATRIX", "DM-FALLBACK-01");
  // Pass empty nativeDetections + nativeFrame so Tier 1a misses and Tier 3 offline WASM rescues decoding.
  const hit = await runVisionCascadeCore({
    gray: f.gray,
    width: f.width,
    height: f.height,
    nativeDetections: [],
    nativeFrame: { width: f.width, height: f.height },
    recordAttempts: true,
  });
  assert.equal(hit.ok, true);
  assert.equal(hit.text, "DM-FALLBACK-01");
  assert.equal(hit.cascadeStage, "tier3_offline_wasm");
  assert.ok(Array.isArray(hit.cascadeAttempts) && hit.cascadeAttempts.length >= 2);
  assert.ok(hit.cascadeAttempts.some((a) => a.stage === "tier3_offline_wasm" && a.status === "accepted"));
  const infoFallback = hit.findings.find((item) => item.code === "vision.cascade_fallback_used");
  assert.ok(infoFallback, "Expected vision.cascade_fallback_used info finding");
  assert.equal(infoFallback.kind, "info");
});

test("Deterministic fault-injection hooks fail closed on unknown hook and stamp warnings on every valid hook", async () => {
  assert.deepEqual(
    Object.keys(FAULT_HOOKS).sort(),
    ["ambiguous_multi_barcode", "binarization_conflict", "decode_error", "tier3_timeout", "wasm_unavailable"],
  );

  // Unknown explicit hook throws fault.unknown_hook
  assert.throws(
    () => readActiveFault("unknown_typo_hook"),
    (err) => err instanceof BqaError && err.code === "fault.unknown_hook",
  );

  const f = await makeFixtureGray("DATAMATRIX", "DM-FAULT-99");
  await assert.rejects(
    () => runVisionCascadeCore({ gray: f.gray, width: f.width, height: f.height, faultHook: "not_a_real_hook" }),
    (err) => err instanceof BqaError && err.code === "fault.unknown_hook",
  );

  // 1. ambiguous_multi_barcode
  const amb = await runVisionCascadeCore({
    gray: f.gray, width: f.width, height: f.height,
    recordAttempts: true, faultHook: "ambiguous_multi_barcode",
  });
  assert.equal(amb.ok, false);
  assert.equal(amb.code, "AMBIGUOUS_MULTI_BARCODE");
  assert.equal(amb.testHookActive, true);
  assert.equal(amb.testHook, "ambiguous_multi_barcode");
  assert.ok(amb.warnings.some((w) => w.includes("BQA_TEST_FAULT")));
  assert.ok(amb.findings.some((item) => item.kind === "warning" && item.code === "fault.hook_active"));

  // 2. tier3_timeout
  const to = await runVisionCascadeCore({
    gray: f.gray, width: f.width, height: f.height,
    recordAttempts: true, faultHook: "tier3_timeout",
  });
  assert.equal(to.ok, false);
  assert.equal(to.code, "TIER3_TIMEOUT");
  assert.equal(to.testHookActive, true);
  assert.equal(to.testHook, "tier3_timeout");

  // 3. wasm_unavailable
  const wasm = await runVisionCascadeCore({
    gray: f.gray, width: f.width, height: f.height,
    recordAttempts: true, faultHook: "wasm_unavailable",
  });
  assert.equal(wasm.ok, false);
  assert.equal(wasm.code, "OFFLINE_READER_ERROR");
  assert.equal(wasm.testHookActive, true);
  assert.equal(wasm.testHook, "wasm_unavailable");
  assert.ok(wasm.cascadeAttempts.some((a) => a.stage === "tier3_offline_wasm" && a.status === "fault_injected"));

  // 4. decode_error
  const derr = await runVisionCascadeCore({
    gray: f.gray, width: f.width, height: f.height,
    recordAttempts: true, faultHook: "decode_error",
  });
  assert.equal(derr.ok, false);
  assert.equal(derr.testHookActive, true);
  assert.equal(derr.testHook, "decode_error");
  assert.ok(derr.cascadeAttempts.some((a) => a.code === "OFFLINE_READER_ERROR"));

  // 5. binarization_conflict (requires binarizationVote: true)
  const bconf = await runVisionCascadeCore({
    gray: f.gray, width: f.width, height: f.height,
    binarizationVote: true, recordAttempts: true, faultHook: "binarization_conflict",
  });
  assert.equal(bconf.ok, false);
  assert.equal(bconf.code, "CONFLICTING_BINARIZATION_RESULTS");
  assert.equal(bconf.testHookActive, true);
  assert.equal(bconf.testHook, "binarization_conflict");
});

test("BQA_TEST_FAULT env variable is honored when explicit faultHook is omitted and rejected when unknown", async () => {
  const prev = process.env.BQA_TEST_FAULT;
  try {
    process.env.BQA_TEST_FAULT = "bogus_env_fault";
    assert.throws(
      () => readActiveFault(),
      (err) => err instanceof BqaError && err.code === "fault.unknown_hook",
    );
    process.env.BQA_TEST_FAULT = "tier3_timeout";
    assert.equal(readActiveFault(), "tier3_timeout");
  } finally {
    if (prev === undefined) delete process.env.BQA_TEST_FAULT;
    else process.env.BQA_TEST_FAULT = prev;
  }
});
