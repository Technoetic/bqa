import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  parseGs1DigitalLink,
  buildGs1DigitalLink,
  parseMesBarcodePayload,
  parseGs1ElementString,
  parseAimIdentifier,
  isGs1AimIdentifier,
  validateAndApproveLabel,
} from "../lib/core/index.mjs";

const fixture = JSON.parse(readFileSync(new URL("./fixtures/gs1-digital-link/cases.json", import.meta.url), "utf8"));

function sameByAi(a, b) {
  const ea = Object.entries(a ?? {}).sort(([x], [y]) => x.localeCompare(y));
  const eb = Object.entries(b ?? {}).sort(([x], [y]) => x.localeCompare(y));
  return JSON.stringify(ea) === JSON.stringify(eb);
}

test("GS1 Digital Link recorded fixture replays offline with deterministic fields and DL_* errors", () => {
  assert.equal(fixture.schemaVersion, 1);
  const seen = new Set();
  for (const c of fixture.cases) {
    assert.ok(!seen.has(c.id), "Duplicate case " + c.id);
    seen.add(c.id);
    const r = parseGs1DigitalLink(c.input, c.options ?? {});
    assert.equal(r.resolverCalled, false, c.id);
    assert.equal(r.offlineFirst, true, c.id);
    if (c.expect.ok) {
      assert.equal(r.ok, true, c.id + " " + r.code);
      assert.equal(r.format, c.expect.format, c.id);
      assert.deepEqual(JSON.parse(JSON.stringify(r.byAi)), c.expect.byAi, c.id);
      if (c.expect.canonicalElementString !== undefined) assert.equal(r.canonicalElementString, c.expect.canonicalElementString, c.id);
      for (const key of ["gtin", "lotId", "serialNo"]) {
        if (Object.hasOwn(c.expect, key)) assert.equal(r[key], c.expect[key], c.id + "/" + key);
      }
    } else {
      assert.equal(r.ok, false, c.id);
      assert.equal(r.code, c.expect.code, c.id);
    }
  }
});

test("Digital Link parsing is order-independent, round-trips canonical strings and never calls a resolver", () => {
  const variants = [
    "https://example.com/01/09506000134352/10/LOT009/21/SN00042?17=271231",
    "https://example.com/21/SN00042?17=271231&10=LOT009&01=09506000134352",
    "https://example.com?17=271231&01=09506000134352&21=SN00042&10=LOT009",
  ];
  const canon = variants.map((u) => parseGs1DigitalLink(u).canonicalElementString);
  assert.equal(new Set(canon).size, 1);
  assert.equal(canon[0], "010950600013435210LOT009\u001d1727123121SN00042");
  for (const compressed of [false, true]) {
    const uri = buildGs1DigitalLink(canon[0], { compressed });
    const back = parseGs1DigitalLink(uri);
    assert.equal(back.ok, true);
    assert.equal(back.canonicalElementString, canon[0]);
    assert.equal(back.format, compressed ? "digital-link-compressed" : "digital-link");
  }
  const u = new URL(buildGs1DigitalLink(canon[0]));
  assert.equal(u.hostname, "example.com");
});

test("parseMesBarcodePayload keeps default 4 kinds and adds GS1_DIGITAL_LINK only opt-in", () => {
  const url = "https://example.com/01/09506000134352/10/LOT009/21/SN00042";
  const def = parseMesBarcodePayload(url);
  assert.equal(def.ok, true);
  assert.equal(def.kind, "PLAIN_TOKEN");
  const optIn = parseMesBarcodePayload(url, { kinds: ["GS1_DIGITAL_LINK"] });
  assert.equal(optIn.ok, true);
  assert.equal(optIn.kind, "GS1_DIGITAL_LINK");
  assert.equal(optIn.gtin, "09506000134352");
  assert.equal(optIn.lotId, "LOT009");
  assert.equal(optIn.serialNo, "SN00042");
  assert.equal(optIn.format, "digital-link");
  const bad = parseMesBarcodePayload("https://example.com/01/09506000134359", { kinds: ["GS1_DIGITAL_LINK"] });
  assert.equal(bad.ok, false);
  assert.equal(bad.kind, "GS1_DIGITAL_LINK_ERROR");
  assert.equal(bad.code, "DL_CHECK_DIGIT_ERROR:01");
});

test("AIM identifier table preserves the 4 GS1 identifiers and rejects non-GS1/unknown prefixes", () => {
  for (const prefix of ["]C1", "]d2", "]Q3", "]e0"]) {
    assert.equal(isGs1AimIdentifier(prefix), true, prefix);
    assert.equal(parseAimIdentifier(prefix).gs1, true, prefix);
    const parsed = parseGs1ElementString(prefix + "0109506000134352");
    assert.equal(parsed.aimId, prefix);
    assert.equal(parsed.byAi["01"], "09506000134352");
  }
  for (const prefix of ["]d1", "]C0", "]A0", "]E0", "]z0"]) {
    assert.equal(parseAimIdentifier(prefix).gs1, false, prefix);
    assert.throws(() => parseGs1ElementString(prefix + "0109506000134352"), /GS1_INVALID_AIM_PREFIX/, prefix);
  }
  assert.equal(parseAimIdentifier("]z9"), null);
  assert.throws(() => parseGs1ElementString("]z90109506000134352"), /GS1_INVALID_AIM_PREFIX/);
});

test("validateAndApproveLabel digital-link payload format is opt-in and encodes the canonical element string", async () => {
  const uri = "https://example.com/01/09506000134352/10/LOT009/21/SN00042";
  const res = await validateAndApproveLabel({
    payload: uri, symbology: "GS1_DATAMATRIX", payloadFormat: "digital-link",
    printerProfileId: "toshiba-bfv4-ts-300", labelSpecId: "70x50", moduleDots: 3, renderSvg: false,
  });
  assert.equal(res.approved, true, res.reasonCodes.join(","));
  const canonical = "010950600013435210LOT009\u001d21SN00042";
  assert.equal(res.artifact.expectedRawHex, Buffer.from(canonical).toString("hex"));
  assert.equal(res.artifact.digitalLink.originalDigitalLink, uri);
  assert.equal(res.artifact.digitalLink.canonicalElementString, canonical);
  assert.equal(res.artifact.digitalLink.format, "digital-link");

  const def = await validateAndApproveLabel({
    payload: "DM-DEFAULT-01", symbology: "DATAMATRIX",
    printerProfileId: "toshiba-bfv4-ts-300", labelSpecId: "70x50", moduleDots: 3, renderSvg: false,
  });
  assert.equal(def.approved, true);
  assert.equal(def.artifact.digitalLink, undefined);

  const badCheck = await validateAndApproveLabel({
    payload: "https://example.com/01/09506000134359", symbology: "GS1_DATAMATRIX", payloadFormat: "digital-link",
    printerProfileId: "toshiba-bfv4-ts-300", labelSpecId: "70x50", moduleDots: 3, renderSvg: false,
  });
  assert.equal(badCheck.approved, false);
  assert.ok(badCheck.reasonCodes.includes("DL_CHECK_DIGIT_ERROR:01"));

  const wrongSym = await validateAndApproveLabel({
    payload: uri, symbology: "CODE128", payloadFormat: "digital-link", moduleDots: 3,
  });
  assert.equal(wrongSym.approved, false);
  assert.ok(wrongSym.reasonCodes.includes("DIGITAL_LINK_FORMAT_UNSUPPORTED"));

  const badFmt = await validateAndApproveLabel({ payload: "ABC", payloadFormat: "bogus", moduleDots: 3 });
  assert.equal(badFmt.approved, false);
  assert.ok(badFmt.reasonCodes.includes("INVALID_PAYLOAD_FORMAT"));
});
