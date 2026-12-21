#!/usr/bin/env node
// Sensor-space integration check. No expected payload or format is passed to
// the cascade. These synthetic frames do not estimate production read rates.
import {prepareOfflineReader, runVisionCascade, validateAndApproveLabel} from "../lib/core/index.mjs";

const width=1280, height=720;
const stripHeight=Math.round(height*0.24);
const stripStart=Math.floor((height-stripHeight)/2)*width;
const jobs={
  CODE128:"LOT-A20-239", CODE39:"S-275", EAN13:"4006381333931", ITF14:"09506000134352",
  GS1_128:"010950600013435210B765\x1d21X9", QR:"라인-C159", DATAMATRIX:"PUMP-BD3",
  GS1_DATAMATRIX:"010950600013435210B765\x1d21X9",
};
const scenes=[
  {name:"upright",angle:0,scale:1,shift:0},
  {name:"vertical",angle:90,scale:1,shift:0},
  {name:"left",angle:-6.5,scale:1.42,shift:-54},
  {name:"right",angle:4.75,scale:1.19,shift:47},
];

async function symbol(kind,text=jobs[kind]) {
  const approved=await validateAndApproveLabel({symbology:kind,payload:text,code39Mod43:true,
    moduleDots:kind==="GS1_128"?2:3,labelSpecId:"A6",renderPng:false,renderSvg:false});
  if (!approved.approved) throw new Error(kind+" fixture rejected: "+approved.reasonCodes.join(","));
  return approved.artifact;
}

// Use camera polarity (black=0). The two tilted captures also vary the
// magnification, center, illumination and deterministic sensor noise.
function draw(gray,artifact,scene,offset=0) {
  const {bitmap,widthDots:w,heightDots:h}=artifact;
  const a=scene.angle*Math.PI/180, cos=Math.cos(a)/scene.scale, sin=Math.sin(a)/scene.scale;
  const cx=width/2+scene.shift+offset, cy=height/2;
  const r=Math.ceil(scene.scale*Math.hypot(w,h)/2)+1;
  const tilt=scene.shift!==0;
  const samples=tilt ? [[-.25,-.25],[.25,-.25],[-.25,.25],[.25,.25]] : [[0,0]];
  let seed=198715;
  for (let y=Math.max(0,cy-r);y<Math.min(height,cy+r);y++) {
    for (let x=Math.max(0,cx-r);x<Math.min(width,cx+r);x++) {
      let dark=0;
      for (const [dx,dy] of samples) {
        const px=x+0.5+dx-cx, py=y+0.5+dy-cy;
        const u=Math.floor(w/2+cos*px+sin*py), v=Math.floor(h/2+cos*py-sin*px);
        if (u>=0 && u<w && v>=0 && v<h) dark+=bitmap[v*w+u];
      }
      if (!tilt) {
        if (dark) gray[y*width+x]=0;
      } else {
        seed=(Math.imul(seed,1664525)+1013904223)>>>0;
        const noise=(seed>>>28)-7;
        gray[y*width+x]=Math.round(209+32*x/width-164*dark/samples.length+noise);
      }
    }
  }
}

function scan(gray) {
  return runVisionCascade({gray:gray.subarray(stripStart,stripStart+stripHeight*width),
    width,height:stripHeight,readerFrame:{gray,width,height},invertLuminance:true,
    aimLine:true,budgetMs:500,code39Mod43:true});
}

await prepareOfflineReader();
const rows=[];
for (const [kind,text] of Object.entries(jobs)) {
  const art=await symbol(kind);
  for (const scene of scenes) {
    const gray=new Uint8Array(width*height).fill(255);
    draw(gray,art,scene);
    const hit=await scan(gray);
    const bytes=new TextEncoder().encode(text);
    const match=hit.ok && hit.kind===kind && hit.text===text &&
      hit.bytes?.length===bytes.length && hit.bytes.every((b,i)=>b===bytes[i]);
    rows.push({kind,scene:scene.name,result:match?"exact":hit.ok?"misread":"miss",code:hit.code});
  }
}
const anchor=await symbol("CODE128","DUP");
const peers=[anchor,await symbol("QR"),await symbol("DATAMATRIX"),await symbol("CODE39")];
for (const peer of peers) {
  for (const direction of [-1,1]) {
    const gray=new Uint8Array(width*height).fill(255);
    draw(gray,anchor,scenes[0],direction*290);
    draw(gray,peer,scenes[0],-direction*290);
    const hit=await scan(gray);
    rows.push({kind:peer.symbology,scene:direction<0?"pairLeft":"pairRight",
      result:hit.ambiguous && !hit.ok?"blocked":"unsafe",code:hit.code});
  }
}
const count=key=>rows.filter(row=>row.result===key).length;
const summary={width,height,exact:count("exact"),miss:count("miss"),misread:count("misread"),
  blocked:count("blocked"),unsafe:count("unsafe")};
const failures=rows.filter(row=>!["blocked","exact"].includes(row.result));
console.log(JSON.stringify({...summary,...(process.argv.includes("--details")?{rows}:{failures})}));
if (failures.length || summary.exact!==32 || summary.blocked!==8) process.exitCode=2;
