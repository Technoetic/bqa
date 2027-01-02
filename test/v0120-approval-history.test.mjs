import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  classifyVerificationBasis, validateAndApproveLabel, createApprovalRecord,
  approvalDependencies, traceApprovalImpact, verifyLabelFiles, getApprovalVerification,
  BQA_ENGINE_VERSION,
} from "../lib/core/index.mjs";

const digest = raw => createHash("sha256").update(raw).digest("hex");
const ref = { labelId:"job-01", symbology:"CODE128", payloadDigest:digest("ABC") };
const pins = [
  { readerId:"A", engine:"zxing-cpp-wasm", version:"3.1.9", family:"zxing" },
  { readerId:"B", engine:"pyzbar", version:"0.1.9", family:"zbar" },
];
const pair = (registry=pins) => ({
  type:"dual_reader", recordId:"event-1", labelId:ref.labelId, readersAgreed:true, isCertification:false,
  readerResults:registry.map(({readerId,engine,version},i)=>({
    ...ref, readerId, engine, version, runId:"scan-" + i,
    recordedAt:"2026-12-01T01:00:00Z", ok:true,
  })),
});
const grade = (records,options={}) => classifyVerificationBasis(records,{
  readerRegistry:pins,sourceReference:ref,claimedStatus:"dual_verified",...options,
});

test("different pinned families match label, type and bytes without granting ISO status",()=>{
  const r = grade([pair()]);
  assert.equal(r.strongestRank,3);
  assert.equal(r.weakBasisPromotion,false);
  assert.deepEqual(r.readerChecks,[{index:0,agreement:true,independent:true,sourceMatch:"matched",accepted:true}]);
  assert.equal(grade([pair()],{claimedStatus:"iso_graded"}).weakBasisPromotion,true);
});

test("wrappers, relabelled families, unknown implementations, version drift and duplicate IDs fail closed",()=>{
  for (const [engine,family] of [["zxing-cpp-python","zxing"],["zxing-wasm","zbar"],
    ["zxing-js","zxing"],["unreviewed-reader","other"]]) {
    const readerRegistry = [pins[0],{...pins[1],engine,family}];
    const r = grade([pair(readerRegistry)],{readerRegistry});
    assert.equal(r.readerChecks[0].agreement,true);
    assert.equal(r.readerChecks[0].independent,false);
    assert.equal(r.strongestRank,0);
  }
  for(const readerRegistry of [[],[...pins,pins[0]],[pins[0],{...pins[1],version:"0.1.10"}],
    [pins[0],{...pins[1],version:"*"}],null]) {
    assert.equal(grade([pair()],{readerRegistry}).weakBasisPromotion,true);
  }
});

test("matching reader output does not excuse a wrong or missing order reference",()=>{
  for (const sourceReference of [null, {...ref,labelId:"another"}, {...ref,symbology:"QR"},
    {...ref,payloadDigest:digest("ABD")},{...ref,recordId:"from-the-same-scan"}]) {
    const r = grade([pair()],{sourceReference});
    assert.equal(r.strongestRank,0);
    assert.equal(r.readerChecks[0].accepted,false);
  }
  assert.equal(grade([pair()],{sourceReference:{...ref,symbology:"QR"}}).readerChecks[0].sourceMatch,"mismatch");
  const rec = pair();
  rec.readerResults[0].symbology = "QR";
  assert.equal(grade([rec]).readerChecks[0].sourceMatch,"mismatch");
});

test("repeated evidence and failed scans never get credited twice",()=>{
  const r = pair();
  for (const other of [pair(),{...pair(),recordId:"event-2"}]) {
    const result = grade([r, other]);
    assert.equal(result.strongestRank,0);
    assert.equal(result.rejectedProvenance,2);
  }
  for (const delta of [{runId:"scan-0"},{ok:false},{payloadDigest:digest("XYZ")},{version:undefined},
    {labelId:"job-02"},{recordedAt:undefined},{valid:false},{retracted:true},{predicted:true},{physicalIsPredicted:true}]) {
    const event = pair();
    Object.assign(event.readerResults[1],delta);
    assert.equal(grade([event]).weakBasisPromotion,true);
  }
});

async function issue(options={}) {
  const result = await validateAndApproveLabel({symbology:"CODE128",payload:"ABC",moduleDots:2,...options});
  assert.equal(result.approved,true,JSON.stringify(result.reasonCodes));
  return result;
}
const archive = (result, id, options={}) => createApprovalRecord(result,{id,labelId:ref.labelId,...options});
const notice = {id:"case-1",type:"exporter",name:"svg",version:BQA_ENGINE_VERSION,reason:"recheck SVG"};

test("approval and saved-file checks bind an immutable snapshot across asynchronous readers",async()=>{
  const sourceReference = {...ref};
  const pending = issue({sourceReference});
  sourceReference.labelId = "job-02";
  sourceReference.payloadDigest = digest("XYZ");
  const approval = await pending;
  assert.equal(getApprovalVerification(approval).sourceLabelId,ref.labelId);
  assert.throws(()=>archive(approval,"bad",{labelId:"job-02"}),/INVALID_APPROVAL_RECORD/);
  const record = {...archive(approval,"run-1")};
  const checking = verifyLabelFiles(record,{svg:approval.artifact.svg},ref);
  record.id = "run-2";
  record.payloadDigest = digest("XYZ");
  assert.equal((await checking).id,"run-1");
});

test("a record has no raw payload or artwork and an exact set of versioned components",async()=>{
  const result = await issue({payload:"PRIVATE42",renderPng:true});
  const r = archive(result,"a",{includePng:false});
  assert.ok(Object.isFrozen(r) && Object.isFrozen(r.readers[0]));
  assert.doesNotMatch(JSON.stringify(r),/PRIVATE42|<svg|data:image|expectedRawHex/);
  assert.equal(r.sourceReference,"not_provided");
  const deps = approvalDependencies(JSON.parse(JSON.stringify(r)));
  assert.deepEqual(deps.map(d=>d.type),["engine","encoder","printer","sst","reader","reader","reader","exporter"]);
  assert.deepEqual(deps.filter(d=>d.type==="reader").map(d=>d.name),["t-distance","naive","zxing-wasm"]);
  assert.deepEqual(deps.at(-1),{type:"exporter",name:"svg",version:BQA_ENGINE_VERSION});
  for (const d of deps) {
    const q = traceApprovalImpact({records:[r],notices:[{...notice,...d}]});
    assert.equal(q.affected,1);
    assert.equal(q.printAuthorized,false);
  }
  assert.throws(()=>archive(result,"",{}),/INVALID_APPROVAL_RECORD/);
  assert.throws(()=>archive(result,"a",{supersedes:"a"}),/INVALID_APPROVAL_RECORD/);
  assert.throws(()=>archive(structuredClone(result),"copy"));
});

test("impact checks exact component, revision, symbology and exported format",async()=>{
  const result = await issue({renderPng:true});
  const a = archive(result,"a",{includePng:false});
  const b = archive(result,"b",{includeSvg:false});
  const c = archive(await issue({symbology:"GS1_DATAMATRIX",payload:"010950600013435210L1"}),"c");
  const records = [a,b,c];
  const notices = [
    {...notice,symbology:"CODE128"},
    {...notice,id:"version-miss",version:notice.version+".1"},
    {...notice,id:"family-miss",type:"reader",name:"svg"},
    {...notice,id:"GS1-only",type:"syntax",name:"gs1",version:c.gs1Release},
    {...notice,id:"another",type:"encoder",name:"CODE128",symbology:"QR"},
  ];
  const summary = traceApprovalImpact({records,notices});
  assert.equal(summary.affected,2);
  assert.equal(summary.checked,3);
  assert.equal(summary.scope,"supplied_archive_only");
  assert.deepEqual(summary.rows.map(x=>x.hits.map(h=>h.noticeId)),[["case-1"],[],["GS1-only"]]);
  assert.equal(summary.rows[1].status,"no_match");
});

test("a replacement is a separate decision and does not erase previous findings",async()=>{
  const approval = await issue({renderPng:true});
  const old = archive(approval,"first");
  const replacement = archive(approval,"second",{supersedes:"first",includeSvg:false});
  const records = [old,replacement], before = JSON.stringify(records);
  const report = traceApprovalImpact({records,notices:[notice]});
  assert.equal(report.rows[0].status,"recheck_required");
  assert.equal(report.rows[0].replacedBy,"second");
  assert.equal(report.rows[1].supersedes,"first");
  assert.equal(report.rows[1].status,"no_match");
  assert.equal(JSON.stringify(records),before);
  assert.equal(traceApprovalImpact({records,notices:[{...notice,name:"png"}]}).affected,2);
});

test("reject tampering, broken replacement chains, duplicate IDs, malformed and wildcard notices",async()=>{
  const a = await issue(), first = archive(a,"first");
  const next = archive(a,"next",{supersedes:"first"});
  const check = (records,notices=[notice])=>traceApprovalImpact({records,notices});
  assert.throws(()=>check([{...first,engineVersion:"0.1.0"}]),/APPROVAL_RECORD_CHANGED/);
  assert.throws(()=>check([first,first]),/DUPLICATE_APPROVAL_ID/);
  for (const records of [[next],[next,first],[first,next,archive(a,"x",{supersedes:"first"})],
    [first,archive(a,"x",{labelId:"another",supersedes:"first"})],
    [first,archive(await issue({payload:"ABD"}),"x",{supersedes:"first"})]]) {
    assert.throws(()=>check(records),/INVALID_APPROVAL_LINK/);
  }
  for(const notices of [[],[notice,notice],[{...notice,type:"printer*"}],[{...notice,name:"*"}],
    [{...notice,version:"?"}],[{...notice,symbology:"bad"}],[{...notice,versionRange:"all"}]]) {
    assert.throws(()=>check([first],notices),/INVALID_IMPACT/);
  }
});

const tool = fileURLToPath(new URL("../scripts/barcode-bqa.mjs",import.meta.url));
function sandbox(t) {
  const cwd = mkdtempSync(join(tmpdir(),"bqa-history-test-"));
  t.after(()=>rmSync(cwd,{recursive:true,force:true}));
  const write = (key, obj)=>writeFileSync(join(cwd,key),JSON.stringify(obj));
  const run = (expected,...args)=>{
    const cp = spawnSync(process.execPath,[tool,...args,"--json"],{cwd,encoding:"utf8",timeout:30000});
    assert.equal(cp.status,expected,cp.error?.message ?? cp.stderr + cp.stdout.slice(0,400));
    return cp.stdout;
  };
  write("source.json",ref);
  return {run,write,cwd};
}

test("CLI approval, offline check, changed bytes, impact and no-clobber history",t=>{
  const {run,write,cwd} = sandbox(t);
  const options = ["approve","--payload","ABC","--symbology","CODE128","--id","a","--label-id",ref.labelId,
    "--record-out","record.json","--svg-out","label.svg","--png-out","label.png","--reference","source.json","--verification"];
  assert.equal(JSON.parse(run(0,...options)).verification.sourceReference,"matched");
  const recordPath = join(cwd,"record.json"), data = readFileSync(recordPath,"utf8");
  run(1,...options,"--force");
  assert.equal(readFileSync(recordPath,"utf8"),data);
  const check = ["verify-export","--record","record.json","--reference","source.json","--svg","label.svg","--png","label.png"];
  assert.equal(JSON.parse(run(0,...check)).verified,true);
  writeFileSync(join(cwd,"label.svg"),"<svg/>");
  run(1,...check);
  const records = [JSON.parse(data)];
  write("archive.json",{records,notices:[notice]});
  assert.equal(JSON.parse(run(2,"impact","--in","archive.json")).affected,1);
  write("archive.json",{records,notices:[{...notice,version:"0.0.1"}]});
  assert.equal(JSON.parse(run(0,"impact","--in","archive.json")).affected,0);
  write("source.json",{...ref,payloadDigest:digest("XYZ")});
  run(2,"approve","--payload","ABC","--reference","source.json","--svg-out","refused.svg");
  assert.equal(existsSync(join(cwd,"refused.svg")),false);
});

test("CLI calibration reads pins and order only from separate inputs",t=>{
  const {run,write} = sandbox(t);
  write("evidence.json",{evidenceRecords:[pair()],readerRegistry:pins,sourceReference:ref});
  write("pins.json",{readers:pins});
  const args = ["calibrate","--in","evidence.json","--claimed-status","dual_verified"];
  assert.equal(JSON.parse(run(0,...args)).verificationBasis.strongestRank,0);
  assert.equal(JSON.parse(run(0,...args,"--registry","pins.json","--reference","source.json")).verificationBasis.strongestRank,3);
});
