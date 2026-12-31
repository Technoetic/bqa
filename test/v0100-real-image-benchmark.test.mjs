import {test} from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {createHash} from "node:crypto";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {validateAndApproveLabel} from "../lib/core/index.mjs";
import {parsePgm,validateManifest,classifyFrame,summarize} from "../scripts/benchmark-real-images.mjs";

const sha=b=>createHash("sha256").update(b).digest("hex");
const pgm=(width,height,pixels)=>Buffer.concat([Buffer.from(`P5\n${width} ${height}\n255\n`),Buffer.from(pixels)]);
const label=(id,text,kind="CODE128")=>({id,kind,bytesHex:Buffer.from(text).toString("hex")});
const dataset={name:"synthetic regression only",sourceUrl:"https://example.invalid/fixture",revision:"test-v1",
  license:"generated regression",annotationSource:"test literal",conversion:"none"};

test("P5 decode preserves leading whitespace-valued raster bytes",()=>{
  assert.deepEqual([...parsePgm(pgm(3,1,[10,32,255])).gray],[10,32,255]);
  assert.deepEqual([...parsePgm(Buffer.concat([Buffer.from("P5\r\n#comment\r\n1 2\r\n255\r\n"),Buffer.from([10,20])])).gray],[10,20]);
  assert.throws(()=>parsePgm(Buffer.from("P5\n2 1\n255\nX")));
  assert.throws(()=>parsePgm(Buffer.from("P5\n9999999999 2\n255\n")));
  assert.throws(()=>parsePgm(Buffer.from("P2\n1 1\n255\n0")));
});

test("benchmark input is bound to hashes and distinct image/label occurrences",()=>{
  const spec={path:"frame.pgm",sha256:"1".repeat(64)};
  const row={id:"a",annotationRef:"ground-truth:a",original:spec,frame:spec,labels:[label("one","LOT"),label("two","LOT")]};
  const m={schemaVersion:1,dataset,images:[row]};
  assert.doesNotThrow(()=>validateManifest(m));
  assert.throws(()=>validateManifest({...m,images:[row,{...row,id:"b"}]}),/repeated image/);
  assert.throws(()=>validateManifest({...m,images:[{...row,labels:[row.labels[0],row.labels[0]]}]}),/occurrence/);
  assert.throws(()=>validateManifest({...m,images:[{...row,frame:{...spec,path:"../outside.pgm"}}]}),/paths/);
  assert.throws(()=>validateManifest({...m,images:[{...row,labels:[label("one","LOT","EAN8")]}]}),/kind/);
  assert.throws(()=>validateManifest({...m,images:[{...row,excludedReason:"not-supported"}]}),/excluded/);
});

test("exact bytes and type, single vs multiple expected labels, and rejection are distinct",()=>{
  const l=label("one","A"),hit={ok:true,kind:"CODE128",bytes:Uint8Array.of(65)};
  assert.equal(classifyFrame([l],hit),"exact");
  assert.equal(classifyFrame([l],{...hit,kind:"GS1_128"}),"wrong");
  assert.equal(classifyFrame([l],{...hit,bytes:Uint8Array.of(66)}),"wrong");
  assert.equal(classifyFrame([l,{...l,id:"two"}],hit),"unsafeAccept");
  assert.equal(classifyFrame([l,{...l,id:"two"}],{ok:false,ambiguous:true}),"blockedAmbiguous");
  assert.equal(classifyFrame([l],{ok:false,ambiguous:true}),"unexpectedAmbiguous");
  assert.equal(classifyFrame([l],{ok:false,code:"invalid"}),"rejected");
  assert.equal(classifyFrame([l],null),"noRead");
  assert.equal(classifyFrame([],null),"emptyNoRead");
  assert.equal(classifyFrame([],hit),"unsafeAccept");
});

test("p95 nearest-rank and no labels excluded from singleton denominator",()=>{
  const rows=Array.from({length:20},(_,i)=>({labelCount:i<18?1:2,samePayloadMultiplicity:i===19,
    direct:{ms:i+1,outcome:i<17?"exact":i===17?"wrong":"blockedAmbiguous"}}));
  rows.push({excludedReason:"missing annotation"},{inputError:"hash mismatch"});
  const s=summarize(rows,"direct");
  assert.equal(s.evaluated,20);
  assert.equal(s.p95Ms,19);
  assert.equal(s.singleton,18);
  assert.equal(s.duplicatePayloadFrames,1);
  assert.equal(s.singleLabelExactRate,17/18);
  assert.equal(s.blockedAmbiguous,2);
  assert.equal(summarize([],"direct").p95Ms,null);
});

test("standalone CLI exact read, same-payload duplicate ambiguity and tampered input",async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"bqa-real-bench-"));
  t.after(()=>fs.rmSync(root,{force:true,recursive:true}));
  const text="LOT-DUP-0100";
  const approval=await validateAndApproveLabel({symbology:"CODE128",payload:text,moduleDots:3,
    labelSpecId:"A6",renderSvg:false,renderPng:false});
  assert.equal(approval.approved,true);
  const a=approval.artifact,w=a.widthDots,h=a.heightDots;
  function frame(n) {
    const width=w*n+60*(n+1),height=h+50;
    const data=new Uint8Array(width*height).fill(255);
    for(let j=0;j<n;j++)for(let y=0;y<h;y++)for(let x=0;x<w;x++) {
      if(a.bitmap[y*w+x])data[(y+25)*width+60+j*(w+60)+x]=0;
    }
    return pgm(width,height,data);
  }
  function image(n) {
    const filename=n+".pgm",b=frame(n);fs.writeFileSync(path.join(root,filename),b);
    const spec={path:filename,sha256:sha(b)};
    return {id:filename,annotationRef:"generated:"+filename,original:spec,frame:spec,
      labels:Array.from({length:n},(_,i)=>label(String(i),text))};
  }
  const m={schemaVersion:1,dataset,images:[image(1),image(2),{id:"unsupported",annotationRef:"unknown",excludedReason:"unknown fixture type"}]};
  const manifestPath=path.join(root,"manifest.json"),cli=fileURLToPath(new URL("../scripts/benchmark-real-images.mjs",import.meta.url));
  fs.writeFileSync(manifestPath,JSON.stringify(m));
  const proc=spawnSync(process.execPath,[cli,manifestPath],{encoding:"utf8"});
  assert.equal(proc.status,0,proc.stderr+"\n"+proc.stdout);
  const r=JSON.parse(proc.stdout);
  assert.deepEqual(r.inventory,{declared:3,excluded:1,inputErrors:0,evaluated:2});
  assert.equal(r.direct.exact,1);
  assert.equal(r.direct.blockedAmbiguous,1);
  assert.equal(r.retryEnabled.blockedAmbiguous,1);
  assert.equal(r.direct.duplicatePayloadFrames,1);
  assert.equal(r.direct.unsafeAccept,0);
  assert.equal(r.rescuedAfterNoRead,0);
  fs.appendFileSync(path.join(root,"1.pgm"),"tamper");
  const tampered=spawnSync(process.execPath,[cli,manifestPath],{encoding:"utf8"});
  assert.equal(tampered.status,2);
  assert.equal(JSON.parse(tampered.stdout).inventory.inputErrors,1);
});
