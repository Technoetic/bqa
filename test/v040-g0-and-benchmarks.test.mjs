import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { BqaError } from "../lib/core/index.mjs";
import { validateMaskPolicy, compareTierCValues } from "../scripts/g0-compat.mjs";
import {
  loadBenchmarkCases,
  verifyPinnedInputs,
  runBenchmarkSuite,
  renderEvidenceMarkdown,
  EVIDENCE_COLUMNS,
} from "../scripts/bench-runner.mjs";
import { validateTestManifest, parseTapForSkips } from "../scripts/check-test-manifest.mjs";

test("G0 mask policy forbids physics/approval keys, rejects mask expansion without --allow-new-masks, and permits shrinking", () => {
  const validMasks = {
    schemaVersion: 1,
    allowedMasks: [{ key: "elapsedMs", category: "timing", reason: "cpu variance" }],
    forbiddenKeys: ["approved", "sha256", "moduleDots"],
  };
  // Shrinking from ["durationMs", "elapsedMs"] to ["elapsedMs"] succeeds without --allow-new-masks
  const shrunk = validateMaskPolicy(validMasks, ["durationMs", "elapsedMs"], { allowNewMasks: false });
  assert.deepEqual([...shrunk.allowedKeys], ["elapsedMs"]);

  // Expanding from [] to ["elapsedMs"] fails without --allow-new-masks
  assert.throws(
    () => validateMaskPolicy(validMasks, [], { allowNewMasks: false }),
    (err) => err instanceof BqaError && err.code === "compat.mask_expansion_forbidden",
  );
  // Expanding with --allow-new-masks succeeds for timing category
  const expanded = validateMaskPolicy(validMasks, [], { allowNewMasks: true });
  assert.ok(expanded.allowedKeys.has("elapsedMs"));

  // Forbidden physics key fails EVEN WITH --allow-new-masks
  const forbiddenPhysics = {
    schemaVersion: 1,
    allowedMasks: [{ key: "sha256", category: "timing", reason: "illegal" }],
    forbiddenKeys: ["approved", "sha256", "moduleDots"],
  };
  assert.throws(
    () => validateMaskPolicy(forbiddenPhysics, [], { allowNewMasks: true }),
    (err) => err instanceof BqaError && err.code === "compat.mask_expansion_forbidden",
  );

  // Non-timing/non-identity category fails
  const badCategory = {
    schemaVersion: 1,
    allowedMasks: [{ key: "contrast", category: "physics", reason: "illegal" }],
    forbiddenKeys: [],
  };
  assert.throws(
    () => validateMaskPolicy(badCategory, [], { allowNewMasks: true }),
    (err) => err instanceof BqaError && err.code === "compat.mask_expansion_forbidden",
  );
});

test("G0 Tier C comparator enforces strict key order, booleans, strings, integers, and bounded float tolerance", () => {
  assert.equal(compareTierCValues({ a: 1, b: 0.3750001 }, { a: 1, b: 0.375 }, { absTol: 1e-6, relTol: 1e-4 }), null);
  assert.match(compareTierCValues({ b: 1, a: 2 }, { a: 2, b: 1 }), /keys\/order mismatch/);
  assert.match(compareTierCValues({ ok: true }, { ok: false }), /expected false, got true/);
  assert.match(compareTierCValues({ n: 2 }, { n: 3 }), /integer mismatch/);
  assert.match(compareTierCValues({ x: 0.45 }, { x: 0.375 }, { absTol: 1e-6, relTol: 1e-4 }), /exceeds tolerance/);
});

test("Prescribed benchmark harness enforces SHA-256 input pinning, --quick SMOKE isolation, and 4 evidence columns", async () => {
  const cases = loadBenchmarkCases();
  assert.ok(cases.length >= 5);
  assert.deepEqual([...EVIDENCE_COLUMNS], ["self_consistency", "synthetic_stress", "cross_code", "field_instrument"]);

  // Tampered SHA-256 input must fail closed
  const fakeSpec = {
    id: "tampered_case",
    inputs: [{ path: "test/fixtures/gs1-digital-link/cases.json", sha256: "0".repeat(64) }],
  };
  assert.throws(
    () => verifyPinnedInputs(fakeSpec),
    (err) => err instanceof BqaError && err.code === "compat.baseline_mismatch",
  );

  // --quick MUST stamp SMOKE, NEVER PASS
  const smoke = await runBenchmarkSuite({ caseIds: ["gs1_digital_link_offline"], quick: true });
  assert.equal(smoke.overallStatus, "SMOKE");
  assert.equal(smoke.results[0].status, "SMOKE");
  const smokeMd = renderEvidenceMarkdown(smoke);
  assert.match(smokeMd, /SMOKE ONLY/);
  assert.match(smokeMd, /`field_instrument` \| 0 \| `UNMEASURED`/);

  // Full prescribed run stamps PASS
  const full = await runBenchmarkSuite({ caseIds: ["gs1_digital_link_offline"], quick: false });
  assert.equal(full.overallStatus, "PASS");
  assert.equal(full.results[0].status, "PASS");
  assert.equal(full.results[0].metrics.verifiedVerdicts, 24);
});

test("CI test manifest validates live test inventory and parseTapForSkips flags coverage_lost on any SKIP or TODO", () => {
  const live = validateTestManifest();
  assert.equal(live.ok, true, `Live manifest errors: ${live.errors.join("; ")}`);
  assert.ok(live.requiredCount >= 27);

  // Unlisted test file in a temp test directory must fail validation
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "bqa-manifest-"));
  try {
    fs.writeFileSync(path.join(tmpDir, "a.test.mjs"), "", "utf8");
    fs.writeFileSync(path.join(tmpDir, "rogue.test.mjs"), "", "utf8");
    const mPath = path.join(tmpDir, "manifest.json");
    fs.writeFileSync(mPath, JSON.stringify({ schemaVersion: 1, required: ["a.test.mjs"], excluded: [] }), "utf8");
    const bad = validateTestManifest({ testDir: tmpDir, manifestPath: mPath });
    assert.equal(bad.ok, false);
    assert.ok(bad.errors.some((e) => e.includes("rogue.test.mjs")));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // Synthetic TAP output with a silent skip triggers coverageLost: true
  const skippedTap = [
    "TAP version 13",
    "ok 1 - real test",
    "ok 2 - silently skipped test # SKIP",
    "1..2",
    "# tests 2",
    "# pass 1",
    "# fail 0",
    "# skipped 1",
  ].join("\n");
  const parsedSkip = parseTapForSkips(skippedTap);
  assert.equal(parsedSkip.coverageLost, true);
  assert.equal(parsedSkip.skipped, 1);

  const cleanTap = [
    "TAP version 13",
    "ok 1 - first",
    "ok 2 - second",
    "1..2",
    "# tests 2",
    "# pass 2",
    "# fail 0",
    "# skipped 0",
    "# todo 0",
  ].join("\n");
  const parsedClean = parseTapForSkips(cleanTap);
  assert.equal(parsedClean.coverageLost, false);
  assert.equal(parsedClean.passed, 2);
});
