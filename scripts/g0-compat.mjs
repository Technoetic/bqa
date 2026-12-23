#!/usr/bin/env node
/**
 * G0 3-Tier Compatibility Gate + Refusal Corpus + Monotonically Shrinking Masks (v0.4.0).
 *
 * Conceptually informed by bsafdi/axionMultiPhysics (BSD-3-Clause) G0 3-tier
 * baseline/refusal/mask-shrinking gate. Clean-room JavaScript implementation.
 *
 * Usage:
 *   node scripts/g0-compat.mjs check
 *   node scripts/g0-compat.mjs record [--allow-new-masks]
 */

import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  BQA_ENGINE_VERSION,
  BqaError,
  parseStrictJson,
  canonicalJsonStringify,
} from "../lib/core/index.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const CLI_PATH = path.join(ROOT, "scripts", "barcode-bqa.mjs");
const DEFAULT_CORPUS_PATH = path.join(ROOT, "test", "compat", "corpus.json");
const DEFAULT_MASKS_PATH = path.join(ROOT, "test", "compat", "masks.json");
const DEFAULT_BASELINE_PATH = path.join(ROOT, "test", "compat", "baseline.json");

const ALLOWED_MASK_CATEGORIES = new Set(["timing", "run_identity"]);

function sha256Buffer(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

export function validateMaskPolicy(masksDoc, previousMaskKeys = null, { allowNewMasks = false } = {}) {
  if (!masksDoc || typeof masksDoc !== "object" || !Array.isArray(masksDoc.allowedMasks)) {
    throw new BqaError("compat.mask_expansion_forbidden", "masks.json must contain an allowedMasks array.", {
      where: "/allowedMasks",
    });
  }
  const forbidden = new Set(Array.isArray(masksDoc.forbiddenKeys) ? masksDoc.forbiddenKeys : []);
  const allowedKeys = new Set();
  for (let i = 0; i < masksDoc.allowedMasks.length; i++) {
    const entry = masksDoc.allowedMasks[i];
    if (!entry || typeof entry.key !== "string" || !entry.key) {
      throw new BqaError("compat.mask_expansion_forbidden", `Invalid mask entry at index ${i}.`, {
        where: `/allowedMasks/${i}`,
      });
    }
    if (!ALLOWED_MASK_CATEGORIES.has(entry.category)) {
      throw new BqaError(
        "compat.mask_expansion_forbidden",
        `Mask '${entry.key}' has forbidden category '${entry.category}' (only timing or run_identity allowed).`,
        { where: `/allowedMasks/${i}/category` },
      );
    }
    if (forbidden.has(entry.key)) {
      throw new BqaError(
        "compat.mask_expansion_forbidden",
        `Mask '${entry.key}' targets a forbidden physics/approval/digest key.`,
        { where: `/allowedMasks/${i}/key` },
      );
    }
    allowedKeys.add(entry.key);
  }

  if (Array.isArray(previousMaskKeys) && !allowNewMasks) {
    const prevSet = new Set(previousMaskKeys);
    for (const k of allowedKeys) {
      if (!prevSet.has(k)) {
        throw new BqaError(
          "compat.mask_expansion_forbidden",
          `Mask list expanded with new key '${k}' without --allow-new-masks.`,
          {
            where: "/allowedMasks",
            hint: "Masks may only shrink unless --allow-new-masks is passed in an explicit reviewed commit.",
            details: { addedKey: k },
          },
        );
      }
    }
  }

  return { allowedKeys, forbidden };
}

function normalizeStringVersion(str) {
  return String(str).replace(/\r\n/g, "\n").split(BQA_ENGINE_VERSION).join("<BQA_ENGINE_VERSION>");
}

function normalizeJsonValue(value, allowedKeys, usedKeys, keyName = null, depth = 0) {
  if (typeof value === "string") {
    if (depth === 1 && keyName === "version" && /^\d+\.\d+\.\d+/.test(value) && value !== BQA_ENGINE_VERSION) {
      throw new BqaError(
        "compat.baseline_mismatch",
        `Observed top-level version '${value}' does not match live BQA_ENGINE_VERSION '${BQA_ENGINE_VERSION}'.`,
        { where: `/${keyName}` },
      );
    }
    if (keyName === "encoderVersion" && value.startsWith("mes-barcode-bqa@") && value !== `mes-barcode-bqa@${BQA_ENGINE_VERSION}`) {
      throw new BqaError(
        "compat.baseline_mismatch",
        `Observed encoderVersion '${value}' does not match live BQA_ENGINE_VERSION '${BQA_ENGINE_VERSION}'.`,
        { where: `/${keyName}` },
      );
    }
    return normalizeStringVersion(value);
  }
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) {
    return value.map((item) => normalizeJsonValue(item, allowedKeys, usedKeys, null, depth + 1));
  }
  const out = {};
  for (const k of Object.keys(value)) {
    if (allowedKeys.has(k)) {
      usedKeys.add(k);
      out[k] = "<MASKED>";
    } else {
      out[k] = normalizeJsonValue(value[k], allowedKeys, usedKeys, k, depth + 1);
    }
  }
  return out;
}

function runCliInvocation(spec, { outDir = null, fixturePath = null } = {}) {
  const args = spec.args.map((a) => {
    let s = a;
    if (outDir !== null) s = s.replaceAll("{OUT}", outDir);
    if (fixturePath !== null) s = s.replaceAll("{FIXTURE}", fixturePath);
    return s;
  });
  const env = { ...process.env };
  delete env.BQA_TEST_FAULT;
  if (spec.env) {
    for (const [k, v] of Object.entries(spec.env)) env[k] = String(v);
  }
  const proc = spawnSync(process.execPath, [CLI_PATH, ...args], {
    cwd: ROOT,
    env,
    maxBuffer: 16 * 1024 * 1024,
    timeout: 60_000,
  });
  if (proc.error) throw proc.error;
  return {
    status: proc.status ?? -1,
    stdoutBuf: proc.stdout ?? Buffer.alloc(0),
    stderrBuf: proc.stderr ?? Buffer.alloc(0),
    stdout: (proc.stdout ?? Buffer.alloc(0)).toString("utf8"),
    stderr: (proc.stderr ?? Buffer.alloc(0)).toString("utf8"),
  };
}

function executeTierA(spec, allowedKeys, usedKeys) {
  const tmpDir = spec.fixtureJson ? fs.mkdtempSync(path.join(os.tmpdir(), "bqa-g0-a-")) : null;
  try {
    let fixturePath = null;
    if (spec.fixtureJson) {
      fixturePath = path.join(tmpDir, "fixture.json");
      fs.writeFileSync(fixturePath, spec.fixtureJson, "utf8");
    }
    const run = runCliInvocation(spec, { fixturePath });
    if (run.status !== spec.expectStatus) {
      throw new BqaError(
        "compat.baseline_mismatch",
        `Tier A case '${spec.id}' exited with status ${run.status}, expected ${spec.expectStatus}.`,
        {
          where: `/cases/${spec.id}/status`,
          details: { observed: run.status, expected: spec.expectStatus, stderr: run.stderr.slice(0, 400) },
        },
      );
    }
    const streamText = spec.stream === "stderr" ? run.stderr : run.stdout;
    for (const needle of spec.assertContains ?? []) {
      if (!streamText.includes(needle)) {
        throw new BqaError(
          "compat.baseline_mismatch",
          `Tier A case '${spec.id}' output missing required assertion '${needle}'.`,
          { where: `/cases/${spec.id}/output` },
        );
      }
    }
    let normalized;
    if (spec.format === "json") {
      const parsed = parseStrictJson(streamText, { requireObject: false });
      const clean = normalizeJsonValue(parsed, allowedKeys, usedKeys);
      normalized = canonicalJsonStringify(clean, 2);
    } else {
      normalized = normalizeStringVersion(streamText);
    }
    return {
      tier: "A",
      status: run.status,
      stream: spec.stream === "stderr" ? "stderr" : "stdout",
      format: spec.format,
      sha256: sha256Buffer(Buffer.from(normalized, "utf8")),
      snapshot: normalized,
    };
  } finally {
    if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function executeTierB(spec, allowedKeys, usedKeys) {
  const baseTmp = fs.mkdtempSync(path.join(os.tmpdir(), "bqa-g0-b-"));
  const shortDir = path.join(baseTmp, "a");
  const longDir = path.join(baseTmp, "longer_path_length_reproducibility_check_dir");
  fs.mkdirSync(shortDir, { recursive: true });
  fs.mkdirSync(longDir, { recursive: true });
  try {
    const capture = (dir) => {
      const run = runCliInvocation(spec, { outDir: dir });
      if (run.status !== spec.expectStatus) {
        throw new BqaError(
          "compat.baseline_mismatch",
          `Tier B case '${spec.id}' exited with status ${run.status}, expected ${spec.expectStatus}.`,
          { where: `/cases/${spec.id}/status`, details: { stderr: run.stderr.slice(0, 400) } },
        );
      }
      let stdoutSha256;
      if (spec.format === "json") {
        const parsed = parseStrictJson(run.stdout, { requireObject: false });
        const clean = normalizeJsonValue(parsed, allowedKeys, usedKeys);
        stdoutSha256 = sha256Buffer(Buffer.from(canonicalJsonStringify(clean, 2), "utf8"));
      } else {
        stdoutSha256 = sha256Buffer(run.stdoutBuf);
      }
      const artifacts = {};
      for (const rel of spec.artifacts ?? []) {
        const abs = path.join(dir, rel);
        if (!fs.existsSync(abs)) {
          throw new BqaError(
            "compat.baseline_mismatch",
            `Tier B case '${spec.id}' did not emit expected artifact '${rel}'.`,
            { where: `/cases/${spec.id}/artifacts/${rel}` },
          );
        }
        const buf = fs.readFileSync(abs);
        artifacts[rel] = { bytes: buf.length, sha256: sha256Buffer(buf) };
      }
      return { status: run.status, stdoutSha256, artifacts };
    };

    const run1 = capture(shortDir);
    const run2 = capture(longDir);
    if (run1.stdoutSha256 !== run2.stdoutSha256) {
      throw new BqaError(
        "compat.non_reproducible",
        `Tier B case '${spec.id}' stdout changed across different output directory path lengths.`,
        {
          where: `/cases/${spec.id}/stdoutSha256`,
          details: { shortDirSha256: run1.stdoutSha256, longDirSha256: run2.stdoutSha256 },
        },
      );
    }
    for (const rel of spec.artifacts ?? []) {
      if (run1.artifacts[rel].sha256 !== run2.artifacts[rel].sha256) {
        throw new BqaError(
          "compat.non_reproducible",
          `Tier B case '${spec.id}' artifact '${rel}' bytes changed across two runs.`,
          {
            where: `/cases/${spec.id}/artifacts/${rel}`,
            details: { run1: run1.artifacts[rel], run2: run2.artifacts[rel] },
          },
        );
      }
    }

    return {
      tier: "B",
      status: run1.status,
      format: spec.format,
      stdoutSha256: run1.stdoutSha256,
      artifacts: run1.artifacts,
    };
  } finally {
    fs.rmSync(baseTmp, { recursive: true, force: true });
  }
}

function executeTierC(spec, allowedKeys, usedKeys) {
  const run = runCliInvocation(spec);
  if (run.status !== spec.expectStatus) {
    throw new BqaError(
      "compat.baseline_mismatch",
      `Tier C case '${spec.id}' exited with status ${run.status}, expected ${spec.expectStatus}.`,
      { where: `/cases/${spec.id}/status`, details: { stderr: run.stderr.slice(0, 400) } },
    );
  }
  const parsed = parseStrictJson(run.stdout, { requireObject: false });
  const clean = normalizeJsonValue(parsed, allowedKeys, usedKeys);
  return {
    tier: "C",
    status: run.status,
    absTol: spec.absTol ?? 1e-6,
    relTol: spec.relTol ?? 1e-4,
    data: clean,
  };
}

export function compareTierCValues(actual, expected, { absTol = 1e-6, relTol = 1e-4, pointer = "" } = {}) {
  if (expected === null || actual === null) {
    if (actual !== expected) return `${pointer || "/"}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`;
    return null;
  }
  if (typeof expected === "number" && typeof actual === "number") {
    if (Number.isInteger(expected) && Number.isInteger(actual)) {
      if (actual !== expected) return `${pointer || "/"}: integer mismatch expected ${expected}, got ${actual}`;
      return null;
    }
    const diff = Math.abs(actual - expected);
    const limit = Math.max(absTol, relTol * Math.abs(expected));
    if (diff > limit) {
      return `${pointer || "/"}: float diff ${diff} exceeds tolerance ${limit} (expected ${expected}, got ${actual})`;
    }
    return null;
  }
  if (typeof expected !== typeof actual) {
    return `${pointer || "/"}: type mismatch expected ${typeof expected}, got ${typeof actual}`;
  }
  if (typeof expected !== "object") {
    if (actual !== expected) return `${pointer || "/"}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`;
    return null;
  }
  if (Array.isArray(expected) !== Array.isArray(actual)) {
    return `${pointer || "/"}: array/object shape mismatch`;
  }
  if (Array.isArray(expected)) {
    if (actual.length !== expected.length) {
      return `${pointer || "/"}: array length expected ${expected.length}, got ${actual.length}`;
    }
    for (let i = 0; i < expected.length; i++) {
      const err = compareTierCValues(actual[i], expected[i], { absTol, relTol, pointer: `${pointer}/${i}` });
      if (err) return err;
    }
    return null;
  }
  const expKeys = Object.keys(expected);
  const actKeys = Object.keys(actual);
  if (expKeys.length !== actKeys.length || expKeys.some((k, i) => k !== actKeys[i])) {
    return `${pointer || "/"}: object keys/order mismatch expected [${expKeys.join(",")}], got [${actKeys.join(",")}]`;
  }
  for (const k of expKeys) {
    const err = compareTierCValues(actual[k], expected[k], { absTol, relTol, pointer: `${pointer}/${k}` });
    if (err) return err;
  }
  return null;
}

export function runG0Compat({
  mode = "check",
  allowNewMasks = false,
  corpusPath = DEFAULT_CORPUS_PATH,
  masksPath = DEFAULT_MASKS_PATH,
  baselinePath = DEFAULT_BASELINE_PATH,
} = {}) {
  const corpus = parseStrictJson(fs.readFileSync(corpusPath, "utf8"), { requireObject: true });
  const masksDoc = parseStrictJson(fs.readFileSync(masksPath, "utf8"), { requireObject: true });
  const existingBaseline = fs.existsSync(baselinePath)
    ? parseStrictJson(fs.readFileSync(baselinePath, "utf8"), { requireObject: true })
    : null;

  const prevMaskKeys = existingBaseline?.allowedMaskKeys ?? null;
  const { allowedKeys } = validateMaskPolicy(masksDoc, prevMaskKeys, { allowNewMasks });

  const usedKeys = new Set();
  const observed = {};
  const counts = { A: 0, B: 0, C: 0, refusals: 0 };

  for (const spec of corpus.cases) {
    if (spec.tier === "A") {
      observed[spec.id] = executeTierA(spec, allowedKeys, usedKeys);
      counts.A++;
      if (spec.refusal) counts.refusals++;
    } else if (spec.tier === "B") {
      observed[spec.id] = executeTierB(spec, allowedKeys, usedKeys);
      counts.B++;
    } else if (spec.tier === "C") {
      observed[spec.id] = executeTierC(spec, allowedKeys, usedKeys);
      counts.C++;
    } else {
      throw new BqaError("input.invalid_option", `Unknown G0 tier '${spec.tier}' for case '${spec.id}'.`, {
        where: `/cases/${spec.id}/tier`,
      });
    }
  }

  const sortedAllowedMaskKeys = [...allowedKeys].sort();
  const sortedUsedMaskKeys = [...usedKeys].sort();
  const unusedMaskKeys = sortedAllowedMaskKeys.filter((k) => !usedKeys.has(k));

  if (mode === "record") {
    const sortedCases = {};
    for (const id of Object.keys(observed).sort()) {
      sortedCases[id] = observed[id];
    }
    const baseline = {
      schemaVersion: 1,
      engineVersionAtRecord: "<BQA_ENGINE_VERSION>",
      allowedMaskKeys: sortedAllowedMaskKeys,
      usedMaskKeys: sortedUsedMaskKeys,
      cases: sortedCases,
    };
    fs.writeFileSync(baselinePath, `${JSON.stringify(baseline, null, 2)}\n`, "utf8");
    return {
      ok: true,
      mode: "record",
      counts,
      allowedMaskKeys: sortedAllowedMaskKeys,
      usedMaskKeys: sortedUsedMaskKeys,
      unusedMaskKeys,
      baselinePath,
    };
  }

  if (!existingBaseline) {
    throw new BqaError(
      "compat.baseline_mismatch",
      `Missing G0 baseline at ${baselinePath}. Run \`node scripts/g0-compat.mjs record --allow-new-masks\`.`,
      { where: "/baseline" },
    );
  }

  const failures = [];
  const baseCases = existingBaseline.cases || {};
  for (const spec of corpus.cases) {
    const exp = baseCases[spec.id];
    const act = observed[spec.id];
    if (!exp) {
      failures.push(`${spec.id}: missing from baseline.json`);
      continue;
    }
    if (spec.tier === "A") {
      if (act.status !== exp.status || act.sha256 !== exp.sha256) {
        failures.push(`${spec.id} (Tier A): sha256/status mismatch (expected ${exp.sha256.slice(0, 12)}, got ${act.sha256.slice(0, 12)})`);
      }
    } else if (spec.tier === "B") {
      if (act.status !== exp.status || act.stdoutSha256 !== exp.stdoutSha256) {
        failures.push(`${spec.id} (Tier B): stdout digest mismatch`);
      }
      for (const rel of spec.artifacts ?? []) {
        const expArt = exp.artifacts?.[rel];
        const actArt = act.artifacts?.[rel];
        if (!expArt || !actArt || expArt.sha256 !== actArt.sha256 || expArt.bytes !== actArt.bytes) {
          failures.push(`${spec.id} (Tier B): artifact '${rel}' digest mismatch`);
        }
      }
    } else if (spec.tier === "C") {
      const diff = compareTierCValues(act.data, exp.data, {
        absTol: spec.absTol ?? 1e-6,
        relTol: spec.relTol ?? 1e-4,
      });
      if (diff) failures.push(`${spec.id} (Tier C): ${diff}`);
    }
  }

  for (const id of Object.keys(baseCases)) {
    if (!Object.prototype.hasOwnProperty.call(observed, id)) {
      failures.push(`${id}: present in baseline.json but removed from corpus.json`);
    }
  }

  if (failures.length > 0) {
    throw new BqaError("compat.baseline_mismatch", `G0 compatibility gate failed with ${failures.length} mismatch(es).`, {
      where: "/compat",
      details: { failures },
    });
  }

  return {
    ok: true,
    mode: "check",
    engineVersion: BQA_ENGINE_VERSION,
    counts,
    allowedMaskKeys: sortedAllowedMaskKeys,
    usedMaskKeys: sortedUsedMaskKeys,
    unusedMaskKeys,
  };
}

function main() {
  const args = process.argv.slice(2);
  const mode = args[0] || "check";
  if (mode !== "check" && mode !== "record") {
    console.error("Usage: node scripts/g0-compat.mjs <check|record> [--allow-new-masks]");
    process.exit(1);
  }
  const allowNewMasks = args.includes("--allow-new-masks");
  const report = runG0Compat({ mode, allowNewMasks });
  console.log(JSON.stringify(report, null, 2));
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  try {
    main();
  } catch (err) {
    console.error(JSON.stringify({
      ok: false,
      code: err instanceof BqaError ? err.code : "compat.baseline_mismatch",
      message: err.message,
      where: err.where ?? "/compat",
      hint: err.hint ?? null,
      details: err.details ?? null,
    }, null, 2));
    process.exit(1);
  }
}
