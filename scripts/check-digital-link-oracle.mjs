#!/usr/bin/env node
/**
 * Offline GS1 Digital Link oracle replay (v0.3.0).
 * Replays the recorded input -> expected field/error vectors in
 * test/fixtures/gs1-digital-link/cases.json. No external package, network or
 * resolver call is made; the fixture is not refreshed automatically.
 */
import { readFileSync } from "node:fs";
import { parseGs1DigitalLink, buildGs1DigitalLink } from "../lib/core/index.mjs";

const fixture = JSON.parse(readFileSync(new URL("../test/fixtures/gs1-digital-link/cases.json", import.meta.url), "utf8"));

function sameByAi(a, b) {
  const ea = Object.entries(a ?? {}).sort(([x], [y]) => x.localeCompare(y));
  const eb = Object.entries(b ?? {}).sort(([x], [y]) => x.localeCompare(y));
  return JSON.stringify(ea) === JSON.stringify(eb);
}

const failures = [];
for (const c of fixture.cases) {
  const r = parseGs1DigitalLink(c.input, c.options ?? {});
  if (r.resolverCalled !== false || r.offlineFirst !== true) {
    failures.push(`${c.id}: resolverCalled/offlineFirst contract violated`);
  }
  if (c.expect.ok) {
    if (!r.ok) {
      failures.push(`${c.id}: expected ok, got ${r.code}`);
      continue;
    }
    if (c.expect.format && r.format !== c.expect.format) failures.push(`${c.id}: format ${r.format} != ${c.expect.format}`);
    if (c.expect.byAi && !sameByAi(r.byAi, c.expect.byAi)) failures.push(`${c.id}: byAi mismatch`);
    if (c.expect.canonicalElementString !== undefined && r.canonicalElementString !== c.expect.canonicalElementString) {
      failures.push(`${c.id}: canonicalElementString mismatch`);
    }
    for (const key of ["gtin", "lotId", "serialNo"]) {
      if (Object.hasOwn(c.expect, key) && r[key] !== c.expect[key]) failures.push(`${c.id}: ${key} mismatch`);
    }
    // Round-trip: canonical element string -> Digital Link URI -> same byAi.
    const uri = buildGs1DigitalLink(r.canonicalElementString);
    const back = parseGs1DigitalLink(uri);
    if (!back.ok || !sameByAi(back.byAi, r.byAi)) failures.push(`${c.id}: round-trip mismatch (${uri})`);
  } else {
    if (r.ok) failures.push(`${c.id}: expected ${c.expect.code}, got ok`);
    else if (r.code !== c.expect.code) failures.push(`${c.id}: code ${r.code} != ${c.expect.code}`);
  }
}

if (fixture.schemaVersion !== 1) failures.push("Unsupported fixture schemaVersion");
if (failures.length) {
  console.error("GS1 DIGITAL LINK ORACLE FAILED:");
  for (const f of failures) console.error("  -", f);
  process.exit(1);
}
console.log(JSON.stringify({
  oracle: "GS1 Digital Link recorded fixture",
  cases: fixture.cases.length,
  verifiedVerdicts: fixture.cases.length,
  networkCalls: 0,
}));
