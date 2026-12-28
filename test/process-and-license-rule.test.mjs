import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const PINNED_ZXING_SHA256 = "c69e89b9e2a783ea5534e36e1830ef05c6ca3af73fee7cd272cab4ad61299b2c";

function walkJsFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkJsFiles(abs));
    else if (/\.(mjs|js|cjs)$/i.test(entry.name)) out.push(abs);
  }
  return out;
}

test("Isomorphic browser boundary: lib/core/* and lib/browser/* (except build-bundle.mjs) have zero node:* imports", () => {
  const targets = [
    ...walkJsFiles(path.join(ROOT, "lib", "core")),
    ...walkJsFiles(path.join(ROOT, "lib", "browser")).filter((p) => path.basename(p) !== "build-bundle.mjs"),
  ];
  assert.ok(targets.length >= 18, "Expected isomorphic modules under lib/core and lib/browser");
  const violations = [];
  const nodeImportRe = /\b(?:from\s+["']node:|import\s*\(\s*["']node:|require\s*\(\s*["']node:)/;
  for (const abs of targets) {
    const src = fs.readFileSync(abs, "utf8");
    if (nodeImportRe.test(src)) {
      violations.push(path.relative(ROOT, abs));
    }
  }
  assert.deepEqual(violations, [], `Found forbidden node:* imports in isomorphic modules: ${violations.join(", ")}`);
});

test("Process & license isolation: lib/ and vendor/ contain zero GPL/external oracle imports or remote CDN loaders", () => {
  const targets = [
    ...walkJsFiles(path.join(ROOT, "lib")),
    ...walkJsFiles(path.join(ROOT, "vendor")),
  ];
  const forbiddenPatterns = [
    { label: "GPL bashrc2/datamatrix import or bundle", re: /\b(?:from|import|require)\s*\(?["'][^"']*bashrc2[^"']*["']/i },
    { label: "External C oracle gs1encoders / zbar / zint / libdmtx import", re: /\b(?:from|import|require)\s*\(?["'][^"']*(?:gs1encoders|libgs1|zbar|zint|libdmtx)[^"']*["']/i },
    { label: "Upstream axionMultiPhysics code import", re: /\b(?:from|import|require)\s*\(?["'][^"']*axionMultiPhysics[^"']*["']/i },
    { label: "UNC Non-Commercial robust-outlier-rejection import", re: /\b(?:from|import|require)\s*\(?["'][^"']*(?:robust-outlier-rejection|nickk124)[^"']*["']/i },
    { label: "Upstream photutils / quirc / rqrr / tls / astroscrappy import", re: /\b(?:from|import|require)\s*\(?["'][^"']*(?:photutils|quirc|rqrr|hippke|transitleastsquares|astroscrappy)[^"']*["']/i },
    { label: "Remote CDN loader (jsdelivr/unpkg/cdnjs)", re: /https?:\/\/(?:cdn\.jsdelivr\.net|unpkg\.com|cdnjs\.cloudflare\.com)/i },
    { label: "GPL license header copied into lib/", re: /GNU GENERAL PUBLIC LICENSE/i },
  ];
  const violations = [];
  for (const abs of targets) {
    const src = fs.readFileSync(abs, "utf8");
    const rel = path.relative(ROOT, abs);
    for (const pat of forbiddenPatterns) {
      if (pat.re.test(src)) violations.push(`${rel}: ${pat.label}`);
    }
  }
  assert.deepEqual(violations, [], `License/process isolation violations: ${violations.join("; ")}`);
});

test("Pinned vendor/zxing-reader.mjs SHA-256 and embedded third-party notices remain intact", () => {
  const readerPath = path.join(ROOT, "vendor", "zxing-reader.mjs");
  const noticesPath = path.join(ROOT, "THIRD_PARTY_NOTICES.txt");
  const reader = fs.readFileSync(readerPath, "utf8").replace(/\r\n/g, "\n");
  const notices = fs.readFileSync(noticesPath, "utf8").replace(/\r\n/g, "\n");
  const actualSha = crypto.createHash("sha256").update(reader).digest("hex");
  assert.equal(actualSha, PINNED_ZXING_SHA256);
  assert.ok(reader.includes(notices), "vendor/zxing-reader.mjs must embed THIRD_PARTY_NOTICES.txt");
});

test("docs/references.md documents clean-room concept-only boundaries for GPL and BSD conceptual references", () => {
  const refs = fs.readFileSync(path.join(ROOT, "docs", "references.md"), "utf8");
  assert.match(refs, /bashrc2\/datamatrix/i, "docs/references.md must cite bashrc2/datamatrix");
  assert.match(refs, /GPL-3\.0/i, "docs/references.md must disclose GPL-3.0 license boundary");
  assert.match(refs, /bsafdi\/axionMultiPhysics/i, "docs/references.md must cite bsafdi/axionMultiPhysics");
  assert.match(refs, /BSD-3-Clause/i, "docs/references.md must disclose BSD-3-Clause conceptual reference boundary");
  assert.match(refs, /nickk124\/robust-outlier-rejection/i, "docs/references.md must cite nickk124/robust-outlier-rejection");
  assert.match(refs, /UNC Non-Commercial/i, "docs/references.md must disclose UNC Non-Commercial conceptual-only boundary");
  assert.match(refs, /astropy\/photutils/i, "docs/references.md must cite astropy/photutils");
  assert.match(refs, /dlbeer\/quirc/i, "docs/references.md must cite dlbeer/quirc");
  assert.match(refs, /WanzenBug\/rqrr/i, "docs/references.md must cite WanzenBug/rqrr");
  assert.match(refs, /hippke\/tls/i, "docs/references.md must cite hippke/tls");
});
