#!/usr/bin/env node
// Optional native provenance check. Never fetches, installs or rewrites fixtures.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const fixture = JSON.parse(readFileSync(new URL("../test/fixtures/gs1-oracle/cases.json", import.meta.url), "utf8"));

function command(executable, args, options = {}) {
  const result = spawnSync(executable, args, { maxBuffer: 8 * 1024 * 1024, timeout: 120_000, ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(executable + " failed (" + result.status + "): " + String(result.stderr || ""));
  }
  return result.stdout;
}

function assertCommit(repo, commit) {
  const checkout = command("git", ["-C", repo, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  assert.equal(checkout, commit, "Wrong upstream checkout: " + repo);
}

function decode(line) {
  if (line === "reject") return { code: "reject" };
  assert.match(line, /^accept\t\(/, "Unexpected native oracle output");
  return { ai: line.slice(7) };
}

function verify(engineRoot, dictionaryRoot) {
  const { commit, dictionaryCommit, dictionarySha256 } = fixture.oracle;
  assertCommit(engineRoot, commit);
  assertCommit(dictionaryRoot, dictionaryCommit);
  const dictionary = command("git", ["-C", dictionaryRoot, "show", dictionaryCommit + ":gs1-syntax-dictionary.txt"]);
  assert.equal(createHash("sha256").update(dictionary).digest("hex"), dictionarySha256);
  const temp = mkdtempSync(join(tmpdir(), "bqa-gs1-oracle-"));
  try {
    // Extract only pinned Git objects. No local changes or untracked sources enter the build.
    const archive = command("git", ["-C", engineRoot, "archive", "--format=tar", commit, "CHANGES", "src/c-lib"]);
    command("tar", ["-xf", "-", "-C", temp], { input: archive });
    const sources = join(temp, "src", "c-lib");
    const executable = join(temp, "oracle");
    const dictionaryFile = join(temp, "dictionary.txt");
    writeFileSync(dictionaryFile, dictionary);
    command("make", ["-C", sources, "-j2", "libstatic"]);
    command("cc", ["-std=c99", "-Wall", "-Wextra", "-Werror", "-I", sources,
      fileURLToPath(new URL("./gs1-oracle.c", import.meta.url)),
      join(sources, "build", "libgs1encoders.a"), "-o", executable]);

    for (const sample of fixture.cases) {
      // BQA accepts bare element strings; the native scan API needs an AIM prefix.
      // Synthetic bare scans are treated as GS1 DataMatrix; payload bytes are unchanged.
      const wire = sample.scan.startsWith("]") ? sample.scan : "]d2" + sample.scan;
      const lines = command(executable, [dictionaryFile, wire], { encoding: "utf8" }).trimEnd().split("\n");
      assert.equal(lines.length, 2, sample.id);
      assert.deepEqual(decode(lines[0]), sample.expected.withoutRequisites, sample.id + "/without-requisites");
      assert.deepEqual(decode(lines[1]), sample.expected.strict, sample.id + "/default");
    }
    console.log(JSON.stringify({ oracle: "GS1 Barcode Syntax Engine", engineCommit: commit,
      dictionaryCommit, verifiedCases: fixture.cases.length, verifiedVerdicts: 2 * fixture.cases.length }));
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

if (process.argv.length !== 4) {
  console.error("Usage: node scripts/check-gs1-oracle.mjs ENGINE_CHECKOUT DICTIONARY_CHECKOUT");
  process.exitCode = 2;
} else {
  verify(resolve(process.argv[2]), resolve(process.argv[3]));
}
