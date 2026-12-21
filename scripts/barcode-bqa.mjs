#!/usr/bin/env node
/**
 * MES Barcode BQA CLI (`barcode-bqa`).
 * Embedded offline reader (Node.js >= 22.16.0).
 *
 * Subcommands:
 *   check     Audit a Web MES codebase against 21 deterministic barcode controls (B01-B21)
 *   approve   Run 6-gate pre-print BQA approval + optional 13-case stress profile & SVG/PNG
 *   validate  Validate a payload/printer/label/SST combination & integer-dot candidates
 *   tpcl      Create an approved TPCL packet (native or SG)
 *   zpl       Create an approved ZPL packet (native or ^GF)
 *   gs1       Parse and validate GS1 Release 26.0 / MES compound barcode payloads
 *   degrade   Run all 13 deterministic degradation stress tests on a payload
 *   lcl       Calculate exact Clopper-Pearson one-sided 95% LCL sample sizes or lower bound
 *   profiles  List verified printer profiles, label specs, and GS1 SST presets
 *   demo      Generate self-contained offline interactive HTML workbench
 *   serve     Start loopback-only BQA REST HTTP service (requires BQA_SERVER_TOKEN)
 */

import fs from "node:fs";
import path from "node:path";
import {
  BQA_ENGINE_VERSION,
  PRINTER_PROFILES,
  LABEL_SPECS,
  SST_PRESETS,
  validIntegerDotCandidates,
  code128Capacity,
  validateAndApproveLabel, recommendLabelPitch,
  buildApprovedPrinterJob,
  getPrinterProfile,
  getLabelSpec,
  parseMesBarcodePayload,
  clopperPearsonMinSamples,
  clopperPearsonLowerBound,
} from "../lib/core/index.mjs";
import { auditProject, AUDIT_CONTROLS } from "../lib/audit/controls.mjs";
import { createBqaServer } from "../lib/server/bqa-server.mjs";
import { renderWorkbenchHtml } from "../lib/demo/render-workbench.mjs";

function parseArgs(argv) {
  const pos = [];
  const flags = Object.create(null);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const eq = a.indexOf("=");
      if (eq > 0) {
        flags[a.slice(2, eq)] = a.slice(eq + 1);
      } else {
        const key = a.slice(2);
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith("--")) {
          flags[key] = next;
          i++;
        } else {
          flags[key] = true;
        }
      }
    } else {
      pos.push(a);
    }
  }
  return { cmd: pos[0] || "help", pos: pos.slice(1), flags };
}

function unescapeControl(s) {
  return String(s ?? "").replace(/\\x1d/gi, "\x1d").replace(/\\r/g, "\r").replace(/\\n/g, "\n");
}

function printHelp() {
  console.log(`MES Barcode BQA CLI v${BQA_ENGINE_VERSION}

Usage: barcode-bqa <command> [options]

Commands:
  check      --project <dir> [--fail-on-finding] [--json]
  approve    --payload <str> [--symbology CODE128|GS1_128|CODE39|ITF14|EAN13|QR|DATAMATRIX|GS1_DATAMATRIX]
             [--printer toshiba-bfv4-gs-203] [--label 70x30] [--sst mes-internal-1d]
             [--dots <int>] [--svg-out <new-file>] [--png-out <new-file>] [--stress] [--json]
  plan       --payload <str> [--symbology ...] [--printer ...] [--label ...] [--max-no-reads 0..13]
  validate   --payload <str> [--printer ...] [--label ...] [--sst ...] [--dots <num>] [--json]
  tpcl       --payload <str> [--dots 3] [--pitch 33] [--width 70] [--height 30] [--json]
  zpl        --payload <str> [--dots 3] [--bar-height-dots 104] [--gs1] [--json]
  gs1        --payload <str> [--json]
  degrade    --payload <str> [--symbology ...] [--dots <int>] [--max-no-reads 0..13]
  Label and printer options include --ecc L|M|Q|H, --bwr <dots>, --no-mod43, --no-hri,
             --required-ais 01,10, --stress, --max-no-reads 0..13 and --raster (printer commands).
  lcl        [--target 0.999] [--max-failures 0] [--trials N --failures F] [--json]
  profiles   [--json]
  demo       --out <new-html-file>
  serve      [--host 127.0.0.1] [--port 4318]  (reads BQA_SERVER_TOKEN from env)
`);
}

async function main() {
  const { cmd, flags } = parseArgs(process.argv.slice(2));
  const asJson = Boolean(flags.json);

  if (cmd === "help" || cmd === "--help" || cmd === "-h") {
    printHelp();
    return;
  }

  if (cmd === "profiles") {
    const out = {
      version: BQA_ENGINE_VERSION,
      printers: Object.values(PRINTER_PROFILES),
      labels: Object.values(LABEL_SPECS),
      sstPresets: Object.values(SST_PRESETS),
      sampleCapacities: {
        bfv4_203_60mm_2dot: code128Capacity(60, 8, 2),
        bfv4_203_66mm_3dot: code128Capacity(66, 8, 3),
        sst4_8dpmm_candidates: validIntegerDotCandidates(8, 0.380, 0.495),
        sst4_11_8dpmm_candidates: validIntegerDotCandidates(11.8, 0.380, 0.495),
      },
    };
    console.log(JSON.stringify(out, null, 2));
    return;
  }

  if (cmd === "check") {
    const project = flags.project;
    if (!project) {
      console.error("ERROR: --project <dir> is required.");
      process.exit(1);
    }
    const report = auditProject(project);
    if (asJson) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(`MES Barcode BQA Static Audit (${report.controlsTotal} controls)`);
      console.log(`Root: ${report.root}`);
      console.log(`Scanned: ${report.scannedFiles} files (${report.scannedBytes} B), Skipped: ${report.skippedCount}`);
      console.log(`Findings: ${report.findingsCount} (P0: ${report.bySeverity.P0}, P1: ${report.bySeverity.P1}, P2: ${report.bySeverity.P2}), Hidden Unicode: ${report.unicodeFindings.length}`);
      for (const f of report.findings) {
        console.log(`  [${f.controlId} ${f.severity}] ${f.file}:${f.line} — ${f.message}`);
      }
      for (const u of report.unicodeFindings) {
        console.log(`  [UNICODE] ${u.file}:${u.line} — ${u.codePoints.join(", ")}`);
      }
    }
    if (flags["fail-on-finding"] && (report.findingsCount > 0 || report.unicodeFindings.length > 0)) {
      process.exit(2);
    }
    return;
  }

  if (["approve","validate","degrade","tpcl","zpl","plan"].includes(cmd)) {
    if (cmd !== "degrade" && (typeof flags.payload !== "string" || !flags.payload)) {
      throw new Error("--payload <str> is required");
    }
    const payload = unescapeControl(flags.payload ?? "MES20261221");
    const number = (key, fallback) => {
      if (flags[key] === undefined) return fallback;
      if (typeof flags[key] !== "string" || !flags[key].trim() || !Number.isFinite(Number(flags[key]))) {
        throw new Error("Invalid numeric option --" + key);
      }
      return Number(flags[key]);
    };
    const printerProfileId = flags.printer ?? "toshiba-bfv4-gs-203";
    const printer = getPrinterProfile(printerProfileId);
    const labelSpecId = flags.label ?? "70x30";
    const label = getLabelSpec(labelSpecId);
    let symbology = flags.symbology ?? "CODE128";
    if (flags.gs1) {
      if (symbology === "CODE128") symbology = "GS1_128";
      if (symbology === "DATAMATRIX") symbology = "GS1_DATAMATRIX";
    }
    const isPrinter = cmd === "tpcl" || cmd === "zpl";
    const heights = ["bar-height","bar-height-dots","height-tenth"].filter(k => k in flags);
    if (heights.length > 1) throw new Error("Set just one bar height option");
    const barHeightMm = flags["bar-height-dots"] !== undefined
      ? number("bar-height-dots") / printer.dotsPerMm
      : flags["height-tenth"] !== undefined ? number("height-tenth") / 10 : number("bar-height",null);
    if ("bar-height-dots" in flags && !Number.isInteger(number("bar-height-dots"))) {
      throw new Error("Expected an integer --bar-height-dots");
    }
    const request = {
      payload, symbology, printerProfileId, labelSpecId,
      labelSpec: {widthMm:number("width",label.widthMm), heightMm:number("height",label.heightMm),
        marginMm:number("margin",label.marginMm)},
      sstPresetId: flags.sst ?? null,
      moduleDots: number("dots", null), barHeightMm,
      bwrDots:number("bwr",0), qrEcc:flags.ecc ?? "M", code39Mod43:!flags["no-mod43"],
      hriText:flags["no-hri"] ? "" : (flags.hri ?? null),
      requireGs1:Boolean(flags.gs1), requiredAis:flags["required-ais"]?.split(",") ?? [],
      renderSvg: cmd === "approve", renderPng: cmd === "approve" && Boolean(flags["png-out"]),
      runDegradations: cmd === "degrade" || Boolean(flags.stress),
      maxNoReads: number("max-no-reads",null),
    };
    if (cmd==="plan") {
      const plan=await recommendLabelPitch(request);
      console.log(JSON.stringify(plan,null,2));
      if (plan.recommendedModuleDots==null) process.exitCode=2;
      return;
    }
    const res = await validateAndApproveLabel(request);
    if (!res.approved) {
      const detail = JSON.stringify(res,null,2);
      if (isPrinter && !asJson) console.error(detail);
      else console.log(detail);
      process.exitCode = 2;
      return;
    }
    if (isPrinter) {
      const job = buildApprovedPrinterJob(res, {
        copies:number("copies",1), pitchMm:number("pitch",undefined), forceDotmap:Boolean(flags.raster),
        emitTpcl:cmd==="tpcl", emitZpl:cmd==="zpl",
      });
      const packet = job[cmd];
      if (!asJson) process.stdout.write(packet);
      else console.log(JSON.stringify({
        format:cmd==="tpcl"?"TPCL":"ZPL2", encoding:job[cmd+"Format"],
        length:Buffer.byteLength(packet), sha256:res.artifact.sha256, hri:job[cmd+"Hri"],
        ...(cmd==="tpcl"?{packetEscaped:packet}:{packet}),
        ...(res.stressProfile?{stress:res.stressProfile}:{}),
      }));
      return;
    }
    if (cmd === "degrade") {
      console.log(JSON.stringify({moduleDots:res.artifact.moduleDots,...res.stressProfile},null,2));
      return;
    }
    if (cmd === "approve") {
      const outputs = [];
      if (flags["svg-out"]) outputs.push([path.resolve(flags["svg-out"]),res.artifact.svg]);
      if (flags["png-out"]) outputs.push([path.resolve(flags["png-out"]),Buffer.from(res.artifact.pngDataUrl.split(",")[1],"base64")]);
      if (outputs.length > 1 && outputs[0][0] === outputs[1][0]) throw new Error("Use different output paths");
      for (const [name] of outputs) {
        if (!flags.force && fs.existsSync(name)) throw new Error("Output file already exists " + name);
      }
      for (const [name,data] of outputs) fs.writeFileSync(name,data,{flag:flags.force?"w":"wx"});
    }
    const {stressProfile,artifact,...meta} = res;
    console.log(JSON.stringify({
      ...meta, artifact:{...artifact,bitmap:undefined,
        svg:flags["include-svg"] ? artifact.svg : "[SVG " + Buffer.byteLength(artifact.svg??"") + " bytes]"},
      ...(stressProfile?{stress:stressProfile}:{}),
    }, null, 2));
    return;
  }

  if (cmd === "gs1") {
    const payload = unescapeControl(flags.payload);
    const parsed = parseMesBarcodePayload(payload);
    console.log(JSON.stringify(parsed, null, 2));
    if (!parsed.ok) process.exit(2);
    return;
  }

  if (cmd === "lcl") {
    if (flags.trials !== undefined) {
      const trials = Number(flags.trials);
      const failures = Number(flags.failures ?? 0);
      if (!Number.isSafeInteger(trials) || trials < 1) throw new Error("INVALID_TRIALS");
      const lcl = clopperPearsonLowerBound(trials, failures, 0.05);
      console.log(JSON.stringify({ trials, failures, observedRate: Number(((trials - failures) / trials).toFixed(6)), oneSided95Lcl: lcl }, null, 2));
      return;
    }
    const target = Number(flags.target ?? 0.999);
    const out = {
      targetRate: target,
      alpha: 0.05,
      ...(flags["max-failures"] === undefined ? {} : {requestedMinimum:
        clopperPearsonMinSamples(target,Number(flags["max-failures"]))}),
      minSamples: {
        c0: clopperPearsonMinSamples(target, 0, 0.05),
        c1: clopperPearsonMinSamples(target, 1, 0.05),
        c2: clopperPearsonMinSamples(target, 2, 0.05),
      },
    };
    console.log(JSON.stringify(out, null, 2));
    return;
  }

  if (cmd === "demo") {
    const outArg = flags.out;
    if (!outArg) {
      console.error("ERROR: --out <new-html-file> is required.");
      process.exit(1);
    }
    const outPath = path.resolve(String(outArg));
    if (fs.existsSync(outPath) && !flags.force) {
      console.error(`ERROR: Refusing to overwrite existing file: ${outPath}`);
      process.exit(1);
    }
    const html = renderWorkbenchHtml();
    fs.writeFileSync(outPath, html, "utf8");
    console.log(JSON.stringify({ ok: true, outPath, bytes: Buffer.byteLength(html, "utf8") }));
    return;
  }

  if (cmd === "serve") {
    const token = process.env.BQA_SERVER_TOKEN || "";
    const host = String(flags.host ?? "127.0.0.1");
    const port = Number(flags.port ?? 4318);
    const allowedOrigins = flags["allow-origin"] ? String(flags["allow-origin"]).split(",").map((s) => s.trim()).filter(Boolean) : [];
    const srv = createBqaServer({ host, port, token, allowedOrigins });
    const bound = await srv.listen();
    const urlHost = bound.host.includes(":") ? `[${bound.host}]` : bound.host;
    console.log(JSON.stringify({ ok: true, listening: `http://${urlHost}:${bound.port}`, version: BQA_ENGINE_VERSION, controls: AUDIT_CONTROLS.length }));
    return;
  }

  console.error(`Unknown command: ${cmd}`);
  printHelp();
  process.exit(1);
}

main().catch((err) => {
  console.error(`ERROR: ${err.message}`);
  process.exit(1);
});
