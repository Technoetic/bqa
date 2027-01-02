#!/usr/bin/env node
/**
 * Standalone browser bundle generator with embedded third-party notices.
 * Concatenates the isomorphic core + browser plugin into:
 * - dist/mes-barcode-bqa.mjs (standalone browser ESM)
 * - dist/mes-barcode-bqa.global.js (IIFE attaching window.MesBarcodeBqa for drop-in <script> use)
 *
 * Supports `--check` mode for CI / doc-code parity verification.
 */

import fs from "node:fs";
import { BQA_ENGINE_VERSION } from "../core/profiles.mjs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..", "..");

const MODULE_ORDER = [
  "lib/core/profiles.mjs",
  "lib/core/diagnostics.mjs",
  "lib/core/gs1.mjs",
  "lib/core/digital-link.mjs",
  "lib/core/code128.mjs",
  "lib/core/symbologies.mjs",
  "lib/core/qr.mjs",
  "lib/core/datamatrix.mjs",
  "lib/core/rs-erasure.mjs",
  "lib/core/png1bit.mjs",
  "lib/core/export-check.mjs",
  "lib/core/approve.mjs",
  "lib/core/approval-history.mjs",
  "lib/core/printers.mjs",
  "lib/core/artwork.mjs",
  "lib/core/degradations.mjs",
  "vendor/zxing-reader.mjs",
  "lib/core/offline-reader.mjs",
  "lib/core/vision-restore.mjs",
  "lib/core/vision.mjs",
  "lib/core/breakdown.mjs",
  "lib/core/scanner-input.mjs",
  "lib/core/periodic-bls.mjs",
  "lib/core/telemetry.mjs",
  "lib/core/contracts.mjs",
  "lib/core/calibration-basis.mjs",
  "lib/core/design-tools.mjs",
  "lib/core/diagnose.mjs",
  "lib/core/aim-scan.mjs",
  "lib/core/spc.mjs",
  "lib/core/msa.mjs",
  "lib/core/stratified-comparison.mjs",
  "lib/browser/mes-plugin.mjs",
];

function stripLocalImports(src) {
  // Remove single-line and multi-line relative import statements
  return src
    .replace(/^import\s+[\s\S]*?from\s+["']\.[^"']+["'];?\s*$/gm, "")
    .replace(/^\s*\n/gm, "\n");
}

function collectExportedNames(src) {
  const names = [];
  const re = /^export\s+(?:async\s+)?(?:function|class|const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)/gm;
  let m;
  while ((m = re.exec(src)) !== null) names.push(m[1]);
  return names;
}

export function buildBundleSources() {
  const header = `/* mes-barcode-bqa v${BQA_ENGINE_VERSION} — Standalone bundle with embedded notices. Rebuild with npm run build:browser. */\n`;
  const sections = [];
  const allExports = [];

  for (const rel of MODULE_ORDER) {
    const abs = path.join(ROOT, rel);
    const raw = fs.readFileSync(abs, "utf8").replace(/\r\n/g, "\n");
    const cleaned = stripLocalImports(raw);
    allExports.push(...collectExportedNames(cleaned));
    sections.push(`// === ${rel} ===\n${cleaned.trim()}\n`);
  }

  const esmBody = `${header}\n${sections.join("\n")}\n`;
  const iifeBody = [
    header,
    "(function (globalScope) {",
    '  "use strict";',
    sections.join("\n").replace(/^export\s+/gm, ""),
    `  const api = Object.freeze({ ${[...new Set(allExports)].join(", ")} });`,
    '  if (typeof globalScope !== "undefined") globalScope.MesBarcodeBqa = api;',
    '  if (typeof module !== "undefined" && module.exports) module.exports = api;',
    '})(typeof globalThis !== "undefined" ? globalThis : window);',
    "",
  ].join("\n");

  return { esmBody, iifeBody, exportCount: new Set(allExports).size };
}

function main() {
  const checkOnly = process.argv.includes("--check");
  const { esmBody, iifeBody, exportCount } = buildBundleSources();
  const distDir = path.join(ROOT, "dist");
  const esmPath = path.join(distDir, "mes-barcode-bqa.mjs");
  const iifePath = path.join(distDir, "mes-barcode-bqa.global.js");

  if (checkOnly) {
    const curEsm = fs.existsSync(esmPath) ? fs.readFileSync(esmPath, "utf8").replace(/\r\n/g, "\n") : null;
    const curIife = fs.existsSync(iifePath) ? fs.readFileSync(iifePath, "utf8").replace(/\r\n/g, "\n") : null;
    if (curEsm !== esmBody || curIife !== iifeBody) {
      console.error("ERROR: dist browser bundles are out of date. Run `npm run build:browser`.");
      process.exit(1);
    }
    console.log(`OK: dist bundles up to date (${exportCount} exports).`);
    return;
  }

  fs.mkdirSync(distDir, { recursive: true });
  fs.writeFileSync(esmPath, esmBody, "utf8");
  fs.writeFileSync(iifePath, iifeBody, "utf8");
  console.log(`Built dist/mes-barcode-bqa.mjs (${esmBody.length} B) and dist/mes-barcode-bqa.global.js (${iifeBody.length} B) with ${exportCount} exports.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  main();
}
