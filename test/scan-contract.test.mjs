import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createBqaServer } from "../lib/server/bqa-server.mjs";

async function local(t) {
  const token = randomUUID();
  const svc = createBqaServer({token, port:0});
  const {port}=await svc.listen();
  t.after(()=>svc.close());
  return async (route, body) => {
    const r=await fetch("http://127.0.0.1:"+port+"/bqa/v1/"+route,{
      method:body?"POST":"GET", headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},
      body:body?JSON.stringify(body):undefined,
    });
    return {status:r.status,...await r.json()};
  };
}
const readout={operationId:"OP1",operationType:"SCAN",operationGeneration:1,labelId:"LABEL1",labelGeneration:1};
const hex=Buffer.from("LINE01").toString("hex");
const valid={...readout,rawPayloadHex:hex};
const label={labelId:readout.labelId,payload:"LINE01",runDegradations:false};

test("first pass KPI: replay, 409 misread and a successful retry remain three first triggers", async t=>{
  const api=await local(t);
  assert.equal((await api("approve",label)).approved,true);
  const scan=body=>api("scan-attempts",body);
  const first=await scan(valid);
  assert.equal(first.duplicate,false);
  const retry=await scan(valid);
  assert.equal(retry.duplicate,true);
  assert.equal(retry.committedId, first.committedId);
  const wrong=await scan({...valid,operationId:"OP2",rawPayloadHex:"3333",outcome:"MISREAD"});
  assert.equal(wrong.status,409);
  assert.equal(wrong.recorded,"MISREAD");
  assert.equal((await scan({...readout,operationId:"OP3",outcome:"NO_READ"})).status,200);
  const got=await scan({...valid,operationId:"OP3",outcome:"PASS",rescanNeeded:true,e2eCommitted:true});
  assert.equal(got.status,200);
  assert.equal(got.firstAttempt,false);
  const report=await api("kpi");
  assert.equal(report.totalFirstTriggers,3);
  assert.equal(report.kpis.fprr,0.333333);
  assert.equal(report.kpis.ser,0.333333);
  assert.equal(report.kpis.nrr,0.333333);
  assert.equal(report.kpis.e2eFirstPassCommitRate,0,"local commit and second scan never imply MES first success");
  assert.equal(report.failureLayers.DUPLICATE_SCAN,1);
  assert.equal(report.totalRetries,1);
});

test("first NO_READ is immutable, trigger retransmission is distinct from a physical retry",async t=>{
  const api=await local(t);
  await api("approve",label);
  const failed={...readout,outcome:"NO_READ",triggerId:"A"};
  assert.equal((await api("scan-attempts",failed)).firstAttempt,true);
  assert.equal((await api("scan-attempts",failed)).duplicate,true);
  assert.equal((await api("scan-attempts",{...valid,triggerId:"A"})).status,409);
  assert.equal((await api("scan-attempts",{...valid,triggerId:"B"})).duplicate,false);
  const good={...valid,operationGeneration:2,triggerId:"A",e2eCommitted:true};
  assert.equal((await api("scan-attempts",good)).firstAttempt,true);
  assert.equal((await api("scan-attempts",good)).duplicate,true);
  const k=await api("kpi");
  assert.equal(k.totalFirstTriggers,2);
  assert.equal(k.kpis.e2eFirstPassCommitRate,0.5);
  assert.equal(k.totalRetries,1);
  assert.equal(k.kpis.rescanRate,0.5);
});

test("invalid requests, stale labels and unsupported events cannot change measurement",async t=>{
  const api=await local(t);
  await api("approve",label);
  for(const item of [{outcome:"UNKNOWN"},{labelGeneration:3},{operationId:""},{rawPayloadHex:"zz"},{operationGeneration:null},{outcome:"NO_READ"}, {latencyMs:-1}]) {
    assert.ok([400,409].includes((await api("scan-attempts",{...valid,...item})).status));
  }
  assert.equal((await api("kpi")).totalFirstTriggers,0);
  assert.equal((await api("approve",{...label,payload:"CHANGED"})).status,409);
  assert.equal((await api("scan-attempts",valid)).duplicate,false);
  assert.equal((await api("approve",{...label,labelGeneration:2,payload:"CHANGED"})).approved,true);
  assert.equal((await api("scan-attempts",valid)).status,409);
  assert.equal((await api("approve",label)).status,409);
  assert.equal((await api("kpi")).totalFirstTriggers,1);
});

test("UTF-8 data and ECC survive all HTTP approval paths, conflicting or corrupt data fails closed",async t=>{
  const api=await local(t);
  const value="생산-09";
  const payloadBytesBase64=Buffer.from(value).toString("base64");
  for(const route of ["preview","validate","approve"]){
    const result=await api(route,{symbology:"QR",qrEcc:"H",payloadBytesBase64});
    assert.equal(result.artifact?.expectedRawHex,Buffer.from(value).toString("hex"));
    assert.equal(result.artifact.ecc,"H");
  }
  const ascii=await api("approve",{symbology:"QR",qrEcc:"H",payload:"AB123",emitZpl:true});
  assert.match(ascii.tpcl,/,T,H,/);
  assert.match(ascii.zpl,/\^FDHA,/);
  for(const body of [{payloadBytesBase64:"/w=="},{payloadBytesBase64:"A==="},{payloadBytesBase64,payload:"different"},{payload:123},{payload:"\ud800"}]){
    const bad=await api("approve",{symbology:"QR",...body});
    assert.ok([400,422].includes(bad.status));
    assert.equal(bad.tpcl,undefined);
  }
});

test("GS1 jobs print the approved graphic including FNC1, and QR uses the requested level",async t=>{
  const api=await local(t);
  for(const [regular,gs1] of [["CODE128","GS1_128"],["DATAMATRIX","GS1_DATAMATRIX"]]){
    const emit=symbology=>api("approve",{symbology,moduleDots:2,payload:"0109506000134352",emitZpl:true,runDegradations:false});
    const normal=await emit(regular),special=await emit(gs1);
    assert.equal(special.tpclFormat,"SG_DOTMAP");
    assert.notEqual(normal.tpcl,special.tpcl);
    assert.notEqual(normal.zpl,special.zpl);
    assert.notEqual(normal.artifact.sha256,special.artifact.sha256);
  }
});

test("approved label references enforce exact generation, format, raw bytes and Mod43",async t=>{
  const api=await local(t);
  const {validateAndApproveLabel,toGray255}=await import("../lib/core/index.mjs");
  const settings={symbology:"CODE39",payload:"AX-01",labelId:"CODE39-A",labelGeneration:1};
  const approved=await api("approve",settings);
  assert.ok(approved.approved);
  assert.equal(approved.stressProfile.totalCases,13);
  const image=async input=>{
    const {artifact:a}=await validateAndApproveLabel(input);
    return {
      grayBase64:Buffer.from(toGray255(a.bitmap)).toString("base64"),
      width:a.widthDots,height:a.heightDots,budgetMs:400,
    };
  };
  const req={...await image(settings),labelId:settings.labelId,labelGeneration:1};
  const hit=await api("decode",req);
  assert.equal(hit.text,"AX-01");
  assert.equal(hit.verified,true);
  assert.equal((await api("decode",{...req,code39Mod43:false})).error,"MOD43_POLICY_CONFLICT");
  assert.equal((await api("decode",{...req,labelGeneration:2})).status,409);
  for(const other of [{payload:"AX-01",symbology:"QR"},{payload:"AX-02",symbology:"CODE39"}]){
    const wrong=await api("decode",{...req,...await image(other)});
    assert.equal(wrong.error,"LABEL_MISMATCH");
    assert.equal(wrong.rawPayloadHex,undefined);
  }
  const another=await api("approve",{...settings,labelGeneration:2,code39Mod43:false});
  assert.ok(another.approved);
  assert.equal((await api("decode",req)).error,"LABEL_MISMATCH_OR_VOID");
  const raw={...req,...await image({...settings,code39Mod43:false}),labelGeneration:2};
  assert.equal((await api("decode",raw)).text,"AX-01");
  assert.equal((await api("kpi")).totalFirstTriggers,0);
});

test("stress policy failure returns no label, no printer output and no registered operation",async t=>{
  const api=await local(t);
  const reject=await api("approve",{labelId:readout.labelId,payload:"생산-01",symbology:"QR",
    runDegradations:false,maxNoReads:0,emitTpcl:true,emitZpl:true});
  assert.equal(reject.status,422);
  assert.ok(reject.stressProfile.noReads>0);
  assert.equal(reject.tpcl,undefined);
  assert.equal(reject.zpl,undefined);
  assert.equal(reject.artifact,undefined);
  assert.equal((await api("scan-attempts",valid)).error,"LABEL_MISMATCH_OR_VOID");
  await api("approve",label);
  const bad=await api("scan-attempts",{...valid,symbology:"QR",stratumKey:"LINE-A"});
  assert.equal(bad.status,409);
  const [group]=(await api("kpi")).strata;
  assert.equal(group.stratumKey,"LINE-A");
  assert.equal(group.misread,1);
});

test("format-required operations reject missing evidence without inventing a read or an optical failure",async t=>{
  const api=await local(t);
  assert.equal((await api("approve",{...label,requireSymbology:true})).status,200);
  assert.equal((await api("approve",label)).status,409,"cannot weaken an issued generation");
  const unverified=await api("scan-attempts",{...valid,triggerId:"T1"});
  assert.equal(unverified.status,409);
  assert.equal(unverified.error,"SCAN_SYMBOLOGY_REQUIRED");
  assert.equal(unverified.recorded,"UNVERIFIED");
  assert.equal(unverified.committedId,undefined);
  const accepted=await api("scan-attempts",{...valid,triggerId:"T2",symbology:"CODE128"});
  assert.equal(accepted.status,200);
  assert.equal(accepted.firstAttempt,false);
  const k=await api("kpi");
  assert.equal(k.kpis.fprr,0);
  assert.equal(k.kpis.nrr,0);
  assert.equal(k.kpis.ser,0);
  assert.equal(k.unverifiedFirstTriggers,1);
  assert.equal(k.totalRetries,1);
});
