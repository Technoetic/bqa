#!/usr/bin/env node
/**
 * BarcodeQA CLI (`barcode-bqa`).
 * Embedded offline reader (Node.js >= 22.16.0).
 *
 * Subcommands:
 *   check     Audit a Web MES codebase against 21 deterministic barcode controls (B01-B21)
 *             [--format sarif [--baseline <sarif-file>] [--suppressions <json-file>]]
 *   aim       Inspect an AIM symbology identifier against its payload [--expected GS1_128] [--expected-gs1]
 *   spc       Opt-in SPC axis from a JSON file (laney|ewma|cusum|ppk|imr|rare|g)
 *   msa       Opt-in measurement-system analysis from a JSON file (attribute|kappa|icc|bland-altman)
 *   approve   Run 6-gate pre-print BarcodeQA approval + optional 13-case stress profile & SVG/PNG
 *   validate  Validate a payload/printer/label/SST combination & integer-dot candidates
 *   tpcl      Create an approved TPCL packet (native or SG)
 *   zpl       Create an approved ZPL packet (native or ^GF)
 *   gs1       Parse and validate GS1 Release 26.0 / MES compound barcode payloads
 *   dl-parse  Parse a GS1 Digital Link URI (path or compressed query form) offline
 *   epc       Translate GS1 Digital Link / element string <-> EPC URN & emit EPCIS 2.0.1 ObjectEvent
 *   diagnose  Multi-axis diagnostic overlay (geometry, stress, artwork, thermal, telemetry, elimination)
 *   periodic  Analyze periodic hardware defects (GLS/MGLS/BLS/SBLS/L1), O(N) bursts, fleet I^2, drift & co-occurrence
 *   calibrate Evaluate predictor reliability, verification evidence-basis ladder & conformal grade intervals
 *   artwork   Analyze artwork 660nm contrast / geometry / predicted grade (opt-in, not certification)
 *   breakdown Run the opt-in 90% read-rate breakdown-threshold axes (DataMatrix stress)
 *   status    Offline reader/standard/profile freshness gate and generation ladder
 *   degrade   Run all 13 deterministic degradation stress tests on a payload
 *   lcl       Calculate exact Clopper-Pearson (and opt-in SAVi anytime-valid) 95% LCL
 *   profiles  List verified printer profiles, label specs, and GS1 SST presets
 *   explain   Inspect resolved request parameters with [written]/[default] provenance
 *   schema    Emit Draft 2020-12 JSON Schema for BQA inputs and contracts
 *   patch     Apply an atomic RFC 6902 JSON Patch with strict duplicate-key parsing
 *   demo      Generate self-contained offline interactive HTML workbench
 *   serve     Start loopback-only BQA REST HTTP service (requires BQA_SERVER_TOKEN)
 */

import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import {
  BQA_ENGINE_VERSION,
  PRINTER_PROFILES,
  LABEL_SPECS,
  SST_PRESETS,
  validIntegerDotCandidates,
  code128Capacity,
  validateAndApproveLabel, recommendLabelPitch,
  createApprovalRecord, getApprovalVerification, verifyLabelFiles, traceApprovalImpact,
  buildApprovedPrinterJob,
  getPrinterProfile,
  getLabelSpec,
  parseMesBarcodePayload,
  parseGs1DigitalLink,
  digitalLinkToEpcUrn,
  epcUrnToDigitalLink,
  buildEpcisObjectEvent,
  analyzeArtwork,
  qualifyExportedArtwork,
  assessThermalOrientationRisk,
  runVisionCascade,
  runBreakdownSuite,
  checkReaderFreshness,
  toGray255,
  clopperPearsonMinSamples,
  clopperPearsonLowerBound,
  anytimeValidLowerBound,
  detectPeriodicDefect,
  detectPeriodicDipBls,
  detectPeriodic1Norm,
  auditEnsembleDeviceDrift,
  detectBurstSegmentsLinear,
  assessFleetHeterogeneity,
  classifyRecurrenceIndependence,
  assessPredictorReliability,
  classifyVerificationBasis,
  analyzeFailureCooccurrence,
  calibrateConformalGradeInterval,
  BqaError,
  parseStrictJson,
  formatErrorPayload,
  readActiveFault,
  resolveDeterministicNow,
  buildProvenanceEnvelope,
  explainLabelRequest,
  renderExplainText,
  buildBqaJsonSchema,
  applyAtomicJsonPatch,
  overlayLabelDiagnostics,
  buildReplayCommands,
  inspectAimScanInput,
  laneyPChart,
  ewmaChart,
  bernoulliCusum,
  percentilePpk,
  rareEventInterval,
  geometricGChart,
  individualsMovingRange,
  attributeAgreement,
  weightedKappa,
  intraclassCorrelation,
  blandAltman,
} from "../lib/core/index.mjs";
import { auditProject, AUDIT_CONTROLS } from "../lib/audit/controls.mjs";
import { buildAuditSarifReport } from "../lib/audit/sarif.mjs";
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

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : (pb <= pc ? b : c);
}

// Minimal CLI-side 1-bit grayscale PNG reader for `artwork --png`.
// The approval reader supports a stricter, stored-block-only PNG dialect.
function decode1BitPng(buffer) {
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  if (buffer.length < 8 || !sig.every((b, i) => buffer[i] === b)) throw new Error("INVALID_PNG_SIGNATURE");
  let offset = 8;
  let width = 0, height = 0, bitDepth = 0, colorType = -1, interlace = 0;
  let ppmX = 0, ppmY = 0, physUnit = 0;
  const idat = [];
  while (offset + 8 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString("ascii", offset + 4, offset + 8);
    const data = buffer.subarray(offset + 8, offset + 8 + length);
    offset += 12 + length;
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      interlace = data[12];
    } else if (type === "pHYs") {
      ppmX = data.readUInt32BE(0);
      ppmY = data.readUInt32BE(4);
      physUnit = data[8];
    } else if (type === "IDAT") {
      idat.push(data);
    } else if (type === "IEND") break;
  }
  if (!width || !height || width * height > 4_000_000) throw new Error("INVALID_PNG_DIMENSIONS");
  if (bitDepth !== 1 || colorType !== 0) throw new Error("PNG_REQUIRES_1BIT_GRAYSCALE");
  if (interlace !== 0) throw new Error("PNG_INTERLACE_NOT_SUPPORTED");
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const rowBytes = Math.ceil(width / 8);
  if (raw.length < (rowBytes + 1) * height) throw new Error("PNG_TRUNCATED");
  const rows = [];
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (rowBytes + 1)];
    const line = Buffer.from(raw.subarray(y * (rowBytes + 1) + 1, (y + 1) * (rowBytes + 1)));
    const prev = y > 0 ? rows[y - 1] : Buffer.alloc(rowBytes);
    for (let x = 0; x < rowBytes; x++) {
      const left = x > 0 ? line[x - 1] : 0;
      const up = prev[x];
      const upLeft = x > 0 ? prev[x - 1] : 0;
      if (filter === 1) line[x] = (line[x] + left) & 0xff;
      else if (filter === 2) line[x] = (line[x] + up) & 0xff;
      else if (filter === 3) line[x] = (line[x] + ((left + up) >> 1)) & 0xff;
      else if (filter === 4) line[x] = (line[x] + paethPredictor(left, up, upLeft)) & 0xff;
      else if (filter !== 0) throw new Error("PNG_UNSUPPORTED_FILTER");
    }
    rows.push(line);
  }
  const gray = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const bit = (rows[y][x >> 3] >> (7 - (x & 7))) & 1;
      // PNG grayscale 1-bit: 0 = black ink, 1 = white. BQA gray: 255 = ink.
      gray[y * width + x] = bit === 0 ? 255 : 0;
    }
  }
  const dotsPerMm = physUnit === 1 && ppmX > 0 ? ppmX / 1000 : 8;
  return { gray, width, height, dotsPerMm };
}

function printHelp() {
  console.log(`BarcodeQA CLI v${BQA_ENGINE_VERSION}

Usage: barcode-bqa <command> [options]

Commands:
  verify-export --record <file> --reference <file> [--svg <file>] [--png <file>] [--json]
  impact     --in <records-and-notices.json> [--json]
  check      --project <dir> [--fail-on-finding] [--json]
             [--format sarif [--baseline <sarif-file>] [--suppressions <json-file>]]
  aim        --payload <str> [--expected GS1_128|CODE128|GS1_DATAMATRIX|...] [--expected-gs1|--expected-non-gs1] [--json]
  spc        --in <json-file> [--mode laney|ewma|cusum|ppk|imr|rare|g] [--json]
  msa        --in <json-file> [--mode attribute|kappa|icc|bland-altman] [--json]
  approve    --payload <str> [--symbology CODE128|GS1_128|CODE39|ITF14|EAN13|QR|DATAMATRIX|GS1_DATAMATRIX]
             [--printer toshiba-bfv4-gs-203] [--label 70x30] [--sst mes-internal-1d]
             [--dots <int>] [--svg-out <new-file>] [--png-out <new-file>] [--stress] [--json]
             [--reference <file>] [--verification] [--record-out <new-file> --id <id> --label-id <id> [--supersedes <id>]]
  plan       --payload <str> [--symbology ...] [--printer ...] [--label ...] [--max-no-reads 0..13]
  validate   --payload <str> [--printer ...] [--label ...] [--sst ...] [--dots <num>] [--json]
  tpcl       --payload <str> [--dots 3] [--pitch 33] [--width 70] [--height 30] [--json]
  zpl        --payload <str> [--dots 3] [--bar-height-dots 104] [--gs1] [--json]
  gs1        --payload <str> [--json] [--kinds GS1_DIGITAL_LINK]
  dl-parse   --payload <uri> [--require-https] [--compressed auto|true|false] [--json]
  epc        --to-urn <dl-or-gs1> [--gcp-len 7] | --to-dl <urn> [--origin https://id.gs1.org]
             | --epcis-event --payload <dl-or-gs1> [--biz-step commissioning] [--disposition active] [--urn-only]
  diagnose   --payload <str> [--symbology ...] [--printer ...] [--label ...] [--sst ...] [--dots <int>]
             [--orientation picket_fence|ladder] [--no-stress] [--no-artwork] [--observation <json>] [--history <json>] [--json]
  periodic   --in <json-file> [--mode all|gls|bls|sbls|l1|burst|fleet|recurrence|drift|cooccur] [--alpha 0.05]
             [--poisson] [--dip-direction auto|high|low|up|down] [--ramp-edge] [--min-period <num>] [--max-period <num>] [--json]
  calibrate  --in <json-file> [--alpha 0.1] [--predicted-grade <0..4>] [--claimed-status <status>] [--json]
             [--registry <reader-pins.json> --reference <source-reference.json>]
  artwork    --png <1bit-png> | --payload <str> [--symbology ...] [--dots <int>] [--iso2024] [--robust-reflectance] [--qualify] [--json]
  breakdown  --payload <str> [--symbology DATAMATRIX] [--dots <int>] [--frames 12] [--seed 42]
             [--axis name1,name2] [--target 0.9] [--json]
  status     [--strict] [--now <iso>] [--facts <json-file>] [--json]
  degrade    --payload <str> [--symbology ...] [--dots <int>] [--max-no-reads 0..13]
  Label and printer options include --ecc L|M|Q|H, --bwr <dots>, --no-mod43, --no-hri,
             --required-ais 01,10, --payload-format auto|digital-link, --stress,
             --max-no-reads 0..13 and --raster (printer commands).
  lcl        [--target 0.999] [--max-failures 0] [--trials N --failures F [--anytime]] [--json]
  profiles   [--json]
  explain    [--in <json-file>] [--payload <str> --printer ... --label ... --sst ... --dots <n>] [--replay] [--orientation picket_fence|ladder] [--json]
  schema     [--target all|approval|verifier|decode|benchmark|patch]
  patch      --in <json-file> --ops <patch-file-or-json> [--out <file> | --in-place] [--validate-approval] [--force] [--json]
  demo       --out <new-html-file>
  serve      [--host 127.0.0.1] [--port 4318]  (reads BQA_SERVER_TOKEN from env)
`);
}

async function main() {
  const { cmd, pos, flags } = parseArgs(process.argv.slice(2));
  const asJson = Boolean(flags.json);

  // Fail closed on any unrecognized BQA_TEST_FAULT value before running commands.
  readActiveFault();

  if (cmd === "help" || cmd === "--help" || cmd === "-h") {
    printHelp();
    return;
  }

  function inputFile(name) {
    const file = flags[name];
    if (typeof file !== "string" || !file.trim()) throw new Error("Expected --" + name + " <file>");
    return path.resolve(file);
  }
  function readDocument(name) {
    return parseStrictJson(fs.readFileSync(inputFile(name),"utf8"), {requireObject:true});
  }

  if (cmd === "verify-export") {
    const record = readDocument("record");
    const reference = readDocument("reference");
    const files = {};
    if ("svg" in flags) {
      const bytes = fs.readFileSync(inputFile("svg"));
      files.svg = new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(bytes);
    }
    if ("png" in flags) files.png = fs.readFileSync(inputFile("png"));
    const report = await verifyLabelFiles(record,files,reference);
    console.log(JSON.stringify(report,null,2));
    return;
  }
  if (cmd === "impact") {
    const report = traceApprovalImpact(readDocument("in"));
    console.log(JSON.stringify(report,null,2));
    if (report.affected) process.exitCode = 2;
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
    if (flags.format !== undefined && flags.format !== "sarif") {
      throw new Error("--format must be sarif when given");
    }
    if (flags.format === undefined && (flags.baseline !== undefined || flags.suppressions !== undefined)) {
      throw new Error("--baseline/--suppressions require --format sarif");
    }
    const report = auditProject(project);
    if (flags.format === "sarif") {
      const readJsonFlag = (key) => {
        if (flags[key] === undefined) return null;
        if (typeof flags[key] !== "string") throw new Error("--" + key + " requires a file path");
        return JSON.parse(fs.readFileSync(flags[key], "utf8"));
      };
      const sarif = buildAuditSarifReport(report, {
        baseline: readJsonFlag("baseline"),
        suppressions: readJsonFlag("suppressions"),
        version: BQA_ENGINE_VERSION,
      });
      console.log(JSON.stringify(sarif, null, 2));
      if (flags["fail-on-finding"] && (report.findingsCount > 0 || report.unicodeFindings.length > 0)) {
        process.exit(2);
      }
      return;
    }
    if (asJson) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(`BarcodeQA Static Audit (${report.controlsTotal} controls)`);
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

  if (cmd === "aim") {
    if (typeof flags.payload !== "string" || !flags.payload) throw new Error("--payload <str> is required");
    if (flags["expected-gs1"] && flags["expected-non-gs1"]) throw new Error("--expected-gs1 and --expected-non-gs1 are mutually exclusive");
    const out = inspectAimScanInput(unescapeControl(flags.payload), {
      expectedSymbology: typeof flags.expected === "string" ? flags.expected : null,
      expectedGs1: flags["expected-gs1"] ? true : flags["expected-non-gs1"] ? false : null,
    });
    console.log(JSON.stringify(out, null, 2));
    if (!out.ok) process.exit(2);
    return;
  }

  if (cmd === "spc" || cmd === "msa") {
    if (typeof flags.in !== "string" || !flags.in) throw new Error("--in <json-file> is required");
    const input = parseStrictJson(fs.readFileSync(flags.in, "utf8"), { requireObject: true });
    const mode = typeof flags.mode === "string" ? flags.mode : (cmd === "spc" ? "laney" : "attribute");
    let out;
    if (cmd === "spc") {
      if (mode === "laney") out = laneyPChart(input.subgroups, input.options ?? {});
      else if (mode === "ewma") out = ewmaChart(input.values, input.options ?? {});
      else if (mode === "cusum") out = bernoulliCusum(input.outcomes, input.options ?? {});
      else if (mode === "ppk") out = percentilePpk(input.values, input.options ?? {});
      else if (mode === "imr") out = individualsMovingRange(input.values, input.options ?? {});
      else if (mode === "rare") out = rareEventInterval(input);
      else if (mode === "g") out = geometricGChart(input.outcomes, input.options ?? {});
      else throw new Error("--mode must be laney|ewma|cusum|ppk|imr|rare|g");
    } else {
      if (mode === "attribute") out = attributeAgreement(input.records, input.options ?? {});
      else if (mode === "kappa") out = weightedKappa(input.pairs, input.options ?? {});
      else if (mode === "icc") out = intraclassCorrelation(input.matrix);
      else if (mode === "bland-altman") out = blandAltman(input.pairs);
      else throw new Error("--mode must be attribute|kappa|icc|bland-altman");
    }
    console.log(JSON.stringify(out, null, 2));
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
      payloadFormat: flags["payload-format"] ?? "auto",
      sourceReference: "reference" in flags ? readDocument("reference") : null,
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
      const recordPath = "record-out" in flags ? inputFile("record-out") : null;
      if (!recordPath && ("supersedes" in flags || "id" in flags || "label-id" in flags)) {
        throw new Error("Approval IDs require --record-out");
      }
      if (flags["svg-out"]) outputs.push([path.resolve(flags["svg-out"]),res.artifact.svg]);
      if (flags["png-out"]) outputs.push([path.resolve(flags["png-out"]),Buffer.from(res.artifact.pngDataUrl.split(",")[1],"base64")]);
      if (recordPath) {
        const record = createApprovalRecord(res,{id:flags.id,labelId:flags["label-id"],
          supersedes:flags.supersedes,includeSvg:Boolean(flags["svg-out"]),includePng:Boolean(flags["png-out"])});
        outputs.push([recordPath,JSON.stringify(record,null,2)+"\n"]);
      }
      const names = outputs.map(([name])=>name);
      if ("reference" in flags) names.push(inputFile("reference"));
      if (new Set(names.map(n=>process.platform==="win32"?n.toLowerCase():n)).size !== names.length) {
        throw new Error("Use different output paths");
      }
      for (const [name] of outputs) {
        if ((!flags.force || name === recordPath) && fs.existsSync(name)) throw new Error("Output file already exists " + name);
      }
      for (const [name,data] of outputs) fs.writeFileSync(name,data,{flag:flags.force && name !== recordPath?"w":"wx"});
    }
    const {stressProfile,artifact,...meta} = res;
    console.log(JSON.stringify({
      ...meta, artifact:{...artifact,bitmap:undefined,
        svg:flags["include-svg"] ? artifact.svg : "[SVG " + Buffer.byteLength(artifact.svg??"") + " bytes]"},
      ...(flags.verification ? {verification:getApprovalVerification(res)} : {}),
      ...(stressProfile?{stress:stressProfile}:{}),
    }, null, 2));
    return;
  }

  if (cmd === "gs1") {
    const payload = unescapeControl(flags.payload);
    const kinds = typeof flags.kinds === "string" ? flags.kinds.split(",").map((s) => s.trim()).filter(Boolean) : null;
    const parsed = parseMesBarcodePayload(payload, kinds ? { kinds } : {});
    console.log(JSON.stringify(parsed, null, 2));
    if (!parsed.ok) process.exit(2);
    return;
  }

  if (cmd === "dl-parse") {
    const input = typeof flags.payload === "string" ? flags.payload : (pos[0] ?? "");
    const compressedRaw = flags.compressed === undefined ? "auto" : flags.compressed;
    const compressed = compressedRaw === true || compressedRaw === "true" ? true
      : (compressedRaw === "false" ? false : "auto");
    const parsed = parseGs1DigitalLink(input, { compressed, requireHttps: Boolean(flags["require-https"]) });
    console.log(JSON.stringify(parsed, null, 2));
    if (!parsed.ok) process.exit(2);
    return;
  }

  if (cmd === "epc") {
    const gcpLen = flags["gcp-len"] !== undefined ? Number(flags["gcp-len"]) : 7;
    const origin = typeof flags.origin === "string" ? flags.origin : "https://id.gs1.org";
    let result;
    if (flags["epcis-event"]) {
      const rawPayload = unescapeControl(flags.payload ?? flags["to-urn"] ?? pos[0] ?? "");
      result = buildEpcisObjectEvent({
        payload: rawPayload,
        companyPrefixLength: gcpLen,
        origin,
        bizStep: typeof flags["biz-step"] === "string" ? flags["biz-step"] : "commissioning",
        disposition: typeof flags.disposition === "string" ? flags.disposition : "active",
        action: typeof flags.action === "string" ? flags.action : "ADD",
        eventTime: typeof flags["event-time"] === "string" ? flags["event-time"] : null,
        readPoint: typeof flags["read-point"] === "string" ? flags["read-point"] : null,
        bizLocation: typeof flags["biz-location"] === "string" ? flags["biz-location"] : null,
        includeDigitalLink: !flags["urn-only"],
      });
    } else if (typeof flags["to-dl"] === "string") {
      result = epcUrnToDigitalLink(flags["to-dl"], {
        origin,
        compressed: Boolean(flags.compressed),
      });
    } else {
      const input = unescapeControl(flags["to-urn"] ?? flags.payload ?? pos[0] ?? "");
      result = digitalLinkToEpcUrn(input, {
        companyPrefixLength: gcpLen,
        origin,
      });
    }
    console.log(JSON.stringify(result, null, 2));
    if (!result.ok) process.exit(2);
    return;
  }

  if (cmd === "diagnose") {
    const payload = typeof flags.payload === "string" ? unescapeControl(flags.payload) : "";
    if (!payload) throw new BqaError("input.invalid_option", "--payload <str> is required for diagnose.", { where: "/payload" });
    const observation = typeof flags.observation === "string"
      ? parseStrictJson(fs.readFileSync(path.resolve(flags.observation), "utf8"), { requireObject: true })
      : null;
    const rawHistory = typeof flags.history === "string"
      ? parseStrictJson(fs.readFileSync(path.resolve(flags.history), "utf8"), { requireObject: false })
      : null;
    const historyRecords = Array.isArray(rawHistory)
      ? rawHistory
      : (rawHistory && Array.isArray(rawHistory.records) ? rawHistory.records : null);
    const t0 = performance.now();
    const diag = await overlayLabelDiagnostics({
      payload,
      symbology: typeof flags.symbology === "string" ? flags.symbology : "CODE128",
      printerProfileId: typeof flags.printer === "string" ? flags.printer : "toshiba-bfv4-gs-203",
      labelSpecId: typeof flags.label === "string" ? flags.label : "70x30",
      sstPresetId: typeof flags.sst === "string" ? flags.sst : null,
      moduleDots: flags.dots !== undefined ? Number(flags.dots) : null,
      orientation: typeof flags.orientation === "string" ? flags.orientation : null,
    }, {
      includeStress: !flags["no-stress"],
      includeArtwork: !flags["no-artwork"],
      observation,
      historyRecords,
    });
    const elapsed = performance.now() - t0;
    const provenance = buildProvenanceEnvelope({
      dataset: "bqa.cli.diagnose",
      source: "computed",
      cached: false,
      inputs: [typeof flags.symbology === "string" ? flags.symbology : "CODE128"],
      computedMs: elapsed,
      servedMs: elapsed,
      version: BQA_ENGINE_VERSION,
    });
    console.log(JSON.stringify({ ...diag, provenance }, null, 2));
    return;
  }

  if (cmd === "periodic") {
    const inFile = typeof flags.in === "string" ? flags.in : pos[0];
    if (!inFile) {
      throw new BqaError("input.invalid_option", "--in <json-file> is required for periodic.", { where: "/in" });
    }
    if (flags.mode !== undefined && typeof flags.mode !== "string") {
      throw new BqaError("input.invalid_option", "--mode requires a value (all|gls|bls|sbls|l1|burst|fleet|recurrence|drift|cooccur).", { where: "/mode" });
    }
    const mode = flags.mode ?? "all";
    const allowedModes = ["all", "gls", "bls", "sbls", "l1", "burst", "fleet", "recurrence", "drift", "cooccur"];
    if (!allowedModes.includes(mode)) {
      throw new BqaError("input.invalid_option", `Invalid --mode '${mode}' (expected ${allowedModes.join("|")}).`, { where: "/mode" });
    }
    const optNum = (key, fallback) => {
      if (flags[key] === undefined) return fallback;
      if (typeof flags[key] !== "string" || !flags[key].trim() || !Number.isFinite(Number(flags[key]))) {
        throw new BqaError("input.invalid_option", `Invalid numeric option --${key}.`, { where: `/${key}` });
      }
      return Number(flags[key]);
    };
    const alpha = optNum("alpha", 0.05);
    const minPeriod = optNum("min-period", null);
    const maxPeriod = optNum("max-period", null);
    const dipDirection = typeof flags["dip-direction"] === "string" ? flags["dip-direction"] : "auto";
    const rampEdge = Boolean(flags["ramp-edge"]);
    const doc = parseStrictJson(fs.readFileSync(path.resolve(inFile), "utf8"), { requireObject: false });
    const samples = Array.isArray(doc) ? doc : (Array.isArray(doc?.samples) ? doc.samples : null);
    const strata = !Array.isArray(doc) && Array.isArray(doc?.strata) ? doc.strata : null;
    const events = !Array.isArray(doc) && Array.isArray(doc?.events) ? doc.events : null;
    const driftSamples = !Array.isArray(doc) && Array.isArray(doc?.ensembleSamples) ? doc.ensembleSamples : samples;
    const cooccurSpec = !Array.isArray(doc) && doc?.cooccurrenceSpec && typeof doc.cooccurrenceSpec === "object" ? doc.cooccurrenceSpec : null;

    if (mode === "all" && !samples && !strata && !events && !driftSamples && !cooccurSpec) {
      throw new BqaError("periodic.invalid_input", "mode=all requires an array or an object containing at least one of samples, strata, events, ensembleSamples, or cooccurrenceSpec.", { where: "/" });
    }

    const t0 = performance.now();
    const out = { version: BQA_ENGINE_VERSION, mode, isIsoGrade: false, isCertification: false };
    if ((mode === "all" || mode === "gls") && samples) {
      out.periodic = detectPeriodicDefect(samples, {
        alpha,
        minPeriod,
        maxPeriod,
        poissonRareMode: flags.poisson ? true : "auto",
      });
    } else if (mode === "gls") {
      throw new BqaError("periodic.invalid_input", "mode=gls requires an array or { samples: [...] }.", { where: "/samples" });
    }
    if (mode === "bls" || mode === "sbls") {
      if (!samples) throw new BqaError("periodic.invalid_input", `mode=${mode} requires an array or { samples: [...] }.`, { where: "/samples" });
      out.periodicDip = detectPeriodicDipBls(samples, {
        method: mode,
        alpha,
        minPeriod,
        maxPeriod,
        dipDirection,
        rampEdge,
      });
    }
    if (mode === "l1") {
      if (!samples) throw new BqaError("periodic.invalid_input", "mode=l1 requires an array or { samples: [...] }.", { where: "/samples" });
      out.periodicL1 = detectPeriodic1Norm(samples, { alpha, minPeriod, maxPeriod });
    }
    if ((mode === "all" || mode === "burst") && samples) {
      out.bursts = detectBurstSegmentsLinear(samples, {
        alpha,
        sortByTime: Boolean(flags["sort-by-time"]),
      });
    } else if (mode === "burst") {
      throw new BqaError("periodic.invalid_input", "mode=burst requires an array or { samples: [...] }.", { where: "/samples" });
    }
    if ((mode === "all" || mode === "fleet") && strata) {
      out.fleet = assessFleetHeterogeneity(strata, { alpha });
    } else if (mode === "fleet") {
      throw new BqaError("periodic.invalid_input", "mode=fleet requires { strata: [...] }.", { where: "/strata" });
    }
    if ((mode === "all" || mode === "recurrence") && events) {
      out.recurrence = classifyRecurrenceIndependence(events);
    } else if (mode === "recurrence") {
      throw new BqaError("periodic.invalid_input", "mode=recurrence requires { events: [...] }.", { where: "/events" });
    }
    if ((mode === "all" && !Array.isArray(doc) && Array.isArray(doc?.ensembleSamples)) || mode === "drift") {
      if (!driftSamples) throw new BqaError("periodic.invalid_input", "mode=drift requires { ensembleSamples: [...] } or { samples: [...] }.", { where: "/ensembleSamples" });
      out.ensembleDrift = auditEnsembleDeviceDrift(driftSamples);
    }
    if ((mode === "all" && cooccurSpec) || mode === "cooccur") {
      const spec = cooccurSpec ?? (!Array.isArray(doc) ? doc : null);
      if (!spec || !Array.isArray(spec.events)) {
        throw new BqaError("periodic.invalid_input", "mode=cooccur requires { events: [...], withCondition: {...} }.", { where: "/events" });
      }
      out.cooccurrence = analyzeFailureCooccurrence(spec.events, {
        withCondition: spec.withCondition,
        withoutCondition: spec.withoutCondition ?? null,
        assumeWithinRunExchangeability: spec.assumeWithinRunExchangeability ?? false,
        alpha,
      });
    }
    const elapsed = performance.now() - t0;
    out.provenance = buildProvenanceEnvelope({
      dataset: "bqa.cli.periodic",
      source: "computed",
      cached: false,
      inputs: [mode],
      computedMs: elapsed,
      servedMs: elapsed,
      version: BQA_ENGINE_VERSION,
    });
    console.log(JSON.stringify(out, null, 2));
    return;
  }

  if (cmd === "calibrate") {
    const inFile = typeof flags.in === "string" ? flags.in : pos[0];
    if (!inFile) {
      throw new BqaError("input.invalid_option", "--in <json-file> is required for calibrate.", { where: "/in" });
    }
    let alpha = 0.1;
    if (flags.alpha !== undefined) {
      if (typeof flags.alpha !== "string" || !flags.alpha.trim() || !Number.isFinite(Number(flags.alpha))) {
        throw new BqaError("input.invalid_option", "Invalid --alpha (expected 0 < alpha < 1).", { where: "/alpha" });
      }
      alpha = Number(flags.alpha);
    }
    if (!Number.isFinite(alpha) || !(alpha > 0 && alpha < 1)) {
      throw new BqaError("input.invalid_option", "Invalid --alpha (expected 0 < alpha < 1).", { where: "/alpha" });
    }
    const doc = parseStrictJson(fs.readFileSync(path.resolve(inFile), "utf8"), { requireObject: true });
    const t0 = performance.now();
    const out = { version: BQA_ENGINE_VERSION, predicted: true, isIsoGrade: false, isCertification: false };
    const pairs = Array.isArray(doc.calibrationPairs) ? doc.calibrationPairs : (Array.isArray(doc.pairs) ? doc.pairs : null);
    if (pairs) {
      out.reliability = assessPredictorReliability(doc.stratum ?? {}, pairs);
      let predGrade = doc.predictedGrade;
      if (flags["predicted-grade"] !== undefined) {
        if (typeof flags["predicted-grade"] !== "string" || !flags["predicted-grade"].trim() || !Number.isFinite(Number(flags["predicted-grade"]))) {
          throw new BqaError("input.invalid_option", "Invalid --predicted-grade (expected number in 0..4).", { where: "/predictedGrade" });
        }
        predGrade = Number(flags["predicted-grade"]);
      }
      if (predGrade != null) {
        out.conformalInterval = calibrateConformalGradeInterval(predGrade, pairs, {
          alpha,
          testWeight: doc.testWeight ?? 1.0,
          testMeasurementError: doc.testMeasurementError ?? 0,
          stratum: doc.stratum ?? {},
        });
      }
    }
    const evRecords = Array.isArray(doc.evidenceRecords) ? doc.evidenceRecords : (Array.isArray(doc.evidence) ? doc.evidence : null);
    if (evRecords) {
      const claimedStatus = typeof flags["claimed-status"] === "string" ? flags["claimed-status"] : (doc.claimedStatus ?? null);
      out.verificationBasis = classifyVerificationBasis(evRecords, { claimedStatus,
        readerRegistry: "registry" in flags ? readDocument("registry").readers : [],
        sourceReference: "reference" in flags ? readDocument("reference") : null });
    }
    if (!pairs && !evRecords) {
      throw new BqaError("input.invalid_option", "calibrate JSON requires calibrationPairs (or pairs) and/or evidenceRecords (or evidence).", { where: "/" });
    }
    const elapsed = performance.now() - t0;
    out.provenance = buildProvenanceEnvelope({
      dataset: "bqa.cli.calibrate",
      source: "computed",
      cached: false,
      inputs: [pairs ? "pairs" : null, evRecords ? "evidence" : null].filter(Boolean),
      computedMs: elapsed,
      servedMs: elapsed,
      version: BQA_ENGINE_VERSION,
    });
    console.log(JSON.stringify(out, null, 2));
    return;
  }

  if (cmd === "artwork") {
    const pngPath = typeof flags.png === "string" ? flags.png : pos[0];
    const iso2024Metrics = Boolean(flags.iso2024);
    const robustReflectance = Boolean(flags["robust-reflectance"]);
    let result;
    let source;
    let qualification = null;
    const runQualify = (gray, width, height, expectedPayload, symbology) => qualifyExportedArtwork({
      gray,
      width,
      height,
      expectedPayload,
      symbology,
      decodeFn: (frame) => runVisionCascade({ ...frame, budgetMs: 250 }),
    });
    if (pngPath) {
      const decoded = decode1BitPng(fs.readFileSync(path.resolve(pngPath)));
      result = analyzeArtwork({
        pixels: decoded.gray, width: decoded.width, height: decoded.height,
        dotsPerMm: flags["dots-per-mm"] !== undefined ? Number(flags["dots-per-mm"]) : decoded.dotsPerMm,
        symbology: flags.symbology ?? null,
        moduleDots: flags.dots !== undefined ? Number(flags.dots) : null,
        iso2024Metrics,
        robustReflectance,
      });
      if (flags.qualify) {
        if (typeof flags.expected !== "string" || !flags.expected) {
          throw new BqaError("input.invalid_option", "artwork --png --qualify requires --expected <payload>.", { where: "/expected" });
        }
        qualification = await runQualify(decoded.gray, decoded.width, decoded.height, unescapeControl(flags.expected), flags.symbology ?? null);
      }
      source = { type: "png1bit", file: path.basename(pngPath), width: decoded.width, height: decoded.height };
    } else if (typeof flags.payload === "string" && flags.payload) {
      const payload = unescapeControl(flags.payload);
      const approved = await validateAndApproveLabel({
        payload, symbology: flags.symbology ?? "CODE128", labelSpecId: flags.label ?? "70x50",
        printerProfileId: flags.printer ?? "toshiba-bfv4-gs-203",
        moduleDots: flags.dots !== undefined ? Number(flags.dots) : null, renderSvg: false,
        ...(flags["payload-format"] ? { payloadFormat: flags["payload-format"] } : {}),
      });
      if (!approved.approved) { console.log(JSON.stringify(approved, null, 2)); process.exit(2); }
      const a = approved.artifact;
      const gray = toGray255(a.bitmap);
      result = analyzeArtwork({
        pixels: gray, width: a.widthDots, height: a.heightDots,
        dotsPerMm: a.dotsPerMm, symbology: a.symbology, moduleDots: a.moduleDots,
        iso2024Metrics,
        robustReflectance,
      });
      if (flags.qualify) {
        qualification = await runQualify(gray, a.widthDots, a.heightDots, payload, a.symbology);
      }
      source = { type: "approved-artifact", width: a.widthDots, height: a.heightDots, sha256: a.sha256 };
    } else {
      throw new Error("artwork requires --png <1bit-png> or --payload <str>");
    }
    console.log(JSON.stringify({ source, ...result, ...(qualification ? { multiScaleQualification: qualification } : {}) }, null, 2));
    return;
  }

  if (cmd === "breakdown") {
    if (typeof flags.payload !== "string" || !flags.payload) throw new Error("--payload <str> is required");
    const approved = await validateAndApproveLabel({
      payload: unescapeControl(flags.payload), symbology: flags.symbology ?? "DATAMATRIX",
      labelSpecId: flags.label ?? "70x50", printerProfileId: flags.printer ?? "toshiba-bfv4-ts-300",
      moduleDots: flags.dots !== undefined ? Number(flags.dots) : 3, renderSvg: false,
    });
    if (!approved.approved) { console.log(JSON.stringify(approved, null, 2)); process.exit(2); }
    const axes = typeof flags.axis === "string" ? flags.axis.split(",").map((s) => s.trim()).filter(Boolean) : undefined;
    const report = await runBreakdownSuite(approved.artifact, {
      axes,
      framesPerPoint: flags.frames !== undefined ? Number(flags.frames) : 12,
      seed: flags.seed !== undefined ? Number(flags.seed) : 42,
      targetReadRate: flags.target !== undefined ? Number(flags.target) : 0.9,
    });
    console.log(JSON.stringify({ moduleDots: approved.artifact.moduleDots, ...report }, null, 2));
    if (report.misreads > 0) process.exitCode = 2;
    return;
  }

  if (cmd === "status") {
    const now = typeof flags.now === "string" ? Date.parse(flags.now) : resolveDeterministicNow().ms;
    if (!Number.isFinite(now)) throw new Error("INVALID --now");
    let hostFacts = {};
    if (typeof flags.facts === "string") {
      hostFacts = parseStrictJson(fs.readFileSync(path.resolve(flags.facts), "utf8"), { requireObject: true });
    }
    const report = checkReaderFreshness({ now, hostFacts, strict: Boolean(flags.strict) });
    console.log(JSON.stringify(report, null, 2));
    if (report.gate.blocked) process.exitCode = 2;
    return;
  }

  if (cmd === "explain") {
    let rawReq = {};
    if (typeof flags.in === "string") {
      rawReq = parseStrictJson(fs.readFileSync(path.resolve(flags.in), "utf8"), { requireObject: true });
    } else {
      const optNum = (key) => {
        if (flags[key] === undefined) return undefined;
        if (typeof flags[key] !== "string" || !flags[key].trim() || !Number.isFinite(Number(flags[key]))) {
          throw new BqaError("input.invalid_option", `Invalid numeric option --${key}`, { where: `/${key}` });
        }
        return Number(flags[key]);
      };
      if (typeof flags.payload === "string") rawReq.payload = unescapeControl(flags.payload);
      if (typeof flags.symbology === "string") rawReq.symbology = flags.symbology;
      if (flags.gs1) {
        if (!rawReq.symbology || rawReq.symbology === "CODE128") rawReq.symbology = "GS1_128";
        else if (rawReq.symbology === "DATAMATRIX") rawReq.symbology = "GS1_DATAMATRIX";
        rawReq.requireGs1 = true;
      }
      if (typeof flags.printer === "string") rawReq.printerProfileId = flags.printer;
      if (typeof flags.label === "string") rawReq.labelSpecId = flags.label;
      if (flags.width !== undefined || flags.height !== undefined || flags.margin !== undefined) {
        rawReq.labelSpec = {};
        if (flags.width !== undefined) rawReq.labelSpec.widthMm = optNum("width");
        if (flags.height !== undefined) rawReq.labelSpec.heightMm = optNum("height");
        if (flags.margin !== undefined) rawReq.labelSpec.marginMm = optNum("margin");
      }
      if (typeof flags.sst === "string") rawReq.sstPresetId = flags.sst;
      if (flags.dots !== undefined) rawReq.moduleDots = optNum("dots");
      if (flags["bar-height"] !== undefined) rawReq.barHeightMm = optNum("bar-height");
      if (flags.bwr !== undefined) rawReq.bwrDots = optNum("bwr");
      if (typeof flags.ecc === "string") rawReq.qrEcc = flags.ecc;
      if (flags["no-mod43"]) rawReq.code39Mod43 = false;
      if (typeof flags["required-ais"] === "string") {
        rawReq.requiredAis = flags["required-ais"].split(",").map((s) => s.trim()).filter(Boolean);
      }
      if (typeof flags["payload-format"] === "string") rawReq.payloadFormat = flags["payload-format"];
      if (flags.stress) rawReq.runDegradations = true;
      if (flags["max-no-reads"] !== undefined) rawReq.maxNoReads = optNum("max-no-reads");
    }
    const explained = explainLabelRequest(rawReq);
    const extra = {};
    if (flags.replay) {
      extra.replay = buildReplayCommands("approve", {
        ...rawReq,
        ...(typeof flags.orientation === "string" ? { orientation: flags.orientation } : {}),
      });
    }
    if (typeof flags.orientation === "string") {
      extra.thermalOrientationRisk = assessThermalOrientationRisk({
        symbology: explained.fields.symbology.value,
        orientation: flags.orientation,
        moduleDots: explained.fields.moduleDots.value ?? 3,
      });
    }
    if (asJson) {
      console.log(JSON.stringify({ ...explained, ...extra }, null, 2));
    } else {
      process.stdout.write(renderExplainText(explained));
      if (extra.thermalOrientationRisk) {
        process.stdout.write(`Thermal Orientation (${extra.thermalOrientationRisk.orientation}): risk=${extra.thermalOrientationRisk.riskLevel} (${extra.thermalOrientationRisk.recommendation})\n`);
      }
      if (extra.replay) {
        process.stdout.write(`Replay CLI: ${extra.replay.cli}\n`);
        process.stdout.write(`Replay curl: ${extra.replay.curl}\n`);
      }
    }
    return;
  }

  if (cmd === "schema") {
    const target = typeof flags.target === "string" ? flags.target : (pos[0] ?? "all");
    const schema = buildBqaJsonSchema(target);
    console.log(JSON.stringify(schema, null, 2));
    return;
  }

  if (cmd === "patch") {
    if (typeof flags.in !== "string" || !flags.in) {
      throw new BqaError("input.invalid_option", "--in <json-file> is required for patch.", { where: "/in" });
    }
    if (typeof flags.ops !== "string" || !flags.ops) {
      throw new BqaError("input.invalid_option", "--ops <patch-file-or-json> is required for patch.", { where: "/ops" });
    }
    const inPath = path.resolve(flags.in);
    const doc = parseStrictJson(fs.readFileSync(inPath, "utf8"), { requireObject: false });
    const opsRaw = flags.ops.trim().startsWith("[")
      ? flags.ops
      : fs.readFileSync(path.resolve(flags.ops), "utf8");
    const ops = parseStrictJson(opsRaw, { requireObject: false });
    const validateApproval = Boolean(flags["validate-approval"]);
    const patched = applyAtomicJsonPatch(doc, ops, {
      validator: validateApproval
        ? (candidate) => {
            explainLabelRequest(candidate);
            return { ok: true };
          }
        : null,
    });
    if (validateApproval && patched.document && typeof patched.document === "object" && typeof patched.document.payload === "string") {
      const approval = await validateAndApproveLabel({ ...patched.document, renderSvg: false });
      if (!approval.approved) {
        throw new BqaError(
          "patch.operation_failed",
          `Patched approval request was rejected: ${approval.reasonCodes.join(", ")}`,
          {
            where: "/",
            hint: "Adjust the patch operations so all 6 BarcodeQA approval gates pass; no output was written.",
            details: { reasonCodes: approval.reasonCodes },
          },
        );
      }
    }
    const inPlace = Boolean(flags["in-place"]);
    const outPath = inPlace ? inPath : (typeof flags.out === "string" ? path.resolve(flags.out) : null);
    if (outPath) {
      if (!inPlace && !flags.force && fs.existsSync(outPath)) {
        throw new BqaError("input.invalid_option", `Output file already exists: ${outPath}`, {
          where: "/out",
          hint: "Pass --force to overwrite an existing output path, or use --in-place.",
        });
      }
      const tmpPath = `${outPath}.bqa-tmp-${process.pid}-${Date.now()}`;
      try {
        fs.writeFileSync(tmpPath, patched.canonicalJson, { encoding: "utf8", flag: "wx" });
        fs.renameSync(tmpPath, outPath);
      } catch (writeErr) {
        try { fs.unlinkSync(tmpPath); } catch {}
        throw writeErr;
      }
      if (asJson) {
        console.log(JSON.stringify({ ok: true, appliedOps: patched.appliedOps, outPath, bytes: Buffer.byteLength(patched.canonicalJson, "utf8") }, null, 2));
      } else {
        console.log(`Patched ${outPath} (${patched.appliedOps} ops, atomic write).`);
      }
      return;
    }
    process.stdout.write(patched.canonicalJson);
    return;
  }

  if (cmd === "lcl") {
    if (flags.trials !== undefined) {
      const trials = Number(flags.trials);
      const failures = Number(flags.failures ?? 0);
      if (!Number.isSafeInteger(trials) || trials < 1) throw new Error("INVALID_TRIALS");
      const lcl = clopperPearsonLowerBound(trials, failures, 0.05);
      const out = {
        trials,
        failures,
        observedRate: Number(((trials - failures) / trials).toFixed(6)),
        oneSided95Lcl: lcl,
        ...(flags.anytime ? { anytimeValid95Lcl: anytimeValidLowerBound(trials, failures, 0.05) } : {}),
      };
      console.log(JSON.stringify(out, null, 2));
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
  if (process.argv.includes("--json")) {
    console.error(JSON.stringify(formatErrorPayload(err), null, 2));
  } else {
    console.error(`ERROR: ${err.message}`);
    if (err instanceof BqaError) {
      if (err.code) console.error(`  code: ${err.code}`);
      if (err.where) console.error(`  where: ${err.where}`);
      if (err.hint) console.error(`  hint: ${err.hint}`);
    }
  }
  process.exit(1);
});
