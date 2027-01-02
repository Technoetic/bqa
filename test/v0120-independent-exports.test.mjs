import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {
  validateAndApproveLabel, getApprovalVerification, createApprovalRecord,
  verifyLabelFiles, readLabelSvg, readLabelPng, checkLabelExports, labelPngBytes,
  buildApprovedPrinterJob, verifyPrinterDotmap, encode1BitPngDataUrl,
} from "../lib/core/index.mjs";
import * as browser from "../dist/mes-barcode-bqa.mjs";
import {installMesBarcodePlugin} from "../lib/browser/mes-plugin.mjs";

const hash = data => createHash("sha256").update(data).digest("hex");
const ref = (symbology, payload) => ({labelId:"job-01", symbology, payloadDigest:hash(payload)});

// Explicit order references, separate from the output manifest. Do not derive
// the expected bytes from the encoder, verifier, GS1 parser or approval.
const fixtures = [
  ["CODE128", "AB123", "4142313233", 2, 220, 106],
  ["CODE39", "AB123", "4142313233", 2, 294, 106],
  ["ITF14", "10123456789019", "3130313233343536373839303139", 2, 310, 106],
  ["EAN13", "1012345678911", "31303132333435363738393131", 3, 339, 153],
  ["GS1_128", "010950600013435210L1\x1d21S1", "3031303935303630303031333433353231304c311d32315331", 2, 506, 106],
  ["GS1_DATAMATRIX", "010950600013435210L1\x1d21S1", "3031303935303630303031333433353231304c311d32315331", 2, 40, 40],
  ["DATAMATRIX", "A", "41", 3, 36, 36],
  ["QR", "한글-0004", "ed959ceab8802d30303034", 3, 87, 87],
];

for (const [symbology,payload,hex,moduleDots,w,h] of fixtures) {
  test("final files and both printer dotmaps match a separate order for " + symbology,async()=>{
    const sourceReference = ref(symbology,Buffer.from(hex,"hex"));
    const approval = await validateAndApproveLabel({symbology,payload,moduleDots,sourceReference,
      labelSpecId:"A6",renderPng:true});
    assert.equal(approval.approved,true,JSON.stringify(approval.reasonCodes));
    const record = createApprovalRecord(approval,{id:"run",labelId:"job-01"});
    assert.equal(record.sourceReference,"matched");
    assert.equal(record.physicalScan,"unmeasured");
    assert.equal(record.isoGrade,"unmeasured");
    assert.equal(record.isCertification,false);
    assert.deepEqual([record.widthDots,record.heightDots],[w,h]);
    const a = approval.artifact;
    const files = {svg:a.svg,png:labelPngBytes(a.pngDataUrl)};
    const restored = JSON.parse(JSON.stringify(record));
    const report = await verifyLabelFiles(restored,files,sourceReference);
    assert.equal(report.verified,true);
    assert.equal(report.png,"matched");
    assert.equal(report.svg,"matched");
    assert.equal(report.physicalScan,"unmeasured");
    const job=buildApprovedPrinterJob(approval,{forceDotmap:true,emitZpl:true,copies:3});
    for (const language of ["TPCL","ZPL"]) {
      const packet = job[language.toLowerCase()];
      assert.equal(verifyPrinterDotmap(approval,packet,{language,copies:3}).bitmap,"matched");
      assert.throws(()=>verifyPrinterDotmap(approval,packet,{language,copies:2}),/PRINTER_DOT_MISMATCH/);
    }
  });
}

test("even a decodable single-dot shift, extra graphics, scale change or caption edit refuses output",async()=>{
  const approval=await validateAndApproveLabel({payload:"QR-1",symbology:"QR",renderPng:true,hriText:"<A> & 'B' \""});
  const a=approval.artifact;
  assert.ok(a,JSON.stringify(approval.reasonCodes));
  const rec=createApprovalRecord(approval,{id:"C",labelId:"job-01",includePng:false});
  const source=ref("QR","QR-1");
  const shifted=a.svg.replace(/<rect x="(\d+)"/,(_,x)=>'<rect x="'+(+x+1)+'"');
  assert.notEqual(shifted,a.svg);
  assert.throws(()=>checkLabelExports({...a,svg:shifted}),/SVG_EXPORT_MISMATCH/);
  const edits = [
    shifted, a.svg.replace(/width="[\d.]+mm"/,'width="1.0000mm"'),
    a.svg.replace("<g ", '<g transform="scale(1)" '),
    a.svg.replace("</g>",'<rect x="0" y="0" width="1" height="1"/></g>'),
    a.svg.replaceAll("&lt;A&gt;","B"),a.svg.replace("</svg>","<image/></svg>"),
    a.svg.replace(/<rect x="\d+" y="\d+" width="\d+" height="\d+"\/>/,""),
    a.svg.replace('fill="#000"','fill="#111"'),a.svg+"\n",
  ];
  for (const svg of edits) {
    assert.notEqual(svg,a.svg);
    assert.throws(()=>checkLabelExports({...a,svg}),/INVALID_LABEL_SVG|SVG_EXPORT_MISMATCH/);
    await assert.rejects(verifyLabelFiles(rec,{svg},source),/INVALID_LABEL_SVG|SVG_EXPORT_MISMATCH/);
  }
  assert.equal((await verifyLabelFiles(rec,{svg:a.svg},source)).png,"not_requested");
  assert.throws(()=>readLabelSvg(a.svg,{...rec,widthDots:1e9}),/INVALID_LABEL_SVG/);
});

test("PNG pixel, density, CRC and trailing-byte changes fail before printing",async()=>{
  const {artifact:a}=await validateAndApproveLabel({payload:"BAR-01",renderPng:true});
  const bytes=labelPngBytes(a.pngDataUrl);
  for (const index of [0,16,29,44,65,bytes.length-1]) {
    const altered=bytes.slice(); altered[index]^=1;
    assert.throws(()=>readLabelPng(altered,a),/INVALID_LABEL_PNG/);
  }
  assert.throws(()=>readLabelPng(Buffer.concat([bytes,Buffer.of(1)]),a),/INVALID_LABEL_PNG/);
  assert.throws(()=>readLabelPng(bytes.slice(1),a),/INVALID_LABEL_PNG/);
  assert.throws(()=>labelPngBytes(a.pngDataUrl+"!"),/INVALID_LABEL_PNG/);
  const encode=(dots,dotsPerMm)=>encode1BitPngDataUrl(dots,a.widthDots,a.heightDots,{dotsPerMm});
  const changed=a.bitmap.slice(); changed[0]^=1;
  assert.throws(()=>checkLabelExports({...a,pngDataUrl:encode(changed,8)}),/PNG_EXPORT_MISMATCH/);
  assert.throws(()=>checkLabelExports({...a,pngDataUrl:encode(a.bitmap,11.8)}),/INVALID_LABEL_PNG/);
});

test("source order binds kind, exact GS separator, label ID and file set",async()=>{
  const payload="010950600013435210L1\x1d21S1";
  const symbology="GS1_DATAMATRIX", expected=ref(symbology,payload);
  const req={symbology,payload,sourceReference:expected,renderPng:true};
  const r=await validateAndApproveLabel(req);
  const rec=createApprovalRecord(r,{id:"new",labelId:"job-01"});
  const files={png:labelPngBytes(r.artifact.pngDataUrl),svg:r.artifact.svg};
  for(const bad of [ref(symbology,payload.replace("\x1d","")),ref("DATAMATRIX",payload),{},rec]) {
    const denial=await validateAndApproveLabel({...req,sourceReference:bad});
    assert.deepEqual(denial.reasonCodes,["SOURCE_REFERENCE_MISMATCH"]);
    assert.equal(denial.artifact,undefined);
    await assert.rejects(verifyLabelFiles(rec,files,bad),/SOURCE_REFERENCE_MISMATCH/);
  }
  await assert.rejects(verifyLabelFiles(rec,files,{...expected,labelId:"other"}),/SOURCE_REFERENCE_MISMATCH/);
  await assert.rejects(verifyLabelFiles(rec,{svg:files.svg},expected),/EXPORT_SET_MISMATCH/);
  assert.throws(()=>createApprovalRecord(r,{id:"x",labelId:"other"}),/INVALID_APPROVAL_RECORD/);
  const other=await validateAndApproveLabel({...req,payload:payload.replace("S1","S2"),sourceReference:null});
  await assert.rejects(verifyLabelFiles(rec,{...files,png:labelPngBytes(other.artifact.pngDataUrl)},expected),/PNG_EXPORT_MISMATCH/);
});

test("the TPCL reader rejects an impossible media pitch even when packet and options agree",async()=>{
  const approval=await validateAndApproveLabel({payload:"ABC"});
  const {tpcl}=buildApprovedPrinterJob(approval,{forceDotmap:true});
  for (const pitchMm of [1,29.99,999.1,null,"33",Number.NaN]) {
    const field=String(Math.round(Number(pitchMm)*10)).padStart(4,"0");
    const changed=tpcl.replace("D0330,","D"+field+",");
    assert.throws(()=>verifyPrinterDotmap(approval,changed,{language:"TPCL",pitchMm}),/PRINTER_INVALID_MEDIA_PITCH/);
    assert.throws(()=>buildApprovedPrinterJob(approval,{pitchMm,forceDotmap:true}));
  }
  const {tpcl:valid}=buildApprovedPrinterJob(approval,{pitchMm:30,forceDotmap:true});
  assert.equal(verifyPrinterDotmap(approval,valid,{language:"TPCL",pitchMm:30}).placement,"matched");
});

test("multi-block PNG, mixed densities, long caption and multi-stripe ZPL",async()=>{
  for(const printerProfileId of ["toshiba-bfv4-ts-300","gs1-ref-300-12dpmm","industrial-600-24dpmm"]){
    const r=await validateAndApproveLabel({payload:"PART42",printerProfileId,renderPng:true,
      labelSpec:{widthMm:104,heightMm:130,marginMm:2},barHeightMm:100,hriText:"long & ".repeat(140)});
    assert.ok(r.approved,JSON.stringify(r.reasonCodes));
    const a=r.artifact, rec=createApprovalRecord(r,{id:"1",labelId:"job-01"});
    const png=labelPngBytes(a.pngDataUrl);
    const report=await verifyLabelFiles(rec,{svg:a.svg,png},ref("CODE128","PART42"));
    assert.ok(report.verified);
    const {zpl,tpcl}=buildApprovedPrinterJob(r,{emitZpl:true,forceDotmap:true});
    if(a.dotsPerMm===24) {
      assert.ok(png.length>65535);
      assert.ok(zpl.split("^GFA").length>2);
    }
    assert.throws(()=>verifyPrinterDotmap(r,zpl.replace(/\^FO\d+,/,"^FO0,"),{language:"ZPL"}),/DOT_MISMATCH/);
    assert.throws(()=>verifyPrinterDotmap(r,tpcl.replace(/,0,0/,",0,1"),{language:"TPCL"}),/DOT_MISMATCH/);
  }
});

test("issued evidence is captured before mutable metadata changes, including in the browser",async()=>{
  const client=installMesBarcodePlugin();
  for (const api of [browser,client]) {
    const res=await (api.approveLabel ?? api.validateAndApproveLabel)({payload:"ABC",renderPng:true});
    res.decoderVersions[0]="bogus";res.profileVersion="bogus";
    const ev=api.getApprovalVerification(res);
    assert.equal(ev.readers[0].family,"barcodeqa");
    assert.deepEqual([...ev.readers.map(r=>r.engine)],["t-distance","naive","zxing-wasm"]);
    assert.equal(ev.readers.at(-1).family,"zxing");
    assert.ok(Object.isFrozen(ev.readers[0]));
    assert.notEqual(ev.profileVersion,"bogus");
    assert.equal(ev.sourceReference,"not_provided");
    const r=api.createApprovalRecord(res,{id:"browser",labelId:"job-01"});
    const files={svg:res.artifact.svg,png:labelPngBytes(res.artifact.pngDataUrl)};
    assert.ok((await api.verifyLabelFiles(r,files,ref("CODE128","ABC"))).verified);
    assert.throws(()=>api.getApprovalVerification(JSON.parse(JSON.stringify(res))),/PRINT_APPROVAL_REQUIRED/);
    res.artifact.bitmap[0]^=1;
    assert.throws(()=>api.getApprovalVerification(res),/PRINT_APPROVAL_REQUIRED/);
  }
});
