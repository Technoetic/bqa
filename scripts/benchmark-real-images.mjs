#!/usr/bin/env node
// Opt-in benchmark of the embedded offline reader, not a print verifier.
// Inputs and independent annotations are caller-supplied; no data is fetched.
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { performance } from "node:perf_hooks";
import { prepareOfflineReader, decodeOfflineBarcode } from "../lib/core/offline-reader.mjs";
import { parseStrictJson } from "../lib/core/diagnostics.mjs";
import { BQA_ENGINE_VERSION } from "../lib/core/profiles.mjs";

const hash = data => createHash("sha256").update(data).digest("hex");
const MAX_PIXELS = 4_000_000;
const HASH = /^[a-f0-9]{64}$/;
const KINDS = new Set(["CODE128","GS1_128","CODE39","EAN13","ITF14","QR","DATAMATRIX","GS1_DATAMATRIX"]);
const ws = c => c===9 || c===10 || c===11 || c===12 || c===13 || c===32;
const nonempty = v => typeof v === "string" && v.trim().length > 0 && v.length <= 2048;
const record = v => v && typeof v === "object" && !Array.isArray(v);
function ensure(ok, msg) { if (!ok) throw new Error(msg); }

// Binary PGM with 8-bit samples. Do not consume arbitrary whitespace after
// maxval: the first raster byte may itself equal a whitespace character.
export function parsePgm(data) {
  ensure(data instanceof Uint8Array, "PGM bytes required");
  let pos = 0;
  function token() {
    for (;;) {
      while (pos < data.length && ws(data[pos])) pos++;
      if (data[pos] !== 35) break;
      while (pos < data.length && data[pos] !== 10) pos++;
    }
    const start = pos;
    while (pos < data.length && !ws(data[pos]) && data[pos] !== 35) pos++;
    ensure(pos > start && pos-start <= 16, "invalid PGM header");
    return Buffer.from(data.subarray(start,pos)).toString("ascii");
  }
  ensure(token() === "P5", "only binary P5 PGM is supported");
  const w = token(), h = token(), max = token();
  ensure(/^\d+$/.test(w) && /^\d+$/.test(h) && max === "255", "PGM requires integer dimensions and maxval 255");
  const width=Number(w), height=Number(h);
  ensure(Number.isSafeInteger(width) && Number.isSafeInteger(height) && width > 0 && height > 0 && width*height <= MAX_PIXELS,
    "PGM dimensions exceed limit");
  ensure(ws(data[pos]), "PGM lacks raster separator");
  const separator=data[pos++];
  // Both LF and CRLF exports are accepted without stripping leading pixels.
  if (separator === 13 && data[pos] === 10 && data.length-pos === width*height+1) pos++;
  ensure(data.length-pos === width*height, "PGM raster byte count mismatch");
  return {gray:new Uint8Array(data.subarray(pos)),width,height};
}

function fileSpec(x) {
  return record(x) && nonempty(x.path) && HASH.test(x.sha256 ?? "") &&
    !path.isAbsolute(x.path) && !/[:\\]/.test(x.path) &&
    !x.path.split("/").some(v=>v==="" || v==="." || v==="..");
}

export function validateManifest(m) {
  ensure(record(m) && m.schemaVersion===1 && record(m.dataset), "unsupported manifest schema");
  const d=m.dataset;
  for (const key of ["name","sourceUrl","revision","license","annotationSource","conversion"]) {
    ensure(nonempty(d[key]), "dataset."+key+" required");
  }
  ensure(/^https:\/\//.test(d.sourceUrl), "dataset.sourceUrl must identify an HTTPS source");
  ensure(Array.isArray(m.images) && m.images.length>0 && m.images.length<=20000, "images must contain 1..20000 rows");
  const ids=new Set(), paths=new Set(), sourceHashes=new Set(), frameHashes=new Set();
  for (const row of m.images) {
    ensure(record(row) && nonempty(row.id) && !ids.has(row.id), "unique image id required");
    ids.add(row.id);
    ensure(nonempty(row.annotationRef), "annotationRef required for "+row.id);
    if (row.excludedReason !== undefined) {
      ensure(nonempty(row.excludedReason) && row.labels===undefined, "excluded row needs reason and no claimed labels");
      continue;
    }
    ensure(fileSpec(row.original) && fileSpec(row.frame), "original/frame paths and SHA-256 required for "+row.id);
    ensure(!paths.has(row.frame.path) && !sourceHashes.has(row.original.sha256) && !frameHashes.has(row.frame.sha256),
      "repeated image/frame: use distinct label occurrence ids within a frame, not repeated image rows");
    paths.add(row.frame.path);sourceHashes.add(row.original.sha256);frameHashes.add(row.frame.sha256);
    ensure(Array.isArray(row.labels) && row.labels.length<=128,"labels must be array (max 128)");
    const occurrences=new Set();
    for (const l of row.labels) {
      ensure(record(l) && nonempty(l.id) && !occurrences.has(l.id), "distinct occurrence id required");
      ensure(KINDS.has(l.kind) && typeof l.bytesHex==="string" && l.bytesHex.length<=16384 &&
        /^(?:[a-f0-9]{2})+$/.test(l.bytesHex), "known supported kind and exact nonempty byte hex required");
      occurrences.add(l.id);
    }
  }
  return m;
}

function checkedRead(root, spec, max) {
  const real=fs.realpathSync(path.resolve(root,spec.path));
  const relative=path.relative(root,real);
  ensure(relative && !relative.startsWith(".."+path.sep) && relative!==".." && !path.isAbsolute(relative), "file outside dataset root");
  const stat=fs.statSync(real);
  ensure(stat.isFile() && stat.size<=max, "input not a bounded regular file");
  const bytes=fs.readFileSync(real);
  ensure(bytes.length===stat.size && hash(bytes)===spec.sha256, "input SHA-256 mismatch");
  return bytes;
}

// Truth is consulted only AFTER decoding. Each physical occurrence is
// distinct even if kind and bytes match. A multi-label frame is not an
// opportunity to count a single accepted code as an exact success.
export function classifyFrame(labels, hit) {
  if (hit?.ok) {
    if (labels.length !== 1) return "unsafeAccept";
    const l=labels[0];
    return hit.kind===l.kind && hit.bytes instanceof Uint8Array &&
      Buffer.from(hit.bytes).toString("hex")===l.bytesHex ? "exact" : "wrong";
  }
  if (hit?.ambiguous) return labels.length>1 ? "blockedAmbiguous" : "unexpectedAmbiguous";
  if (hit) return "rejected";
  return labels.length===0 ? "emptyNoRead" : "noRead";
}

export function summarize(rows, stage) {
  const outcome={exact:0,wrong:0,noRead:0,blockedAmbiguous:0,unsafeAccept:0,
    unexpectedAmbiguous:0,rejected:0,emptyNoRead:0,engineError:0};
  const times=[];
  let singleton=0,multi=0,empty=0,duplicates=0,restoredExact=0;
  for (const r of rows) {
    if (!r[stage]) continue;
    const x=r[stage];
    outcome[x.outcome]++;
    // Include engine-error call latency, not failed conversion or file IO.
    if (Number.isFinite(x.ms)) times.push(x.ms);
    if (r.labelCount===1) singleton++;
    else if (r.labelCount===0) empty++;
    else multi++;
    if (r.samePayloadMultiplicity) duplicates++;
    if (x.outcome==="exact" && x.recovery) restoredExact++;
  }
  times.sort((a,b)=>a-b);
  return {evaluated:times.length,singleton,multi,empty,duplicatePayloadFrames:duplicates,...outcome,
    restoredExact,p95Ms:times.length?times[Math.ceil(times.length*0.95)-1]:null,
    singleLabelExactRate:singleton?outcome.exact/singleton:null};
}

/**
 * Matched observations on each same input frame (not independent trials).
 * All nine outcome types retained. Engine errors remain explicit; missing
 * observations never enter the paired denominator.
 */
export function summarizePairs(rows) {
  const outcomes=["exact","wrong","noRead","blockedAmbiguous","unsafeAccept",
    "unexpectedAmbiguous","rejected","emptyNoRead","engineError"];
  const allowed=new Set(outcomes);
  const transitions=Object.fromEntries(outcomes.map(a=>[a,Object.fromEntries(outcomes.map(b=>[b,0]))]));
  let excluded=0,inputErrors=0,missingStage=0,paired=0,singleton=0,empty=0,multi=0;
  let gainedExact=0,lostExact=0,bothExact=0,neitherExact=0,newUnsafe=0,resolvedUnsafe=0,bothUnsafe=0;
  let unknownSafetyPairs=0,engineErrorSingletonPairs=0;
  const unsafe=outcome=>["wrong","unsafeAccept"].includes(outcome);
  for (const row of rows) {
    if (row.excludedReason!==undefined) { excluded++; continue; }
    if (row.inputError!==undefined) { inputErrors++; continue; }
    const before=row.direct?.outcome,after=row.retryEnabled?.outcome;
    if (before===undefined||after===undefined) { missingStage++; continue; }
    ensure(allowed.has(before)&&allowed.has(after),"unknown paired benchmark outcome");
    ensure(Number.isSafeInteger(row.labelCount)&&row.labelCount>=0&&row.labelCount<=128,"invalid paired label count");
    ensure(row.labelCount===1||before!=="exact"&&after!=="exact","exact requires singleton ground truth");
    transitions[before][after]++;
    paired++;
    if (row.labelCount===1) {
      singleton++;
      if (before==="engineError"||after==="engineError") engineErrorSingletonPairs++;
      if (before==="exact"&&after==="exact") bothExact++;
      else if (before==="exact") lostExact++;
      else if (after==="exact") gainedExact++;
      else neitherExact++;
    } else if (row.labelCount===0) empty++;
    else multi++;
    if (before==="engineError"||after==="engineError") unknownSafetyPairs++;
    else if (!unsafe(before)&&unsafe(after)) newUnsafe++;
    else if (unsafe(before)&&!unsafe(after)) resolvedUnsafe++;
    else if (unsafe(before)&&unsafe(after)) bothUnsafe++;
  }
  return {scope:"same-frame paired descriptive comparison; independent physical units not verified",
    declared:rows.length,paired,excluded,inputErrors,missingStage,singleton,multi,empty,transitions,
    singletonExact:{bothExact,gainedExact,lostExact,neitherExact,engineErrorSingletonPairs,
      delta:singleton?(gainedExact-lostExact)/singleton:null},
    exactScope:"operational exact outcome among all paired singleton calls; engine errors are non-exact, not evidence about optical quality",
    unsafe:{newUnsafe,resolvedUnsafe,bothUnsafe,unknownSafetyPairs,knownSafetyPairs:paired-unknownSafetyPairs,
      delta:paired>unknownSafetyPairs?(newUnsafe-resolvedUnsafe)/(paired-unknownSafetyPairs):null},
    engineErrorPairs:unknownSafetyPairs,
    unsafeScope:"wrong or unsafe acceptance observed; comparison denominator requires both outcomes known (no engine error); absence is not proof of safety",
    independentUnitsVerified:false,inferentialClaim:false,
    timingCompared:false};
}

async function perform(frame,labels,recover,budgetMs) {
  const start=performance.now();
  try {
    const hit=await decodeOfflineBarcode({ ...frame, invertLuminance:true, aimLine:false,
      code39Mod43:false, recover, remainingMs:()=>budgetMs-(performance.now()-start) });
    return { outcome:classifyFrame(labels,hit), ms:performance.now()-start,
      kind:hit?.kind??null, decodedSha256:hit?.bytes instanceof Uint8Array?hash(hit.bytes):null,
      code:hit?.code??null, recovery:hit?.recovery??null };
  } catch {
    return {outcome:"engineError", ms:performance.now()-start};
  }
}

export async function benchmarkRealImages({manifestPath, budgetMs=500}={}) {
  ensure(Number.isFinite(budgetMs) && budgetMs>=1 && budgetMs<=10000, "budgetMs 1..10000");
  const manifestFile=fs.realpathSync(manifestPath);
  ensure(fs.statSync(manifestFile).isFile() && fs.statSync(manifestFile).size<=32*1024*1024, "manifest too large");
  const raw=fs.readFileSync(manifestFile);
  const m=validateManifest(parseStrictJson(raw.toString("utf8"), { requireObject: true }));
  const root=path.dirname(manifestFile);
  await prepareOfflineReader();
  const results=[];
  for (const row of m.images) {
    if (row.excludedReason!==undefined) {
      results.push({id:row.id,excludedReason:row.excludedReason});
      continue;
    }
    let frame;
    try {
      checkedRead(root,row.original,64*1024*1024);
      frame=parsePgm(checkedRead(root,row.frame,MAX_PIXELS+4096));
    } catch (err) {
      results.push({id:row.id,inputError:err.message});
      continue;
    }
    const labels=row.labels;
    const keySet=new Set(labels.map(l=>l.kind+":"+l.bytesHex));
    const direct=await perform(frame,labels,false,budgetMs);
    const retryEnabled=await perform(frame,labels,true,budgetMs);
    results.push({id:row.id,labelCount:labels.length,samePayloadMultiplicity:keySet.size<labels.length,
      sourceSha256:row.original.sha256,frameSha256:row.frame.sha256,direct,retryEnabled});
  }
  const direct=summarize(results,"direct");
  const retryEnabled=summarize(results,"retryEnabled");
  const inputErrors=results.filter(r=>r.inputError!==undefined).length;
  const excluded=results.filter(r=>r.excludedReason!==undefined).length;
  const rescued=results.filter(r=>r.direct?.outcome==="noRead" && r.retryEnabled?.outcome==="exact" && r.retryEnabled.recovery).length;
  return {schemaVersion:1,scope:"offline embedded reader; single-frame decisions, not per-symbol localization; no production rate or ISO grade",
    dataset:m.dataset,manifestSha256:hash(raw),engineVersion:BQA_ENGINE_VERSION,nodeVersion:process.version,
    budgetMs,settings:{code39Mod43:false,aimLine:false,formatFilter:false,timing:"warm reader, sequential wall-clock per call; retry budget is soft; IO and conversion excluded"},
    inventory:{declared:m.images.length,excluded,inputErrors,evaluated:direct.evaluated},
    direct,retryEnabled,rescuedAfterNoRead:rescued,paired:summarizePairs(results),results};
}

async function main(args) {
  ensure(args.length===1 || args.length===3 && args[1]==="--budget-ms","usage: node scripts/benchmark-real-images.mjs MANIFEST.json [--budget-ms 500]");
  const report=await benchmarkRealImages({manifestPath:args[0],budgetMs:args.length===3?Number(args[2]):500});
  console.log(JSON.stringify(report,null,2));
  const unsafe=s=>s.wrong+s.unsafeAccept+s.engineError;
  if (report.inventory.inputErrors || !report.inventory.evaluated || unsafe(report.direct) || unsafe(report.retryEnabled)) process.exitCode=2;
}
if (process.argv[1] && import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).catch(err=>{console.error("benchmark-real-images:",err.message);process.exitCode=2;});
}
