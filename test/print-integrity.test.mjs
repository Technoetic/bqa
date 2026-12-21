import test from "node:test";
import assert from "node:assert/strict";
import {validateAndApproveLabel, buildApprovedPrinterJob, buildTpclLabel, buildTpcl2dLabel, buildTpclGraphicDotmap, buildZplGraphicDotmap} from "../lib/core/index.mjs";
import {installMesBarcodePlugin} from "../lib/browser/mes-plugin.mjs";

function unpack(bytes, w, h) {
  const stride = Math.ceil(w / 8);
  assert.equal(bytes.length, stride * h);
  const pixels = new Uint8Array(w*h);
  for (let y=0; y<h; y++) for (let x=0; x<stride*8; x++) {
    const bit = bytes[stride*y+Math.floor(x/8)] >> (7 - x%8) & 1;
    if (x<w) pixels[y*w+x]=bit;
    else assert.equal(bit,0,"all end-of-row pad bits are white");
  }
  return pixels;
}

function decodeSg(packet,a) {
  const m=/\x1bSG;\d{4},\d{4},(\d{4}),(\d{4}),0,([\x30-\x3f]+)\n\x00/.exec(packet);
  assert.ok(m,"TPCL SG mode 0 must use only nibble characters 30H–3FH");
  const [,w,h,data]=m;
  assert.equal(+w,a.widthDots);
  assert.equal(+h,a.heightDots);
  assert.equal(data.length, Math.ceil(+w/8)*2*+h);
  const bytes=[];
  for(let i=0;i<data.length;i+=2)bytes.push((data.charCodeAt(i)-48)*16+(data.charCodeAt(i+1)-48));
  return unpack(bytes,+w,+h);
}

function decodeGf(packet,a) {
  const blocks=[...packet.matchAll(/\^FO(\d+),(\d+)\n\^GFA,(\d+),(\d+),(\d+),([0-9A-F]+)\^FS/g)];
  const bytes=[];
  let expectedY=Number(blocks[0][2]);
  for (const [,x,y,n,b,line,hex] of blocks) {
    assert.equal(+y,expectedY);
    assert.equal(+n,+b);
    assert.ok(+n<=99999);
    assert.equal(+line,Math.ceil(a.widthDots/8));
    assert.equal(+n,hex.length/2);
    expectedY += +n/+line;
    bytes.push(Buffer.from(hex,"hex"));
  }
  return unpack(Buffer.concat(bytes),a.widthDots,a.heightDots);
}

test("all packed nibbles and non-byte row boundaries follow B-FV4 SG mode 0 and Zebra ^GF",()=>{
  const widthDots=19,heightDots=22;
  const bitmap=Uint8Array.from({length:widthDots*heightDots},(_,i)=>(i*3%11)<6?1:0);
  const a={bitmap,widthDots,heightDots};
  const {packet}=buildTpclGraphicDotmap({...a,printWidthMm:70,printHeightMm:50,pitchMm:53});
  assert.deepEqual(decodeSg(packet,a),bitmap);
  assert.deepEqual(decodeGf(buildZplGraphicDotmap(a),a),bitmap);
  const big={widthDots:1103,heightDots:1040,bitmap:new Uint8Array(1103*1040).fill(1)};
  assert.deepEqual(decodeGf(buildZplGraphicDotmap(big),big),big.bitmap);
});

test("both printer packets round trip byte-for-byte to the approved raster, including GS1 separators",async()=>{
  const cases = [
    ["GS1_128","010950600013435210LOT\x1d21SERIAL"],
    ["GS1_DATAMATRIX","010950600013435210A_1\x1d21S01"],["CODE39","LOT9"],
    ["QR","한글-09"],["ITF14","09506000134352"],["EAN13","4006381333931"],
    ["DATAMATRIX","DM>07"],["CODE128","001234"],
  ];
  for(const [symbology,payload] of cases) {
    const res=await validateAndApproveLabel({symbology,payload,labelSpecId:"A6",moduleDots: symbology==="GS1_128"?2:3});
    assert.ok(res.approved,res.reasonCodes.join(","));
    const job=buildApprovedPrinterJob(res,{emitZpl:true,forceDotmap:!symbology.startsWith("GS1")});
    const a=res.artifact;
    assert.deepEqual(decodeSg(job.tpcl,a),a.bitmap);
    assert.deepEqual(decodeGf(job.zpl,a),a.bitmap);
    a.bitmap[0]^=1;
    assert.throws(()=>buildApprovedPrinterJob(res),/APPROVAL_REQUIRED/);
  }
  assert.throws(()=>buildTpclLabel({gs1:true,data:"123",pitchMm:33,printWidthMm:70,printHeightMm:30}),/REQUIRES_APPROVED_DOTMAP/);
  assert.throws(()=>buildTpcl2dLabel({symbology:"GS1_DATAMATRIX",data:"123"}),/REQUIRES_APPROVED_DOTMAP/);
});

test("browser print commands bind to the current target even when the same text is re-rendered",async()=>{
  const client=installMesBarcodePlugin();
  const el={innerHTML:"",dataset:{}};
  const old=await client.renderApprovedSvg(el,"LOT001");
  assert.ok(client.printJobForTarget(el,old).tpcl);
  const next=client.renderApprovedSvg(el,"LOT001");
  assert.throws(()=>client.printJobForTarget(el,old),/STALE/);
  const current=await next;
  assert.throws(()=>client.printJobForTarget(el,old),/STALE/);
  assert.ok(client.printJobForTarget(el,current).tpcl);
  await client.renderApprovedSvg(el,"");
  assert.equal(el.dataset.bqaState,"rejected");
  assert.throws(()=>client.printJobForTarget(el,current),/STALE/);
});
