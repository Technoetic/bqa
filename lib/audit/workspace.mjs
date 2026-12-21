/**
 * Safe untrusted workspace scanner:
 * - Rejects symlinks and path escapes outside the selected project root
 * - Enforces per-file (2 MiB), total-bytes (32 MiB), and total-file (5,000) budgets
 * - Flags hidden bidirectional / zero-width Unicode control characters
 */

import fs from "node:fs";
import path from "node:path";

const DEFAULT_EXTS = new Set([".js", ".mjs", ".cjs", ".ts", ".tsx", ".jsx", ".html", ".htm", ".css", ".json"]);
const SKIP_DIRS = new Set([
  ".git", "node_modules", "dist", "build", "coverage", ".next", ".nuxt", ".runtime", "__pycache__", "vendor",
]);

const BIDI_OR_INVISIBLE_RE = /[\u061C\u202A-\u202E\u2066-\u2069\u200B-\u200F\uFEFF]/g;

export function detectHiddenUnicode(text, relPath) {
  const findings = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // Allow standard UTF-8 BOM at index 0 of line 0
    const check = i === 0 && line.startsWith("\uFEFF") ? line.slice(1) : line;
    const matches = [...check.matchAll(BIDI_OR_INVISIBLE_RE)];
    if (matches.length > 0) {
      findings.push({
        file: relPath,
        line: i + 1,
        codePoints: [...new Set(matches.map((m) => `U+${m[0].codePointAt(0).toString(16).toUpperCase().padStart(4, "0")}`))],
      });
    }
  }
  return findings;
}

export function scanWorkspaceFiles(projectRoot, {
  maxFileBytes = 2 * 1024 * 1024,
  maxTotalBytes = 32 * 1024 * 1024,
  maxFiles = 5000,
  extensions = DEFAULT_EXTS,
} = {}) {
  const absRoot = fs.realpathSync(path.resolve(projectRoot));
  const rootPrefix = absRoot.endsWith(path.sep) ? absRoot : absRoot + path.sep;
  const isInsideRoot = (p) => p === absRoot || p.startsWith(rootPrefix);
  const files = [];
  const skipped = [];
  const skippedByReason = Object.create(null);
  const unicodeFindings = [];
  let totalBytes = 0;

  const noteSkip = (rel, reason) => {
    skipped.push({ file: rel, reason });
    skippedByReason[reason] = (skippedByReason[reason] ?? 0) + 1;
  };

  function walk(dir) {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      noteSkip(path.relative(absRoot, dir) || ".", "UNREADABLE_DIR");
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      const rel = path.relative(absRoot, full).replace(/\\/g, "/");
      if (entry.isSymbolicLink()) {
        noteSkip(rel, "SYMLINK_REJECTED");
        continue;
      }
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) {
          noteSkip(rel, "EXCLUDED_DIR");
          continue;
        }
        let realDir;
        try {
          realDir = fs.realpathSync(full);
        } catch {
          noteSkip(rel, "REALPATH_ERROR");
          continue;
        }
        if (!isInsideRoot(realDir)) {
          noteSkip(rel, "PATH_ESCAPE_REJECTED");
          continue;
        }
        walk(full);
        continue;
      }
      if (!entry.isFile()) continue;
      const ext = path.extname(entry.name).toLowerCase();
      if (!extensions.has(ext)) continue;

      if (files.length >= maxFiles) {
        noteSkip(rel, "MAX_FILES_BUDGET");
        continue;
      }
      let stat;
      try {
        stat = fs.lstatSync(full);
      } catch {
        noteSkip(rel, "STAT_ERROR");
        continue;
      }
      if (stat.isSymbolicLink()) {
        noteSkip(rel, "SYMLINK_REJECTED");
        continue;
      }
      let real;
      try {
        real = fs.realpathSync(full);
      } catch {
        noteSkip(rel, "REALPATH_ERROR");
        continue;
      }
      if (!isInsideRoot(real)) {
        noteSkip(rel, "PATH_ESCAPE_REJECTED");
        continue;
      }
      if (stat.size > maxFileBytes) {
        noteSkip(rel, "MAX_FILE_BYTES");
        continue;
      }
      if (totalBytes + stat.size > maxTotalBytes) {
        noteSkip(rel, "MAX_TOTAL_BYTES");
        continue;
      }
      let content;
      try {
        content = fs.readFileSync(full, "utf8");
      } catch {
        noteSkip(rel, "READ_ERROR");
        continue;
      }
      totalBytes += stat.size;
      const uFindings = detectHiddenUnicode(content, rel);
      unicodeFindings.push(...uFindings);
      files.push({ path: full, rel, ext, size: stat.size, content });
    }
  }

  walk(absRoot);
  return { root: absRoot, files, totalBytes, skipped, skippedByReason, unicodeFindings };
}
