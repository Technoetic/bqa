#!/usr/bin/env node
// Reproduce the fixed 311-request compatibility corpus. All identifiers are synthetic.
import assert from "node:assert/strict";
import {mkdirSync,writeFileSync,readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {join} from "node:path";
import {inflateSync,crc32} from "node:zlib";
import {validateAndApproveLabel,computeGs1Mod10,computeCode39Mod43,runVisionCascade,
  createApprovalRecord,verifyLabelFiles,buildApprovedPrinterJob,verifyPrinterDotmap} from "../lib/core/index.mjs";

const args=process.argv.slice(2);
if (args.length && (args.length!==2 || args[0]!=="--out")) throw new Error("Expected --out <new directory>");
const out=args[1];
if (out) mkdirSync(out);

function unpack(png,a) {
  assert.equal(png.subarray(0,8).toString("hex"),"89504e470d0a1a0a");
  const chunks=new Map();
  for(let i=8;i<png.length;) {
    const n=png.readUInt32BE(i);
    const name=png.toString("ascii",i+4,i+8);
    const end=i+8+n;
    assert.equal(png.readUInt32BE(end),crc32(png.subarray(i+4,end)));
    chunks.set(name,png.subarray(i+8,end));
    i=end+4;
  }
  const info=chunks.get("IHDR"),density=chunks.get("pHYs");
  const w=a.widthDots,h=a.heightDots;
  assert.deepEqual([info.readUInt32BE(0),info.readUInt32BE(4),info[8],info[9]],[w,h,1,0]);
  for(const off of [0,4]) assert.equal(density.readUInt32BE(off),Math.round(a.dotsPerMm*1000));
  assert.equal(density[8],1);
  const row=1+Math.ceil(w/8),raw=inflateSync(chunks.get("IDAT"));
  assert.equal(raw.length,row*h);
  const gray=new Uint8Array(w*h);
  for(let y=0;y<h;y++) {
    assert.equal(raw[y*row],0);
    for(let x=0;x<w;x++) {
      const ink=(raw[y*row+1+(x>>3)] & (128>>(x%8))) ? 0 : 1;
      assert.equal(ink,a.bitmap[y*w+x]);
      gray[y*w+x]=ink*255;
    }
  }
  return gray;
}

const list=[];
let filesVerified=0, printerJobsVerified=0;
const gtin=x=>x+computeGs1Mod10(x);
async function test(kind,value,opts={},name="") {
  const result=await validateAndApproveLabel({
    symbology:kind,payload:value,labelSpec:{widthMm:104,heightMm:82,marginMm:2},renderPng:true,...opts,
  });
  const id=String(list.length).padStart(4,"0");
  const negative=kind==="EAN13" && opts.moduleDots===2 ? "EAN13_BELOW_POS_80PCT_MIN" :
    kind==="DATAMATRIX" && /[^\x00-\x7f]/.test(value) ? "DM_NON_ASCII_CHAR" :
    kind==="GS1_128" && opts.moduleDots===3 &&
      ["010950600013435210LOT123\x1d17271231","010950600013435210LOT009\x1d21SN00042",
       "010950600013435210ABC99\x1d211099"].includes(value) ? "DOES_NOT_FIT" : null;
  const row={id,kind,value,name,approved:result.approved,reasonCodes:result.reasonCodes,opts};
  list.push(row);
  if (negative) {
    assert.equal(result.approved,false,id);
    assert.equal(result.reasonCodes[0].split(":")[0],negative,id);
    assert.equal(result.artifact,undefined);
    return;
  }
  assert.ok(result.approved,id+" "+result.reasonCodes.join(","));
  const a=result.artifact;
  const png=Buffer.from(a.pngDataUrl.split(",")[1],"base64");
  const gray=unpack(png,a);
  const code39Mod43=kind==="CODE39" && opts.code39Mod43!==false;
  const hit=await runVisionCascade({gray,width:a.widthDots,height:a.heightDots,code39Mod43,budgetMs:500});
  assert.equal(hit.kind,kind,id);
  assert.equal(hit.text,value,id);
  assert.equal(Buffer.from(hit.bytes).toString("hex"),a.expectedRawHex,id);
  assert.doesNotMatch(a.svg,/[\x00-\x08\x0b\x0c\x0e-\x1f]/);
  row.body=code39Mod43 ? value+computeCode39Mod43(value) : value;
  row.w=a.widthDots;
  row.h=a.heightDots;
  row.sha256=a.sha256;
  if (out) {
    writeFileSync(join(out,id+".png"),png);
    writeFileSync(join(out,id+".svg"),a.svg);
    // Compute expectations from the fixture input, never from a reader or
    // the approval. Exercise the same serialized contract an archive uses.
    const reference={labelId:id,symbology:kind,payloadDigest:createHash("sha256").update(value,"utf8").digest("hex")};
    const record=JSON.parse(JSON.stringify(createApprovalRecord(result,{id:"check-"+id,labelId:id})));
    const detached=await verifyLabelFiles(record,{
      svg:readFileSync(join(out,id+".svg"),"utf8"),png:readFileSync(join(out,id+".png")),
    },reference);
    assert.equal(detached.verified,true,id);
    filesVerified++;
    const packet=buildApprovedPrinterJob(result,{emitTpcl:true,emitZpl:true,forceDotmap:true});
    for (const language of ["TPCL","ZPL"]) {
      const report=verifyPrinterDotmap(result,packet[language.toLowerCase()],{language});
      assert.equal(report.bitmap,"matched",id);
      printerJobsVerified++;
    }
  }
}
for(const d of [2,3,4]){
 for(const v of ['AB123','ABCDE','000015678900','AB99C991','AB-21 77','aA12.9',"A$>_.%-9","abc123XYZ","1234567890","12345678901234567890","123499995577","000000000000","12-34/AB+","9aA09",".%Z"]){
   await test('CODE128',v,{moduleDots:d});
 }
 for(const v of ['AB123','XYZ','C-01','1234','0','9999','TEST9']){
   await test('CODE39',v,{moduleDots:d});await test('CODE39',v,{moduleDots:d,code39Mod43:false})
 }
 for(let i=1;i<=8;i++){
   const u=gtin(i+'01234567890'+i);
   const e=gtin(i+'0123456789'+i);
   await test('ITF14',u,{moduleDots:d});
   await test('EAN13',e,{moduleDots:d});
 }
}
for(const d of [2,3]){
 for(const value of ['0109506000134352','010950600013435210L1\x1d21S1','010950600013435210LOT123\x1d17271231','010950600013435210LOT009\x1d21SN00042','010950600013435221S0001','010950600013435217271231','010950600013435210ABC99\x1d211099']){
   for (const sym of ['GS1_128','GS1_DATAMATRIX'])await test(sym,value,{moduleDots:d},'gs1');
 }
}
for(const n of [1,3,4,5,6,8,9,12,13,18,19,22,23,30,31,36,37,44,45,62,63,86,87,114,115,144]){
 for(const d of [3,4])await test("DATAMATRIX","A".repeat(n),{moduleDots:d},"dm-size");
}
for(const value of ['A','012345678901','한글-0004','포장/TEST-2026','A>9_1','A\x1dB','안전','BQA數據']){
 await test('DATAMATRIX',value,{},'text');
 await test('QR',value,{},'text');
}
for(const e of ['L','M','Q','H']){
 const target={L:[17,32,53,78,106,134,154,192,230,271],M:[14,26,42,62,84,106,122,152,180,213],Q:[11,20,32,46,60,74,86,108,130,151],H:[7,14,24,34,44,58,64,84,98,119]}[e];
 for(const n of target)for(const off of [-2,0])await test('QR','q'.repeat(n+off),{qrEcc:e,moduleDots:4},'qr-size');
}
const count=list.filter(r=>r.approved).length;
assert.equal(list.length,311);
assert.equal(count,296);
if (out) {
  assert.equal(filesVerified,count);
  assert.equal(printerJobsVerified,2*count);
  writeFileSync(join(out,"all.json"),JSON.stringify(list));
}
console.log(JSON.stringify({inputs:list.length,approved:count,matched:count,rejected:list.length-count,
  ...(out ? {verifiedFilePairs:filesVerified,verifiedPrinterJobs:printerJobsVerified} : {})}));
