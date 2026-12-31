import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { attributeAgreement, weightedKappa, blandAltman, percentilePpk, laneyPChart,
  rareEventInterval, geometricGChart } from "../lib/core/index.mjs";

const record = (itemId, appraiser, trialId, reference, verdict) => ({ itemId, appraiser, trialId, reference, verdict });
const repeats = [
  record("bad", "A", "1", false, false), record("bad", "A", "2", false, true),
  record("bad", "B", "1", false, false), record("bad", "B", "2", false, false),
  record("good", "A", "1", true, true), record("good", "A", "2", true, true),
  record("good", "B", "1", true, true), record("good", "B", "2", true, true),
];

test("MSA all-trial item and aligned trial results are row-order invariant", () => {
  const r = attributeAgreement(repeats);
  for (let shift=0;shift<repeats.length;shift++) {
    const rotated = [...repeats.slice(shift), ...repeats.slice(0,shift)];
    assert.deepEqual(attributeAgreement(rotated), r);
    assert.deepEqual(attributeAgreement(rotated.reverse()), r);
  }
  assert.equal(r.withinAppraiser.A.agreement, 0.5);
  assert.equal(r.betweenAppraisers.agreement, 0.5);
  assert.equal(r.betweenAppraisers.perAlignedTrial.agreement, 0.75);
  assert.equal(r.vsReference.A.effectiveness, 0.5);
  assert.equal(r.vsReference.A.falseAccepts, 1);
  assert.equal(r.vsReference.A.falseAcceptGivenBad.rate, 1);
  assert.equal(r.vsReference.A.perTrial.falseAcceptGivenBad.rate, 0.5);
});

test("99 good plus one false accepted bad: unconditional and conditional denominators differ", () => {
  const data = Array.from({length: 100}, (_,i)=>record(i,"A",1,i!==99,true));
  const r = attributeAgreement(data,{independentItems:true});
  const a = r.vsReference.A;
  assert.equal(a.effectiveness,0.99);
  assert.equal(a.falseAcceptRate,0.01);
  assert.deepEqual({count:a.falseAcceptGivenBad.count,den:a.falseAcceptGivenBad.denominator,rate:a.falseAcceptGivenBad.rate},{count:1,den:1,rate:1});
  assert.ok(a.falseAcceptGivenBad.interval.lower <= 0.025);
  assert.equal(a.falseAcceptGivenBad.interval.upper,1);
  assert.equal(a.perTrial.interval,null);
});

test("missing class, missing reference and incomplete appraiser matrix are distinguished", () => {
  const r = attributeAgreement([record("x","A",1,true,true),record("y","B",1,undefined,true)]);
  assert.equal(r.vsReference.A.falseAcceptGivenBad.rate,null);
  assert.equal(r.vsReference.B,null);
  assert.equal(r.betweenAppraisers.agreement,null);
  assert.equal(r.betweenAppraisers.incompleteItems,2);
});

test("unidentified repeat rows are explicitly unpaired, do not imply first trial", () => {
  const rows = repeats.map(({trialId,...r})=>r);
  const r = attributeAgreement(rows);
  assert.deepEqual(r,attributeAgreement([...rows].reverse()));
  assert.equal(r.betweenAppraisers.perAlignedTrial.agreement,null);
  assert.equal(r.betweenAppraisers.perAlignedTrial.unidentifiedTrialItems,2);
  assert.equal(r.withinAppraiser.A.unidentifiedRepeatItems,2);
  assert.equal(r.vsReference.A.effectivenessInterval,null);
});

test("missing aligned trial slots are not incorrectly compared", () => {
  const r = attributeAgreement([record("x","A",1,true,true),record("x","A",2,true,true),record("x","B",1,true,true)]);
  assert.equal(r.betweenAppraisers.perAlignedTrial.sets,1);
  assert.equal(r.betweenAppraisers.perAlignedTrial.unpairedTrialSlots,1);
});

test("duplicate/mixed trial identities and conflicting references fail closed", () => {
  assert.throws(()=>attributeAgreement([repeats[0],repeats[0]]),/duplicate trialId/);
  assert.throws(()=>attributeAgreement([repeats[0],{...repeats[1],trialId:undefined}]),/mixed identified/);
  assert.throws(()=>attributeAgreement([repeats[0],{...repeats[1],reference:true}]),/conflicting reference/);
  assert.throws(()=>attributeAgreement([repeats[0],{...repeats[1],trialId:{}}]),/trialId/);
});

test("reserved-looking appraiser names remain own properties without prototype mutation", () => {
  const r = attributeAgreement([record("a","__proto__",1,true,true),record("b","constructor",1,false,false)]);
  assert.equal(Object.hasOwn(r.vsReference,"__proto__"),true);
  assert.equal(r.vsReference.__proto__.effectiveness,1);
  assert.equal(Object.getPrototypeOf(r.vsReference),Object.prototype);
});

test("duplicate kappa categories and malformed Bland Altman pairs reject",()=>{
  assert.throws(()=>weightedKappa([[1,1],[2,2]],{categories:[1,1,2]}),/unique/);
  assert.throws(()=>blandAltman([[1,2,3],[1,2]]),/pair/);
});

test("Ppk zero spread never substitutes machine epsilon",()=>{
  const r=percentilePpk(Array(10).fill(3),{lsl:2});
  assert.equal(r.ppk,null);
  assert.equal(r.empiricalPpk,null);
  assert.equal(r.status,"degenerate_tail");
  assert.equal(r.capabilityEstablished,false);
  const either=percentilePpk([...Array(2900).fill(2),...Array(100).fill(3)],{lsl:1,usl:4});
  assert.equal(either.status,"degenerate_tail");
  assert.equal(either.ppk,null);
});

test("Ppk insufficient sample has descriptive estimate only, no asserted capability",()=>{
  const data=Array.from({length:200},(_,i)=>2+(i%10)*0.1);
  const r=percentilePpk(data,{lsl:1.5});
  assert.equal(r.ppk,null);
  assert.equal(r.status,"insufficient_tail_support");
  assert.ok(r.empiricalPpk>0.5);
  assert.equal(r.minTailSample,2218);
  assert.equal(r.capabilityEstablished,false);
});

test("Ppk sample tail screen is exact boundary and two-sided requires more",()=>{
  const base=Array.from({length:2800},(_,i)=>i/1000);
  assert.equal(percentilePpk(base.slice(0,2217),{lsl:-1}).ppk,null);
  const r=percentilePpk(base.slice(0,2218),{lsl:-1});
  assert.ok(r.ppk>0);
  assert.equal(r.status,"descriptive_only");
  assert.equal(r.capabilityEstablished,false);
  assert.ok(percentilePpk(base,{lsl:-1,usl:3}).minTailSample>2218);
  assert.equal(percentilePpk(base.slice(0,2218),{lsl:-1,usl:3}).ppk,null);
});

test("Laney with all-zero or all-one baseline is unmeasured, not zero-width alarm",()=>{
  for (const f of [0,100]) {
    const r=laneyPChart([{trials:100,failures:f},{trials:100,failures:f},{trials:100,failures:50}],{baselineCount:2});
    assert.equal(r.status,"degenerate_baseline");
    assert.equal(r.sigmaZ,null);
    assert.equal(r.points[2].ucl,null);
    assert.equal(r.points[2].alarm,null);
    assert.deepEqual(r.alarms,[]);
  }
});

test("rare-event exact interval zero and all failures matches analytic tails",()=>{
  for (const x of [0,100]) {
    const r=rareEventInterval({trials:100,failures:x,independentTrials:true});
    const expected=0.025**0.01;
    assert.ok(x===0 ? Math.abs(r.interval.upper-(1-expected))<1.1e-6 : Math.abs(r.interval.lower-expected)<1.1e-6);
  }
  const interior=rareEventInterval({trials:20,failures:5,independentTrials:true});
  assert.ok(Math.abs(interior.interval.lower-0.086571469)<1.1e-6);
  assert.ok(Math.abs(interior.interval.upper-0.491045872)<1.1e-6);
  assert.equal(rareEventInterval({trials:100,failures:0}).interval,null);
  assert.equal(rareEventInterval({trials:0,failures:0,independentTrials:true}).rate,null);
  assert.throws(()=>rareEventInterval({trials:5,failures:6}),RangeError);
});

test("g-chart skips first unanchored and last censored intervals",()=>{
  const r=geometricGChart([0,1,0,0,1,1,0],{p0:0.01});
  assert.deepEqual(r.intervals.map(v=>v.nonEvents),[2,0]);
  assert.equal(r.initialCensored,1);
  assert.equal(r.trailingCensored,1);
  assert.deepEqual(r.shortAlarms,[5]);
  assert.deepEqual(r.longAlarms,[]);
  const empty=geometricGChart([0,0,0],{p0:0.001});
  assert.equal(empty.trailingAnchorKnown,false);
  assert.deepEqual(empty.intervals,[]);
});

test("g-chart long gap and explicit left anchor verified analytically",()=>{
  const rows=[...Array(400).fill(0),1];
  const r=geometricGChart(rows,{p0:0.01,startsAfterEvent:true});
  assert.equal(r.intervals[0].nonEvents,400);
  assert.ok(Math.abs(r.intervals[0].longTail-0.99**400)<1e-12);
  assert.deepEqual(r.longAlarms,[400]);
  assert.throws(()=>geometricGChart([0,2],{p0:0.01}),RangeError);
});

test("CLI statistics return corrected/qualified outputs and refuse malformed IDs",()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"bqa-stat-"));
  const input=path.join(dir,"in.json"), cli=path.resolve("scripts/barcode-bqa.mjs");
  function run(command,mode,value) {
    fs.writeFileSync(input,JSON.stringify(value));
    return JSON.parse(execFileSync(process.execPath,[cli,command,"--mode",mode,"--in",input],{encoding:"utf8",stdio:["ignore","pipe","pipe"]}));
  }
  try {
    assert.deepEqual(run("msa","attribute",{records:repeats}),attributeAgreement(repeats));
    assert.equal(run("spc","ppk",{values:Array(10).fill(3),options:{lsl:2}}).ppk,null);
    assert.equal(run("spc","rare",{trials:20,failures:0,independentTrials:true}).method,"rare-event-clopper-pearson");
    assert.equal(run("spc","g",{outcomes:[1,0,1],options:{p0:0.01}}).intervals.length,1);
    assert.throws(()=>run("msa","attribute",{records:[repeats[0],repeats[0]]}));
  } finally {fs.rmSync(dir,{recursive:true,force:true});}
});
