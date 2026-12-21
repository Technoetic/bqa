import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {validateAndApproveLabel, runVisionCascade, prepareOfflineReader, toGray255,
  ScannerInputController, BarcodeTelemetryTracker, FrameConsensusGate} from "../lib/core/index.mjs";
import {createCameraCascade, attachScanInput} from "../lib/browser/mes-plugin.mjs";
import {createBqaServer} from "../lib/server/bqa-server.mjs";

const cases = [
  ["CODE128","ABC9999"],["GS1_128","010950600013435210L1\x1d21S1"],
  ["CODE39","LOT-11"],["EAN13","4006381333931"],["ITF14","09506000134352"],
  ["DATAMATRIX","DM01"],["GS1_DATAMATRIX","010950600013435210L1\x1d21S1"],["QR","생산-09"],
];
async function fixture(symbology,payload,extra={}) {
  const res = await validateAndApproveLabel({symbology,payload,labelSpecId:"A6",moduleDots:3,renderSvg:false,...extra});
  assert.ok(res.approved,res.reasonCodes.join(","));
  const {bitmap,widthDots:width,heightDots:height}=res.artifact;
  return {gray:toGray255(bitmap),width,height,code39Mod43:true,budgetMs:400};
}

test("eight formats round trip locally with fetch disabled, at both luminance polarities",async t=>{
  t.mock.method(globalThis,"fetch",()=>{throw new Error("offline");});
  await prepareOfflineReader();
  for (const [symbology,payload] of cases) {
    const req = await fixture(symbology,payload);
    for (const inverted of [false,true]) {
      const hit=await runVisionCascade({...req,gray:inverted?req.gray.map(v=>255-v):req.gray,invertLuminance:inverted});
      assert.equal(hit.kind,symbology);
      assert.equal(hit.text,payload);
      assert.deepEqual([...hit.bytes],[...Buffer.from(payload)]);
    }
  }
  assert.equal(globalThis.fetch.mock.calls.length,0);
});

test("Codabar-like suffixes cannot bypass Code 39 Mod43 and scanner format policies",async()=>{
  const symbol = await fixture("CODE39","LOT-11",{code39Mod43:false});
  assert.equal((await runVisionCascade({...symbol,code39Mod43:false})).text,"LOT-11");
  assert.equal((await runVisionCascade(symbol)).code,"CODE39_CHECKSUM_MISMATCH");
  assert.equal((await runVisionCascade({...symbol,formats:["QR"]})).ok,false);
  const qr=await fixture("QR","MATRIX");
  assert.equal((await runVisionCascade({...qr,useOfflineReader:false})).ok,false);
  const w=qr.width*2;
  const dual=new Uint8Array(w*qr.height);
  for(let y=0;y<qr.height;y++){
    const line=qr.gray.subarray(y*qr.width,(y+1)*qr.width);
    dual.set(line,y*w);dual.set(line,y*w+qr.width);
  }
  const many=await runVisionCascade({...qr,width:w,gray:dual});
  assert.equal(many.ambiguous,true);
  assert.equal(many.ok,false);
});

test("loopback decode returns original UTF-8 and GS bytes, supports 2D and rejects invalid business fields",async t=>{
  const token = randomUUID(), server=createBqaServer({token});
  const {port}=await server.listen();
  t.after(()=>server.close());
  const post = async (req,opts={})=>{
    const body={...req,gray:undefined,grayBase64:Buffer.from(req.gray).toString("base64"),...opts};
    const res=await fetch("http://127.0.0.1:"+port+"/bqa/v1/decode",{method:"POST",
      headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},body:JSON.stringify(body)});
    return {status:res.status,...await res.json()};
  };
  for (const [sym,payload] of cases) {
    const result=await post(await fixture(sym,payload));
    assert.equal(result.status,200);
    assert.equal(result.ok,true,sym);
    assert.equal(result.rawPayloadHex,Buffer.from(payload).toString("hex"));
  }
  const big=await fixture("QR","A".repeat(185),{qrEcc:"M",moduleDots:12,
    printerProfileId:"industrial-600-24dpmm",labelSpecId:"70x50"});
  assert.ok(big.gray.length>256*1024);
  assert.equal((await post(big)).text,"A".repeat(185));
  const invalid=await post(await fixture("GS1_DATAMATRIX","010950600013435210L121S1"),{requiredAis:["21"]});
  assert.equal(invalid.ok,false);
  assert.equal(invalid.code,"GS1_MISSING_AI:21");
});

test("camera uses the full matrix ROI, distinct frames and explicit commit acknowledgements",async t=>{
  const req=await fixture("QR","생산-09");
  const {width,height,gray}=req;
  const ctx={
    drawImage(_src,_x,_y,_w,_h,_ox,_oy,cw,ch){assert.equal(cw,width);assert.equal(ch,height);},
    getImageData(){ return {data:Uint8ClampedArray.from({length:width*height*4},(_,i)=>i%4===3?255:255-gray[i>>2])};},
  };
  const previous=globalThis.document;
  globalThis.document={createElement:()=>({getContext:()=>ctx})};
  t.after(()=>{if(previous)globalThis.document=previous;else delete globalThis.document;});
  const video={readyState:3,videoWidth:width,videoHeight:height};
  const telemetry=new BarcodeTelemetryTracker();
  let calls=0;
  const scan=createCameraCascade({budgetMs:500,useNativeDetector:false,telemetry,
    onConfirmed:async ({raw})=>{
      assert.equal(raw,"생산-09");
      calls++;
      if(calls===1)assert.equal(telemetry.computeKpis().totalFirstTriggers,0);
      return {committed:calls>1};
    }});
  const feed=frameId=>scan.processVideoFrame(video,{frameId});
  assert.equal((await feed(1)).confirmed,false);
  assert.equal((await feed(1)).confirmed,false);
  assert.equal((await feed(2)).confirmed,true);
  assert.equal(telemetry.computeKpis().kpis.e2eFirstPassCommitRate,0);
  await feed(3); await feed(4);
  assert.equal(calls,1,"holding label still must not re-commit");
  scan.reset();
  await feed(5);
  assert.equal((await feed(6)).e2eCommitted,true);
  assert.equal(telemetry.computeKpis().kpis.e2eFirstPassCommitRate,.5);
  scan.reset();
  scan.recordNoRead();
  await feed(7);await feed(8);
  assert.equal(telemetry.computeKpis().totalFirstTriggers,3);
  assert.equal(telemetry.computeKpis().totalRetries,1);
  const g=new FrameConsensusGate();
  g.observe({text:"A",kind:"QR",frameId:20,nowMs:10});
  assert.equal(g.observe({text:"A",kind:"QR",frameId:20,nowMs:190}).confirmed,false);
});

test("HID group separator maps Ctrl+] and focus or IME failures cannot leak a suffix",()=>{
  const got=[];
  const raw=']C1010950600013435210LOT1';
  const ctrl=new ScannerInputController({onFrame:f=>got.push(f.raw)});
  const type=(seq)=>{for(const k of seq)ctrl.handleHidEvent({type:'keydown',...(typeof k==='string'?{key:k}:k)});};
  type([...raw,{key:"]",code:"BracketRight",ctrlKey:true},..."21S1","Enter"]);
  type([..."AB",{type:"blur"},..."00001","Enter"]);
  type(["ㅁ",..."00001","Enter"]);
  type([..."NEXT","Enter"]);
  assert.deepEqual(got,[raw+"\x1d21S1","NEXT"]);
  const short=new ScannerInputController({maxFrameBytes:4,onFrame:f=>got.push(f.raw)});
  short.feedSerialChunk("12345");short.feedSerialChunk("678\rOK\r");
  assert.deepEqual(got.slice(2),["OK"]);
});

test("DOM scan guard validates LOT + serial and never submits a partially sanitized code",()=>{
  const events={},got=[],diagnostics=[];
  const el={value:"",addEventListener(k,fn){events[k]=fn;},removeEventListener(k){delete events[k];},setSelectionRange(){}};
  const end=()=>events.keydown({key:"Enter",preventDefault(){}});
  const off=attachScanInput(el,{clearOnSubmit:true,parseOptions:{requiredAis:["10","21"]},
    onScan:r=>got.push(r.parsed), onDiagnostic:d=>diagnostics.push(d.code)});
  el.value="]C1010950600013435210A";
  events.keydown({ctrlKey:true,key:"]",code:"BracketRight",preventDefault(){}});
  el.value+="21B";end();
  assert.equal(got[0].lotId,"A");
  assert.equal(got[0].serialNo,"B");
  el.value="]C1010950600013435210A21B";end();
  assert.ok(diagnostics.includes("GS1_MISSING_AI:21"));
  el.value="AB";events.blur();el.value="123";end();
  el.value="LOT한글01";events.input();end();
  assert.equal(got.length,1);
  off();assert.equal(Object.keys(events).length,0);
});

async function sideBySide(first, second) {
  const a=await fixture(...first,{moduleDots:4});
  const b=await fixture(...second,{moduleDots:4});
  const width=a.width+b.width+38, height=Math.max(a.height,b.height)+20;
  const gray=new Uint8Array(width*height);
  for (const [img,x] of [[a,10],[b,a.width+28]]) {
    const top=Math.floor((height-img.height)/2);
    for (let y=0;y<img.height;y++) {
      gray.set(img.gray.subarray(y*img.width,(y+1)*img.width), width*(top+y)+x);
    }
  }
  return {gray,width,height,aimLine:true,budgetMs:500};
}

test("a linear hit cannot hide an identical label or a neighboring matrix on the aim line",async()=>{
  const first=["CODE128","ONE"];
  for (const second of [first,["CODE128","TWO"],["CODE39","TWO"],["QR","TWO"],["DATAMATRIX","TWO"]]) {
    for (const args of [[first,second],[second,first]]) {
      const frame=await sideBySide(...args);
      for (const formats of [null,["code_128"]]) {
        const hit=await runVisionCascade({...frame,formats});
        assert.equal(hit.ok,false,JSON.stringify({args,formats}));
        assert.equal(hit.code,"AMBIGUOUS_MULTI_BARCODE");
        assert.equal(hit.ambiguous,true);
      }
    }
  }
  const matrices=await sideBySide(["QR","ONE"],["DATAMATRIX","TWO"]);
  assert.equal((await runVisionCascade({...matrices,formats:["qr_code"]})).ambiguous,true);
});

test("a native detection must agree with the full capture, even if its central strip contains one code",async()=>{
  const frame=await sideBySide(["CODE128","ONE"],["QR","TWO"]);
  const linear=await fixture("CODE128","ONE");
  const native={format:"code_128",rawValue:"ONE",boundingBox:{x:8,y:4,
    width:linear.width-16,height:linear.height-8}};
  const scan=(rawValue,readerFrame)=>runVisionCascade({...linear,readerFrame,aimLine:true,
    nativeDetections:[{...native,rawValue}],nativeFrame:{x:0,y:0,w:linear.width,h:linear.height}});
  assert.equal((await scan("ONE",linear)).ok,true);
  assert.equal((await scan("ONE",frame)).ambiguous,true);
  assert.equal((await scan("OTHER",linear)).ambiguous,true);
  assert.equal((await runVisionCascade({...linear,readerFrame:frame,aimLine:true})).ambiguous,true);
  assert.equal((await runVisionCascade({...linear,gray:Array.from(linear.gray)})).code,"INVALID_DECODE_INPUT");
});

test("external decoder results obey the same format, byte and check character constraints",async()=>{
  const decode=(hit,settings={})=>runVisionCascade({tier3Decoder:()=>hit,budgetMs:500,...settings});
  const good={kind:"qr_code",text:"LOT-1",bytes:Buffer.from("LOT-1")};
  assert.equal((await decode(good,{formats:["QR"]})).kind,"QR");
  assert.equal((await decode(good,{formats:["DATAMATRIX"]})).code,"FORMAT_NOT_ALLOWED");
  assert.equal((await decode({...good,bytes:[1,2,3]})).code,"DECODE_BYTES_MISMATCH");
  assert.equal((await decode({kind:"CODE39",text:"LOT-11"},{code39Mod43:true})).code,
    "CODE39_CHECKSUM_MISMATCH");
  assert.equal((await decode({kind:"EAN13",text:"1234"})).code,"RETAIL_CHECKSUM_MISMATCH");
  assert.equal((await decode({kind:"CODE128",text:"0109506000134352",symbologyIdentifier:"]C1"})).kind,
    "GS1_128");
});
