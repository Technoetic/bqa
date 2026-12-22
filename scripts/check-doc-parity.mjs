#!/usr/bin/env node
/**
 * Doc-code parity, manifest consistency, browser bundle freshness,
 * and public-repository hygiene checker.
 */

import fs from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BQA_ENGINE_VERSION } from "../lib/core/profiles.mjs";
import { AUDIT_CONTROLS } from "../lib/audit/controls.mjs";
import { buildBundleSources } from "../lib/browser/build-bundle.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const errors = [];
const assertEq = (label, a, b) => {
  if (a !== b) errors.push(`${label}: expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);
};
const assertOk = (label, cond) => {
  if (!cond) errors.push(`Assertion failed: ${label}`);
};

const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), "utf8"));
const readText = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8").replace(/\r\n/g, "\n");

// 1. Version parity across all manifests & code
const pkg = readJson("package.json");
const agyManifest = readJson("plugin.json");
const claudeManifest = readJson(".claude-plugin/plugin.json");
const claudeMarket = readJson(".claude-plugin/marketplace.json");
const codexManifest = readJson(".codex-plugin/plugin.json");
const agentsMarket = readJson(".agents/plugins/marketplace.json");

assertEq("BQA_ENGINE_VERSION vs package.json", BQA_ENGINE_VERSION, pkg.version);
assertEq("plugin.json version", agyManifest.version, pkg.version);
assertEq(".claude-plugin/plugin.json version", claudeManifest.version, pkg.version);
assertEq(".claude-plugin/marketplace.json plugin version", claudeMarket.plugins[0].version, pkg.version);
assertEq(".codex-plugin/plugin.json version", codexManifest.version, pkg.version);
assertEq("plugin name consistency (agy vs claude)", agyManifest.name, claudeManifest.name);
assertEq("plugin name consistency (agy vs codex)", agyManifest.name, codexManifest.name);
assertEq("plugin name consistency (agy vs agents marketplace)", agyManifest.name, agentsMarket.plugins[0].name);

// 2. All 21 controls documented in docs/controls.md
const controlsDoc = readText("docs/controls.md");
assertEq("AUDIT_CONTROLS count", AUDIT_CONTROLS.length, 21);
for (const ctrl of AUDIT_CONTROLS) {
  assertOk(`docs/controls.md documents ${ctrl.id}`, controlsDoc.includes(`**${ctrl.id}**`));
}

// 3. All 59 references present in docs/references.md
const refsDoc = readText("docs/references.md");
for (let n = 1; n <= 59; n++) {
  assertOk(`docs/references.md contains #${n}`, new RegExp(`^${n}\\.\\s+\\*\\*`, "m").test(refsDoc));
}

// 4. Skills exist and have valid YAML frontmatter
for (const skill of ["barcode-bqa", "mes-barcode-audit", "mes-camera-scan"]) {
  const rel = `skills/${skill}/SKILL.md`;
  assertOk(`${rel} exists`, fs.existsSync(path.join(ROOT, rel)));
  const txt = readText(rel);
  assertOk(`${rel} starts with YAML frontmatter`, txt.startsWith("---\nname: "));
}

// 5. Required assets & SVG art exist
for (const rel of [
  "assets/icon.png",
  "docs/art/hero.svg",
  "docs/art/kpi-overview.svg",
  "docs/art/badge-release.svg",
  "docs/art/badge-zero-dep.svg",
  "docs/art/badge-controls.svg",
  "docs/art/badge-tests.svg",
  "docs/art/badge-license.svg",
]) {
  assertOk(`${rel} exists`, fs.existsSync(path.join(ROOT, rel)));
  if (rel.endsWith(".svg") && fs.existsSync(path.join(ROOT, rel))) {
    const svg = readText(rel);
    // Catch unescaped bare '&' in XML SVG files
    assertOk(`${rel} has no unescaped XML ampersand`, !/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/.test(svg));
  }
}

// 6. Browser dist bundles exist and match buildBundleSources() byte-for-byte
const { esmBody, iifeBody } = buildBundleSources();
const distEsm = fs.existsSync(path.join(ROOT, "dist/mes-barcode-bqa.mjs")) ? readText("dist/mes-barcode-bqa.mjs") : null;
const distIife = fs.existsSync(path.join(ROOT, "dist/mes-barcode-bqa.global.js")) ? readText("dist/mes-barcode-bqa.global.js") : null;
assertOk("dist/mes-barcode-bqa.mjs matches source", distEsm === esmBody);
assertOk("dist/mes-barcode-bqa.global.js matches source", distIife === iifeBody);

// Fail on silent reader substitution or removal of the embedded notices.
const reader = readText("vendor/zxing-reader.mjs");
assertEq("pinned offline reader sha256", createHash("sha256").update(reader).digest("hex"),
  "c69e89b9e2a783ea5534e36e1830ef05c6ca3af73fee7cd272cab4ad61299b2c");
assertOk("third-party notices are embedded", reader.includes(readText("THIRD_PARTY_NOTICES.txt")));
assertOk("no remote reader loader", !reader.includes("jsdelivr") && reader.includes("wasmBinary"));
assertOk("source badge matches current engine", readText("docs/art/badge-release.svg").includes("v" + pkg.version));

// 7. Public repo hygiene & stale-count parity (zero private identifiers, local paths, secrets, or stale control counts)
const genericHygienePatterns = [
  { label: "RFC1918 private IPv4", re: new RegExp("\\b(?:10\\.\\d{1,3}|192\\.168|172\\.(?:1[6-9]|2\\d|3[01]))\\.\\d{1,3}\\.\\d{1,3}\\b") },
  { label: "Local Windows user path", re: new RegExp("[A-Za-z]:\\\\Users\\\\[^\\\\\\s]+") },
  { label: "Local POSIX home path", re: new RegExp("/(?:Users|home)/[A-Za-z0-9._-]+/") },
  { label: "GitHub / AWS / API secret prefix", re: new RegExp("\\b(?:ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|sk-live-[A-Za-z0-9]{16,})\\b") },
  { label: "Private key PEM header", re: new RegExp("-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----") },
];
const staleCopyPatterns = [
  { label: "Stale legacy control count", re: new RegExp("\\b(?:" + "1" + "8 (?:controls|static|barcode|MES)|" + "1" + "8-control|all " + "1" + "8|B01[-\\u2013]B1" + "8)\\b", "i") },
  { label: "Stale ZPL legacy FH indicator", re: new RegExp("\\^F" + "H_") },
];
function walkHygiene(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === ".git" || entry.name === "node_modules") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) { walkHygiene(full); continue; }
    if (!/\.(mjs|js|cjs|json|md|yml|yaml|html|css|svg|py)$/i.test(entry.name)) continue;
    const content = fs.readFileSync(full, "utf8");
    const rel = path.relative(ROOT, full);
    for (const pat of genericHygienePatterns) {
      if (pat.re.test(content)) {
        errors.push(`Hygiene violation (${pat.label}) in ${rel}`);
      }
    }
    for (const pat of staleCopyPatterns) {
      if (pat.re.test(content)) {
        errors.push(`Doc/code parity violation (${pat.label}) in ${rel}`);
      }
    }
  }
}
walkHygiene(ROOT);

if (errors.length > 0) {
  console.error("PARITY CHECK FAILED:");
  for (const e of errors) console.error("  -", e);
  process.exit(1);
}
console.log(`PARITY OK: v${pkg.version}, 21/21 controls, 59/59 references, 3 skills, dist bundles fresh, 0 hygiene issues.`);
