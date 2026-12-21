import test from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {validateAndApproveLabel, runBarcodeStressSuite, buildApprovedPrinterJob,
  matchesApprovedScan, runVisionCascade, toGray255, degMissingHeadDot,
  BarcodeTelemetryTracker, clopperPearsonLowerBound, clopperPearsonMinSamples,
  binomialFailureCdf} from "../lib/core/index.mjs";
import {installMesBarcodePlugin} from "../lib/browser/mes-plugin.mjs";

const fixtures = [
  ["CODE128","LOT-007"], ["GS1_128","0109506000134352"],
  ["CODE39","AX-01"], ["EAN13","4006381333931"], ["ITF14","09506000134352"],
  ["QR","생산-01"], ["DATAMATRIX","DM-100"], ["GS1_DATAMATRIX","010950600013435210A\x1d21B"],
];
const qr = {symbology:"QR",payload:"생산-01",moduleDots:3};

test("all eight print profiles run a clean read plus 13 degradations against the original bytes",async()=>{
  for(const [symbology,payload] of fixtures) {
    const r=await validateAndApproveLabel({payload,symbology,runDegradations:true});
    assert.ok(r.approved,r.reasonCodes.join(","));
    assert.ok(r.decoderVersions.includes("zxing-cpp-wasm"));
    const s=r.stressProfile;
    assert.ok(s.baseCascadeOk);
    assert.equal(s.misreads,0);
    assert.equal(s.cascadePassed+s.misreads+s.noReads,13);
    assert.equal(new Set(s.results.map(i=>i.id)).size,13);
    assert.ok(s.cascadePassed>0);
    assert.equal(s.symbology,symbology);
  }
});

test("stress honors an explicit zero tolerance, with no artifact on rejection or invalid policy",async()=>{
  const r=await validateAndApproveLabel({...qr,maxNoReads:0});
  assert.deepEqual(r.reasonCodes,["STRESS_NO_READ_LIMIT"]);
  assert.ok(r.stressProfile.noReads>0);
  assert.equal(r.approved,false);
  assert.equal(r.artifact,undefined);
  assert.throws(()=>buildApprovedPrinterJob(r),/PRINT_APPROVAL_REQUIRED/);
  const ok=await validateAndApproveLabel({...qr,maxNoReads:r.stressProfile.noReads});
  assert.equal(ok.approved,true);
  const mismatch=await runBarcodeStressSuite({...ok.artifact,expectedRawHex:"00"});
  assert.equal(mismatch.base.verdict,"MISREAD");
  assert.equal(mismatch.misreads,ok.stressProfile.cascadePassed);
  for(const x of [-1,14,"0",0.5,NaN]){
    assert.deepEqual((await validateAndApproveLabel({...qr,maxNoReads:x})).reasonCodes,["INVALID_STRESS_POLICY"]);
  }
});

test("a dead printhead column can be recovered with normal and camera polarity",async()=>{
  const r=await validateAndApproveLabel({symbology:"DATAMATRIX",payload:"LOT001",moduleDots:3});
  const {bitmap,widthDots:width,heightDots:height}=r.artifact;
  const damaged=degMissingHeadDot(toGray255(bitmap),width,height,Math.floor(width/2));
  const original=damaged.slice();
  for(const invertLuminance of [false,true]){
    const hit=await runVisionCascade({gray:invertLuminance?damaged.map(b=>255-b):damaged,width,height,invertLuminance,budgetMs:1000});
    assert.ok(matchesApprovedScan(r,hit));
    assert.equal(matchesApprovedScan(r,{...hit,text:"OTHER"}),false);
    assert.equal(matchesApprovedScan(r,{...hit,kind:"QR"}),false);
    assert.equal(matchesApprovedScan(r,{...hit,bytes:new Uint8Array([1])}),false);
  }
  assert.deepEqual(damaged,original);
});

test("copied or stale jobs and externally replaced previews do not authorize printing",async()=>{
  const b=installMesBarcodePlugin();
  const target={tagName:"div",innerHTML:""};
  const a=await b.renderApprovedSvg(target,"A-01");
  assert.ok(b.printJobForTarget(target,a).tpcl);
  assert.throws(()=>buildApprovedPrinterJob({...a,artifact:{...a.artifact,expectedRawHex:"00"}}),/PRINT_APPROVAL_REQUIRED/);
  target.innerHTML="";
  assert.throws(()=>b.printJobForTarget(target,a),/PRINT_TARGET_STALE/);
  const pending=b.renderApprovedSvg(target,"B-02");
  b.invalidatePrintTarget(target);
  assert.deepEqual((await pending).reasonCodes,["RENDER_SUPERSEDED"]);
  assert.equal(target.innerHTML,"");
});

test("confidence bounds handle large balanced samples, extreme counts and invalid confidence",()=>{
  for(let n=1;n<=16;n++){
    for (let c=0;c<=n;c++) {
      let expected=0,choose=1;
      for(let k=0;k<=c;k++){
        if(k) choose*=(n-k+1)/k;
        expected+=choose/2**n;
      }
      assert.ok(Math.abs(expected-binomialFailureCdf(n,c,0.5))<1e-12);
    }
  }
  assert.equal(clopperPearsonLowerBound(100000,50000),0.497394);
  assert.equal(clopperPearsonLowerBound(100000,100000),0);
  assert.equal(clopperPearsonLowerBound(100000,0),0.99997);
  for(const alpha of [0,-1,1,2,NaN]){
    assert.throws(()=>clopperPearsonLowerBound(100,1,alpha),/INVALID_ALPHA/);
    assert.throws(()=>clopperPearsonMinSamples(0.99,0,alpha),/INVALID_ALPHA/);
  }
});

test("per-device strata use retained first attempts, with unambiguous confidence levels",()=>{
  const t=new BarcodeTelemetryTracker({maxAttempts:3,maxStrata:2});
  for (const [stratumKey,outcome] of [["P1","PASS"],["P2","NO_READ"],["P2","PASS"],["P3","MISREAD"]]){
    t.recordFirstAttempt({stratumKey,outcome});
  }
  const rep=t.computeKpis({confidenceAlpha:0.1});
  assert.equal(rep.totalFirstTriggers,3);
  assert.equal(rep.evictedFirstAttempts,1);
  assert.deepEqual(rep.strata.map(s=>[s.stratumKey,s.fprr,s.misread]),[["P2",0.5,0],["P3",0,1]]);
  assert.equal(rep.fprrOneSidedLcl95,clopperPearsonLowerBound(3,2,0.05));
  assert.ok(rep.fprrOneSidedLcl>rep.fprrOneSidedLcl95);
});

const cli=fileURLToPath(new URL("../scripts/barcode-bqa.mjs",import.meta.url));
function invoke(...args){
  const r=spawnSync(process.execPath,[cli,...args],{encoding:"utf8"});
  return {status:r.status,text:r.stdout,err:r.stderr};
}
test("CLI routes GS1 and UTF-8 through the approved printer path and enforces stress limits",()=>{
  const gs=invoke("tpcl","--payload","0109506000134352","--gs1","--json");
  assert.equal(gs.status,0,gs.err);
  assert.equal(JSON.parse(gs.text).encoding,"SG_DOTMAP");
  const invalid=invoke("tpcl","--payload","0109506000134359","--gs1");
  assert.equal(invalid.status,2);
  assert.equal(invalid.text,"");
  assert.match(invalid.err,/GS1_CHECK_DIGIT_ERROR/);
  const code=invoke("zpl","--payload","생산-01","--symbology","QR","--ecc","H","--json");
  assert.equal(code.status,0);
  assert.match(JSON.parse(code.text).packet,/\^GFA/);
  const strict=invoke("degrade","--payload","생산-01","--symbology","QR","--max-no-reads","0");
  assert.equal(strict.status,2);
  assert.ok(JSON.parse(strict.text).reasonCodes.includes("STRESS_NO_READ_LIMIT"));
  const p=invoke("tpcl","--payload","ABC");
  assert.equal(p.status,0);
  assert.ok(p.text.endsWith("\n\0"));
});

test("pitch comparison keeps the requested format and checks every permitted size",async()=>{
  const b=installMesBarcodePlugin();
  const input={symbology:"CODE128",payload:"LOT-007"};
  const plan=await b.recommendLabelPitch(input);
  assert.equal(plan.recommendedModuleDots,3);
  assert.deepEqual(plan.candidates.map(r=>r.moduleDots),[2,3,4,5]);
  assert.equal(plan.candidates[1].correct,13);
  assert.equal(plan.candidates[3].eligible,false);
  assert.ok(plan.candidates[3].reasonCodes.includes("DOES_NOT_FIT"));
  const bad=await b.recommendLabelPitch({symbology:"GS1_128",payload:"0109506000134359"});
  assert.equal(bad.recommendedModuleDots,null);
  assert.deepEqual(bad.reasonCodes,["GS1_CHECK_DIGIT_ERROR:01"]);
  await assert.rejects(b.recommendLabelPitch({...input,moduleDots:2}),/FIXED_MODULE_DOTS/);
  const command=invoke("plan","--payload",input.payload);
  assert.equal(command.status,0);
  assert.equal(JSON.parse(command.text).recommendedModuleDots,plan.recommendedModuleDots);
});

test("HID/serial approval handles GS1 scanner framing separately from expected data",async()=>{
  const {validateScannerFrame}=await import("../lib/browser/mes-plugin.mjs");
  const {computeCode39Mod43}=await import("../lib/core/index.mjs");
  const b=installMesBarcodePlugin({labelSpecId:"A6"});
  const data="010950600013435210A\x1d21B";
  const approval=await b.approveLabel({symbology:"GS1_128",payload:data});
  assert.ok(approval.approved);
  const scan=validateScannerFrame("]C1"+data,{approval});
  assert.ok(scan.verified);
  assert.equal(scan.parsed.serialNo,"B");
  assert.equal(scan.rawPayloadHex,approval.artifact.expectedRawHex);
  assert.equal(scan.raw,"]C1"+data);
  for(const value of ["]d2"+data, data.replace("\x1d",""), data.slice(0,-1)+"X"]){
    assert.equal(validateScannerFrame(value,{approval}).code,"LABEL_MISMATCH");
  }
  const item=await b.approveLabel({symbology:"CODE39",payload:"AX-01"});
  const check=computeCode39Mod43("AX-01");
  assert.equal(validateScannerFrame("AX-01"+check,{approval:item}).ok,false);
  assert.equal(validateScannerFrame("AX-01",{approval:item}).payload,"AX-01");
  const full={approval:item,code39CheckTransmitted:true};
  assert.equal(validateScannerFrame("AX-01"+check,full).payload,"AX-01");
  assert.equal(validateScannerFrame("AX-01"+(check==="X"?"Y":"X"),full).ok,false);
  const wire=validateScannerFrame(" 0A ",{source:"serial"});
  assert.equal(wire.rawPayloadHex,wire.parsed.rawHex);
});

test("serial retries require an operation context and never count a NO_READ twice",async()=>{
  const b=installMesBarcodePlugin();
  const approval=await b.approveLabel({symbology:"QR",payload:"생산-01"});
  b.registerApprovedLabel(approval,"QR1");
  const identity={labelId:"QR1",labelGeneration:1,operationType:"QA",operationId:"OP1",operationGeneration:1};
  let closed=0,cancelled=0;
  const chunks=["NO_READ\r","다른-라벨\r","생산-01\r"];
  let finished;
  const done=new Promise(resolve=>{finished=resolve;});
  const port={
    async open(){},
    readable:{getReader(){return {
      async read(){
        if(chunks.length) return {value:new TextEncoder().encode(chunks.shift()),done:false};
        finished();return {done:true};
      },
      async cancel(){cancelled++;},releaseLock(){},
    };}},
    async close(){closed++;},
  };
  const diagnostics=[],frames=[];
  const scanner=await b.connectWebSerialScanner({
    approval,port,
    onNoRead(){b.recordScanAttempt({...identity,outcome:"NO_READ",triggerId:"T1"});},
    onDiagnostic(d){diagnostics.push(d.code);},
    onScan(f){
      frames.push(f);
      b.recordScanAttempt({...identity,triggerId:"T3",rawPayloadHex:f.rawPayloadHex});
    },
  });
  await done;
  await scanner.disconnect();await scanner.disconnect();
  assert.deepEqual(diagnostics,["OPTICAL_NO_READ","LABEL_MISMATCH"]);
  assert.equal(closed,1);assert.equal(cancelled,1);
  assert.deepEqual(frames.map(f=>f.payload),["생산-01"]);
  assert.equal(b.getKpis().totalFirstTriggers,1);
  assert.equal(b.getKpis().kpis.nrr,1);
  assert.equal(b.getKpis().totalRetries,1);
});

test("approved scanners can require GS1 AIM evidence and reject text-only results",async()=>{
  const {validateScannerFrame}=await import("../lib/browser/mes-plugin.mjs");
  const b=installMesBarcodePlugin({requireSymbology:true});
  const payload="0109506000134352";
  const approval=await b.approveLabel({symbology:"GS1_DATAMATRIX",payload});
  const ok=validateScannerFrame("]d2"+payload,{approval});
  assert.equal(ok.formatVerified,true);
  assert.equal(ok.symbology,"GS1_DATAMATRIX");
  assert.equal(validateScannerFrame(payload,{approval}).code,"SCAN_SYMBOLOGY_REQUIRED");
  const identity={operationType:"ISSUE",operationId:"1",labelId:"L",operationGeneration:1,
    labelGeneration:1,rawPayloadHex:ok.rawPayloadHex};
  b.registerApprovedLabel(approval,"L");
  assert.throws(()=>b.store.registerScan(identity),/LABEL_MISMATCH_OR_VOID/);
  assert.equal(b.recordScanAttempt({...identity,symbology:ok.symbology}).ok,true);
});

test("printer captions and pitches follow the approved layout",async()=>{
  const silent=await validateAndApproveLabel({payload:"LOT",hriText:""});
  const hidden=buildApprovedPrinterJob(silent,{emitZpl:true});
  assert.match(hidden.tpcl,/,000,0,00\n\x00/);
  assert.match(hidden.zpl,/\^BCN,\d+,N,/);
  assert.throws(()=>buildApprovedPrinterJob(silent,{pitchMm:20}),/PRINTER_INVALID_MEDIA_PITCH/);
  const titled=await validateAndApproveLabel({payload:"LOT"});
  const visible=buildApprovedPrinterJob(titled,{emitZpl:true});
  assert.equal(visible.tpclHri,"FIRMWARE");
  assert.equal(visible.zplHri,"FIRMWARE");
  assert.match(visible.tpcl,/,000,1,00\n\x00/);
  const alternate=await validateAndApproveLabel({payload:"LOT",hriText:"가나다라마".repeat(12)});
  assert.match(alternate.artifact.svg,/lengthAdjust="spacingAndGlyphs"/);
  const caption=buildApprovedPrinterJob(alternate,{emitZpl:true});
  assert.equal(caption.tpclHri,"SEPARATE_LAYOUT");
  assert.equal(caption.zplHri,"SEPARATE_LAYOUT");
});

test("physical measurements must identify a verifier and never invent illumination metadata",async()=>{
  const {validateIsoVerifierRecord}=await import("../lib/core/index.mjs");
  const rec={standard:"ISO/IEC 15415:2024",overallGrade:3.4,recordedAt:"2026-01-03T15:00:00Z"};
  assert.throws(()=>validateIsoVerifierRecord(rec),/VERIFIER_MODEL_REQUIRED/);
  assert.throws(()=>validateIsoVerifierRecord({...rec,verifierModel:" Synthetic reader "}),/SYNTHETIC_DECODE/);
  const measured={...rec,verifierModel:"TEST-MODEL"};
  assert.throws(()=>validateIsoVerifierRecord({...measured,calibrationValidUntil:"2026-01-02"}),/CALIBRATION_EXPIRED/);
  const result=validateIsoVerifierRecord({...measured,calibrationValidUntil:"2026-01-03"});
  assert.equal(result.wavelengthNm,null);
  assert.equal(result.lightingAngle,null);
});
