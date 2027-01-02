#!/usr/bin/env node
// Offline, descriptive before/after comparison; no data fetching.
import fs from "node:fs";
import {parseStrictJson} from "../lib/core/diagnostics.mjs";
import {compareFixedStrata} from "../lib/core/stratified-comparison.mjs";
try {
  const args=process.argv.slice(2);
  if (args.length!==1) throw new Error("usage: node scripts/compare-strata.mjs INPUT.json");
  const stat=fs.statSync(args[0]);
  if (!stat.isFile() || stat.size>16*1024*1024) throw new Error("input must be a bounded regular file");
  const input=parseStrictJson(fs.readFileSync(args[0],"utf8"),{requireObject:true});
  const report=compareFixedStrata(input);
  console.log(JSON.stringify(report,null,2));
  if (report.standardized.status!=="complete_planned_mix") process.exitCode=2;
} catch(err) {
  console.error("compare-strata:",err.message);
  process.exitCode=2;
}
