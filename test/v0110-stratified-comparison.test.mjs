import {test} from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {createHash} from "node:crypto";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {compareFixedStrata} from "../lib/core/stratified-comparison.mjs";
import {summarizePairs} from "../scripts/benchmark-real-images.mjs";

const row=(stratum,trials,successes)=>({stratum,trials,successes});
const example=()=>({schemaVersion:1,
  weights:[{stratum:"easy",weight:1},{stratum:"hard",weight:1}],
  before:[row("easy",100,90),row("hard",10,5)],
  after:[row("easy",20,19),row("hard",100,54)]});
const close=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-12,`${actual} != ${expected}`);

test("fixed composition detects reversal while retaining actual observed rates",()=>{
  const r=compareFixedStrata(example());
  close(r.crude.before.rate,95/110);
  close(r.crude.after.rate,73/120);
  close(r.standardized.before.rate,0.7);
  close(r.standardized.after.rate,0.745);
  close(r.standardized.rateDelta,0.045);
  assert.equal(r.standardized.directionReversal,true);
  assert.equal(r.standardized.commonWeightCoverage,1);
  assert.equal(r.weightPlan.precommitmentVerified,false);
  assert.deepEqual(r.unmatched,{beforeOnly:[],afterOnly:[],outsidePlan:[]});
});
test("weights are relative fixed units; changing observed mixture never reweights it",()=>{
  const e=example();e.weights[0].weight=3;
  const r=compareFixedStrata(e);
  close(r.standardized.before.rate,0.8);
  close(r.standardized.after.rate,0.8475);
  assert.equal(r.standardized.commonWeight,4);
  const e2={...e,before:[...e.before].reverse(),after:[...e.after].reverse(),weights:[...e.weights].reverse()};
  assert.deepEqual(compareFixedStrata(e2),r);
});
test("missing, zero, unknown and a measured zero rate are separately exposed",()=>{
  const e=example();
  e.weights.push({stratum:"missing",weight:1},{stratum:"zero",weight:1},{stratum:"unknown",weight:1});
  e.before.push(row("missing",1,0),row("zero",0,0),row("unknown",2,null),row("extra",2,2));
  e.after.push(row("other",3,0),row("zero",0,0),row("unknown",null,null));
  const r=compareFixedStrata(e);
  assert.equal(r.standardized.before.rate,null);
  assert.equal(r.standardized.after.rate,null);
  assert.equal(r.standardized.rateDelta,null);
  assert.equal(r.standardized.status,"incomplete_planned_mix");
  assert.equal(r.standardized.before.weightCoverage,3/5);
  assert.equal(r.standardized.after.weightCoverage,2/5);
  const strata=Object.fromEntries(r.strata.map(s=>[s.stratum,s]));
  assert.equal(strata.missing.before.rate,0);
  assert.equal(strata.missing.after.status,"missing");
  assert.equal(strata.zero.before.status,"zero_denominator");
  assert.equal(strata.unknown.before.status,"unknown");
  assert.equal(strata.unknown.before.trials,2);
  assert.equal(r.crude.before.rate,null);
  close(r.crude.before.observedOnlyRate,97/113);
  assert.deepEqual(r.unmatched.beforeOnly,["extra","missing"]);
  assert.deepEqual(r.unmatched.afterOnly,["other"]);
  assert.deepEqual(r.unmatched.outsidePlan,["extra","other"]);
  assert.equal(r.weightPlan.renormalizesMissing,false);
});
test("outside-plan rows are visible in raw counts but not in fixed comparison",()=>{
  const e=example();e.before.push(row("unknown-material",100,100));
  const r=compareFixedStrata(e);
  close(r.crude.before.rate,195/210);
  close(r.standardized.before.rate,0.7);
  assert.deepEqual(r.unmatched.outsidePlan,["unknown-material"]);
});
test("invalid, duplicate and excessive weights/counts reject rather than coerce",()=>{
  for(const mutation of [
    e=>e.weights.push(e.weights[0]),e=>e.before.push(e.before[0]),
    e=>e.after[0].trials="20",e=>e.before[0].successes=101,
    e=>e.before[0].trials=1_000_000_001,e=>e.before[0].trials=null,
    e=>delete e.before[0].trials,e=>e.weights[0].weight=0,e=>e.weights[0].weight=1.5,
    e=>e.weights[0].stratum=" bad ",e=>e.weights=[],e=>e.schemaVersion=2
  ]) { const e=example();mutation(e);assert.throws(()=>compareFixedStrata(e),/INVALID_STRATIFIED_COMPARISON/); }
  const r=compareFixedStrata({...example(),before:[],after:[]});
  assert.equal(r.crude.before.rate,null);
  assert.equal(r.standardized.before.rate,null);
  assert.equal(r.standardized.commonWeight,0);
});
test("offline CLI emits complete or incomplete report and rejects duplicate JSON keys",t=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"bqa-mix-"));t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
  const filename=path.join(tmp,"input.json"),cli=fileURLToPath(new URL("../scripts/compare-strata.mjs",import.meta.url));
  const e=example();fs.writeFileSync(filename,JSON.stringify(e));
  let p=spawnSync(process.execPath,[cli,filename],{encoding:"utf8"});
  assert.equal(p.status,0,p.stderr);close(JSON.parse(p.stdout).standardized.rateDelta,0.045);
  e.after.pop();fs.writeFileSync(filename,JSON.stringify(e));
  p=spawnSync(process.execPath,[cli,filename],{encoding:"utf8"});
  assert.equal(p.status,2,p.stderr);assert.equal(JSON.parse(p.stdout).standardized.rateDelta,null);
  fs.writeFileSync(filename,'{"schemaVersion":1,"schemaVersion":1}');
  p=spawnSync(process.execPath,[cli,filename],{encoding:"utf8"});
  assert.equal(p.status,2);assert.match(p.stderr,/duplicate/i);
});
const pair=(a,b,labelCount=1)=>({labelCount,direct:{outcome:a},retryEnabled:{outcome:b}});
test("paired benchmark retains outcome transitions and denominator coverage",()=>{
  const r=summarizePairs([
    pair("noRead","exact"),pair("exact","rejected"),pair("exact","exact"),
    pair("wrong","exact"),pair("rejected","wrong"),pair("engineError","noRead"),
    pair("blockedAmbiguous","unsafeAccept",2),pair("unsafeAccept","blockedAmbiguous",2),
    pair("emptyNoRead","emptyNoRead",0),pair("engineError","engineError"),pair("noRead","engineError"),
    {excludedReason:"unknown kind"},{inputError:"tampered"},{direct:{outcome:"exact"}}
  ]);
  assert.equal(r.declared,14);assert.equal(r.paired,11);
  assert.equal(r.singleton,8);assert.equal(r.multi,2);assert.equal(r.empty,1);
  assert.equal(r.excluded,1);assert.equal(r.inputErrors,1);assert.equal(r.missingStage,1);
  assert.deepEqual(r.singletonExact,{bothExact:1,gainedExact:2,lostExact:1,neitherExact:4,engineErrorSingletonPairs:3,delta:1/8});
  assert.deepEqual(r.unsafe,{newUnsafe:2,resolvedUnsafe:2,bothUnsafe:0,unknownSafetyPairs:3,knownSafetyPairs:8,delta:0});
  assert.equal(r.transitions.noRead.exact,1);assert.equal(r.transitions.blockedAmbiguous.unsafeAccept,1);
  assert.equal(r.transitions.exact.rejected,1);assert.equal(r.engineErrorPairs,3);
  assert.equal(r.independentUnitsVerified,false);assert.equal(r.timingCompared,false);
  assert.equal(Object.values(r.transitions).flatMap(Object.values).reduce((s,n)=>s+n,0),r.paired);
});
test("engine errors are unknown safety, not resolved or newly observed unsafe; optical and operational outcomes differ",()=>{
  const r=summarizePairs([
    pair("wrong","engineError"),pair("engineError","wrong"),pair("unsafeAccept","engineError",2),
    pair("engineError","unsafeAccept",2),pair("exact","engineError"),pair("engineError","exact"),
    pair("wrong","exact"),pair("exact","wrong")
  ]);
  assert.equal(r.unsafe.unknownSafetyPairs,6);
  assert.equal(r.unsafe.knownSafetyPairs,2);
  assert.equal(r.unsafe.newUnsafe,1);assert.equal(r.unsafe.resolvedUnsafe,1);
  assert.equal(r.unsafe.delta,0);
  assert.equal(r.singletonExact.engineErrorSingletonPairs,4);
  assert.equal(r.singletonExact.gainedExact,2);assert.equal(r.singletonExact.lostExact,2);
  assert.equal(r.transitions.wrong.engineError,1);assert.equal(r.transitions.engineError.wrong,1);
  assert.match(r.exactScope,/not evidence about optical quality/);
  const unknown=summarizePairs([pair("wrong","engineError"),pair("engineError","unsafeAccept",2)]);
  assert.equal(unknown.unsafe.knownSafetyPairs,0);assert.equal(unknown.unsafe.delta,null);
});
test("zero paired denominators remain unknown and invalid paired rows refuse",()=>{
  const empty=summarizePairs([{excludedReason:"unknown"}]);
  assert.equal(empty.singletonExact.delta,null);assert.equal(empty.unsafe.delta,null);
  assert.throws(()=>summarizePairs([pair("made-up","exact")]),/unknown paired/);
  assert.throws(()=>summarizePairs([pair("exact","exact",2)]),/singleton/);
});


test("existing real-image CLI carries paired matrix for all rows including exclusions and tampered inputs",t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"bqa-paired-"));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const blank=Buffer.concat([Buffer.from("P5\n24 24\n255\n"),Buffer.alloc(24*24,255)]);
  const digest=createHash("sha256").update(blank).digest("hex");
  fs.writeFileSync(path.join(root,"blank.pgm"),blank);
  const spec={path:"blank.pgm",sha256:digest};
  const manifest={schemaVersion:1,dataset:{name:"blank regression",sourceUrl:"https://example.invalid/source",
    revision:"1",license:"synthetic",annotationSource:"literal",conversion:"none"},
    images:[{id:"blank",annotationRef:"empty",original:spec,frame:spec,labels:[]},
      {id:"excluded",annotationRef:"unknown",excludedReason:"unknown"}]};
  const manifestPath=path.join(root,"manifest.json");
  fs.writeFileSync(manifestPath,JSON.stringify(manifest));
  const cli=fileURLToPath(new URL("../scripts/benchmark-real-images.mjs",import.meta.url));
  let proc=spawnSync(process.execPath,[cli,manifestPath],{encoding:"utf8"});
  assert.equal(proc.status,0,proc.stderr);
  let r=JSON.parse(proc.stdout);
  assert.equal(r.direct.emptyNoRead,1);assert.equal(r.paired.transitions.emptyNoRead.emptyNoRead,1);
  assert.equal(r.paired.paired,1);assert.equal(r.paired.excluded,1);
  assert.equal(r.paired.singletonExact.delta,null);assert.equal(r.paired.unsafe.delta,0);
  fs.appendFileSync(path.join(root,"blank.pgm"),"tamper");
  proc=spawnSync(process.execPath,[cli,manifestPath],{encoding:"utf8"});
  assert.equal(proc.status,2,proc.stderr);
  r=JSON.parse(proc.stdout);
  assert.equal(r.paired.inputErrors,1);assert.equal(r.paired.paired,0);assert.equal(r.paired.unsafe.delta,null);
});


test("fixed mix public core and generated browser ESM agree", async () => {
  const core = await import("../lib/core/index.mjs");
  const browser = await import("../dist/mes-barcode-bqa.mjs");
  const spec = {schemaVersion:1, weights:[{stratum:"a",weight:1}],
    before:[{stratum:"a",trials:10,successes:7}], after:[{stratum:"a",trials:10,successes:8}]};
  assert.deepEqual(core.compareFixedStrata(spec),browser.compareFixedStrata(spec));
});
