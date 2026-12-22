/**
 * GS1 General Specifications Release 26.0 (Table 7-6) Element String Parser
 * and Unified MES Barcode Payload Parser.
 *
 * Preserves leading zeros, preserves 0x1D (GS) variable-length separators,
 * strips & reports AIM Symbology Identifiers (]C1, ]d2, ]Q3, ]e0, ...),
 * validates Mod-10 check digits (GTIN/SSCC/GLN) and YYMMDD date AIs (11-17).
 */

import { parseGs1DigitalLink } from "./digital-link.mjs";

/**
 * AIM symbology identifier table (subset used by BQA). `gs1: true` marks the
 * identifiers whose data uses the GS1 element-string grammar. Unknown
 * identifiers and non-GS1 identifiers are still rejected by the GS1 parser
 * with GS1_INVALID_AIM_PREFIX, preserving v0.2.1 behavior.
 */
export const AIM_IDENTIFIERS = Object.freeze([
  Object.freeze({ prefix: "]C0", symbology: "CODE128", gs1: false, label: "Code 128" }),
  Object.freeze({ prefix: "]C1", symbology: "GS1_128", gs1: true, label: "GS1-128" }),
  Object.freeze({ prefix: "]C2", symbology: "CODE128", gs1: false, label: "Code 128" }),
  Object.freeze({ prefix: "]A0", symbology: "CODE39", gs1: false, label: "Code 39" }),
  Object.freeze({ prefix: "]A1", symbology: "CODE39", gs1: false, label: "Code 39 check character transmitted" }),
  Object.freeze({ prefix: "]I0", symbology: "ITF14", gs1: false, label: "Interleaved 2 of 5" }),
  Object.freeze({ prefix: "]I1", symbology: "ITF14", gs1: false, label: "Interleaved 2 of 5 check character transmitted" }),
  Object.freeze({ prefix: "]E0", symbology: "EAN13", gs1: false, label: "EAN-13 / UPC-A" }),
  Object.freeze({ prefix: "]E4", symbology: "EAN13", gs1: false, label: "EAN-8" }),
  Object.freeze({ prefix: "]d1", symbology: "DATAMATRIX", gs1: false, label: "Data Matrix ECC200 (non-GS1)" }),
  Object.freeze({ prefix: "]d2", symbology: "GS1_DATAMATRIX", gs1: true, label: "GS1 Data Matrix" }),
  Object.freeze({ prefix: "]Q0", symbology: "QR", gs1: false, label: "QR Code" }),
  Object.freeze({ prefix: "]Q1", symbology: "QR", gs1: false, label: "QR Code" }),
  Object.freeze({ prefix: "]Q2", symbology: "QR", gs1: false, label: "QR Code" }),
  Object.freeze({ prefix: "]Q3", symbology: "GS1_QR", gs1: true, label: "GS1 QR Code" }),
  Object.freeze({ prefix: "]e0", symbology: "GS1_QR", gs1: true, label: "GS1 QR Code" }),
  Object.freeze({ prefix: "]z0", symbology: "AZTEC", gs1: false, label: "Aztec Code" }),
  Object.freeze({ prefix: "]z1", symbology: "AZTEC", gs1: false, label: "Aztec Code" }),
  Object.freeze({ prefix: "]P0", symbology: "PDF417", gs1: false, label: "PDF417" }),
  Object.freeze({ prefix: "]P1", symbology: "PDF417", gs1: false, label: "MicroPDF417" }),
  Object.freeze({ prefix: "]L0", symbology: "PDF417", gs1: false, label: "PDF417" }),
]);

const AIM_IDENTIFIER_MAP = new Map(AIM_IDENTIFIERS.map((entry) => [entry.prefix, entry]));

/** Returns the AIM identifier metadata for a 3-character `]xy` prefix, or null. */
export function parseAimIdentifier(prefix) {
  return typeof prefix === "string" ? AIM_IDENTIFIER_MAP.get(prefix) ?? null : null;
}

/** True only for AIM identifiers whose payload follows the GS1 element-string grammar. */
export function isGs1AimIdentifier(prefix) {
  return AIM_IDENTIFIER_MAP.get(prefix)?.gs1 === true;
}

/** True when the AI is variable-length and therefore requires 0x1D before a following AI. */
export function isGs1VariableLengthAi(ai) {
  return VARIABLE_AIS.has(ai);
}

const GS1_PREDEFINED_DATA_LEN = new Map([
  ["00", 18], ["01", 14], ["02", 14], ["03", 14],
  ["11", 6], ["12", 6], ["13", 6], ["15", 6], ["16", 6], ["17", 6],
  ["20", 2],
]);

const VARIABLE_AIS = new Map([
  ["10", { min: 1, max: 20, label: "BATCH_LOT" }],
  ["21", { min: 1, max: 20, label: "SERIAL" }],
  ["22", { min: 1, max: 20, label: "CPV" }],
  ["30", { min: 1, max: 8, numeric: true, label: "VAR_COUNT" }],
  ["37", { min: 1, max: 8, numeric: true, label: "COUNT" }],
  ["240", { min: 1, max: 30, label: "ADDITIONAL_ID" }],
  ["241", { min: 1, max: 30, label: "CUST_PART_NO" }],
  ["242", { min: 1, max: 6, numeric: true, label: "MTO_VARIANT" }],
  ["250", { min: 1, max: 30, label: "SECONDARY_SERIAL" }],
  ["400", { min: 1, max: 30, label: "ORDER_NUMBER" }],
  ["90", { min: 1, max: 30, label: "INTERNAL_90" }],
  ["91", { min: 1, max: 90, label: "INTERNAL_91" }],
]);

export function verifyGs1Mod10(digits) {
  if (typeof digits !== "string" || !/^\d+$/.test(digits) || digits.length < 2) return false;
  let sum = 0;
  const body = digits.slice(0, -1);
  for (let i = 0; i < body.length; i++) {
    const d = body.charCodeAt(body.length - 1 - i) - 48;
    sum += d * (i % 2 === 0 ? 3 : 1);
  }
  const expected = (10 - (sum % 10)) % 10;
  return expected === digits.charCodeAt(digits.length - 1) - 48;
}

export function computeGs1Mod10(bodyDigits) {
  if (typeof bodyDigits !== "string" || !/^\d+$/.test(bodyDigits) || bodyDigits.length < 1) {
    throw new Error("GS1_MOD10_BODY_ERROR");
  }
  let sum = 0;
  for (let i = 0; i < bodyDigits.length; i++) {
    const d = bodyDigits.charCodeAt(bodyDigits.length - 1 - i) - 48;
    sum += d * (i % 2 === 0 ? 3 : 1);
  }
  return String((10 - (sum % 10)) % 10);
}

const DATE_AIS = new Set(["11", "12", "13", "15", "16", "17"]);
const MOD10_PREDEFINED_AIS = new Set(["00", "01", "02", "03"]);

function isValidGs1Yymmdd(val) {
  if (!/^\d{6}$/.test(val)) return false;
  const yy = Number(val.slice(0, 2));
  const mm = Number(val.slice(2, 4));
  const dd = Number(val.slice(4, 6));
  if (mm < 1 || mm > 12) return false;
  if (dd === 0) return true; // GS1 explicitly allows DD=00 (end-of-month date)
  const fullYear = 2000 + yy;
  const daysInMonth = new Date(Date.UTC(fullYear, mm, 0)).getUTCDate();
  return dd >= 1 && dd <= daysInMonth;
}

// Supported subset of the GS1 Syntax Dictionary. Business-specific required AIs
// are explicit because a missing separator inside a variable-length field is ambiguous.
export function parseGs1ElementString(raw, { requiredAis = [] } = {}) {
  if (typeof raw !== "string" || raw.length === 0) throw new Error("GS1_EMPTY");
  let s = raw;
  let aimId = null;
  if (/^\][A-Za-z][0-9A-Za-z]/.test(s)) {
    aimId = s.slice(0, 3);
    if (!isGs1AimIdentifier(aimId)) throw new Error("GS1_INVALID_AIM_PREFIX");
    s = s.slice(3);
  }
  if (/^\x1d|\x1d$|\x1d\x1d/.test(s)) throw new Error("GS1_INVALID_SEPARATOR");
  const fields = [];
  let i = 0;
  while (i < s.length) {
    if (s[i] === "\x1d") {
      i++;
      continue;
    }
    const p2 = s.slice(i, i + 2);
    const p3 = s.slice(i, i + 3);
    const p4 = s.slice(i, i + 4);
    if (GS1_PREDEFINED_DATA_LEN.has(p2)) {
      const len = GS1_PREDEFINED_DATA_LEN.get(p2);
      const val = s.slice(i + 2, i + 2 + len);
      if (val.length !== len || val.includes("\x1d")) throw new Error(`GS1_FIXED_LEN_ERROR:${p2}`);
      if (!/^\d+$/.test(val)) throw new Error(`GS1_NUMERIC_ERROR:${p2}`);
      if (MOD10_PREDEFINED_AIS.has(p2) && !verifyGs1Mod10(val)) {
        throw new Error(`GS1_CHECK_DIGIT_ERROR:${p2}`);
      }
      if (DATE_AIS.has(p2) && !isValidGs1Yymmdd(val)) {
        throw new Error(`GS1_DATE_ERROR:${p2}`);
      }
      fields.push({ ai: p2, value: val, predefined: true });
      i += 2 + len;
    } else if (/^41[0-7]$/.test(p3)) {
      const val = s.slice(i + 3, i + 16);
      if (val.length !== 13 || !verifyGs1Mod10(val)) throw new Error(`GS1_GLN_ERROR:${p3}`);
      fields.push({ ai: p3, value: val, predefined: true });
      i += 16;
    } else if (/^3(?:1[0-6]|2\d|3[0-7]|4\d|5[0-7]|6\d)[0-5]$/.test(p4)) {
      const val = s.slice(i + 4, i + 10);
      if (val.length !== 6 || !/^\d{6}$/.test(val)) throw new Error(`GS1_MEASURE_ERROR:${p4}`);
      fields.push({ ai: p4, value: val, predefined: true });
      i += 10;
    } else if (VARIABLE_AIS.has(p2) || VARIABLE_AIS.has(p3)) {
      const ai = VARIABLE_AIS.has(p2) ? p2 : p3;
      const rule = VARIABLE_AIS.get(ai);
      const start = i + ai.length;
      const gsIdx = s.indexOf("\x1d", start);
      const end = gsIdx === -1 ? s.length : gsIdx;
      const val = s.slice(start, end);
      if (val.length < rule.min || val.length > rule.max) {
        throw new Error(`GS1_VAR_LEN_ERROR:${ai}`);
      }
      if (rule.numeric && !/^\d+$/.test(val)) throw new Error(`GS1_NUMERIC_ERROR:${ai}`);
      if (!rule.numeric && !/^[!"%&'()*+,\-./0-9:;<=>?A-Z_a-z]+$/.test(val)) {
        throw new Error("GS1_CHARACTER_SET_ERROR:" + ai);
      }
      fields.push({ ai, value: val, predefined: false });
      i = gsIdx === -1 ? s.length : gsIdx + 1;
    } else {
      throw new Error(`GS1_UNKNOWN_AI:${s.slice(i, i + 4)}`);
    }
  }
  if (fields.length === 0) throw new Error("GS1_EMPTY_FIELDS");
  const byAi = Object.create(null);
  for (const f of fields) {
    if (Object.hasOwn(byAi, f.ai)) throw new Error("GS1_DUPLICATE_AI:" + f.ai);
    byAi[f.ai] = f.value;
  }
  if (!Array.isArray(requiredAis)) throw new Error("GS1_INVALID_REQUIRED_AIS");
  for (const ai of requiredAis) {
    if (!Object.hasOwn(byAi, ai)) throw new Error("GS1_MISSING_AI:" + ai);
  }
  return { aimId, fields, byAi };
}

/**
 * Unified MES barcode payload parser that preserves 0x1D and leading zeros:
 * 1) GS1-128 / GS1 DataMatrix / GS1 QR (detected via AIM ID ]C1/]d2/]Q3 or embedded 0x1D or valid GS1 AI syntax)
 * 2) Serial Work Order format (configurable regex, default /^W\d-\d{6}-\d{3,}-(?!0+$)\d{1,5}$/)
 * 3) Compound MES component label (`[MP_]LOT_ITEMCODE[_VENDORSERIAL]`)
 * 4) Plain item/lot token (without mutating leading zeros or splitting on 0x1D)
 */
export function parseMesBarcodePayload(raw, {
  serialWoPattern = /^W\d-\d{6}-\d{3,}-(?!0+$)\d{1,5}$/,
  batchWoPattern = /^W\d-\d{6}-\d{3,}$/,
  itemCodePattern = /^\d{6,13}$/,
  rejectBatchWoWithoutSeq = true,
  requireGs1 = false,
  requiredAis = [],
  source = "hid",
  kinds = null,
} = {}) {
  if (typeof raw !== "string") return { ok: false, kind: "INVALID", code: "NON_STRING_PAYLOAD" };
  // Camera and serial payloads are already framed. A literal leading space
  // can be part of a Code 39 value. Only trim human-entered keyboard framing.
  const trimmed = source === "hid" ? raw.replace(/^[\r\n\t ]+|[\r\n\t ]+$/g, "") : raw;
  if (!trimmed) return { ok: false, kind: "INVALID", code: "EMPTY_PAYLOAD" };
  if (source === "hid" && /[\u1100-\u11ff\u3130-\u318f\uac00-\ud7a3]/.test(trimmed)) {
    return { ok: false, kind: "INVALID", code: "HID_KOREAN_IME_INTERFERENCE", raw: trimmed };
  }
  const rawHex = [...new TextEncoder().encode(trimmed)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  // 0) Opt-in GS1 Digital Link URI parsing (default kinds unchanged).
  if (Array.isArray(kinds) && kinds.includes("GS1_DIGITAL_LINK") && /^https?:\/\//i.test(trimmed)) {
    const dl = parseGs1DigitalLink(trimmed);
    if (!dl.ok) {
      return { ok: false, kind: "GS1_DIGITAL_LINK_ERROR", code: dl.code, raw: trimmed, rawHex };
    }
    return {
      ok: true,
      kind: "GS1_DIGITAL_LINK",
      raw: trimmed,
      rawHex,
      aimId: null,
      format: dl.format,
      fields: dl.fields,
      byAi: dl.byAi,
      canonicalElementString: dl.canonicalElementString,
      gtin: dl.byAi["01"] ?? null,
      lotId: dl.byAi["10"] ?? null,
      serialNo: dl.byAi["21"] ?? null,
      itemCode: dl.byAi["240"] ?? dl.byAi["241"] ?? dl.byAi["01"] ?? null,
      orderNo: dl.byAi["400"] ?? null,
    };
  }

  // 1) GS1 detection (explicit AIM ID or embedded 0x1D)
  const looksExplicitGs1 = /^\](C1|d2|Q3|e0)/.test(trimmed) || trimmed.includes("\x1d");
  if (looksExplicitGs1 || requireGs1 || !Array.isArray(requiredAis) || requiredAis.length > 0) {
    try {
      const gs1 = parseGs1ElementString(trimmed, { requiredAis });
      return {
        ok: true,
        kind: "GS1",
        raw: trimmed,
        rawHex,
        aimId: gs1.aimId,
        fields: gs1.fields,
        byAi: gs1.byAi,
        gtin: gs1.byAi["01"] ?? null,
        lotId: gs1.byAi["10"] ?? null,
        serialNo: gs1.byAi["21"] ?? null,
        itemCode: gs1.byAi["240"] ?? gs1.byAi["241"] ?? gs1.byAi["01"] ?? null,
        orderNo: gs1.byAi["400"] ?? null,
      };
    } catch (err) {
      return { ok: false, kind: "GS1_ERROR", code: err.message, raw: trimmed, rawHex };
    }
  }

  // Strip optional non-GS1 AIM ID prefix for plain payloads
  let body = trimmed;
  let aimId = null;
  if (/^\][A-Za-z][0-9A-Za-z]/.test(body)) {
    aimId = body.slice(0, 3);
    body = body.slice(3);
  }
  const upper = body.toUpperCase();

  // 2) Serial Work Order vs parent Batch W/O
  if (serialWoPattern.test(upper)) {
    const lastDash = upper.lastIndexOf("-");
    return {
      ok: true,
      kind: "SERIAL_WO",
      raw: trimmed,
      rawHex,
      aimId,
      serialWo: upper,
      parentWo: upper.slice(0, lastDash),
      seq: Number(upper.slice(lastDash + 1)),
    };
  }
  if (rejectBatchWoWithoutSeq && batchWoPattern.test(upper)) {
    return {
      ok: false,
      kind: "BATCH_WO_MISSING_SEQ",
      code: "SERIAL_WO_REQUIRED",
      raw: trimmed,
      rawHex,
      parentWo: upper,
    };
  }

  // 3) Compound MES component barcode: [MP_]LOT_ITEMCODE[_VENDORSERIAL]
  const strippedMp = /^MP_/i.test(body) ? body.slice(3) : body;
  if (strippedMp.includes("_")) {
    const parts = strippedMp.split("_");
    const [lotId, itemCode, ...rest] = parts;
    const vendorSerial = rest.join("_");
    if (lotId && itemCode && itemCodePattern.test(itemCode)) {
      return {
        ok: true,
        kind: "MES_COMPONENT",
        raw: trimmed,
        rawHex,
        aimId,
        lotId,
        itemCode,
        vendorSerial,
      };
    }
  }

  // 4) Implicit GS1 (e.g. 16-char 01+GTIN14 without AIM ID or 0x1D)
  if (/^(00\d{18}|01\d{14})/.test(body)) {
    try {
      const gs1 = parseGs1ElementString(body);
      return {
        ok: true,
        kind: "GS1",
        raw: trimmed,
        rawHex,
        aimId,
        fields: gs1.fields,
        byAi: gs1.byAi,
        gtin: gs1.byAi["01"] ?? null,
        lotId: gs1.byAi["10"] ?? null,
        serialNo: gs1.byAi["21"] ?? null,
        itemCode: gs1.byAi["240"] ?? gs1.byAi["241"] ?? gs1.byAi["01"] ?? null,
        orderNo: gs1.byAi["400"] ?? null,
      };
    } catch (err) {
      // Do not reinterpret a malformed, complete SSCC or GTIN as an opaque token.
      if (/^(?:00\d{18}|01\d{14})$/.test(body)) return { ok: false, kind: "GS1_ERROR", code: err.message, raw: trimmed, rawHex };
    }
  }

  return {
    ok: true,
    kind: "PLAIN_TOKEN",
    raw: trimmed,
    rawHex,
    aimId,
    token: body,
  };
}
