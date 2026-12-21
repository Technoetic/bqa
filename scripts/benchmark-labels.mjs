#!/usr/bin/env node
// Deterministic software regression fixture. No device or MES connection.
// The standard fixture also runs unchanged when copied to the 0.1.0 tree.
import * as B from "../lib/core/index.mjs";

const extended = process.argv.includes("--extended");
const details = process.argv.includes("--details");
const inputs = ["AB1234","00009912","AX-001","LOT001","998756012345","000000","LOT-38","12.346","A0123","K23B07"];
function* standard() {
  for (const symbology of ["CODE128","QR","DATAMATRIX"]) {
    for (const moduleDots of [2,3,4]) for (const payload of inputs) {
      yield {symbology,moduleDots,payload,labelSpecId:"70x50"};
    }
  }
}

function* extra() {
  const checked = stem=>stem+B.computeGs1Mod10(stem);
  for (let i=0;i<12;i++) {
    const tag=String(101+i*37).padStart(4,"0");
    const gtin=checked("095060001"+tag);
    const ai="01"+gtin+"10B"+tag+"\x1d21"+(9+i);
    const every={
      CODE128:"U"+tag+"-B",GS1_128:ai,CODE39:"S-"+tag,ITF14:gtin,
      EAN13:checked("40063813"+tag),QR:"조립-"+tag,DATAMATRIX:"PART_"+tag,GS1_DATAMATRIX:ai,
    };
    for (const [symbology,payload] of Object.entries(every)) {
      const moduleDots=symbology==="EAN13" ? 3+(i%2) : symbology==="GS1_128" ? 2+(i%2) : 2+(i%3);
      yield {symbology,payload,moduleDots,labelSpecId:"A6",code39Mod43:true,qrEcc:["L","M","Q","H"][i%4]};
    }
  }
}

const blank=()=>({total:0,correct:0,miss:0,misread:0});
function add(row,verdict) { row.total++;row[verdict]++; }
const report={
  engine:B.BQA_ENGINE_VERSION,fixture:extended?"extended":"standard",
  clean:blank(),degraded:blank(),byFormat:{},byCondition:{},byDots:{},
};
if (details) report.cases=[];
await B.prepareOfflineReader?.();
let id=0;
for (const opts of extended ? extra() : standard()) {
  const result = await B.validateAndApproveLabel({...opts,renderPng:false,renderSvg:false});
  if (!result.approved) throw new Error("Fixture "+id+" "+opts.symbology+" · "+result.reasonCodes.join(","));
  const {bitmap,widthDots:width,heightDots:height}=result.artifact;
  const reference=new TextEncoder().encode(opts.payload);
  const clean={id:"clean",image:B.toGray255(bitmap)};
  const suite=[clean,...B.buildDegradationSuite(bitmap,width,height)];
  for (const input of suite) {
    const hit=await B.runVisionCascade({gray:input.image,width,height,budgetMs:200,code39Mod43:opts.code39Mod43});
    const exact=hit.kind===opts.symbology && hit.text===opts.payload &&
      hit.bytes?.length===reference.length && hit.bytes.every((b,i)=>b===reference[i]);
    const verdict=!hit.ok ? "miss" : exact ? "correct" : "misread";
    if (input===clean) add(report.clean,verdict);
    else {
      add(report.degraded,verdict);
      add(report.byFormat[opts.symbology]??=blank(),verdict);
      add(report.byCondition[input.id]??=blank(),verdict);
      add(report.byDots[opts.moduleDots]??=blank(),verdict);
    }
    if (details) report.cases.push({id,kind:opts.symbology,dots:opts.moduleDots,condition:input.id,verdict,
      decoder:hit.decoder,code:hit.code,recovery:hit.recovery});
  }
  id++;
}
console.log(JSON.stringify(report,null,2));
if (report.clean.miss || report.clean.misread || report.degraded.misread ||
    report.degraded.total!==13*report.clean.total) process.exitCode=2;

// Pin per-format floors so a gain in one format cannot hide a regression in another.
if (process.argv.includes("--check")) {
  const floors=extended
    ? {CODE128:136,GS1_128:138,CODE39:140,ITF14:140,EAN13:150,QR:128,DATAMATRIX:131,GS1_DATAMATRIX:128}
    : {CODE128:343,QR:320,DATAMATRIX:318};
  if (report.clean.total !== (extended ? 96 : 90)) process.exitCode=2;
  for (const [name,minimum] of Object.entries(floors)) {
    if ((report.byFormat[name]?.correct ?? 0)<minimum) {
      console.error("Regression in "+name+" · expected at least "+minimum+" exact matches");
      process.exitCode=2;
    }
  }
}
