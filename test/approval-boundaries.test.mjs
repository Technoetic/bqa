import test from "node:test";
import assert from "node:assert/strict";
import { validateAndApproveLabel as approve, parseMesBarcodePayload, parseGs1ElementString } from "../lib/core/index.mjs";
import { approveOptimalLabelBarcode as optimal, renderApprovedSvg, installMesBarcodePlugin } from "../lib/browser/mes-plugin.mjs";

const gtin = "0109506000134352";
const withLot = gtin + "10ABC\x1d21S1";

test("GS1 errors stop auto-selection, even with a tiny label or a QR fallback available", async () => {
  for (const payload of ["0109506000134359", gtin + "17270231", gtin + "10한글", gtin + "10L\x1d\x1d21S", gtin + gtin, "]C1" + gtin]) {
    const v = await optimal({ preferredSymbology: "GS1_128", payload });
    assert.equal(v.approved, false, payload);
    assert.match(v.reasonCodes.join(","), /GS1_/);
    assert.ok(!v.recommendedFallback);
  }
  const dense = await optimal({ preferredSymbology: "GS1_128", payload: withLot, labelSpec: {widthMm: 24, heightMm: 24, marginMm: 1} });
  assert.equal(dense.artifact?.symbology, "GS1_DATAMATRIX");
  assert.equal(dense.artifact?.parsedGs1Fields[2].value, "S1");
  const locked = await optimal({ preferredSymbology: "GS1_128", allow2dFallback: false, payload: withLot, labelSpec: {widthMm: 24, heightMm: 24, marginMm: 1} });
  assert.equal(locked.approved, false);
});

test("SST profiles, explicit symbology choices and 600 dpi dot ranges survive the browser factory", async () => {
  const req = {payload:"A123", symbology:"QR", sstPresetId:"gs1-sst5-logistics-128"};
  const v = await approve(req);
  assert.ok(v.reasonCodes.includes("SST_SYMBOLOGY_MISMATCH"));
  const client = installMesBarcodePlugin({ sstPresetId:req.sstPresetId });
  assert.equal((await client.approveOptimalLabelBarcode({ payload: "A123", preferredSymbology: "QR" })).approved, false);
  for (const sym of ["CODE128", "CODE39", "QR", "DATAMATRIX", "EAN13", "ITF14"]) {
    const payload = ({EAN13:"4006381333931",ITF14:gtin.slice(2)})[sym] ?? "A123";
    const result = await optimal({payload, preferredSymbology: sym, printerProfileId: "industrial-600-24dpmm", labelSpec: {widthMm: 104, heightMm: 75, marginMm: 2}});
    assert.equal(result.artifact?.symbology, sym);
    assert.ok(result.artifact.moduleDots >= 6);
    assert.ok(result.dotCandidates.some(c => c.moduleDots === result.artifact.moduleDots));
  }
  assert.equal((await optimal({preferredSymbology:"NOT_A_FORMAT",payload:"TEST"})).approved,false);
});

test("SVG reserves the human-readable line and never embeds control codes", async () => {
  const opts={payload:"LOT2026",labelSpec:{widthMm:70,heightMm:18,marginMm:2}};
  const overflow=await approve(opts);
  assert.equal(overflow.approved,false);
  assert.ok(overflow.reasonCodes.includes("DOES_NOT_FIT"));
  assert.equal((await approve({...opts,hriText:""})).approved,true);
  const a = (await approve({payload:withLot, symbology:"GS1_128",labelSpecId:"A6",moduleDots:2})).artifact;
  assert.doesNotMatch(a.svg,/[\x00-\x1f]/);
  assert.match(a.svg,/\(01\)09506000134352\(10\)ABC\(21\)S1/);
  assert.equal(a.expectedRawHex,Buffer.from(withLot).toString("hex"));
  assert.equal(a.svgHeightMm,Number(a.svg.match(/height="([\d.]+)mm"/)[1]));
  assert.equal(a.heightMm, a.svgHeightMm);
  assert.ok(a.svgHeightMm > a.bitmapHeightMm);
});

test("failed and superseded renders invalidate the previous print target immediately", async () => {
  const el={tagName:"div",innerHTML:""};
  const a=await renderApprovedSvg(el,"FIRST1");
  assert.equal(a.approved,true);
  const denied=renderApprovedSvg(el,"");
  assert.equal(el.innerHTML,"");
  assert.equal((await denied).approved,false);
  const old=renderApprovedSvg(el,"OLD");
  const fresh=renderApprovedSvg(el,"NEW");
  assert.equal((await old).approved,false);
  assert.equal((await fresh).approved,true);
  assert.match(el.innerHTML,/NEW/);
  assert.doesNotMatch(el.innerHTML,/OLD/);
  await Promise.all([renderApprovedSvg(el,"OLD"),renderApprovedSvg(el,"")]);
  assert.equal(el.innerHTML,"");
});

test("strict input schema catches a lost separator and rejects malformed fields", () => {
  const opts={requiredAis:["01","10","21"]};
  assert.equal(parseMesBarcodePayload(withLot,opts).ok,true);
  assert.equal(parseMesBarcodePayload(withLot.replace("\x1d",""),opts).ok,false);
  assert.equal(parseMesBarcodePayload("RAW",opts).ok,false);
  assert.equal(parseMesBarcodePayload("0109506000134359",{requireGs1:true}).ok,false);
  assert.equal(parseMesBarcodePayload("생산-09",{source:"camera"}).ok,true);
  assert.equal(parseMesBarcodePayload("생산-09",{source:"hid"}).ok,false);
  for (const s of [gtin+"\x1d\x1d", "\x1d"+gtin,gtin+"10X\x00",gtin+"10X\x1d10B",gtin+"10A B"])
    assert.throws(()=>parseGs1ElementString(s),/GS1_/);
});
