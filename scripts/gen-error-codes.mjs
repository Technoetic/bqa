#!/usr/bin/env node
/**
 * Generate or verify `docs/reference/error-codes.md` from the single-source
 * `ERROR_CODE_CATALOGUE` in `lib/core/diagnostics.mjs`.
 *
 * Usage:
 *   node scripts/gen-error-codes.mjs          # print markdown to stdout
 *   node scripts/gen-error-codes.mjs --write  # write docs/reference/error-codes.md
 *   node scripts/gen-error-codes.mjs --check  # fail if committed doc differs
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderErrorCodesMarkdown, ERROR_CODE_CATALOGUE } from "../lib/core/diagnostics.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const TARGET = path.join(ROOT, "docs", "reference", "error-codes.md");

const md = renderErrorCodesMarkdown();

if (process.argv.includes("--check")) {
  const existing = fs.existsSync(TARGET)
    ? fs.readFileSync(TARGET, "utf8").replace(/\r\n/g, "\n")
    : null;
  if (existing !== md) {
    console.error("ERROR: docs/reference/error-codes.md is out of date. Run `npm run gen:error-codes`.");
    process.exit(1);
  }
  console.log(`OK: docs/reference/error-codes.md matches catalogue (${ERROR_CODE_CATALOGUE.length} codes).`);
} else if (process.argv.includes("--write")) {
  fs.mkdirSync(path.dirname(TARGET), { recursive: true });
  fs.writeFileSync(TARGET, md, "utf8");
  console.log(`Wrote docs/reference/error-codes.md (${ERROR_CODE_CATALOGUE.length} codes).`);
} else {
  process.stdout.write(md);
}
