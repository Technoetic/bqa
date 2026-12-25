#!/usr/bin/env node
/**
 * Prescribed-Before-Execution Benchmark Harness (v0.4.0).
 *
 * Conceptually informed by bsafdi/axionMultiPhysics (BSD-3-Clause) prescribed
 * benchmark specs, SHA-256 input pinning, separated evidence columns, and
 * strict `--quick` -> SMOKE status isolation. Clean-room JavaScript implementation.
 *
 * Usage:
 *   node scripts/bench-runner.mjs list
 *   node scripts/bench-runner.mjs show <case-id>
 *   node scripts/bench-runner.mjs run [case-id | --all] [--quick] [--out <dir>]
 *   node scripts/bench-runner.mjs report <dir>
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as B from "../lib/core/index.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DEFAULT_CASES_DIR = path.join(ROOT, "benchmarks", "cases");

export const EVIDENCE_COLUMNS = Object.freeze([
  "self_consistency",
  "synthetic_stress",
  "cross_code",
  "field_instrument",
]);

function sha256File(absPath) {
  return crypto.createHash("sha256").update(fs.readFileSync(absPath)).digest("hex");
}

export function loadBenchmarkCases(casesDir = DEFAULT_CASES_DIR) {
  if (!fs.existsSync(casesDir)) return [];
  const files = fs.readdirSync(casesDir).filter((f) => f.endsWith(".json")).sort();
  return files.map((file) => {
    const abs = path.join(casesDir, file);
    const spec = B.parseStrictJson(fs.readFileSync(abs, "utf8"), { requireObject: true });
    if (!EVIDENCE_COLUMNS.includes(spec.evidenceColumn)) {
      throw new B.BqaError("input.invalid_option", `Invalid evidenceColumn '${spec.evidenceColumn}' in ${file}`, {
        where: "/evidenceColumn",
      });
    }
    return { ...spec, _file: path.relative(ROOT, abs) };
  });
}

export function verifyPinnedInputs(spec, rootDir = ROOT) {
  const verified = [];
  for (let i = 0; i < (spec.inputs ?? []).length; i++) {
    const inp = spec.inputs[i];
    const abs = path.resolve(rootDir, inp.path);
    if (!fs.existsSync(abs)) {
      throw new B.BqaError("compat.baseline_mismatch", `Pinned benchmark input missing: ${inp.path}`, {
        where: `/inputs/${i}/path`,
        details: { caseId: spec.id, path: inp.path },
      });
    }
    const actualSha = sha256File(abs);
    if (actualSha !== inp.sha256) {
      throw new B.BqaError(
        "compat.baseline_mismatch",
        `Pinned input SHA-256 mismatch for '${inp.path}' in case '${spec.id}'.`,
        {
          where: `/inputs/${i}/sha256`,
          hint: "Restore the pinned input fixture or update the benchmark case SHA-256 in a reviewed commit.",
          details: { expected: inp.sha256, actual: actualSha, path: inp.path },
        },
      );
    }
    verified.push({ path: inp.path, sha256: actualSha, matched: true });
  }
  return verified;
}

async function runRoundtripMatrix(spec, quick) {
  await B.prepareOfflineReader();
  const list = quick
    ? spec.params.cases.slice(0, spec.params.quickLimit ?? 3)
    : spec.params.cases;
  let approved = 0;
  let misreads = 0;
  for (const item of list) {
    const res = await B.validateAndApproveLabel({ ...item, renderSvg: false, renderPng: false });
    if (res.approved) approved++;
    else misreads++;
  }
  const approvedRate = list.length > 0 ? Number((approved / list.length).toFixed(4)) : 0;
  const failures = [];
  if (misreads > (spec.acceptance.maxMisreads ?? 0)) failures.push(`misreads=${misreads}`);
  if (!quick && approvedRate < (spec.acceptance.minApprovedRate ?? 1.0)) {
    failures.push(`approvedRate=${approvedRate} < ${spec.acceptance.minApprovedRate}`);
  }
  return {
    metrics: { total: list.length, approved, misreads, approvedRate },
    failures,
  };
}

async function runStress13Axis(spec, quick) {
  await B.prepareOfflineReader();
  const symbologies = quick ? (spec.params.quickSymbologies ?? ["CODE128"]) : spec.params.symbologies;
  const dotsList = quick ? (spec.params.quickModuleDots ?? [3]) : spec.params.moduleDots;
  const payloads = quick ? (spec.params.quickPayloads ?? ["AB1234"]) : spec.params.payloads;
  const labelSpecId = spec.params.labelSpecId ?? "70x50";

  let cleanTotal = 0;
  let cleanMisses = 0;
  let degradedTotal = 0;
  let degradedCorrect = 0;
  let misreads = 0;

  for (const symbology of symbologies) {
    for (const moduleDots of dotsList) {
      for (const payload of payloads) {
        const res = await B.validateAndApproveLabel({ symbology, moduleDots, payload, labelSpecId, renderSvg: false, renderPng: false });
        if (!res.approved) {
          cleanMisses++;
          continue;
        }
        const { bitmap, widthDots: width, heightDots: height } = res.artifact;
        const refBytes = new TextEncoder().encode(payload);
        const cleanGray = B.toGray255(bitmap);
        const cleanHit = await B.runVisionCascade({ gray: cleanGray, width, height, budgetMs: 200 });
        cleanTotal++;
        const cleanExact = cleanHit.ok && cleanHit.kind === symbology && cleanHit.text === payload &&
          cleanHit.bytes?.length === refBytes.length && cleanHit.bytes.every((b, idx) => b === refBytes[idx]);
        if (!cleanHit.ok) cleanMisses++;
        else if (!cleanExact) misreads++;

        const suite = B.buildDegradationSuite(bitmap, width, height);
        for (const deg of suite) {
          const hit = await B.runVisionCascade({ gray: deg.image, width, height, budgetMs: 200 });
          degradedTotal++;
          const exact = hit.ok && hit.kind === symbology && hit.text === payload &&
            hit.bytes?.length === refBytes.length && hit.bytes.every((b, idx) => b === refBytes[idx]);
          if (hit.ok && exact) degradedCorrect++;
          else if (hit.ok && !exact) misreads++;
        }
      }
    }
  }

  const degradedReadRate = degradedTotal > 0 ? Number((degradedCorrect / degradedTotal).toFixed(4)) : 0;
  const failures = [];
  if (cleanMisses > (spec.acceptance.maxCleanMisses ?? 0)) failures.push(`cleanMisses=${cleanMisses}`);
  if (misreads > (spec.acceptance.maxMisreads ?? 0)) failures.push(`misreads=${misreads}`);
  if (!quick && degradedReadRate < (spec.acceptance.minDegradedReadRate ?? 0.8)) {
    failures.push(`degradedReadRate=${degradedReadRate} < ${spec.acceptance.minDegradedReadRate}`);
  }
  return {
    metrics: { cleanTotal, cleanMisses, degradedTotal, degradedCorrect, degradedReadRate, misreads },
    failures,
  };
}

async function runBreakdownSweep(spec, quick) {
  await B.prepareOfflineReader();
  const p = spec.params;
  const approved = await B.validateAndApproveLabel({
    payload: p.payload,
    symbology: p.symbology,
    printerProfileId: p.printerProfileId,
    labelSpecId: p.labelSpecId,
    moduleDots: p.moduleDots,
    renderSvg: false,
  });
  if (!approved.approved) {
    return { metrics: { approved: false }, failures: [`approval_failed:${approved.reasonCodes.join(",")}`] };
  }
  const axes = quick ? (p.quickAxes ?? p.axes.slice(0, 2)) : p.axes;
  const framesPerPoint = quick ? (p.quickFramesPerPoint ?? 2) : p.framesPerPoint;
  const report = await B.runBreakdownSuite(approved.artifact, {
    axes,
    framesPerPoint,
    seed: p.seed ?? 42,
    valueOverrides: p.valueOverrides,
    budgetMs: 1000,
  });
  const thresholds = {};
  const failures = [];
  if (report.misreads > (spec.acceptance.maxMisreads ?? 0)) failures.push(`misreads=${report.misreads}`);
  for (const name of axes) {
    const val = report.axes[name]?.breakdown?.value ?? null;
    thresholds[name] = val;
    if (!quick && spec.acceptance.floors?.[name]) {
      const floor = spec.acceptance.floors[name];
      if (val == null) failures.push(`${name}:no_breakdown_value`);
      else if (floor.direction === "min" && val < floor.limit) failures.push(`${name}:${val}<${floor.limit}`);
      else if (floor.direction === "max" && val > floor.limit) failures.push(`${name}:${val}>${floor.limit}`);
    }
  }
  return {
    metrics: { totalFrames: report.totalFrames, misreads: report.misreads, axesEvaluated: axes.length, thresholds },
    failures,
  };
}

function sameByAi(a, b) {
  const ea = Object.entries(a ?? {}).sort(([x], [y]) => x.localeCompare(y));
  const eb = Object.entries(b ?? {}).sort(([x], [y]) => x.localeCompare(y));
  return JSON.stringify(ea) === JSON.stringify(eb);
}

async function runDigitalLinkOffline(spec, quick, rootDir = ROOT) {
  const fixture = B.parseStrictJson(
    fs.readFileSync(path.resolve(rootDir, spec.params.fixturePath), "utf8"),
    { requireObject: true },
  );
  const subset = quick ? fixture.cases.slice(0, spec.params.quickLimit ?? 8) : fixture.cases;
  let verifiedVerdicts = 0;
  const failures = [];
  for (const c of subset) {
    const r = B.parseGs1DigitalLink(c.input, c.options ?? {});
    if (r.resolverCalled !== false || r.offlineFirst !== true) {
      failures.push(`${c.id}:offline_contract_violated`);
      continue;
    }
    if (c.expect.ok) {
      if (!r.ok || (c.expect.byAi && !sameByAi(r.byAi, c.expect.byAi))) {
        failures.push(`${c.id}:mismatch`);
        continue;
      }
      const uri = B.buildGs1DigitalLink(r.canonicalElementString);
      const back = B.parseGs1DigitalLink(uri);
      if (!back.ok || !sameByAi(back.byAi, r.byAi)) {
        failures.push(`${c.id}:roundtrip_mismatch`);
        continue;
      }
    } else if (r.ok || r.code !== c.expect.code) {
      failures.push(`${c.id}:refusal_mismatch`);
      continue;
    }
    verifiedVerdicts++;
  }
  if (!quick && verifiedVerdicts < (spec.acceptance.minVerifiedVerdicts ?? subset.length)) {
    failures.push(`verifiedVerdicts=${verifiedVerdicts} < ${spec.acceptance.minVerifiedVerdicts}`);
  }
  return {
    metrics: { cases: subset.length, verifiedVerdicts, networkCalls: 0 },
    failures,
  };
}

function parseGs1ForOracle(scan, options) {
  try {
    const { fields } = B.parseGs1ElementString(scan, options);
    return { ai: fields.map(({ ai, value }) => `(${ai})${value}`).join("") };
  } catch (err) {
    if (!(err instanceof Error) || !err.message.startsWith("GS1_")) throw err;
    return { code: err.message };
  }
}

async function runGs1CrossOracle(spec, quick, rootDir = ROOT) {
  const fixture = B.parseStrictJson(
    fs.readFileSync(path.resolve(rootDir, spec.params.fixturePath), "utf8"),
    { requireObject: true },
  );
  const subset = quick ? fixture.cases.slice(0, spec.params.quickLimit ?? 10) : fixture.cases;
  let verifiedCases = 0;
  const failures = [];
  for (const item of subset) {
    const actual = parseGs1ForOracle(item.scan);
    const profile = item.requiredAis === undefined ? undefined : parseGs1ForOracle(item.scan, { requiredAis: item.requiredAis });
    if (JSON.stringify(actual) !== JSON.stringify(item.expected.bqaDefault)) {
      failures.push(`${item.id}:bqaDefault_mismatch`);
      continue;
    }
    if (JSON.stringify(profile) !== JSON.stringify(item.expected.bqaProfile)) {
      failures.push(`${item.id}:bqaProfile_mismatch`);
      continue;
    }
    verifiedCases++;
  }
  if (!quick && verifiedCases < (spec.acceptance.minVerifiedCases ?? subset.length)) {
    failures.push(`verifiedCases=${verifiedCases} < ${spec.acceptance.minVerifiedCases}`);
  }
  return {
    metrics: { cases: subset.length, verifiedCases, oracleCommit: fixture.oracle?.commit ?? null },
    failures,
  };
}

export function renderEvidenceMarkdown(summary) {
  const lines = [
    `# BarcodeQA Benchmark Evidence Report (v${summary.engineVersion})`,
    "",
    `- **Mode:** \`${summary.quick ? "QUICK (SMOKE ONLY — NOT FULL CERTIFICATION)" : "FULL PRESCRIBED"}\``,
    `- **Overall Status:** \`${summary.overallStatus}\``,
    "",
  ];
  if (summary.quick) {
    lines.push(
      "> [!WARNING]",
      "> This report was generated with `--quick` (reduced samples/axes). Every case is stamped `SMOKE` and NEVER `PASS`. Run without `--quick` for full prescribed evidence.",
      "",
    );
  }
  lines.push(
    "## Four Separated Evidence Columns",
    "",
    "| Evidence Column | Cases | Status | Scope & Non-Substitution Boundary |",
    "| --- | --- | --- | --- |",
  );
  const descriptions = {
    self_consistency: "Deterministic encoder/decoder round-trip and software invariants.",
    synthetic_stress: "Synthetic degradation & breakdown sweeps (NOT physical print calibration).",
    cross_code: "Independent offline cross-oracle vectors (ZXing-C++ WASM, GS1 Syntax / Digital Link).",
    field_instrument: "Calibrated ISO/IEC 15426-1/-2 physical verifier records (software NEVER substitutes).",
  };
  for (const col of EVIDENCE_COLUMNS) {
    const entries = summary.byEvidenceColumn[col] ?? [];
    if (col === "field_instrument" && entries.length === 0) {
      lines.push(`| \`${col}\` | 0 | \`UNMEASURED\` | ${descriptions[col]} |`);
      continue;
    }
    const statuses = [...new Set(entries.map((e) => e.status))].join(", ") || "UNMEASURED";
    lines.push(`| \`${col}\` | ${entries.length} | \`${statuses}\` | ${descriptions[col]} |`);
  }

  lines.push(
    "",
    "## Prescribed Case Results",
    "",
    "| Case ID | Evidence Column | Status | Pinned Inputs | Metrics |",
    "| --- | --- | --- | --- | --- |",
  );
  for (const r of summary.results) {
    const metricText = JSON.stringify(r.metrics).replace(/\|/g, "\\|");
    lines.push(`| \`${r.id}\` | \`${r.evidenceColumn}\` | \`${r.status}\` | ${r.pinnedInputs.length} verified | \`${metricText}\` |`);
  }
  lines.push("");
  return lines.join("\n");
}

export async function runBenchmarkSuite({
  caseIds = null,
  quick = false,
  outDir = null,
  casesDir = DEFAULT_CASES_DIR,
  rootDir = ROOT,
} = {}) {
  const allCases = loadBenchmarkCases(casesDir);
  const selected = caseIds && caseIds.length > 0
    ? caseIds.map((id) => {
        const found = allCases.find((c) => c.id === id);
        if (!found) {
          throw new B.BqaError("input.invalid_option", `Unknown benchmark case: ${id}`, {
            where: "/caseId",
            hint: `Available cases: ${allCases.map((c) => c.id).join(", ")}.`,
          });
        }
        return found;
      })
    : allCases;

  const results = [];
  const byEvidenceColumn = Object.fromEntries(EVIDENCE_COLUMNS.map((c) => [c, []]));

  for (const spec of selected) {
    const pinnedInputs = verifyPinnedInputs(spec, rootDir);
    const t0 = performance.now();
    let outcome;
    if (spec.runner === "roundtrip_matrix") outcome = await runRoundtripMatrix(spec, quick);
    else if (spec.runner === "stress_13axis") outcome = await runStress13Axis(spec, quick);
    else if (spec.runner === "breakdown_sweep") outcome = await runBreakdownSweep(spec, quick);
    else if (spec.runner === "digital_link_offline") outcome = await runDigitalLinkOffline(spec, quick, rootDir);
    else if (spec.runner === "gs1_cross_oracle") outcome = await runGs1CrossOracle(spec, quick, rootDir);
    else {
      throw new B.BqaError("input.invalid_option", `Unsupported benchmark runner '${spec.runner}'.`, {
        where: "/runner",
      });
    }
    const elapsedMs = Number((performance.now() - t0).toFixed(2));
    // Hard rule: --quick NEVER stamps PASS (only SMOKE or FAIL).
    const status = outcome.failures.length > 0 ? "FAIL" : (quick ? "SMOKE" : "PASS");
    const row = {
      id: spec.id,
      title: spec.title,
      evidenceColumn: spec.evidenceColumn,
      runner: spec.runner,
      quick,
      status,
      elapsedMs,
      pinnedInputs,
      acceptance: spec.acceptance,
      metrics: outcome.metrics,
      failures: outcome.failures,
    };
    results.push(row);
    byEvidenceColumn[spec.evidenceColumn].push({ id: row.id, status: row.status });
  }

  const anyFail = results.some((r) => r.status === "FAIL");
  const overallStatus = anyFail ? "FAIL" : (quick ? "SMOKE" : "PASS");
  const provenance = B.buildProvenanceEnvelope({
    dataset: "bqa.benchmark.suite",
    source: "computed",
    cached: false,
    inputs: results.map((r) => r.id),
    version: B.BQA_ENGINE_VERSION,
  });
  const summary = {
    schemaVersion: 1,
    engineVersion: B.BQA_ENGINE_VERSION,
    quick,
    overallStatus,
    provenance,
    evidenceColumns: [...EVIDENCE_COLUMNS],
    byEvidenceColumn,
    results,
  };

  if (outDir) {
    const absOut = path.resolve(outDir);
    fs.mkdirSync(absOut, { recursive: true });
    fs.writeFileSync(path.join(absOut, "results.json"), `${JSON.stringify(summary, null, 2)}\n`, "utf8");
    fs.writeFileSync(path.join(absOut, "summary.md"), renderEvidenceMarkdown(summary), "utf8");
  }

  return summary;
}

/**
 * Compares two benchmark `results.json` summaries across generations using the
 * 8-class generational revisit taxonomy (`stable_pass`, `stable_miss`, `revealed`,
 * `appeared`, `vanished`, `misread_introduced`, `misread_eliminated`, `flagged`).
 */
export function compareBenchmarkRuns(olderSummary, newerSummary) {
  if (!olderSummary || typeof olderSummary !== "object" || !Array.isArray(olderSummary.results)) {
    throw new B.BqaError("input.invalid_option", "Invalid older benchmark summary.", { where: "/older" });
  }
  if (!newerSummary || typeof newerSummary !== "object" || !Array.isArray(newerSummary.results)) {
    throw new B.BqaError("input.invalid_option", "Invalid newer benchmark summary.", { where: "/newer" });
  }
  const modeMismatch = Boolean(olderSummary.quick) !== Boolean(newerSummary.quick);
  const toRevisitEntries = (summary) => summary.results.map((r) => {
    const misread = Number(r.metrics?.misreads ?? 0) > 0;
    const passed = r.status === "PASS" || (Boolean(summary.quick) && r.status === "SMOKE");
    const verdict = modeMismatch
      ? "flagged"
      : (misread ? "misread" : (passed ? "correct" : "miss"));
    return { id: r.id, verdict };
  });

  const revisit = B.classifyGenerationRevisit(toRevisitEntries(olderSummary), toRevisitEntries(newerSummary), {
    olderLabel: olderSummary.engineVersion ?? "older",
    newerLabel: newerSummary.engineVersion ?? "newer",
  });
  return {
    olderVersion: olderSummary.engineVersion ?? null,
    newerVersion: newerSummary.engineVersion ?? null,
    olderQuick: Boolean(olderSummary.quick),
    newerQuick: Boolean(newerSummary.quick),
    modeMismatch,
    ...revisit,
  };
}

async function main() {
  const args = process.argv.slice(2);
  const sub = args[0] || "list";

  if (sub === "list") {
    const cases = loadBenchmarkCases();
    console.log(JSON.stringify({
      engineVersion: B.BQA_ENGINE_VERSION,
      evidenceColumns: EVIDENCE_COLUMNS,
      cases: cases.map((c) => ({
        id: c.id,
        title: c.title,
        evidenceColumn: c.evidenceColumn,
        runner: c.runner,
        pinnedInputs: c.inputs.length,
        file: c._file,
      })),
    }, null, 2));
    return;
  }

  if (sub === "show") {
    const id = args[1];
    if (!id) throw new B.BqaError("input.invalid_option", "Usage: bench-runner.mjs show <case-id>", { where: "/caseId" });
    const found = loadBenchmarkCases().find((c) => c.id === id);
    if (!found) throw new B.BqaError("input.invalid_option", `Unknown benchmark case: ${id}`, { where: "/caseId" });
    const verifiedInputs = verifyPinnedInputs(found);
    console.log(JSON.stringify({ ...found, verifiedInputs }, null, 2));
    return;
  }

  if (sub === "run") {
    const quick = args.includes("--quick");
    const allFlag = args.includes("--all");
    let outDir = null;
    const caseIds = [];
    for (let i = 1; i < args.length; i++) {
      if (args[i] === "--quick" || args[i] === "--all") continue;
      if (args[i] === "--out") {
        outDir = args[++i];
        continue;
      }
      if (!args[i].startsWith("--")) caseIds.push(args[i]);
    }
    const summary = await runBenchmarkSuite({
      caseIds: allFlag || caseIds.length === 0 ? null : caseIds,
      quick,
      outDir,
    });
    console.log(JSON.stringify(summary, null, 2));
    if (summary.overallStatus === "FAIL") process.exitCode = 1;
    return;
  }

  if (sub === "report") {
    const dir = args[1];
    if (!dir) throw new B.BqaError("input.invalid_option", "Usage: bench-runner.mjs report <results-dir>", { where: "/dir" });
    const raw = fs.readFileSync(path.join(path.resolve(dir), "results.json"), "utf8");
    const summary = B.parseStrictJson(raw, { requireObject: true });
    process.stdout.write(renderEvidenceMarkdown(summary));
    return;
  }

  if (sub === "compare") {
    const positional = args.slice(1).filter((a) => !a.startsWith("--"));
    const [olderArg, newerArg] = positional;
    if (!olderArg || !newerArg) {
      throw new B.BqaError("input.invalid_option", "Usage: bench-runner.mjs compare <older-dir> <newer-dir> [--fail-on-regression]", { where: "/args" });
    }
    const loadResults = (p) => {
      const resolved = path.resolve(p);
      const file = fs.existsSync(resolved) && fs.statSync(resolved).isDirectory()
        ? path.join(resolved, "results.json")
        : resolved;
      return B.parseStrictJson(fs.readFileSync(file, "utf8"), { requireObject: true });
    };
    const comparison = compareBenchmarkRuns(loadResults(olderArg), loadResults(newerArg));
    console.log(JSON.stringify(comparison, null, 2));
    if (args.includes("--fail-on-regression") && comparison.hasRegression) {
      process.exitCode = 1;
    }
    return;
  }

  console.error("Usage: node scripts/bench-runner.mjs <list|show|run|report|compare>");
  process.exit(1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  main().catch((err) => {
    console.error(JSON.stringify(B.formatErrorPayload(err), null, 2));
    process.exit(1);
  });
}
