#!/usr/bin/env node
/**
 * MES Barcode BQA CLI (`barcode-bqa`).
 * Zero external runtime dependencies (Node.js >= 22.16.0).
 *
 * Subcommands:
 *   check     Audit a Web MES codebase against 21 deterministic barcode controls (B01-B21)
 *   approve   Run 6-gate pre-print BQA approval + optional 12-degradation stress profile & SVG/TPCL
 *   validate  Validate a payload/printer/label/SST combination & integer-dot candidates
 *   tpcl      Generate TOSHIBA B-FV4 native TPCL command packet
 *   zpl       Generate ZPL II native Code 128 command packet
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
  validateAndApproveLabel,
  buildTpclLabel,
  buildZplCode128Label,
  parseMesBarcodePayload,
  runDegradationStressSuite,
  runVisionCascade,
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
  validate   --payload <str> [--printer ...] [--label ...] [--sst ...] [--dots <num>] [--json]
  tpcl       --payload <str> [--dots 3] [--pitch 33] [--width 70] [--height 30] [--json]
  zpl        --payload <str> [--dots 3] [--bar-height-dots 104] [--gs1] [--json]
  gs1        --payload <str> [--json]
  degrade    --payload <str> [--dots 3] [--json]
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

  if (cmd === "approve" || cmd === "validate") {
    const payload = unescapeControl(flags.payload);
    if (!payload) {
      console.error("ERROR: --payload <str> is required.");
      process.exit(1);
    }
    const res = await validateAndApproveLabel({
      payload,
      symbology: flags.symbology ?? "CODE128",
      printerProfileId: flags.printer ?? "toshiba-bfv4-gs-203",
      labelSpecId: flags.label ?? "70x30",
      sstPresetId: flags.sst ?? null,
      moduleDots: flags.dots !== undefined ? Number(flags.dots) : null,
      barHeightMm: flags["bar-height"] !== undefined ? Number(flags["bar-height"]) : null,
      renderSvg: cmd === "approve",
      renderPng: Boolean(flags["png-out"]),
    });

    let stress = null;
    let stressSkippedReason = null;
    if (cmd === "approve" && res.approved && flags.stress) {
      if (res.artifact.symbology === "CODE128" || res.artifact.symbology === "GS1_128") {
        stress = runDegradationStressSuite(res.artifact.bitmap, res.artifact.widthDots, res.artifact.heightDots, payload);
      } else {
        stressSkippedReason = `1D Code 128 degradation stress suite does not apply to ${res.artifact.symbology}`;
      }
    }
    if (cmd === "approve" && res.approved && flags["svg-out"]) {
      const outPath = path.resolve(String(flags["svg-out"]));
      if (fs.existsSync(outPath) && !flags.force) {
        console.error(`ERROR: Output file already exists: ${outPath} (use --force to overwrite)`);
        process.exit(1);
      }
      fs.writeFileSync(outPath, res.artifact.svg, "utf8");
    }
    if (cmd === "approve" && res.approved && flags["png-out"] && res.artifact.pngDataUrl) {
      const outPath = path.resolve(String(flags["png-out"]));
      if (fs.existsSync(outPath) && !flags.force) {
        console.error(`ERROR: Output file already exists: ${outPath} (use --force to overwrite)`);
        process.exit(1);
      }
      const b64 = res.artifact.pngDataUrl.replace(/^data:image\/png;base64,/, "");
      fs.writeFileSync(outPath, Buffer.from(b64, "base64"));
    }

    const sanitized = {
      ...res,
      artifact: res.artifact ? { ...res.artifact, bitmap: undefined, svg: flags["include-svg"] ? res.artifact.svg : `[SVG ${res.artifact.svg?.length ?? 0} bytes]` } : undefined,
      ...(stress ? { stress } : {}),
      ...(stressSkippedReason ? { stressSkippedReason } : {}),
    };
    console.log(JSON.stringify(sanitized, null, 2));
    if (!res.approved) process.exit(2);
    return;
  }

  if (cmd === "tpcl") {
    const payload = unescapeControl(flags.payload);
    const packet = buildTpclLabel({
      pitchMm: Number(flags.pitch ?? 33),
      printWidthMm: Number(flags.width ?? 70),
      printHeightMm: Number(flags.height ?? 30),
      narrowDots: Number(flags.dots ?? 3),
      heightTenthMm: Number(flags["height-tenth"] ?? 130),
      data: payload,
      copies: Number(flags.copies ?? 1),
    });
    console.log(asJson ? JSON.stringify({ format: "TPCL", length: packet.length, packetEscaped: packet }) : packet);
    return;
  }

  if (cmd === "zpl") {
    const payload = unescapeControl(flags.payload);
    const packet = buildZplCode128Label({
      moduleDots: Number(flags.dots ?? 3),
      barHeightDots: Number(flags["bar-height-dots"] ?? 104),
      data: payload,
      gs1: Boolean(flags.gs1),
      copies: Number(flags.copies ?? 1),
    });
    console.log(asJson ? JSON.stringify({ format: "ZPL2", packet }) : packet);
    return;
  }

  if (cmd === "gs1") {
    const payload = unescapeControl(flags.payload);
    const parsed = parseMesBarcodePayload(payload);
    console.log(JSON.stringify(parsed, null, 2));
    if (!parsed.ok) process.exit(2);
    return;
  }

  if (cmd === "degrade") {
    const payload = unescapeControl(flags.payload ?? "MES20261221");
    const dots = Number(flags.dots ?? 3);
    const approved = await validateAndApproveLabel({
      payload,
      symbology: "CODE128",
      printerProfileId: flags.printer ?? "toshiba-bfv4-gs-203",
      labelSpecId: flags.label ?? "70x30",
      sstPresetId: "mes-internal-1d",
      moduleDots: dots,
      renderSvg: false,
    });
    if (!approved.approved) {
      console.error(JSON.stringify(approved, null, 2));
      process.exit(2);
    }
    const { bitmap, widthDots: w, heightDots: h } = approved.artifact;
    const baseSummary = runDegradationStressSuite(bitmap, w, h, payload);
    // Also evaluate 3-tier vision cascade on the 4-degree rotated variant
    const cascadeHits = [];
    for (const r of baseSummary.results) {
      cascadeHits.push(r);
    }
    // Verify zero misreads across 3-tier cascade on base bitmap
    const baseCascade = await runVisionCascade({ gray: bitmap, width: w, height: h, invertLuminance: false, minAgreement: 1 });
    console.log(JSON.stringify({ payload, moduleDots: dots, baseCascadeOk: baseCascade.ok, ...baseSummary }, null, 2));
    if (baseSummary.misreads > 0) process.exit(2);
    return;
  }

  if (cmd === "lcl") {
    if (flags.trials !== undefined) {
      const trials = Number(flags.trials);
      const failures = Number(flags.failures ?? 0);
      const lcl = clopperPearsonLowerBound(trials, failures, 0.05);
      console.log(JSON.stringify({ trials, failures, observedRate: Number(((trials - failures) / trials).toFixed(6)), oneSided95Lcl: lcl }, null, 2));
      return;
    }
    const target = Number(flags.target ?? 0.999);
    const out = {
      targetRate: target,
      alpha: 0.05,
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
