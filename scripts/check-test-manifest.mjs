#!/usr/bin/env node
/**
 * CI Anti-Silent-Skip Test Manifest Gate (`coverage_lost`) (v0.4.0).
 *
 * Conceptually informed by bsafdi/axionMultiPhysics (BSD-3-Clause) anti-silent-skip
 * CI test inventory. Every `test/*.test.mjs` file must be explicitly accounted for
 * in `test/manifest.json` (`required` or `excluded` with reason), and any skipped
 * test during `run` fails closed with `coverage_lost`.
 *
 * Usage:
 *   node scripts/check-test-manifest.mjs check
 *   node scripts/check-test-manifest.mjs run
 */

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parseStrictJson } from "../lib/core/diagnostics.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DEFAULT_TEST_DIR = path.join(ROOT, "test");
const DEFAULT_MANIFEST_PATH = path.join(DEFAULT_TEST_DIR, "manifest.json");

export function validateTestManifest({
  testDir = DEFAULT_TEST_DIR,
  manifestPath = DEFAULT_MANIFEST_PATH,
} = {}) {
  const manifest = parseStrictJson(fs.readFileSync(manifestPath, "utf8"), { requireObject: true });
  const errors = [];
  if (manifest.schemaVersion !== 1) errors.push("Unsupported manifest schemaVersion (expected 1).");
  if (!Array.isArray(manifest.required)) errors.push("manifest.required must be an array.");
  if (!Array.isArray(manifest.excluded)) errors.push("manifest.excluded must be an array.");

  const onDisk = new Set(
    fs.readdirSync(testDir)
      .filter((name) => name.endsWith(".test.mjs"))
      .sort(),
  );

  const seen = new Set();
  const requiredFiles = [];
  for (const name of manifest.required ?? []) {
    if (typeof name !== "string" || !name.endsWith(".test.mjs")) {
      errors.push(`Invalid required entry: ${JSON.stringify(name)}`);
      continue;
    }
    if (seen.has(name)) errors.push(`Duplicate test manifest entry: ${name}`);
    seen.add(name);
    if (!onDisk.has(name)) errors.push(`Required test file missing on disk: test/${name}`);
    else requiredFiles.push(name);
  }

  for (const entry of manifest.excluded ?? []) {
    if (!entry || typeof entry.file !== "string" || typeof entry.reason !== "string" || !entry.reason.trim()) {
      errors.push(`Invalid excluded entry (requires file and non-empty reason): ${JSON.stringify(entry)}`);
      continue;
    }
    if (seen.has(entry.file)) errors.push(`Test listed in both required and excluded: ${entry.file}`);
    seen.add(entry.file);
    if (!onDisk.has(entry.file)) errors.push(`Excluded test file missing on disk: test/${entry.file}`);
  }

  for (const diskFile of onDisk) {
    if (!seen.has(diskFile)) {
      errors.push(`Unlisted test file on disk (add to test/manifest.json required or excluded): test/${diskFile}`);
    }
  }

  return {
    ok: errors.length === 0,
    requiredCount: requiredFiles.length,
    excludedCount: (manifest.excluded ?? []).length,
    requiredFiles,
    errors,
  };
}

export function parseTapForSkips(tapText) {
  const lines = String(tapText ?? "").replace(/\r\n/g, "\n").split("\n");
  let passed = 0;
  let failed = 0;
  let skipped = 0;
  let todo = 0;
  const skippedLines = [];
  const failedLines = [];

  for (const line of lines) {
    // Match top-level and subtest TAP test-point lines: `ok 1 - name` / `not ok 2 - name`
    const m = line.match(/^\s*(not ok|ok)\s+\d+\s+-\s+(.*)$/);
    if (!m) continue;
    const status = m[1];
    const body = m[2];
    if (/#\s*SKIP\b/i.test(body)) {
      skipped++;
      skippedLines.push(line.trim());
    } else if (/#\s*TODO\b/i.test(body)) {
      todo++;
      skippedLines.push(line.trim());
    } else if (status === "ok") {
      passed++;
    } else {
      failed++;
      failedLines.push(line.trim());
    }
  }

  // Also cross-check Node's TAP summary comments (`# skipped N`, `# todo N`, `# fail N`, `# tests N`).
  let summaryTests = null;
  let summarySkipped = null;
  let summaryTodo = null;
  let summaryFail = null;
  for (const line of lines) {
    const mt = line.match(/^#\s+tests\s+(\d+)\s*$/);
    if (mt) summaryTests = Number(mt[1]);
    const ms = line.match(/^#\s+skipped\s+(\d+)\s*$/);
    if (ms) summarySkipped = Number(ms[1]);
    const md = line.match(/^#\s+todo\s+(\d+)\s*$/);
    if (md) summaryTodo = Number(md[1]);
    const mf = line.match(/^#\s+fail\s+(\d+)\s*$/);
    if (mf) summaryFail = Number(mf[1]);
  }

  const effectiveSkipped = Math.max(skipped, summarySkipped ?? 0);
  const effectiveTodo = Math.max(todo, summaryTodo ?? 0);
  const effectiveFail = Math.max(failed, summaryFail ?? 0);
  const effectiveTests = summaryTests ?? (passed + failed + skipped + todo);

  return {
    tests: effectiveTests,
    passed,
    failed: effectiveFail,
    skipped: effectiveSkipped,
    todo: effectiveTodo,
    coverageLost: effectiveSkipped > 0 || effectiveTodo > 0 || effectiveTests === 0,
    skippedLines,
    failedLines,
  };
}

export function runManifestTests({
  testDir = DEFAULT_TEST_DIR,
  manifestPath = DEFAULT_MANIFEST_PATH,
} = {}) {
  const check = validateTestManifest({ testDir, manifestPath });
  if (!check.ok) {
    return { ok: false, reason: "manifest_invalid", check };
  }
  const absFiles = check.requiredFiles.map((f) => path.join(testDir, f));
  const proc = spawnSync(process.execPath, ["--test", "--test-reporter=tap", ...absFiles], {
    cwd: ROOT,
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
    timeout: 240_000,
  });
  if (proc.error) throw proc.error;
  const tap = parseTapForSkips(proc.stdout);
  const ok = proc.status === 0 && tap.failed === 0 && !tap.coverageLost;
  return {
    ok,
    reason: !ok
      ? (tap.coverageLost ? "coverage_lost" : "test_failure")
      : "ok",
    exitStatus: proc.status,
    requiredFiles: check.requiredCount,
    excludedFiles: check.excludedCount,
    tap,
    stderr: proc.stderr?.trim() || "",
  };
}

function main() {
  const mode = process.argv[2] || "check";
  if (mode === "check") {
    const res = validateTestManifest();
    console.log(JSON.stringify(res, null, 2));
    if (!res.ok) process.exit(1);
    return;
  }
  if (mode === "run") {
    const res = runManifestTests();
    console.log(JSON.stringify({
      ok: res.ok,
      reason: res.reason,
      requiredFiles: res.requiredFiles,
      excludedFiles: res.excludedFiles,
      tests: res.tap?.tests ?? 0,
      failed: res.tap?.failed ?? 0,
      skipped: res.tap?.skipped ?? 0,
      todo: res.tap?.todo ?? 0,
      coverageLost: res.tap?.coverageLost ?? false,
      ...(res.tap?.skippedLines?.length ? { skippedLines: res.tap.skippedLines } : {}),
      ...(res.tap?.failedLines?.length ? { failedLines: res.tap.failedLines } : {}),
      ...(res.check?.errors?.length ? { manifestErrors: res.check.errors } : {}),
    }, null, 2));
    if (!res.ok) {
      if (res.stderr) console.error(res.stderr);
      process.exit(1);
    }
    return;
  }
  console.error("Usage: node scripts/check-test-manifest.mjs <check|run>");
  process.exit(1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  main();
}
