/* mes-barcode-bqa v0.1.0 — Auto-generated zero-dependency browser bundle (DO NOT EDIT DIRECTLY; run npm run build:browser) */

(function (globalScope) {
  "use strict";
// === lib/core/profiles.mjs ===
/**
 * Printer profiles, label specifications, GS1 Symbol Specification Table (SST) presets,
 * and integer-dot alignment calculators.
 *
 * All physical head densities reflect verified manufacturer / GS1 specifications:
 * - Toshiba B-FV4 GS (203 dpi): 8.0 dots/mm, max print width 108.0 mm
 * - Toshiba B-FV4 TS (300 dpi): 11.8 dots/mm, max print width 105.7 mm
 * - GS1 nominal 300 dpi reference (304.8 dpi): 12.0 dots/mm
 * - Industrial 600 dpi class: 23.6 dots/mm (600 dpi) / 24.0 dots/mm (609.6 dpi)
 */

const BQA_ENGINE_VERSION = "0.1.0";
const GS1_RELEASE_DEFAULT = "26.0";

const PRINTER_PROFILES = Object.freeze({
  "toshiba-bfv4-gs-203": Object.freeze({
    id: "toshiba-bfv4-gs-203",
    model: "TOSHIBA B-FV4 GS (203 dpi)",
    nominalDpi: 203,
    dotsPerMm: 8.0,
    maxPrintWidthMm: 108.0,
    nativeLanguage: "TPCL",
    supportedLanguages: Object.freeze(["TPCL", "BCI", "ZPL2", "EPL2", "DPL", "IPL"]),
    unsupportedLanguages: Object.freeze(["TSPL"]),
    version: "1.0.0",
    notes: "8.0 dots/mm (0.1250 mm/dot). Has 0 integer dot candidates for GS1 SST 4 (0.380-0.495 mm).",
  }),
  "toshiba-bfv4-ts-300": Object.freeze({
    id: "toshiba-bfv4-ts-300",
    model: "TOSHIBA B-FV4 TS (300 dpi)",
    nominalDpi: 300,
    dotsPerMm: 11.8,
    maxPrintWidthMm: 105.7,
    nativeLanguage: "TPCL",
    supportedLanguages: Object.freeze(["TPCL", "BCI", "ZPL2", "EPL2", "DPL", "IPL"]),
    unsupportedLanguages: Object.freeze(["TSPL"]),
    version: "1.0.0",
    notes: "11.8 dots/mm (0.0847 mm/dot). 5 dots (0.4237 mm) satisfies GS1 SST 4 (0.380-0.495 mm).",
  }),
  "gs1-ref-300-12dpmm": Object.freeze({
    id: "gs1-ref-300-12dpmm",
    model: "GS1 Reference 300 dpi (12.0 dpmm)",
    nominalDpi: 304.8,
    dotsPerMm: 12.0,
    maxPrintWidthMm: 104.0,
    nativeLanguage: "ZPL2",
    supportedLanguages: Object.freeze(["ZPL2", "TPCL"]),
    unsupportedLanguages: Object.freeze([]),
    version: "1.0.0",
    notes: "12.0 dots/mm (0.0833 mm/dot). Differs ~1.7% in physical width from 11.8 dpmm.",
  }),
  "industrial-600-24dpmm": Object.freeze({
    id: "industrial-600-24dpmm",
    model: "Industrial 600 dpi Class (24.0 dpmm)",
    nominalDpi: 609.6,
    dotsPerMm: 24.0,
    maxPrintWidthMm: 104.0,
    nativeLanguage: "ZPL2",
    supportedLanguages: Object.freeze(["ZPL2", "TPCL"]),
    unsupportedLanguages: Object.freeze([]),
    version: "1.0.0",
    notes: "24.0 dots/mm (0.0417 mm/dot). Supports fine 2D and safe <=20% software BWR when verified.",
  }),
});

const LABEL_SPECS = Object.freeze({
  "70x30": Object.freeze({ id: "70x30", widthMm: 70, heightMm: 30, marginMm: 2 }),
  "70x40": Object.freeze({ id: "70x40", widthMm: 70, heightMm: 40, marginMm: 2 }),
  "70x50": Object.freeze({ id: "70x50", widthMm: 70, heightMm: 50, marginMm: 2 }),
  "A6": Object.freeze({ id: "A6", widthMm: 105, heightMm: 148, marginMm: 2 }),
});

/**
 * GS1 General Specifications Release 26.0 Symbol Specification Table (SST) reference presets
 * plus internal MES operational profiles.
 */
const SST_PRESETS = Object.freeze({
  "mes-internal-1d": Object.freeze({
    id: "mes-internal-1d",
    name: "MES Internal 1D Process Label (Code 128 / GS1-128)",
    gs1Release: GS1_RELEASE_DEFAULT,
    applicationTable: null,
    symbologies: Object.freeze(["CODE128", "GS1_128"]),
    minXmm: 0.250,
    targetXmm: 0.375,
    maxXmm: 0.625,
    quietModules: 10,
    minBarHmm: 12.7,
    targetIsoGrade: 2.5,
  }),
  "gs1-sst1-pos-ean13": Object.freeze({
    id: "gs1-sst1-pos-ean13",
    name: "GS1 SST 1 — Retail POS (EAN-13)",
    gs1Release: GS1_RELEASE_DEFAULT,
    applicationTable: 1,
    symbologies: Object.freeze(["EAN13"]),
    minXmm: 0.264,
    targetXmm: 0.330,
    maxXmm: 0.660,
    quietLeftModules: 11,
    quietRightModules: 7,
    quietModules: 11,
    minBarHmm: 18.28,
    targetIsoGrade: 1.5,
  }),
  "gs1-sst2-general-distribution": Object.freeze({
    id: "gs1-sst2-general-distribution",
    name: "GS1 SST 2 — General Distribution (GS1-128 / ITF-14)",
    gs1Release: GS1_RELEASE_DEFAULT,
    applicationTable: 2,
    symbologies: Object.freeze(["GS1_128", "ITF14"]),
    minXmm: 0.495,
    targetXmm: 0.495,
    maxXmm: 1.016,
    quietModules: 10,
    minBarHmm: 31.75,
    targetIsoGrade: 1.5,
  }),
  "gs1-sst4-2d-mro": Object.freeze({
    id: "gs1-sst4-2d-mro",
    name: "GS1 SST 4 — Direct/MRO 2D (GS1 DataMatrix / GS1 QR)",
    gs1Release: GS1_RELEASE_DEFAULT,
    applicationTable: 4,
    symbologies: Object.freeze(["GS1_DATAMATRIX", "DATAMATRIX", "QR"]),
    minXmm: 0.380,
    targetXmm: 0.424,
    maxXmm: 0.495,
    quietModules: 1, // DataMatrix 1X; QR enforces 4X in symbology rules
    minBarHmm: 0,
    targetIsoGrade: 1.5,
  }),
  "gs1-sst5-logistics-128": Object.freeze({
    id: "gs1-sst5-logistics-128",
    name: "GS1 SST 5 — Logistics Unit (GS1-128)",
    gs1Release: GS1_RELEASE_DEFAULT,
    applicationTable: 5,
    symbologies: Object.freeze(["GS1_128"]),
    minXmm: 0.495,
    targetXmm: 0.495,
    maxXmm: 0.940,
    quietModules: 10,
    minBarHmm: 31.75,
    targetIsoGrade: 1.5,
  }),
  "mes-internal-2d-dm": Object.freeze({
    id: "mes-internal-2d-dm",
    name: "MES Internal 2D Component Label (Data Matrix ECC200)",
    gs1Release: GS1_RELEASE_DEFAULT,
    applicationTable: null,
    symbologies: Object.freeze(["DATAMATRIX", "GS1_DATAMATRIX"]),
    minXmm: 0.250,
    targetXmm: 0.375,
    maxXmm: 0.625,
    quietModules: 1,
    minBarHmm: 0,
    targetIsoGrade: 2.5,
  }),
  "mes-internal-2d-qr": Object.freeze({
    id: "mes-internal-2d-qr",
    name: "MES Internal 2D Label (QR Code)",
    gs1Release: GS1_RELEASE_DEFAULT,
    applicationTable: null,
    symbologies: Object.freeze(["QR"]),
    minXmm: 0.250,
    targetXmm: 0.375,
    maxXmm: 0.625,
    quietModules: 4,
    minBarHmm: 0,
    targetIsoGrade: 2.5,
  }),
});

function getPrinterProfile(id) {
  const p = PRINTER_PROFILES[id];
  if (!p) throw new Error(`UNKNOWN_PRINTER_PROFILE:${id}`);
  return p;
}

function getLabelSpec(id) {
  const s = LABEL_SPECS[id];
  if (!s) throw new Error(`UNKNOWN_LABEL_SPEC:${id}`);
  return s;
}

function getSstPreset(id) {
  const s = SST_PRESETS[id];
  if (!s) throw new Error(`UNKNOWN_SST_PRESET:${id}`);
  return s;
}

function mmToDotsCeil(mm, dotsPerMm) {
  return Math.ceil(mm * dotsPerMm - 1e-9);
}

function mmToDotsFloor(mm, dotsPerMm) {
  return Math.floor(mm * dotsPerMm + 1e-9);
}

/**
 * Returns every positive integer module-dot width k whose physical X = k / dotsPerMm
 * lies within [minXmm, maxXmm].
 * Returns [] for GS1 SST 4 (0.380–0.495 mm) on 8.0 dpmm (203 dpi).
 */
function validIntegerDotCandidates(dotsPerMm, minXmm, maxXmm) {
  if (!(dotsPerMm > 0) || !(minXmm > 0) || !(maxXmm >= minXmm)) return [];
  const out = [];
  const kMin = Math.max(1, Math.ceil(minXmm * dotsPerMm - 1e-9));
  const kMax = Math.floor(maxXmm * dotsPerMm + 1e-9);
  for (let k = kMin; k <= kMax; k++) {
    const xMm = k / dotsPerMm;
    out.push({
      moduleDots: k,
      xMm: Number(xMm.toFixed(4)),
      oneDotSensitivityPct: Number(((1 / k) * 100).toFixed(1)),
      safeSoftwareBwrMaxDots: (1 / k) <= 0.20 ? 1 : 0,
    });
  }
  return out;
}

/**
 * Computes exact maximum Code 128 Set B (chars) and Set C (digits) capacities
 * for a given usable width (mm), printer density (dots/mm), and integer dot width k.
 * Includes Start (11) + Check (11) + Stop (13) + Left/Right Quiet Zones (20) = 55 modules.
 */
function code128Capacity(usableWidthMm, dotsPerMm, moduleDots, quietModules = 10) {
  if (!Number.isInteger(moduleDots) || moduleDots <= 0) {
    throw new Error("NON_INTEGER_MODULE_DOTS");
  }
  const xMm = moduleDots / dotsPerMm;
  const maxModules = Math.floor((usableWidthMm + 1e-9) / xMm);
  const overheadModules = 35 + 2 * quietModules;
  const dataCodewords = Math.max(0, Math.floor((maxModules - overheadModules) / 11));
  return {
    usableWidthMm,
    dotsPerMm,
    moduleDots,
    xMm: Number(xMm.toFixed(4)),
    maxModules,
    overheadModules,
    maxDataCodewords: dataCodewords,
    maxSetBChars: dataCodewords,
    maxSetCDigits: dataCodewords * 2,
  };
}

// === lib/core/gs1.mjs ===
/**
 * GS1 General Specifications Release 26.0 (Table 7-6) Element String Parser
 * and Unified MES Barcode Payload Parser.
 *
 * Preserves leading zeros, preserves 0x1D (GS) variable-length separators,
 * strips & reports AIM Symbology Identifiers (]C1, ]d2, ]Q3, ...),
 * validates Mod-10 check digits (GTIN/SSCC/GLN) and YYMMDD date AIs (11-17).
 */

const GS1_PREDEFINED_DATA_LEN = new Map([
  ["00", 18], ["01", 14], ["02", 14], ["03", 14], ["04", 16],
  ["11", 6], ["12", 6], ["13", 6], ["14", 6], ["15", 6], ["16", 6], ["17", 6], ["18", 6], ["19", 6],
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

function verifyGs1Mod10(digits) {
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

function computeGs1Mod10(bodyDigits) {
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

function parseGs1ElementString(raw) {
  if (typeof raw !== "string" || raw.length === 0) throw new Error("GS1_EMPTY");
  let s = raw;
  let aimId = null;
  if (/^\][A-Za-z][0-9A-Za-z]/.test(s)) {
    aimId = s.slice(0, 3);
    s = s.slice(3);
  }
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
    } else if (/^3[1-6]\d\d$/.test(p4)) {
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
      fields.push({ ai, value: val, predefined: false });
      i = gsIdx === -1 ? s.length : gsIdx + 1;
    } else {
      throw new Error(`GS1_UNKNOWN_AI:${s.slice(i, i + 4)}`);
    }
  }
  if (fields.length === 0) throw new Error("GS1_EMPTY_FIELDS");
  const byAi = Object.create(null);
  for (const f of fields) byAi[f.ai] = f.value;
  return { aimId, fields, byAi };
}

/**
 * Unified MES barcode payload parser that preserves 0x1D and leading zeros:
 * 1) GS1-128 / GS1 DataMatrix / GS1 QR (detected via AIM ID ]C1/]d2/]Q3 or embedded 0x1D or valid GS1 AI syntax)
 * 2) Serial Work Order format (configurable regex, default /^W\d-\d{6}-\d{3,}-(?!0+$)\d{1,5}$/)
 * 3) Compound MES component label (`[MP_]LOT_ITEMCODE[_VENDORSERIAL]`)
 * 4) Plain item/lot token (without mutating leading zeros or splitting on 0x1D)
 */
function parseMesBarcodePayload(raw, {
  serialWoPattern = /^W\d-\d{6}-\d{3,}-(?!0+$)\d{1,5}$/,
  batchWoPattern = /^W\d-\d{6}-\d{3,}$/,
  itemCodePattern = /^\d{6,13}$/,
  rejectBatchWoWithoutSeq = true,
} = {}) {
  if (typeof raw !== "string") return { ok: false, kind: "INVALID", code: "NON_STRING_PAYLOAD" };
  // Trim ONLY CR/LF/spaces at ends — NEVER strip or replace embedded 0x1D (GS)!
  const trimmed = raw.replace(/^[\r\n\t ]+|[\r\n\t ]+$/g, "");
  if (!trimmed) return { ok: false, kind: "INVALID", code: "EMPTY_PAYLOAD" };
  if (/[\u1100-\u11ff\u3130-\u318f\uac00-\ud7a3]/.test(trimmed)) {
    return { ok: false, kind: "INVALID", code: "HID_KOREAN_IME_INTERFERENCE", raw: trimmed };
  }
  const rawHex = [...new TextEncoder().encode(trimmed)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  // 1) GS1 detection (explicit AIM ID or embedded 0x1D)
  const looksExplicitGs1 = /^\](C1|d2|Q3|e0)/.test(trimmed) || trimmed.includes("\x1d");
  if (looksExplicitGs1) {
    try {
      const gs1 = parseGs1ElementString(trimmed);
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
    } catch {
      // Fall through to plain token if it happens to start with 01 but is not GS1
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

// === lib/core/code128.mjs ===
/**
 * ISO/IEC 15417 Code 128 / GS1-128:
 *  - Dynamic-Programming optimal Code Set A/B/C encoder (minimizing codeword count)
 *  - Independent subpixel T-distance (edge-to-similar-edge) ink-spread-invariant decoder
 *  - Independent naive bar-width decoder (for dual-decoder verification & A/B comparison)
 *  - Pure browser+Node isomorphic (zero node:* imports)
 */

const CODE128_PATTERNS = Object.freeze([
  "212222","222122","222221","121223","121322","131222","122213","122312","132212","221213",
  "221312","231212","112232","122132","122231","113222","123122","123221","223211","221132",
  "221231","213212","223112","312131","311222","321122","321221","312212","322112","322211",
  "212123","212321","232121","111323","131123","131321","112313","132113","132311","211313",
  "231113","231311","112133","112331","132131","113123","113321","133121","313121","211331",
  "231131","213113","213311","213131","311123","311321","331121","312113","312311","332111",
  "314111","221411","431111","111224","111422","121124","121421","141122","141221","112214",
  "112412","122114","122411","142112","142211","241211","221114","413111","241112","134111",
  "111242","121142","121241","114212","124112","124211","411212","421112","421211","212141",
  "214121","412121","111143","111341","131141","114113","114311","411113","411311","113141",
  "114131","311141","411131","211412","211214","211232","2331112",
]);

const START_A = 103;
const START_B = 104;
const START_C = 105;
const STOP = 106;
const CODE_C = 99;
const CODE_B = 100;
const CODE_A = 101;
const FNC1 = 102;
const SHIFT = 98;

function canEncodeA(ch) {
  const c = ch.charCodeAt(0);
  return c >= 0 && c <= 95;
}
function canEncodeB(ch) {
  const c = ch.charCodeAt(0);
  return c >= 32 && c <= 127;
}
function valA(ch) {
  const c = ch.charCodeAt(0);
  return c < 32 ? c + 64 : c - 32;
}
function valB(ch) {
  return ch.charCodeAt(0) - 32;
}
function isDigitPair(s, i) {
  return i + 1 < s.length && s[i] >= "0" && s[i] <= "9" && s[i + 1] >= "0" && s[i + 1] <= "9";
}

/**
 * Dynamic Programming optimal Code 128 (A/B/C) encoder minimizing total codeword count.
 * Supports leading and embedded FNC1 via "\x1d" when gs1=true.
 */
function encodeCode128Optimal(text, { gs1 = false } = {}) {
  if (typeof text !== "string" || text.length === 0) throw new Error("EMPTY_PAYLOAD");
  const n = text.length;
  const INF = 1e9;
  const dp = Array.from({ length: n + 1 }, () => [INF, INF, INF]);
  const prev = Array.from({ length: n + 1 }, () => [null, null, null]);

  for (let m = 0; m < 3; m++) {
    const init = gs1 ? [START_A + m, FNC1] : [START_A + m];
    dp[0][m] = init.length;
    prev[0][m] = { fromI: -1, fromM: -1, emit: init };
  }

  const relax = (toI, toM, fromI, fromM, emit) => {
    const cost = dp[fromI][fromM] + emit.length;
    if (cost < dp[toI][toM]) {
      dp[toI][toM] = cost;
      prev[toI][toM] = { fromI, fromM, emit };
    }
  };

  for (let i = 0; i < n; i++) {
    const ch = text[i];
    for (let m = 0; m < 3; m++) {
      if (dp[i][m] >= INF) continue;
      if (gs1 && ch === "\x1d") {
        relax(i + 1, m, i, m, [FNC1]);
        continue;
      }
      if (canEncodeA(ch)) {
        const v = valA(ch);
        if (m === 0) relax(i + 1, 0, i, m, [v]);
        else if (m === 1) {
          relax(i + 1, 0, i, m, [CODE_A, v]);
          relax(i + 1, 1, i, m, [SHIFT, v]);
        } else {
          relax(i + 1, 0, i, m, [CODE_A, v]);
        }
      }
      if (canEncodeB(ch)) {
        const v = valB(ch);
        if (m === 1) relax(i + 1, 1, i, m, [v]);
        else if (m === 0) {
          relax(i + 1, 1, i, m, [CODE_B, v]);
          relax(i + 1, 0, i, m, [SHIFT, v]);
        } else {
          relax(i + 1, 1, i, m, [CODE_B, v]);
        }
      }
      if (isDigitPair(text, i)) {
        const v = Number(text.slice(i, i + 2));
        if (m === 2) relax(i + 2, 2, i, m, [v]);
        else relax(i + 2, 2, i, m, [CODE_C, v]);
      }
    }
  }

  let bestM = 0;
  for (let m = 1; m < 3; m++) if (dp[n][m] < dp[n][bestM]) bestM = m;
  if (dp[n][bestM] >= INF) throw new Error("UNENCODABLE_CHARACTER");

  const chunks = [];
  let ci = n;
  let cm = bestM;
  while (ci >= 0 && prev[ci][cm]) {
    const step = prev[ci][cm];
    chunks.push(step.emit);
    ci = step.fromI;
    cm = step.fromM;
  }
  const codewords = chunks.reverse().flat();
  let sum = codewords[0];
  for (let k = 1; k < codewords.length; k++) sum += codewords[k] * k;
  const check = sum % 103;
  const full = [...codewords, check, STOP];

  const bits = [];
  for (const val of full) {
    const pat = CODE128_PATTERNS[val];
    for (let idx = 0; idx < pat.length; idx++) {
      const bit = idx % 2 === 0 ? 1 : 0;
      const w = Number(pat[idx]);
      for (let t = 0; t < w; t++) bits.push(bit);
    }
  }

  return {
    kind: gs1 ? "GS1_128" : "CODE128",
    payload: text,
    codewords: full,
    dataCodewordCount: codewords.length - 1,
    columns: bits.length,
    symbols: { kind: "linear", rows: 1, columns: bits.length, bits: Uint8Array.from(bits) },
  };
}

// --- Lookup tables for T-distance and Naive decoders ---
const T_TABLE = new Map();
const RAW_TABLE = new Map();
for (let v = 0; v < 106; v++) {
  const w = [...CODE128_PATTERNS[v]].map(Number);
  const tKey = `${w[0] + w[1]},${w[1] + w[2]},${w[2] + w[3]},${w[3] + w[4]}`;
  if (!T_TABLE.has(tKey)) T_TABLE.set(tKey, []);
  T_TABLE.get(tKey).push({ v, w });
  RAW_TABLE.set(CODE128_PATTERNS[v], v);
}

function decodeCodewordsToString(vals) {
  if (!Array.isArray(vals) || vals.length < 3) return null;
  const start = vals[0];
  if (start !== START_A && start !== START_B && start !== START_C) return null;
  const check = vals[vals.length - 1];
  let sum = vals[0];
  for (let i = 1; i < vals.length - 1; i++) sum += vals[i] * i;
  if (sum % 103 !== check) return null;

  let mode = start === START_A ? 0 : start === START_B ? 1 : 2;
  let shiftOnce = false;
  let gs1 = false;
  let out = "";
  for (let i = 1; i < vals.length - 1; i++) {
    const v = vals[i];
    if (i === 1 && v === FNC1) {
      gs1 = true;
      continue;
    }
    if (shiftOnce && v >= 96) return null; // SHIFT must be followed by a data symbol (0..95), not a control code
    if (v === FNC1) {
      out += "\x1d";
      continue;
    }
    if (v === CODE_A && mode !== 0) {
      mode = 0;
      continue;
    }
    if (v === CODE_B && mode !== 1) {
      mode = 1;
      continue;
    }
    if (v === CODE_C && mode !== 2) {
      mode = 2;
      continue;
    }
    if (v === SHIFT && mode !== 2) {
      shiftOnce = true;
      continue;
    }
    if (mode === 2) {
      if (v < 0 || v > 99) return null; // Reject START_A/B/C (103..105) or invalid codewords in Set C
    } else if (v < 0 || v > 95) {
      return null; // ISO/IEC 15417 Table 1: 0..95 are valid data symbols (95 = 0x1F in Set A, 0x7F in Set B)
    }
    const eff = shiftOnce ? (mode === 0 ? 1 : 0) : mode;
    shiftOnce = false;
    if (eff === 2) {
      out += String(v).padStart(2, "0");
    } else if (eff === 1) {
      out += String.fromCharCode(v + 32);
    } else {
      out += String.fromCharCode(v < 64 ? v + 32 : v - 64);
    }
  }
  if (shiftOnce) return null; // Dangling SHIFT at end of symbol is invalid
  return {
    kind: gs1 ? "GS1_128" : "CODE128",
    text: out,
    bytes: new TextEncoder().encode(out),
  };
}

/**
 * Extracts subpixel edge crossings from a 1D luminance/ink scanline.
 * Supports:
 * - binary 0/1 bitmaps (1 = dark bar, 0 = white space)
 * - 0..255 ink-polarity arrays (255 = dark bar, 0 = white space)
 * - 0..255 camera luminance arrays when invertLuminance=true (0 = dark bar, 255 = white background)
 */
function extractSubpixelEdgesFromLine(line, { invertLuminance = false, adaptiveThreshold = true } = {}) {
  const width = line.length;
  if (width < 20) return { edges: [], contrast: 0, threshold: 0 };

  let minV = Infinity;
  let maxV = -Infinity;
  for (let x = 0; x < width; x++) {
    const v = line[x];
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }
  const contrast = maxV - minV;
  if (contrast <= 0) return { edges: [], contrast: 0, threshold: 0 };

  const isBinary = maxV <= 1 && minV >= 0;
  const thr = isBinary
    ? 0.5
    : (adaptiveThreshold ? (minV + maxV) * 0.5 : 127.5);

  const sample = (x) => {
    const raw = line[x];
    if (isBinary) return raw;
    return invertLuminance ? (maxV + minV - raw) : raw;
  };

  const edges = [];
  let state = sample(0) >= thr ? 1 : 0;
  if (state === 1) edges.push(0);
  for (let x = 1; x < width; x++) {
    const prevV = sample(x - 1);
    const curV = sample(x);
    const cur = curV >= thr ? 1 : 0;
    if (cur !== state) {
      const frac = curV === prevV ? 0.5 : (thr - prevV) / (curV - prevV);
      edges.push(x - 1 + Math.max(0, Math.min(1, frac)));
      state = cur;
    }
  }
  if (state === 1) edges.push(width);
  return { edges, contrast, threshold: thr };
}

/**
 * Decodes a Code 128 / GS1-128 symbol from subpixel edge positions using
 * ISO/IEC 15417 ink-spread-invariant T-distances (edge-to-similar-edge).
 * Also scans forward and reverse (handles 180-degree upside-down camera reads)
 * and extracts horizontal span [x0, x1] for quiet-zone / collision verification.
 */
function decodeCode128EdgesTDistance(edges, { allowReverse = true } = {}) {
  const tryOrder = (eArr, reversed) => {
    // Slide over candidate start-of-symbol bar indices so leading/trailing clutter
    // or adjacent quiet-zone noise does not prevent finding a valid Code 128 sequence.
    // Every symbol starts on a rising edge (even index in edges[]).
    for (let startIdx = 0; startIdx + 20 <= eArr.length; startIdx += 2) {
      const startE = eArr.slice(startIdx, startIdx + 7);
      const startCwW = startE[6] - startE[0];
      if (!(startCwW > 0)) continue;
      const startMod = startCwW / 11;
      const st1 = Math.round((startE[2] - startE[0]) / startMod);
      const st2 = Math.round((startE[3] - startE[1]) / startMod);
      const st3 = Math.round((startE[4] - startE[2]) / startMod);
      const st4 = Math.round((startE[5] - startE[3]) / startMod);
      const startCands = T_TABLE.get(`${st1},${st2},${st3},${st4}`);
      if (!startCands) continue;
      const startCode = startCands.find((c) => c.v === START_A || c.v === START_B || c.v === START_C);
      if (!startCode) continue;

      const vals = [startCode.v];
      let prevMod = startMod;
      let idx = startIdx + 6;
      let foundStop = false;
      let endEdgeIdx = -1;

      while (idx + 7 < eArr.length) {
        // First check if current position is Stop pattern (7 runs -> 8 edges): T=[5,6,4,2,2]
        const stopW6 = eArr[idx + 6] - eArr[idx];
        if (stopW6 > 0) {
          const stopMod = stopW6 / 11;
          if (stopMod >= prevMod * 0.55 && stopMod <= prevMod * 1.8) {
            const stopT = [0, 1, 2, 3, 4]
              .map((j) => Math.round((eArr[idx + j + 2] - eArr[idx + j]) / stopMod))
              .join(",");
            const termBar = eArr[idx + 7] - eArr[idx + 6];
            if (stopT === "5,6,4,2,2" && termBar >= stopMod * 0.8 && termBar <= stopMod * 3.8 && vals.length >= 3) {
              const decoded = decodeCodewordsToString(vals);
              if (decoded) {
                foundStop = true;
                endEdgeIdx = idx + 7;
                return {
                  ...decoded,
                  reversed,
                  x0: Math.min(eArr[startIdx], eArr[endEdgeIdx]),
                  x1: Math.max(eArr[startIdx], eArr[endEdgeIdx]),
                  estimatedModulePx: Number(prevMod.toFixed(3)),
                  decoder: "t-distance",
                };
              }
            }
          }
        }

        // Otherwise decode next 11-module codeword
        const e = eArr.slice(idx, idx + 7);
        const cwW = e[6] - e[0];
        if (!(cwW > 0)) break;
        const mod = cwW / 11;
        if (mod < prevMod * 0.55 || mod > prevMod * 1.8) break;
        const t1 = Math.round((e[2] - e[0]) / mod);
        const t2 = Math.round((e[3] - e[1]) / mod);
        const t3 = Math.round((e[4] - e[2]) / mod);
        const t4 = Math.round((e[5] - e[3]) / mod);
        const candidates = T_TABLE.get(`${t1},${t2},${t3},${t4}`);
        if (!candidates) break;
        if (candidates.length === 1) {
          vals.push(candidates[0].v);
        } else {
          const bSum = ((e[1] - e[0]) + (e[3] - e[2]) + (e[5] - e[4])) / mod;
          let best = candidates[0];
          let bestDist = Infinity;
          for (const cand of candidates) {
            const candBSum = cand.w[0] + cand.w[2] + cand.w[4];
            const dist = Math.abs(bSum - candBSum);
            if (dist < bestDist) {
              bestDist = dist;
              best = cand;
            }
          }
          vals.push(best.v);
        }
        prevMod = prevMod * 0.7 + mod * 0.3;
        idx += 6;
      }
      if (foundStop) break;
    }
    return null;
  };

  // Strict exact-span decode fast path (used by BQA pre-print gate & quiet-zone checks)
  const exactCheck = (eArr, reversed) => {
    if (eArr.length < 20 || (eArr.length - 8) % 6 !== 0) return null;
    const numCw = (eArr.length - 8) / 6;
    const vals = [];
    let modSum = 0;
    for (let c = 0; c < numCw; c++) {
      const e = eArr.slice(c * 6, c * 6 + 7);
      const mod = (e[6] - e[0]) / 11;
      if (!(mod > 0)) return null;
      modSum += mod;
      const t1 = Math.round((e[2] - e[0]) / mod);
      const t2 = Math.round((e[3] - e[1]) / mod);
      const t3 = Math.round((e[4] - e[2]) / mod);
      const t4 = Math.round((e[5] - e[3]) / mod);
      const candidates = T_TABLE.get(`${t1},${t2},${t3},${t4}`);
      if (!candidates) return null;
      if (candidates.length === 1) {
        vals.push(candidates[0].v);
      } else {
        const bSum = ((e[1] - e[0]) + (e[3] - e[2]) + (e[5] - e[4])) / mod;
        let best = candidates[0];
        let bestDist = Infinity;
        for (const cand of candidates) {
          const candBSum = cand.w[0] + cand.w[2] + cand.w[4];
          const dist = Math.abs(bSum - candBSum);
          if (dist < bestDist) {
            bestDist = dist;
            best = cand;
          }
        }
        vals.push(best.v);
      }
    }
    const stopStart = numCw * 6;
    const stopMod = (eArr[stopStart + 6] - eArr[stopStart]) / 11;
    if (!(stopMod > 0)) return null;
    const stopT = [0, 1, 2, 3, 4]
      .map((j) => Math.round((eArr[stopStart + j + 2] - eArr[stopStart + j]) / stopMod))
      .join(",");
    if (stopT !== "5,6,4,2,2" || eArr[stopStart + 7] <= eArr[stopStart + 6]) return null;
    const decoded = decodeCodewordsToString(vals);
    if (!decoded) return null;
    return {
      ...decoded,
      reversed,
      x0: Math.min(eArr[0], eArr[eArr.length - 1]),
      x1: Math.max(eArr[0], eArr[eArr.length - 1]),
      estimatedModulePx: Number((modSum / numCw).toFixed(3)),
      decoder: "t-distance",
    };
  };

  const exactFwd = exactCheck(edges, false);
  if (exactFwd) return exactFwd;
  const subFwd = tryOrder(edges, false);
  if (subFwd) return subFwd;

  if (allowReverse && edges.length >= 20) {
    const maxX = edges[edges.length - 1];
    const rev = edges.slice().reverse().map((x) => maxX - x);
    const exactRev = exactCheck(rev, true);
    if (exactRev) {
      return { ...exactRev, x0: maxX - exactRev.x1, x1: maxX - exactRev.x0 };
    }
    const subRev = tryOrder(rev, true);
    if (subRev) {
      return { ...subRev, x0: maxX - subRev.x1, x1: maxX - subRev.x0 };
    }
  }
  return null;
}

/**
 * Decodes Code 128 / GS1-128 from a 2D bitmap or grayscale buffer using T-distance.
 * Options:
 * - strictQuietZone: if true (default in pre-print BQA), requires exact quiet-zone cleanliness
 *   without sliding over quiet-zone clutter bars.
 * - invertLuminance: set true for camera frames where black bars = 0 and white paper = 255.
 */
function decodeCode128TDistance(
  bitmap,
  width,
  height,
  { strictQuietZone = true, invertLuminance = false, allowReverse = false, sampleFractions = [0.5, 0.35, 0.65, 0.25, 0.75] } = {},
) {
  for (const frac of sampleFractions) {
    const ry = Math.floor(height * frac);
    if (ry < 0 || ry >= height) continue;
    const row = bitmap.subarray(ry * width, (ry + 1) * width);
    const { edges, contrast } = extractSubpixelEdgesFromLine(row, { invertLuminance, adaptiveThreshold: !strictQuietZone });
    if (strictQuietZone) {
      // Strict mode: check exact edge count so quiet-zone intrusion bars are caught as defects
      if (edges.length < 20 || (edges.length - 8) % 6 !== 0) continue;
      const numCw = (edges.length - 8) / 6;
      const vals = [];
      let ok = true;
      for (let c = 0; c < numCw; c++) {
        const e = edges.slice(c * 6, c * 6 + 7);
        const mod = (e[6] - e[0]) / 11;
        if (!(mod > 0)) { ok = false; break; }
        const t1 = Math.round((e[2] - e[0]) / mod);
        const t2 = Math.round((e[3] - e[1]) / mod);
        const t3 = Math.round((e[4] - e[2]) / mod);
        const t4 = Math.round((e[5] - e[3]) / mod);
        const candidates = T_TABLE.get(`${t1},${t2},${t3},${t4}`);
        if (!candidates) { ok = false; break; }
        if (candidates.length === 1) {
          vals.push(candidates[0].v);
        } else {
          const bSum = ((e[1] - e[0]) + (e[3] - e[2]) + (e[5] - e[4])) / mod;
          let best = candidates[0];
          let bestDist = Infinity;
          for (const cand of candidates) {
            const candBSum = cand.w[0] + cand.w[2] + cand.w[4];
            const dist = Math.abs(bSum - candBSum);
            if (dist < bestDist) { bestDist = dist; best = cand; }
          }
          vals.push(best.v);
        }
      }
      if (!ok) continue;
      const stopStart = numCw * 6;
      const stopMod = (edges[stopStart + 6] - edges[stopStart]) / 11;
      if (!(stopMod > 0)) continue;
      const stopT = [0, 1, 2, 3, 4]
        .map((j) => Math.round((edges[stopStart + j + 2] - edges[stopStart + j]) / stopMod))
        .join(",");
      if (stopT !== "5,6,4,2,2" || edges[stopStart + 7] <= edges[stopStart + 6]) continue;
      const decoded = decodeCodewordsToString(vals);
      if (decoded) {
        return {
          ...decoded,
          rowY: ry,
          x0: edges[0],
          x1: edges[edges.length - 1],
          contrast,
          decoder: "t-distance",
        };
      }
    } else {
      const res = decodeCode128EdgesTDistance(edges, { allowReverse });
      if (res) return { ...res, rowY: ry, contrast };
    }
  }
  return null;
}

/**
 * Independent naive individual bar/space width decoder.
 * Used as the second decoder in pre-print dual-decoder cross-checking
 * and as the baseline control in degradation comparisons.
 */
function decodeCode128Naive(bitmap, width, height, { invertLuminance = false } = {}) {
  const ry = Math.floor(height * 0.5);
  if (ry < 0 || ry >= height) return null;
  const row = bitmap.subarray(ry * width, (ry + 1) * width);
  const { edges } = extractSubpixelEdgesFromLine(row, { invertLuminance, adaptiveThreshold: false });
  if (edges.length < 20 || (edges.length - 8) % 6 !== 0) return null;
  const numCw = (edges.length - 8) / 6;
  const vals = [];
  for (let c = 0; c < numCw; c++) {
    const e = edges.slice(c * 6, c * 6 + 7);
    const mod = (e[6] - e[0]) / 11;
    if (!(mod > 0)) return null;
    let key = "";
    for (let j = 0; j < 6; j++) key += String(Math.round((e[j + 1] - e[j]) / mod));
    const v = RAW_TABLE.get(key);
    if (v === undefined) return null;
    vals.push(v);
  }
  const stopStart = numCw * 6;
  const stopMod = (edges[stopStart + 7] - edges[stopStart]) / 13;
  if (!(stopMod > 0)) return null;
  let stopKey = "";
  for (let j = 0; j < 7; j++) stopKey += String(Math.round((edges[stopStart + j + 1] - edges[stopStart + j]) / stopMod));
  if (stopKey !== CODE128_PATTERNS[STOP]) return null;
  const decoded = decodeCodewordsToString(vals);
  return decoded ? { ...decoded, rowY: ry, decoder: "naive" } : null;
}

// === lib/core/symbologies.mjs ===
/**
 * Additional industrial symbology encoders, decoders, and 2D capacity/ECC planners:
 * - Code 39 (ISO/IEC 16388:2023) with optional Mod-43 check character & integer wide-dot validation
 * - ITF-14 (Interleaved 2 of 5, 14-digit GTIN) with Mod-10 check & 66mm width guard
 * - EAN-13 with Mod-10 check & POS 80% magnification (X >= 0.264 mm) guard
 * - QR Code (ISO/IEC 18004:2024) v1–v6 joint version/ECC optimizer (incl. low-version reserve p warning)
 * - Data Matrix ECC200 (ISO/IEC 16022:2024) square-first symbol planner (10x10..40x40)
 */

// --- 1. Code 39 (ISO/IEC 16388) ---
const CODE39_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-. $/+%";
const CODE39_PATTERNS = Object.freeze({
  "0": "nnnwwnwnn", "1": "wnnwnnnnw", "2": "nnwwnnnnw", "3": "wnwwnnnnn",
  "4": "nnnwwnnnw", "5": "wnnwwnnnn", "6": "nnwwwnnnn", "7": "nnnwnnwnw",
  "8": "wnnwnnwnn", "9": "nnwwnnwnn", "A": "wnnnnwnnw", "B": "nnwnnwnnw",
  "C": "wnwnnwnnn", "D": "nnnnwwnnw", "E": "wnnnwwnnn", "F": "nnwnwwnnn",
  "G": "nnnnnwwnw", "H": "wnnnnwwnn", "I": "nnwnnwwnn", "J": "nnnnwwwnn",
  "K": "wnnnnnnww", "L": "nnwnnnnww", "M": "wnwnnnnwn", "N": "nnnnwnnww",
  "O": "wnnnwnnwn", "P": "nnwnwnnwn", "Q": "nnnnnnwww", "R": "wnnnnnwwn",
  "S": "nnwnnnwwn", "T": "nnnnwnwwn", "U": "wwnnnnnnw", "V": "nwwnnnnnw",
  "W": "wwwnnnnnn", "X": "nwnnwnnnw", "Y": "wwnnwnnnn", "Z": "nwwnwnnnn",
  "-": "nwnnnnwnw", ".": "wwnnnnwnn", " ": "nwwnnnwnn", "$": "nwnwnwnnn",
  "/": "nwnwnnnwn", "+": "nwnnnwnwn", "%": "nnnwnwnwn", "*": "nwnnwnwnn",
});

function computeCode39Mod43(text) {
  let sum = 0;
  for (const ch of text) {
    const idx = CODE39_CHARS.indexOf(ch);
    if (idx < 0) throw new Error(`CODE39_INVALID_CHAR:${ch}`);
    sum += idx;
  }
  return CODE39_CHARS[sum % 43];
}

function encodeCode39(text, { mod43 = false, wideRatio = 3, autoUppercase = false } = {}) {
  if (typeof text !== "string" || text.length === 0) throw new Error("EMPTY_PAYLOAD");
  if (!Number.isInteger(wideRatio) || (wideRatio !== 2 && wideRatio !== 3)) {
    // Only integer 2:1 or 3:1 yields integer-dot bars at arbitrary narrow moduleDots k
    throw new Error("CODE39_NON_INTEGER_WIDE_RATIO");
  }
  const normalized = autoUppercase ? text.toUpperCase() : text;
  for (const ch of normalized) {
    if (!CODE39_PATTERNS[ch] || ch === "*") throw new Error(`CODE39_INVALID_CHAR:${ch}`);
  }
  const payloadWithCheck = mod43 ? normalized + computeCode39Mod43(normalized) : normalized;
  const full = `*${payloadWithCheck}*`;
  const bits = [];
  for (let i = 0; i < full.length; i++) {
    const pat = CODE39_PATTERNS[full[i]];
    for (let j = 0; j < pat.length; j++) {
      const bit = j % 2 === 0 ? 1 : 0;
      const w = pat[j] === "w" ? wideRatio : 1;
      for (let t = 0; t < w; t++) bits.push(bit);
    }
    if (i < full.length - 1) bits.push(0); // inter-character 1X gap
  }
  return {
    kind: "CODE39",
    payload: normalized,
    encodedText: payloadWithCheck,
    mod43,
    wideRatio,
    columns: bits.length,
    symbols: { kind: "linear", rows: 1, columns: bits.length, bits: Uint8Array.from(bits) },
  };
}

// --- 2. ITF-14 (Interleaved 2 of 5, 14-digit GTIN) ---
const ITF_PATTERNS = Object.freeze([
  "nnwwn", "wnnnw", "nwnnw", "wwnnn", "nnwnw",
  "wnwnn", "nwwnn", "nnnww", "wnnwn", "nwnwn",
]);

function encodeItf14(digits, { wideRatio = 3 } = {}) {
  if (typeof digits !== "string" || !/^\d{14}$/.test(digits)) {
    throw new Error("ITF14_FORMAT_ERROR");
  }
  if (!verifyGs1Mod10(digits)) throw new Error("ITF14_CHECK_DIGIT_ERROR");
  if (!Number.isInteger(wideRatio) || (wideRatio !== 2 && wideRatio !== 3)) {
    throw new Error("ITF14_NON_INTEGER_WIDE_RATIO");
  }
  const bits = [];
  // Start: 1010
  bits.push(1, 0, 1, 0);
  for (let i = 0; i < digits.length; i += 2) {
    const pBar = ITF_PATTERNS[digits.charCodeAt(i) - 48];
    const pSpc = ITF_PATTERNS[digits.charCodeAt(i + 1) - 48];
    for (let j = 0; j < 5; j++) {
      const bw = pBar[j] === "w" ? wideRatio : 1;
      const sw = pSpc[j] === "w" ? wideRatio : 1;
      for (let t = 0; t < bw; t++) bits.push(1);
      for (let t = 0; t < sw; t++) bits.push(0);
    }
  }
  // Stop: wide bar + narrow space + narrow bar
  for (let t = 0; t < wideRatio; t++) bits.push(1);
  bits.push(0, 1);
  return {
    kind: "ITF14",
    payload: digits,
    wideRatio,
    columns: bits.length,
    symbols: { kind: "linear", rows: 1, columns: bits.length, bits: Uint8Array.from(bits) },
  };
}

// --- 3. EAN-13 (ISO/IEC 15420) ---
const EAN_L = ["0001101","0011001","0010011","0111101","0100011","0110001","0101111","0111011","0110111","0001011"];
const EAN_G = ["0100111","0110011","0011011","0100001","0011101","0111001","0000101","0010001","0001001","0010111"];
const EAN_R = ["1110010","1100110","1101100","1000010","1011100","1001110","1010000","1000100","1001000","1110100"];
const EAN_PARITY = ["LLLLLL","LLGLGG","LLGGLG","LLGGGL","LGLLGG","LGGLLG","LGGGLL","LGLGLG","LGLGGL","LGGLGL"];

function encodeEan13(digits) {
  if (typeof digits !== "string" || !/^\d{13}$/.test(digits)) {
    throw new Error("EAN13_FORMAT_ERROR");
  }
  if (!verifyGs1Mod10(digits)) throw new Error("EAN13_CHECK_DIGIT_ERROR");
  const first = digits.charCodeAt(0) - 48;
  const parity = EAN_PARITY[first];
  let seq = "101";
  for (let i = 1; i <= 6; i++) {
    const d = digits.charCodeAt(i) - 48;
    seq += parity[i - 1] === "L" ? EAN_L[d] : EAN_G[d];
  }
  seq += "01010";
  for (let i = 7; i <= 12; i++) {
    seq += EAN_R[digits.charCodeAt(i) - 48];
  }
  seq += "101";
  return {
    kind: "EAN13",
    payload: digits,
    columns: seq.length, // always 95 modules (+11 left +7 right QZ = 113X)
    quietLeftModules: 11,
    quietRightModules: 7,
    symbols: { kind: "linear", rows: 1, columns: seq.length, bits: Uint8Array.from(seq, (c) => Number(c)) },
  };
}

// --- Independent 1D Round-Trip Decoders for Code 39, ITF-14, and EAN-13 ---

const CODE39_REV = new Map(Object.entries(CODE39_PATTERNS).map(([ch, pat]) => [pat, ch]));

function decodeCode39(bitmap, width, height, { mod43 = false } = {}) {
  const ry = Math.floor(height * 0.5);
  if (ry < 0 || ry >= height) return null;
  const { edges } = extractSubpixelEdgesFromLine(bitmap.subarray(ry * width, (ry + 1) * width), { adaptiveThreshold: false });
  // Each char has 9 elements + 1 gap (except last char) -> 10*k edges
  if (edges.length < 30 || edges.length % 10 !== 0) return null;
  const widths = [];
  for (let i = 0; i < edges.length - 1; i++) widths.push(edges[i + 1] - edges[i]);
  const numChars = edges.length / 10;
  let out = "";
  for (let c = 0; c < numChars; c++) {
    const seg = widths.slice(c * 10, c * 10 + 9);
    const mn = Math.min(...seg);
    const mx = Math.max(...seg);
    const thr = (mn + mx) / 2;
    const pat = seg.map((w) => (w >= thr ? "w" : "n")).join("");
    const ch = CODE39_REV.get(pat);
    if (!ch) return null;
    out += ch;
  }
  if (!out.startsWith("*") || !out.endsWith("*") || out.length < 3) return null;
  let body = out.slice(1, -1);
  if (mod43) {
    if (body.length < 2) return null;
    const check = body[body.length - 1];
    body = body.slice(0, -1);
    if (computeCode39Mod43(body) !== check) return null;
  }
  return { kind: "CODE39", text: body, bytes: new TextEncoder().encode(body), decoder: "bqa-code39-verifier" };
}

const ITF_REV = new Map(ITF_PATTERNS.map((pat, idx) => [pat, String(idx)]));

function decodeItf14(bitmap, width, height) {
  const ry = Math.floor(height * 0.5);
  if (ry < 0 || ry >= height) return null;
  const { edges } = extractSubpixelEdgesFromLine(bitmap.subarray(ry * width, (ry + 1) * width), { adaptiveThreshold: false });
  // Start (4) + 7 pairs * 10 (70) + Stop (3) = 77 runs -> 78 edges
  if (edges.length !== 78) return null;
  const widths = [];
  for (let i = 0; i < edges.length - 1; i++) widths.push(edges[i + 1] - edges[i]);
  const mn = Math.min(...widths);
  const mx = Math.max(...widths);
  const thr = (mn + mx) / 2;
  const cls = widths.map((w) => (w >= thr ? "w" : "n"));
  if (cls.slice(0, 4).join("") !== "nnnn" || cls.slice(-3).join("") !== "wnn") return null;
  let digits = "";
  for (let p = 0; p < 7; p++) {
    const off = 4 + p * 10;
    const barPat = [0, 2, 4, 6, 8].map((j) => cls[off + j]).join("");
    const spcPat = [1, 3, 5, 7, 9].map((j) => cls[off + j]).join("");
    const d1 = ITF_REV.get(barPat);
    const d2 = ITF_REV.get(spcPat);
    if (d1 === undefined || d2 === undefined) return null;
    digits += d1 + d2;
  }
  if (!verifyGs1Mod10(digits)) return null;
  return { kind: "ITF14", text: digits, bytes: new TextEncoder().encode(digits), decoder: "bqa-itf14-verifier" };
}

const EAN_L_REV = new Map(EAN_L.map((p, d) => [p, d]));
const EAN_G_REV = new Map(EAN_G.map((p, d) => [p, d]));
const EAN_R_REV = new Map(EAN_R.map((p, d) => [p, d]));
const EAN_PARITY_REV = new Map(EAN_PARITY.map((p, d) => [p, String(d)]));

function decodeEan13(bitmap, width, height) {
  const ry = Math.floor(height * 0.5);
  if (ry < 0 || ry >= height) return null;
  const { edges } = extractSubpixelEdgesFromLine(bitmap.subarray(ry * width, (ry + 1) * width), { adaptiveThreshold: false });
  if (edges.length !== 60) return null; // 59 runs = 60 edges
  const totalW = edges[59] - edges[0];
  const mod = totalW / 95;
  if (!(mod > 0)) return null;
  let seq = "";
  for (let i = 0; i < 59; i++) {
    const bit = i % 2 === 0 ? "1" : "0";
    const cnt = Math.round((edges[i + 1] - edges[i]) / mod);
    if (cnt < 1 || cnt > 4) return null;
    seq += bit.repeat(cnt);
  }
  if (seq.length !== 95 || !seq.startsWith("101") || seq.slice(45, 50) !== "01010" || !seq.endsWith("101")) return null;
  let parity = "";
  let leftDigits = "";
  for (let i = 0; i < 6; i++) {
    const seg = seq.slice(3 + i * 7, 3 + (i + 1) * 7);
    if (EAN_L_REV.has(seg)) { parity += "L"; leftDigits += EAN_L_REV.get(seg); }
    else if (EAN_G_REV.has(seg)) { parity += "G"; leftDigits += EAN_G_REV.get(seg); }
    else return null;
  }
  const first = EAN_PARITY_REV.get(parity);
  if (first === undefined) return null;
  let rightDigits = "";
  for (let i = 0; i < 6; i++) {
    const seg = seq.slice(50 + i * 7, 50 + (i + 1) * 7);
    if (!EAN_R_REV.has(seg)) return null;
    rightDigits += EAN_R_REV.get(seg);
  }
  const full = first + leftDigits + rightDigits;
  if (!verifyGs1Mod10(full)) return null;
  return { kind: "EAN13", text: full, bytes: new TextEncoder().encode(full), decoder: "bqa-ean13-verifier" };
}

/**
 * Evaluates EAN-13 POS magnification compliance (GS1 SST 1: 80%..200%, nominal X = 0.330 mm).
 * Explicitly catches 203 dpi 2-dot (0.250 mm = 75.8%) and 300 dpi 3-dot (0.254 mm = 77.0%).
 */
function evaluateEan13PosCompliance(dotsPerMm, moduleDots) {
  const xMm = moduleDots / dotsPerMm;
  const magPct = (xMm / 0.330) * 100;
  const totalWidthMm = 113 * xMm;
  const compliant = xMm + 1e-9 >= 0.264 && xMm - 1e-9 <= 0.660;
  return {
    dotsPerMm,
    moduleDots,
    xMm: Number(xMm.toFixed(4)),
    magnificationPct: Number(magPct.toFixed(1)),
    totalWidthMm: Number(totalWidthMm.toFixed(2)),
    compliant,
    reason: compliant ? "OK" : (xMm < 0.264 ? "EAN13_BELOW_POS_80PCT_MIN" : "EAN13_ABOVE_POS_200PCT_MAX"),
  };
}

// --- 4. QR Code (ISO/IEC 18004:2024) v1–v6 Byte-Mode Joint Version/ECC Planner ---
const QR_BYTE_CAPACITY = Object.freeze([
  // version, modules, byte caps [L, M, Q, H], low-version reserve p [L, M, Q, H]
  { version: 1, modules: 21, cap: { L: 17, M: 14, Q: 11, H: 7 }, reserveP: { L: 3, M: 2, Q: 1, H: 1 } },
  { version: 2, modules: 25, cap: { L: 32, M: 26, Q: 20, H: 14 }, reserveP: { L: 2, M: 0, Q: 0, H: 0 } },
  { version: 3, modules: 29, cap: { L: 53, M: 42, Q: 32, H: 24 }, reserveP: { L: 1, M: 0, Q: 0, H: 0 } },
  { version: 4, modules: 33, cap: { L: 78, M: 62, Q: 46, H: 34 }, reserveP: { L: 0, M: 0, Q: 0, H: 0 } },
  { version: 5, modules: 37, cap: { L: 106, M: 84, Q: 60, H: 44 }, reserveP: { L: 0, M: 0, Q: 0, H: 0 } },
  { version: 6, modules: 41, cap: { L: 134, M: 106, Q: 74, H: 58 }, reserveP: { L: 0, M: 0, Q: 0, H: 0 } },
]);

/**
 * Jointly optimizes QR version and ECC level (L/M/Q/H) without shrinking X below minXmm.
 * Selects the highest ECC level that fits the label at >= minDots with full 4X quiet zone.
 */
function planQrSymbol({ payloadBytes, dotsPerMm, usableWmm, usableHmm, minXmm = 0.250, maxXmm = 0.625, preferredEccOrder = ["Q", "M", "H", "L"] }) {
  const usableMin = Math.min(usableWmm, usableHmm);
  const kMin = Math.max(1, Math.ceil(minXmm * dotsPerMm - 1e-9));
  const kMax = Math.floor(maxXmm * dotsPerMm + 1e-9);
  const candidates = [];

  for (const ecc of preferredEccOrder) {
    const row = QR_BYTE_CAPACITY.find((r) => r.cap[ecc] >= payloadBytes);
    if (!row) continue;
    const totalMod = row.modules + 8; // 4X quiet zone on all 4 sides
    let bestK = 0;
    for (let k = kMin; k <= kMax; k++) {
      const sizeMm = (totalMod * k) / dotsPerMm;
      if (sizeMm <= usableMin + 1e-9) bestK = k;
    }
    if (bestK > 0) {
      candidates.push({
        symbology: "QR",
        version: row.version,
        ecc,
        modules: row.modules,
        quietModules: 4,
        moduleDots: bestK,
        xMm: Number((bestK / dotsPerMm).toFixed(4)),
        outerSizeMm: Number(((totalMod * bestK) / dotsPerMm).toFixed(2)),
        iso18004ReserveP: row.reserveP[ecc],
      });
    }
  }
  return candidates[0] ?? null;
}

// --- 5. Data Matrix ECC200 (ISO/IEC 16022:2024) Square-First Planner ---
const DM_SQUARE_SPECS = Object.freeze([
  { size: 10, dataCw: 3, asciiCap: 3, digitCap: 6, base256Cap: 1 },
  { size: 12, dataCw: 5, asciiCap: 5, digitCap: 10, base256Cap: 3 },
  { size: 14, dataCw: 8, asciiCap: 8, digitCap: 16, base256Cap: 6 },
  { size: 16, dataCw: 12, asciiCap: 12, digitCap: 24, base256Cap: 10 },
  { size: 18, dataCw: 18, asciiCap: 18, digitCap: 36, base256Cap: 16 },
  { size: 20, dataCw: 22, asciiCap: 22, digitCap: 44, base256Cap: 20 },
  { size: 22, dataCw: 30, asciiCap: 30, digitCap: 60, base256Cap: 28 },
  { size: 24, dataCw: 36, asciiCap: 36, digitCap: 72, base256Cap: 34 },
  { size: 26, dataCw: 44, asciiCap: 44, digitCap: 88, base256Cap: 42 },
  { size: 32, dataCw: 62, asciiCap: 62, digitCap: 124, base256Cap: 60 },
  { size: 36, dataCw: 86, asciiCap: 86, digitCap: 172, base256Cap: 84 },
  { size: 40, dataCw: 114, asciiCap: 114, digitCap: 228, base256Cap: 112 },
]);

function planDataMatrixSymbol({ payload, dotsPerMm, usableWmm, usableHmm, minXmm = 0.250, maxXmm = 0.625, gs1 = false }) {
  const usableMin = Math.min(usableWmm, usableHmm);
  const isDigits = /^\d+$/.test(payload);
  const isAscii = /^[\x00-\x7f]*$/.test(payload);
  const overhead = gs1 ? 1 : 0; // leading FNC1 codeword
  const kMin = Math.max(1, Math.ceil(minXmm * dotsPerMm - 1e-9));
  const kMax = Math.floor(maxXmm * dotsPerMm + 1e-9);
  if (kMin > kMax) return null;

  const spec = DM_SQUARE_SPECS.find((s) => {
    const availCw = s.dataCw - overhead;
    if (isDigits) return availCw * 2 >= payload.length;
    if (isAscii) return availCw >= payload.length;
    return s.base256Cap - overhead >= new TextEncoder().encode(payload).length;
  });
  if (!spec) return null;

  const totalMod = spec.size + 2; // 1X quiet zone on all 4 sides
  // Pick target k >= 3 dots when available, else largest valid k that fits
  let chosenK = 0;
  for (let k = kMin; k <= kMax; k++) {
    const outer = (totalMod * k) / dotsPerMm;
    if (outer <= usableMin + 1e-9) {
      if (chosenK === 0 || (chosenK < 3 && k <= 3) || (k >= 3 && k <= 4)) chosenK = k;
    }
  }
  if (!chosenK) return null;
  return {
    symbology: gs1 ? "GS1_DATAMATRIX" : "DATAMATRIX",
    rows: spec.size,
    columns: spec.size,
    quietModules: 1,
    moduleDots: chosenK,
    xMm: Number((chosenK / dotsPerMm).toFixed(4)),
    outerSizeMm: Number(((totalMod * chosenK) / dotsPerMm).toFixed(2)),
    dataCodewords: spec.dataCw,
  };
}

// === lib/core/qr.mjs ===
/**
 * Pure Zero-Dependency ISO/IEC 18004:2024 QR Code Encoder (Versions 1–10, Byte Mode, ECC L/M/Q/H)
 * and Independent Structural + GF(256) Reed-Solomon Syndrome Verifier.
 *
 * Implements:
 * - GF(2^8) arithmetic modulo 0x11D (x^8 + x^4 + x^3 + x^2 + 1)
 * - Exact ISO 18004 Version 1–10 block splitting & interleaving
 * - Finder patterns, separators, timing patterns, dark module, alignment patterns (v2–v10)
 * - All 8 ISO mask patterns scored with exact 4-rule penalty (N1+N2+N3+N4)
 * - BCH(15,5) masked format info + BCH(18,6) version info (v7–v10)
 * - Independent bitmap-level QR verifier (`verifyQrBitmap`) checking 1:1:3:1:1 finders,
 *   timing track, format BCH, unmasking, RS syndromes === 0, and byte payload round-trip.
 */

// --- GF(256) with primitive polynomial 0x11D ---
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
}

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(ecCount) {
  let poly = [1];
  for (let i = 0; i < ecCount; i++) {
    const next = new Array(poly.length + 1).fill(0);
    const root = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], root);
    }
    poly = next;
  }
  return poly;
}

function rsEncodeBlock(data, ecCount) {
  const gen = rsGeneratorPoly(ecCount);
  const rem = new Uint8Array(ecCount);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ rem[0];
    for (let j = 0; j < ecCount - 1; j++) rem[j] = rem[j + 1];
    rem[ecCount - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecCount; j++) rem[j] ^= gfMul(gen[j + 1], factor);
    }
  }
  return rem;
}

function rsSyndromesZero(codewords, ecCount) {
  for (let i = 0; i < ecCount; i++) {
    const root = GF_EXP[i];
    let acc = 0;
    for (let j = 0; j < codewords.length; j++) {
      acc = gfMul(acc, root) ^ codewords[j];
    }
    if (acc !== 0) return false;
  }
  return true;
}

// ISO/IEC 18004 Table 9 — Versions 1..10: [ecPerBlock, [[g1Blocks, g1Data], [g2Blocks, g2Data]?]]
const QR_BLOCKS = {
  1:  { L: [7,  [[1, 19]]],         M: [10, [[1, 16]]],          Q: [13, [[1, 13]]],          H: [17, [[1, 9]]] },
  2:  { L: [10, [[1, 34]]],         M: [16, [[1, 28]]],          Q: [22, [[1, 22]]],          H: [28, [[1, 16]]] },
  3:  { L: [15, [[1, 55]]],         M: [26, [[1, 44]]],          Q: [18, [[2, 17]]],          H: [22, [[2, 13]]] },
  4:  { L: [20, [[1, 80]]],         M: [18, [[2, 32]]],          Q: [26, [[2, 24]]],          H: [16, [[4, 9]]] },
  5:  { L: [26, [[1, 108]]],        M: [24, [[2, 43]]],          Q: [18, [[2, 15], [2, 16]]], H: [22, [[2, 11], [2, 12]]] },
  6:  { L: [18, [[2, 68]]],         M: [16, [[4, 27]]],          Q: [24, [[4, 19]]],          H: [28, [[4, 15]]] },
  7:  { L: [20, [[2, 78]]],         M: [18, [[4, 31]]],          Q: [18, [[2, 14], [4, 15]]], H: [26, [[4, 13], [1, 14]]] },
  8:  { L: [24, [[2, 97]]],         M: [22, [[2, 38], [2, 39]]], Q: [22, [[4, 18], [2, 19]]], H: [26, [[4, 14], [2, 15]]] },
  9:  { L: [30, [[2, 116]]],        M: [22, [[3, 36], [2, 37]]], Q: [20, [[4, 16], [4, 17]]], H: [24, [[4, 12], [4, 13]]] },
  10: { L: [18, [[2, 68], [2, 69]]], M: [26, [[4, 43], [1, 44]]], Q: [24, [[6, 19], [2, 20]]], H: [28, [[6, 15], [2, 16]]] },
};

const ALIGNMENT_POS = {
  1: [],
  2: [6, 18],
  3: [6, 22],
  4: [6, 26],
  5: [6, 30],
  6: [6, 34],
  7: [6, 22, 38],
  8: [6, 24, 42],
  9: [6, 26, 46],
  10: [6, 28, 50],
};

const ECC_FORMAT_BITS = { L: 0b01, M: 0b00, Q: 0b11, H: 0b10 };
const FORMAT_BITS_TO_ECC = { 0b01: "L", 0b00: "M", 0b11: "Q", 0b10: "H" };

function computeFormatBits(ecc, mask) {
  const data = (ECC_FORMAT_BITS[ecc] << 3) | mask;
  let rem = data << 10;
  for (let i = 4; i >= 0; i--) {
    if (rem & (1 << (i + 10))) rem ^= 0x537 << i;
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function computeVersionBits(version) {
  let rem = version << 12;
  for (let i = 5; i >= 0; i--) {
    if (rem & (1 << (i + 12))) rem ^= 0x1f25 << i;
  }
  return (version << 12) | rem;
}

function totalDataCodewords(version, ecc) {
  const [, groups] = QR_BLOCKS[version][ecc];
  let sum = 0;
  for (const [cnt, dcw] of groups) sum += cnt * dcw;
  return sum;
}

function buildFunctionGrid(version) {
  const size = 21 + 4 * (version - 1);
  const modules = new Uint8Array(size * size);
  const isFunc = new Uint8Array(size * size);
  const setFunc = (r, c, v) => {
    if (r >= 0 && r < size && c >= 0 && c < size) {
      modules[r * size + c] = v ? 1 : 0;
      isFunc[r * size + c] = 1;
    }
  };

  // 3 Finder patterns + 1-module separators
  const drawFinder = (r0, c0) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = r0 + dr, c = c0 + dc;
        if (r < 0 || r >= size || c < 0 || c >= size) continue;
        const on =
          (dr >= 0 && dr <= 6 && (dc === 0 || dc === 6)) ||
          (dc >= 0 && dc <= 6 && (dr === 0 || dr === 6)) ||
          (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4);
        setFunc(r, c, on ? 1 : 0);
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    setFunc(6, i, i % 2 === 0 ? 1 : 0);
    setFunc(i, 6, i % 2 === 0 ? 1 : 0);
  }

  // Alignment patterns (v2..v10) — skip ONLY the 3 finder corners, NOT timing-line intersections (v7..v10!)
  const pos = ALIGNMENT_POS[version];
  for (const r of pos) {
    for (const c of pos) {
      if ((r <= 8 && c <= 8) || (r <= 8 && c >= size - 9) || (r >= size - 9 && c <= 8)) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const d = Math.max(Math.abs(dr), Math.abs(dc));
          setFunc(r + dr, c + dc, d !== 1 ? 1 : 0);
        }
      }
    }
  }

  // Reserve format info strips + fixed dark module
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) { setFunc(8, i, 0); setFunc(i, 8, 0); }
  }
  for (let i = 0; i < 8; i++) setFunc(8, size - 1 - i, 0);
  for (let i = 0; i < 7; i++) setFunc(size - 1 - i, 8, 0);
  setFunc(size - 8, 8, 1); // Always-dark module (4*v + 9, 8)

  // Reserve version info areas (v7..v10)
  if (version >= 7) {
    const vBits = computeVersionBits(version);
    for (let i = 0; i < 18; i++) {
      const bit = (vBits >>> i) & 1;
      const a = Math.floor(i / 3);
      const b = size - 11 + (i % 3);
      setFunc(a, b, bit);
      setFunc(b, a, bit);
    }
  }

  return { size, modules, isFunc };
}

function writeFormatInfo(modules, size, ecc, mask) {
  const bits = computeFormatBits(ecc, mask);
  // Top-left copy
  for (let i = 0; i <= 5; i++) modules[8 * size + i] = (bits >>> (14 - i)) & 1;
  modules[8 * size + 7] = (bits >>> 8) & 1;
  modules[8 * size + 8] = (bits >>> 7) & 1;
  modules[7 * size + 8] = (bits >>> 6) & 1;
  for (let i = 0; i <= 5; i++) modules[(5 - i) * size + 8] = (bits >>> (5 - i)) & 1;

  // Bottom-left & top-right copy
  for (let i = 0; i < 7; i++) modules[(size - 1 - i) * size + 8] = (bits >>> (14 - i)) & 1;
  for (let i = 0; i < 8; i++) modules[8 * size + (size - 8 + i)] = (bits >>> (7 - i)) & 1;
}

function maskBit(mask, r, c) {
  switch (mask) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return false;
  }
}

function computePenalty(modules, size) {
  let pen = 0;
  // Rule 1: 5+ consecutive same-color modules in rows/cols
  for (let r = 0; r < size; r++) {
    let run = 1;
    for (let c = 1; c < size; c++) {
      if (modules[r * size + c] === modules[r * size + c - 1]) {
        run++;
        if (run === 5) pen += 3;
        else if (run > 5) pen += 1;
      } else run = 1;
    }
  }
  for (let c = 0; c < size; c++) {
    let run = 1;
    for (let r = 1; r < size; r++) {
      if (modules[r * size + c] === modules[(r - 1) * size + c]) {
        run++;
        if (run === 5) pen += 3;
        else if (run > 5) pen += 1;
      } else run = 1;
    }
  }
  // Rule 2: 2x2 blocks
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const v = modules[r * size + c];
      if (v === modules[r * size + c + 1] && v === modules[(r + 1) * size + c] && v === modules[(r + 1) * size + c + 1]) {
        pen += 3;
      }
    }
  }
  // Rule 3: finder-like 1:1:3:1:1 with 4 light modules on either side
  const patA = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0];
  const patB = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1];
  for (let r = 0; r < size; r++) {
    for (let c = 0; c <= size - 11; c++) {
      let mA = true, mB = true;
      for (let k = 0; k < 11; k++) {
        const v = modules[r * size + c + k];
        if (v !== patA[k]) mA = false;
        if (v !== patB[k]) mB = false;
      }
      if (mA || mB) pen += 40;
    }
  }
  for (let c = 0; c < size; c++) {
    for (let r = 0; r <= size - 11; r++) {
      let mA = true, mB = true;
      for (let k = 0; k < 11; k++) {
        const v = modules[(r + k) * size + c];
        if (v !== patA[k]) mA = false;
        if (v !== patB[k]) mB = false;
      }
      if (mA || mB) pen += 40;
    }
  }
  // Rule 4: dark/light balance
  let dark = 0;
  for (let i = 0; i < modules.length; i++) dark += modules[i];
  const pct = (dark * 100) / modules.length;
  pen += Math.floor(Math.abs(pct - 50) / 5) * 10;
  return pen;
}

/**
 * Encodes UTF-8 string (or Uint8Array) into an ISO/IEC 18004:2024 QR Code symbol (Versions 1–10).
 */
function encodeQrCode(payload, { ecc = "M", minVersion = 1, maxVersion = 10 } = {}) {
  if (!["L", "M", "Q", "H"].includes(ecc)) throw new Error(`QR_INVALID_ECC:${ecc}`);
  const bytes = payload instanceof Uint8Array ? payload : new TextEncoder().encode(String(payload ?? ""));
  if (bytes.length === 0) throw new Error("EMPTY_PAYLOAD");

  // Select smallest version in [minVersion..maxVersion] fitting Byte mode header + payload
  let version = 0;
  for (let v = Math.max(1, minVersion); v <= Math.min(10, maxVersion); v++) {
    const countBits = v <= 9 ? 8 : 16;
    const availBits = totalDataCodewords(v, ecc) * 8;
    if (4 + countBits + bytes.length * 8 <= availBits) {
      version = v;
      break;
    }
  }
  if (!version) throw new Error("QR_PAYLOAD_TOO_LARGE_FOR_V1_V10");

  // Build bit stream: Byte mode (0100) + length + bytes + terminator + pad bytes (0xEC, 0x11)
  const totalDc = totalDataCodewords(version, ecc);
  const bits = [];
  const pushBits = (val, n) => {
    for (let i = n - 1; i >= 0; i--) bits.push((val >>> i) & 1);
  };
  pushBits(0b0100, 4);
  pushBits(bytes.length, version <= 9 ? 8 : 16);
  for (const b of bytes) pushBits(b, 8);
  const maxBits = totalDc * 8;
  const term = Math.min(4, maxBits - bits.length);
  for (let i = 0; i < term; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const dataCw = [];
  for (let i = 0; i < bits.length; i += 8) {
    let v = 0;
    for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j];
    dataCw.push(v);
  }
  const padBytes = [0xec, 0x11];
  for (let p = 0; dataCw.length < totalDc; p++) dataCw.push(padBytes[p % 2]);

  // Split into RS blocks and interleave
  const [ecPerBlock, groups] = QR_BLOCKS[version][ecc];
  const dataBlocks = [];
  const ecBlocks = [];
  let off = 0;
  for (const [blkCount, dcLen] of groups) {
    for (let b = 0; b < blkCount; b++) {
      const blk = dataCw.slice(off, off + dcLen);
      off += dcLen;
      dataBlocks.push(blk);
      ecBlocks.push(rsEncodeBlock(blk, ecPerBlock));
    }
  }
  const interleaved = [];
  const maxDcLen = Math.max(...dataBlocks.map((b) => b.length));
  for (let i = 0; i < maxDcLen; i++) {
    for (const blk of dataBlocks) if (i < blk.length) interleaved.push(blk[i]);
  }
  for (let i = 0; i < ecPerBlock; i++) {
    for (const blk of ecBlocks) interleaved.push(blk[i]);
  }

  // Place data bits into zig-zag columns
  const { size, modules: base, isFunc } = buildFunctionGrid(version);
  let bitIdx = 0;
  const totalStreamBits = interleaved.length * 8;
  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < size; step++) {
      const r = upward ? size - 1 - step : step;
      for (let dx = 0; dx < 2; dx++) {
        const c = right - dx;
        if (!isFunc[r * size + c]) {
          let bit = 0;
          if (bitIdx < totalStreamBits) {
            bit = (interleaved[bitIdx >> 3] >>> (7 - (bitIdx & 7))) & 1;
            bitIdx++;
          }
          base[r * size + c] = bit;
        }
      }
    }
    upward = !upward;
  }

  // Evaluate all 8 masks and choose lowest ISO penalty
  let bestMask = 0;
  let bestPen = Infinity;
  let bestModules = null;
  for (let m = 0; m < 8; m++) {
    const cand = base.slice();
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (!isFunc[r * size + c] && maskBit(m, r, c)) cand[r * size + c] ^= 1;
      }
    }
    writeFormatInfo(cand, size, ecc, m);
    const pen = computePenalty(cand, size);
    if (pen < bestPen) {
      bestPen = pen;
      bestMask = m;
      bestModules = cand;
    }
  }

  return {
    kind: "QR",
    payload: payload instanceof Uint8Array ? new TextDecoder().decode(payload) : String(payload),
    version,
    ecc,
    mask: bestMask,
    quietModules: 4,
    rows: size,
    columns: size,
    symbols: { kind: "matrix", rows: size, columns: size, bits: bestModules },
  };
}

/**
 * Independent QR Code bitmap verifier for pre-print BQA approval.
 * Detects symbol bounds from rendered 1-bit/grayscale bitmap, estimates module size k,
 * checks all 3 finder patterns & timing track, decodes format BCH, unmasks data,
 * verifies ALL Reed-Solomon block syndromes === 0, and recovers exact payload bytes.
 */
function verifyQrBitmap(bitmap, width, height) {
  const maxV = bitmap.reduce((a, b) => (b > a ? b : a), 0);
  const thr = maxV > 1 ? 127.5 : 0.5;
  let minX = width, maxX = -1, minY = height, maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (bitmap[y * width + x] >= thr) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX <= minX || maxY <= minY) return null;
  const spanW = maxX - minX + 1;
  const spanH = maxY - minY + 1;
  if (Math.abs(spanW - spanH) > 2) return null;

  // Measure top-left finder top border (7 modules wide) to determine exact module size k
  let run = 0;
  for (let x = minX; x <= maxX; x++) {
    if (bitmap[minY * width + x] >= thr) run++;
    else break;
  }
  const k = Math.round(run / 7);
  if (k <= 0) return null;
  const size = Math.round(spanW / k);
  if (size < 21 || (size - 21) % 4 !== 0) return null;
  const version = (size - 21) / 4 + 1;
  if (!QR_BLOCKS[version]) return null;

  // Sample module centers
  const grid = new Uint8Array(size * size);
  for (let r = 0; r < size; r++) {
    const sy = Math.min(height - 1, Math.floor(minY + (r + 0.5) * k));
    for (let c = 0; c < size; c++) {
      const sx = Math.min(width - 1, Math.floor(minX + (c + 0.5) * k));
      grid[r * size + c] = bitmap[sy * width + sx] >= thr ? 1 : 0;
    }
  }

  // Verify all three 7x7 finder patterns + 1-module white separators
  const checkFinder = (r0, c0) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = r0 + dr, c = c0 + dc;
        if (r < 0 || r >= size || c < 0 || c >= size) continue;
        const expected =
          (dr >= 0 && dr <= 6 && (dc === 0 || dc === 6)) ||
          (dc >= 0 && dc <= 6 && (dr === 0 || dr === 6)) ||
          (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4) ? 1 : 0;
        if (grid[r * size + c] !== expected) return false;
      }
    }
    return true;
  };
  if (!checkFinder(0, 0) || !checkFinder(0, size - 7) || !checkFinder(size - 7, 0)) return null;

  // Verify timing patterns & dark module
  for (let i = 8; i < size - 8; i++) {
    if (grid[6 * size + i] !== (i % 2 === 0 ? 1 : 0)) return null;
    if (grid[i * size + 6] !== (i % 2 === 0 ? 1 : 0)) return null;
  }
  if (grid[(size - 8) * size + 8] !== 1) return null;

  // Verify version info BCH copies on versions 7..10
  if (version >= 7) {
    const expectedV = computeVersionBits(version);
    for (let i = 0; i < 18; i++) {
      const bit = (expectedV >>> i) & 1;
      const a = Math.floor(i / 3);
      const b = size - 11 + (i % 3);
      if (grid[a * size + b] !== bit || grid[b * size + a] !== bit) return null;
    }
  }

  // Read BOTH format info copies and verify exact BCH match & mutual agreement
  let fmt = 0;
  const fmtCoords = [
    [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
    [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8],
  ];
  for (const [r, c] of fmtCoords) fmt = (fmt << 1) | grid[r * size + c];
  let fmt2 = 0;
  for (let i = 0; i < 7; i++) fmt2 = (fmt2 << 1) | grid[(size - 1 - i) * size + 8];
  for (let i = 0; i < 8; i++) fmt2 = (fmt2 << 1) | grid[8 * size + (size - 8 + i)];
  const unmaskedFmt = fmt ^ 0x5412;
  const eccCode = (unmaskedFmt >>> 13) & 0b11;
  const mask = (unmaskedFmt >>> 10) & 0b111;
  const ecc = FORMAT_BITS_TO_ECC[eccCode];
  if (!ecc || computeFormatBits(ecc, mask) !== fmt || fmt2 !== fmt) return null;

  // Unmask & read interleaved codewords
  const { isFunc } = buildFunctionGrid(version);
  const rawBits = [];
  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < size; step++) {
      const r = upward ? size - 1 - step : step;
      for (let dx = 0; dx < 2; dx++) {
        const c = right - dx;
        if (!isFunc[r * size + c]) {
          let bit = grid[r * size + c];
          if (maskBit(mask, r, c)) bit ^= 1;
          rawBits.push(bit);
        }
      }
    }
    upward = !upward;
  }
  const [ecPerBlock, groups] = QR_BLOCKS[version][ecc];
  const blockDefs = [];
  for (const [cnt, dcLen] of groups) {
    for (let i = 0; i < cnt; i++) blockDefs.push(dcLen);
  }
  const totalCw = blockDefs.reduce((a, b) => a + b + ecPerBlock, 0);
  if (rawBits.length < totalCw * 8) return null;

  const cw = new Uint8Array(totalCw);
  for (let i = 0; i < totalCw; i++) {
    let v = 0;
    for (let j = 0; j < 8; j++) v = (v << 1) | rawBits[i * 8 + j];
    cw[i] = v;
  }

  // De-interleave & verify RS syndromes === 0 on every block
  const dataBlocks = blockDefs.map(() => []);
  const ecBlocks = blockDefs.map(() => []);
  let idx = 0;
  const maxDcLen = Math.max(...blockDefs);
  for (let i = 0; i < maxDcLen; i++) {
    for (let b = 0; b < blockDefs.length; b++) {
      if (i < blockDefs[b]) dataBlocks[b].push(cw[idx++]);
    }
  }
  for (let i = 0; i < ecPerBlock; i++) {
    for (let b = 0; b < blockDefs.length; b++) ecBlocks[b].push(cw[idx++]);
  }
  for (let b = 0; b < blockDefs.length; b++) {
    if (!rsSyndromesZero([...dataBlocks[b], ...ecBlocks[b]], ecPerBlock)) return null;
  }

  // Decode Byte-mode payload
  const stream = dataBlocks.flat();
  const sBits = [];
  for (const byte of stream) {
    for (let i = 7; i >= 0; i--) sBits.push((byte >>> i) & 1);
  }
  const readBits = (pos, len) => {
    let v = 0;
    for (let i = 0; i < len; i++) v = (v << 1) | sBits[pos + i];
    return v;
  };
  if (readBits(0, 4) !== 0b0100) return null;
  const countBits = version <= 9 ? 8 : 16;
  const byteLen = readBits(4, countBits);
  let pos = 4 + countBits;
  if (pos + byteLen * 8 > sBits.length) return null;
  const outBytes = new Uint8Array(byteLen);
  for (let i = 0; i < byteLen; i++) {
    outBytes[i] = readBits(pos, 8);
    pos += 8;
  }
  return {
    kind: "QR",
    version,
    ecc,
    mask,
    bytes: outBytes,
    text: new TextDecoder().decode(outBytes),
    decoder: "bqa-qr-rs-verifier",
  };
}

// === lib/core/datamatrix.mjs ===
/**
 * Pure Zero-Dependency ISO/IEC 16022:2024 Data Matrix ECC200 Encoder (Square 10x10..44x44, incl. GS1 FNC1)
 * and Independent Structural + GF(256) Reed-Solomon Syndrome Verifier.
 *
 * Implements:
 * - GF(2^8) arithmetic modulo 0x12D (x^8 + x^5 + x^3 + x^2 + 1 = 301)
 * - ASCII / 2-digit pair compression / GS1 FNC1 (codeword 232) / 253-state randomized padding
 * - Exact ISO/IEC 16022 Annex F Utah module placement & corner cases 1–4
 * - Multi-region alignment L-finder & alternating clock tracks (1x1 regions up to 24x24, 2x2 regions for 32x32..44x44)
 * - Independent bitmap-level verifier (`verifyDataMatrixBitmap`) confirming L-finder, clock tracks,
 *   Utah un-mapping, RS syndromes === 0, and exact payload round-trip.
 */

// --- GF(256) with ISO/IEC 16022 primitive polynomial 0x12D (301) ---
const DM_EXP = new Uint8Array(512);
const DM_LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    DM_EXP[i] = x;
    DM_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x12d;
  }
  for (let i = 255; i < 512; i++) DM_EXP[i] = DM_EXP[i - 255];
}

function dmMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return DM_EXP[DM_LOG[a] + DM_LOG[b]];
}

// ISO/IEC 16022 RS generator polynomial starts at root alpha^1 (NOT alpha^0!)
function dmRsGenerator(ecCount) {
  let poly = [1];
  for (let i = 1; i <= ecCount; i++) {
    const next = new Array(poly.length + 1).fill(0);
    const root = DM_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= dmMul(poly[j], root);
    }
    poly = next;
  }
  return poly;
}

function dmRsEncode(data, ecCount) {
  const gen = dmRsGenerator(ecCount);
  const rem = new Uint8Array(ecCount);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ rem[0];
    for (let j = 0; j < ecCount - 1; j++) rem[j] = rem[j + 1];
    rem[ecCount - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecCount; j++) rem[j] ^= dmMul(gen[j + 1], factor);
    }
  }
  return rem;
}

function dmRsSyndromesZero(codewords, ecCount) {
  for (let i = 1; i <= ecCount; i++) {
    const root = DM_EXP[i];
    let acc = 0;
    for (let j = 0; j < codewords.length; j++) {
      acc = dmMul(acc, root) ^ codewords[j];
    }
    if (acc !== 0) return false;
  }
  return true;
}

// Square ECC200 symbol table (ISO/IEC 16022 Table 7)
const DM_SIZES = Object.freeze([
  { size: 10, regionRows: 8,  regionCols: 8,  regions: 1, dataCw: 3,   ecCw: 5,  blocks: 1 },
  { size: 12, regionRows: 10, regionCols: 10, regions: 1, dataCw: 5,   ecCw: 7,  blocks: 1 },
  { size: 14, regionRows: 12, regionCols: 12, regions: 1, dataCw: 8,   ecCw: 10, blocks: 1 },
  { size: 16, regionRows: 14, regionCols: 14, regions: 1, dataCw: 12,  ecCw: 12, blocks: 1 },
  { size: 18, regionRows: 16, regionCols: 16, regions: 1, dataCw: 18,  ecCw: 14, blocks: 1 },
  { size: 20, regionRows: 18, regionCols: 18, regions: 1, dataCw: 22,  ecCw: 18, blocks: 1 },
  { size: 22, regionRows: 20, regionCols: 20, regions: 1, dataCw: 30,  ecCw: 20, blocks: 1 },
  { size: 24, regionRows: 22, regionCols: 22, regions: 1, dataCw: 36,  ecCw: 24, blocks: 1 },
  { size: 26, regionRows: 24, regionCols: 24, regions: 1, dataCw: 44,  ecCw: 28, blocks: 1 },
  { size: 32, regionRows: 14, regionCols: 14, regions: 2, dataCw: 62,  ecCw: 36, blocks: 1 },
  { size: 36, regionRows: 16, regionCols: 16, regions: 2, dataCw: 86,  ecCw: 42, blocks: 1 },
  { size: 40, regionRows: 18, regionCols: 18, regions: 2, dataCw: 114, ecCw: 48, blocks: 1 },
  { size: 44, regionRows: 20, regionCols: 20, regions: 2, dataCw: 144, ecCw: 56, blocks: 1 },
]);

/** Encodes ASCII/GS1 payload into Data Matrix ECC200 ASCII-mode codewords (with 2-digit pair packing) */
function encodeDmAsciiCodewords(text, gs1) {
  const cw = [];
  if (gs1) cw.push(232); // FNC1
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (gs1 && ch === "\x1d") {
      cw.push(232);
      continue;
    }
    const c = text.charCodeAt(i);
    if (c > 127) throw new Error(`DM_NON_ASCII_CHAR:${c}`);
    if (i + 1 < text.length && c >= 48 && c <= 57) {
      const c2 = text.charCodeAt(i + 1);
      if (c2 >= 48 && c2 <= 57) {
        cw.push(130 + (c - 48) * 10 + (c2 - 48));
        i++;
        continue;
      }
    }
    cw.push(c + 1);
  }
  return cw;
}

function decodeDmAsciiCodewords(cw) {
  let gs1 = false;
  let out = "";
  for (let i = 0; i < cw.length; i++) {
    const v = cw[i];
    if (v === 129) break; // PAD codeword
    if (v === 232) {
      if (i === 0) gs1 = true;
      else out += "\x1d";
    } else if (v >= 1 && v <= 128) {
      out += String.fromCharCode(v - 1);
    } else if (v >= 130 && v <= 229) {
      out += String(v - 130).padStart(2, "0");
    } else {
      return null;
    }
  }
  return { kind: gs1 ? "GS1_DATAMATRIX" : "DATAMATRIX", text: out, bytes: new TextEncoder().encode(out) };
}

/** ISO/IEC 16022 Annex F Utah placement coordinates generator (for both encode & decode) */
function buildPlacementMap(nrow, ncol) {
  // Each cell gets { cwIndex, bitPos } (bitPos 0 = MSB (1<<7), 7 = LSB (1<<0)) or null (fixed corner)
  const map = new Array(nrow * ncol).fill(null);
  const visited = new Uint8Array(nrow * ncol);

  const placeBit = (row, col, cwIndex, bitPos) => {
    if (row < 0) {
      row += nrow;
      col += 4 - ((nrow + 4) % 8);
    }
    if (col < 0) {
      col += ncol;
      row += 4 - ((ncol + 4) % 8);
    }
    map[row * ncol + col] = { cwIndex, bitPos };
    visited[row * ncol + col] = 1;
  };

  const utah = (row, col, cwIndex) => {
    placeBit(row - 2, col - 2, cwIndex, 0);
    placeBit(row - 2, col - 1, cwIndex, 1);
    placeBit(row - 1, col - 2, cwIndex, 2);
    placeBit(row - 1, col - 1, cwIndex, 3);
    placeBit(row - 1, col,     cwIndex, 4);
    placeBit(row,     col - 2, cwIndex, 5);
    placeBit(row,     col - 1, cwIndex, 6);
    placeBit(row,     col,     cwIndex, 7);
  };

  const corner1 = (cwIndex) => {
    placeBit(nrow - 1, 0, cwIndex, 0);
    placeBit(nrow - 1, 1, cwIndex, 1);
    placeBit(nrow - 1, 2, cwIndex, 2);
    placeBit(0, ncol - 2, cwIndex, 3);
    placeBit(0, ncol - 1, cwIndex, 4);
    placeBit(1, ncol - 1, cwIndex, 5);
    placeBit(2, ncol - 1, cwIndex, 6);
    placeBit(3, ncol - 1, cwIndex, 7);
  };
  const corner2 = (cwIndex) => {
    placeBit(nrow - 3, 0, cwIndex, 0);
    placeBit(nrow - 2, 0, cwIndex, 1);
    placeBit(nrow - 1, 0, cwIndex, 2);
    placeBit(0, ncol - 4, cwIndex, 3);
    placeBit(0, ncol - 3, cwIndex, 4);
    placeBit(0, ncol - 2, cwIndex, 5);
    placeBit(0, ncol - 1, cwIndex, 6);
    placeBit(1, ncol - 1, cwIndex, 7);
  };
  const corner3 = (cwIndex) => {
    placeBit(nrow - 3, 0, cwIndex, 0);
    placeBit(nrow - 2, 0, cwIndex, 1);
    placeBit(nrow - 1, 0, cwIndex, 2);
    placeBit(0, ncol - 2, cwIndex, 3);
    placeBit(0, ncol - 1, cwIndex, 4);
    placeBit(1, ncol - 1, cwIndex, 5);
    placeBit(2, ncol - 1, cwIndex, 6);
    placeBit(3, ncol - 1, cwIndex, 7);
  };
  const corner4 = (cwIndex) => {
    placeBit(nrow - 1, 0, cwIndex, 0);
    placeBit(nrow - 1, ncol - 1, cwIndex, 1);
    placeBit(0, ncol - 3, cwIndex, 2);
    placeBit(0, ncol - 2, cwIndex, 3);
    placeBit(0, ncol - 1, cwIndex, 4);
    placeBit(1, ncol - 3, cwIndex, 5);
    placeBit(1, ncol - 2, cwIndex, 6);
    placeBit(1, ncol - 1, cwIndex, 7);
  };

  let cwIdx = 0;
  let row = 4;
  let col = 0;
  do {
    if (row === nrow && col === 0) corner1(cwIdx++);
    if (row === nrow - 2 && col === 0 && ncol % 4 !== 0) corner2(cwIdx++);
    if (row === nrow - 2 && col === 0 && ncol % 8 === 4) corner3(cwIdx++);
    if (row === nrow + 4 && col === 2 && ncol % 8 === 0) corner4(cwIdx++);
    do {
      if (row < nrow && col >= 0 && !visited[row * ncol + col]) utah(row, col, cwIdx++);
      row -= 2;
      col += 2;
    } while (row >= 0 && col < ncol);
    row += 1;
    col += 3;
    do {
      if (row >= 0 && col < ncol && !visited[row * ncol + col]) utah(row, col, cwIdx++);
      row += 2;
      col -= 2;
    } while (row < nrow && col >= 0);
    row += 3;
    col += 1;
  } while (row < nrow || col < ncol);

  // Any remaining unassigned bottom-right 2x2 corner cells receive fixed diagonal pattern
  const fixedOnes = [];
  if (!visited[(nrow - 1) * ncol + (ncol - 1)]) {
    fixedOnes.push((nrow - 1) * ncol + (ncol - 1));
    fixedOnes.push((nrow - 2) * ncol + (ncol - 2));
  }
  return { map, fixedOnes, totalPlacedCw: cwIdx };
}

/**
 * Encodes an ASCII / GS1 string into a standard square ISO/IEC 16022:2024 Data Matrix ECC200 symbol.
 */
function encodeDataMatrix(payload, { gs1 = false } = {}) {
  if (typeof payload !== "string" || payload.length === 0) throw new Error("EMPTY_PAYLOAD");
  const dataCw = encodeDmAsciiCodewords(payload, gs1);
  const spec = DM_SIZES.find((s) => s.dataCw >= dataCw.length);
  if (!spec) throw new Error("DM_PAYLOAD_TOO_LARGE_FOR_44X44");

  // ISO/IEC 16022 253-state randomized padding
  const padded = dataCw.slice();
  if (padded.length < spec.dataCw) padded.push(129);
  while (padded.length < spec.dataCw) {
    const pos = padded.length + 1;
    const pseudo = ((149 * pos) % 253) + 1;
    const val = 129 + pseudo;
    padded.push(val <= 254 ? val : val - 254);
  }

  const ec = dmRsEncode(padded, spec.ecCw);
  const fullCw = new Uint8Array(spec.dataCw + spec.ecCw);
  fullCw.set(padded, 0);
  fullCw.set(ec, spec.dataCw);

  const nrow = spec.regionRows * spec.regions;
  const ncol = spec.regionCols * spec.regions;
  const { map, fixedOnes } = buildPlacementMap(nrow, ncol);

  const dataGrid = new Uint8Array(nrow * ncol);
  for (let i = 0; i < map.length; i++) {
    const entry = map[i];
    if (entry) {
      dataGrid[i] = (fullCw[entry.cwIndex] >>> (7 - entry.bitPos)) & 1;
    }
  }
  for (const idx of fixedOnes) dataGrid[idx] = 1;

  // Assemble full symbol with L-finder (solid bottom + solid left) and alternating clock tracks (top + right) per region
  const S = spec.size;
  const bits = new Uint8Array(S * S);
  const regW = spec.regionCols + 2;
  const regH = spec.regionRows + 2;

  for (let rr = 0; rr < spec.regions; rr++) {
    for (let rc = 0; rc < spec.regions; rc++) {
      const y0 = rr * regH;
      const x0 = rc * regW;
      // Top clock track (alternating 1, 0, 1, 0, ...) & solid bottom L-bar
      for (let x = 0; x < regW; x++) {
        bits[y0 * S + (x0 + x)] = x % 2 === 0 ? 1 : 0;
        bits[(y0 + regH - 1) * S + (x0 + x)] = 1;
      }
      // Solid left L-bar & right clock track (alternating 0, 1, 0, 1, ... from top so bottom-right corner is 1)
      for (let y = 0; y < regH; y++) {
        bits[(y0 + y) * S + x0] = 1;
        bits[(y0 + y) * S + (x0 + regW - 1)] = y % 2 === 1 ? 1 : 0;
      }
      // Copy inner data region
      for (let dy = 0; dy < spec.regionRows; dy++) {
        for (let dx = 0; dx < spec.regionCols; dx++) {
          const srcY = rr * spec.regionRows + dy;
          const srcX = rc * spec.regionCols + dx;
          bits[(y0 + 1 + dy) * S + (x0 + 1 + dx)] = dataGrid[srcY * ncol + srcX];
        }
      }
    }
  }

  return {
    kind: gs1 ? "GS1_DATAMATRIX" : "DATAMATRIX",
    payload,
    rows: S,
    columns: S,
    quietModules: 1,
    dataCodewords: spec.dataCw,
    ecCodewords: spec.ecCw,
    symbols: { kind: "matrix", rows: S, columns: S, bits },
  };
}

/**
 * Independent Data Matrix ECC200 bitmap verifier for pre-print BQA approval.
 * Verifies L-finder, alternating clock tracks, un-maps Utah placement,
 * confirms GF(256) RS syndromes === 0, and recovers exact payload bytes.
 */
function verifyDataMatrixBitmap(bitmap, width, height) {
  const maxV = bitmap.reduce((a, b) => (b > a ? b : a), 0);
  const thr = maxV > 1 ? 127.5 : 0.5;
  let minX = width, maxX = -1, minY = height, maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (bitmap[y * width + x] >= thr) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX <= minX || maxY <= minY) return null;
  const spanW = maxX - minX + 1;
  const spanH = maxY - minY + 1;
  if (Math.abs(spanW - spanH) > 2) return null;

  // Measure first dark cell width on top alternating clock track to find module size k
  let run = 0;
  for (let x = minX; x <= maxX; x++) {
    if (bitmap[minY * width + x] >= thr) run++;
    else break;
  }
  const k = run;
  if (k <= 0) return null;
  const S = Math.round(spanW / k);
  const spec = DM_SIZES.find((s) => s.size === S);
  if (!spec) return null;

  // Sample module centers
  const grid = new Uint8Array(S * S);
  for (let r = 0; r < S; r++) {
    const sy = Math.min(height - 1, Math.floor(minY + (r + 0.5) * k));
    for (let c = 0; c < S; c++) {
      const sx = Math.min(width - 1, Math.floor(minX + (c + 0.5) * k));
      grid[r * S + c] = bitmap[sy * width + sx] >= thr ? 1 : 0;
    }
  }

  // Verify L-finder & top/right clock tracks on every region
  const regW = spec.regionCols + 2;
  const regH = spec.regionRows + 2;
  const nrow = spec.regionRows * spec.regions;
  const ncol = spec.regionCols * spec.regions;
  const dataGrid = new Uint8Array(nrow * ncol);

  for (let rr = 0; rr < spec.regions; rr++) {
    for (let rc = 0; rc < spec.regions; rc++) {
      const y0 = rr * regH;
      const x0 = rc * regW;
      for (let x = 0; x < regW; x++) {
        if (grid[y0 * S + (x0 + x)] !== (x % 2 === 0 ? 1 : 0)) return null;
        if (grid[(y0 + regH - 1) * S + (x0 + x)] !== 1) return null;
      }
      for (let y = 0; y < regH; y++) {
        if (grid[(y0 + y) * S + x0] !== 1) return null;
        if (grid[(y0 + y) * S + (x0 + regW - 1)] !== (y % 2 === 1 ? 1 : 0)) return null;
      }
      for (let dy = 0; dy < spec.regionRows; dy++) {
        for (let dx = 0; dx < spec.regionCols; dx++) {
          dataGrid[(rr * spec.regionRows + dy) * ncol + (rc * spec.regionCols + dx)] =
            grid[(y0 + 1 + dy) * S + (x0 + 1 + dx)];
        }
      }
    }
  }

  // Un-map Utah cells to full codewords
  const { map } = buildPlacementMap(nrow, ncol);
  const fullCw = new Uint8Array(spec.dataCw + spec.ecCw);
  for (let i = 0; i < map.length; i++) {
    const entry = map[i];
    if (entry && dataGrid[i]) {
      fullCw[entry.cwIndex] |= 1 << (7 - entry.bitPos);
    }
  }
  if (!dmRsSyndromesZero(fullCw, spec.ecCw)) return null;

  const decoded = decodeDmAsciiCodewords(fullCw.subarray(0, spec.dataCw));
  if (!decoded) return null;
  return {
    ...decoded,
    size: S,
    decoder: "bqa-datamatrix-rs-verifier",
  };
}

// === lib/core/png1bit.mjs ===
/**
 * Pure Zero-Dependency Isomorphic 1-Bit Lossless PNG Encoder (Node.js & Browser).
 *
 * Emits a crisp 1-bit grayscale/indexed PNG (exact hardware dot grid, zero anti-aliasing,
 * zero browser SVG scaling distortion) with physical pHYs chunk encoding real dots/mm!
 *
 * Uses uncompressed zlib stored blocks (RFC 1950/1951) + exact CRC-32 & Adler-32 so it runs
 * identically in Node.js 22 and offline browsers with 0 external dependencies.
 */

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  CRC_TABLE[n] = c >>> 0;
}

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function adler32(bytes) {
  let a = 1;
  let b = 0;
  for (let i = 0; i < bytes.length; i++) {
    a = (a + bytes[i]) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

function zlibStore(raw) {
  const maxBlock = 65535;
  const blocks = [];
  for (let off = 0; off < raw.length; off += maxBlock) {
    const len = Math.min(maxBlock, raw.length - off);
    const isFinal = off + len >= raw.length ? 1 : 0;
    const hdr = new Uint8Array(5);
    hdr[0] = isFinal;
    hdr[1] = len & 0xff;
    hdr[2] = (len >>> 8) & 0xff;
    const nlen = (~len) & 0xffff;
    hdr[3] = nlen & 0xff;
    hdr[4] = (nlen >>> 8) & 0xff;
    blocks.push(hdr, raw.subarray(off, off + len));
  }
  const adler = adler32(raw);
  const totalLen = 2 + blocks.reduce((s, b) => s + b.length, 0) + 4;
  const out = new Uint8Array(totalLen);
  out[0] = 0x78; // CMF: deflate, 32K window
  out[1] = 0x01; // FLG: no dict, check bits valid (0x7801 % 31 === 0)
  let p = 2;
  for (const b of blocks) { out.set(b, p); p += b.length; }
  out[p] = (adler >>> 24) & 0xff;
  out[p + 1] = (adler >>> 16) & 0xff;
  out[p + 2] = (adler >>> 8) & 0xff;
  out[p + 3] = adler & 0xff;
  return out;
}

function pngChunk(typeStr, data) {
  const out = new Uint8Array(12 + data.length);
  const v = new DataView(out.buffer);
  v.setUint32(0, data.length, false);
  for (let i = 0; i < 4; i++) out[4 + i] = typeStr.charCodeAt(i);
  out.set(data, 8);
  v.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)), false);
  return out;
}

/**
 * Encodes a 0=white / 1=black-ink bitmap into an exact 1-bit monochrome PNG with pHYs DPI metadata.
 */
function encode1BitPng(bitmap, width, height, { dotsPerMm = 8.0 } = {}) {
  if (
    !Number.isInteger(width) || width <= 0 ||
    !Number.isInteger(height) || height <= 0 ||
    !Number.isFinite(dotsPerMm) || dotsPerMm <= 0 ||
    !(bitmap instanceof Uint8Array) || bitmap.length !== width * height
  ) {
    throw new Error("INVALID_PNG_BITMAP");
  }
  const rowBytes = Math.ceil(width / 8);
  const raw = new Uint8Array((1 + rowBytes) * height);
  for (let y = 0; y < height; y++) {
    const rowOff = y * (1 + rowBytes);
    raw[rowOff] = 0; // filter type None
    for (let x = 0; x < width; x++) {
      // PNG 1-bit grayscale: 0 = black ink, 1 = white background!
      if (!bitmap[y * width + x]) {
        raw[rowOff + 1 + (x >> 3)] |= 0x80 >> (x & 7);
      }
    }
    // Pad trailing unused bits in last byte with 1 (white)
    const rem = width & 7;
    if (rem !== 0) {
      raw[rowOff + rowBytes] |= (0xff >>> rem);
    }
  }

  // IHDR: bit depth 1, color type 0 (grayscale)
  const ihdr = new Uint8Array(13);
  const iv = new DataView(ihdr.buffer);
  iv.setUint32(0, width, false);
  iv.setUint32(4, height, false);
  ihdr[8] = 1; // bit depth = 1
  ihdr[9] = 0; // color type = grayscale

  // pHYs: physical pixels per meter = round(dotsPerMm * 1000)
  const phys = new Uint8Array(9);
  const pv = new DataView(phys.buffer);
  const ppm = Math.round(dotsPerMm * 1000);
  pv.setUint32(0, ppm, false);
  pv.setUint32(4, ppm, false);
  phys[8] = 1; // unit = meter

  const idat = zlibStore(raw);
  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const c1 = pngChunk("IHDR", ihdr);
  const c2 = pngChunk("pHYs", phys);
  const c3 = pngChunk("IDAT", idat);
  const c4 = pngChunk("IEND", new Uint8Array(0));

  const out = new Uint8Array(sig.length + c1.length + c2.length + c3.length + c4.length);
  let p = 0;
  for (const part of [sig, c1, c2, c3, c4]) { out.set(part, p); p += part.length; }
  return out;
}

function encode1BitPngDataUrl(bitmap, width, height, opts = {}) {
  const bytes = encode1BitPng(bitmap, width, height, opts);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  const b64 = typeof btoa === "function" ? btoa(bin) : Buffer.from(bytes).toString("base64");
  return `data:image/png;base64,${b64}`;
}

// === lib/core/approve.mjs ===
/**
 * 6-Gate Pre-Print Barcode Quality Assurance (BQA) Engine — Full 1D & 2D Edition:
 * Supports ALL 8 industrial symbologies with REAL encoders + independent round-trip verifiers:
 * - 1D: CODE128, GS1_128, CODE39 (Mod-43), ITF14, EAN13
 * - 2D: QR (ISO/IEC 18004:2024), DATAMATRIX & GS1_DATAMATRIX (ISO/IEC 16022:2024 ECC200)
 *
 * Emits pixel-exact 1-bit SVG (`shape-rendering="crispEdges"`), lossless 1-bit PNG data URL
 * (with physical `pHYs` real dots/m metadata), and deterministic SHA-256 artifact sealing.
 */

// --- Pure-JS FIPS 180-4 SHA-256 (isomorphic fallback for file:// / non-secure contexts) ---
const SHA256_K = new Uint32Array([
  0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
  0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
  0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
  0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
  0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
  0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
  0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
  0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2,
]);

function sha256Sync(bytes) {
  const data = bytes instanceof Uint8Array ? bytes : new TextEncoder().encode(String(bytes));
  const bitLenHi = Math.floor((data.length * 8) / 0x100000000);
  const bitLenLo = (data.length * 8) >>> 0;
  const paddedLen = (((data.length + 9 + 63) >> 6) << 6);
  const buf = new Uint8Array(paddedLen);
  buf.set(data);
  buf[data.length] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(paddedLen - 8, bitLenHi, false);
  view.setUint32(paddedLen - 4, bitLenLo, false);

  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
  const w = new Uint32Array(64);

  for (let off = 0; off < paddedLen; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3);
      const s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }
  return [h0, h1, h2, h3, h4, h5, h6, h7].map((v) => v.toString(16).padStart(8, "0")).join("");
}

async function sha256Hex(bytes) {
  const data = bytes instanceof Uint8Array ? bytes : new TextEncoder().encode(String(bytes));
  if (globalThis.crypto?.subtle?.digest) {
    const digest = await globalThis.crypto.subtle.digest("SHA-256", data);
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  }
  return sha256Sync(data);
}

const whole = (v) => Number.isInteger(v) && v > 0;
const MAX_BITMAP_PIXELS = 4_000_000;
const MAX_LABEL_MM = 500;

/**
 * Low-level pre-print approval gate for both 1D linear and 2D matrix symbols.
 */
async function approve(candidate, profile, expectedBytes, decoders) {
  const { symbols: s } = candidate;
  const d = profile.dotsPerMm;
  const k = candidate.moduleDots;
  if (!whole(k) || !whole(s.rows) || !whole(s.columns) ||
      s.bits.length !== s.rows * s.columns ||
      !s.bits.every((v) => v === 0 || v === 1)) {
    throw new Error("INVALID_SYMBOL_GRID");
  }
  if (!Number.isFinite(d) || d <= 0 ||
      !Number.isFinite(profile.labelWmm) || profile.labelWmm <= 0 || profile.labelWmm > MAX_LABEL_MM ||
      !Number.isFinite(profile.labelHmm) || profile.labelHmm <= 0 || profile.labelHmm > MAX_LABEL_MM ||
      !Number.isFinite(profile.marginMm ?? 0) || (profile.marginMm ?? 0) < 0) {
    throw new Error("INVALID_LABEL_SPEC");
  }
  const bwrDots = candidate.bwrDots ?? 0;
  if (bwrDots !== 0) {
    if (!Number.isInteger(bwrDots) || bwrDots < 0 || (bwrDots / k) > 0.20 + 1e-9 || s.kind !== "linear") {
      throw new Error("UNSAFE_BWR_RATIO");
    }
  }
  const x = k / d;
  if (x + 1e-9 < profile.minXmm || x - 1e-9 > profile.maxXmm) {
    throw new Error("X_OUTSIDE_PROFILE");
  }
  const qLMod = profile.quietLeftModules ?? profile.quietModules ?? (s.kind === "linear" ? 10 : 1);
  const qRMod = profile.quietRightModules ?? profile.quietModules ?? (s.kind === "linear" ? 10 : 1);
  if (s.kind === "linear" && (qLMod < 7 || qRMod < 7)) {
    throw new Error("QUIET_ZONE_TOO_SMALL");
  }
  if (s.kind === "matrix" && (qLMod < 1 || qRMod < 1)) {
    throw new Error("QUIET_ZONE_TOO_SMALL");
  }
  if (candidate.kind === "QR" && (qLMod < 4 || qRMod < 4)) {
    throw new Error("QUIET_ZONE_TOO_SMALL");
  }

  const qL = qLMod * k;
  const qR = qRMod * k;
  const qV = s.kind === "linear" ? Math.max(k, 2) : (qLMod * k);
  const w = s.columns * k + qL + qR;
  const barH = candidate.barHeightDots;
  if (s.kind === "linear" && (!whole(barH) || barH < mmToDotsCeil(profile.minBarHmm ?? 0, d))) {
    throw new Error("BAR_HEIGHT");
  }
  const h = (s.kind === "linear" ? barH : s.rows * k) + 2 * qV;
  const outer = mmToDotsCeil(profile.marginMm ?? 0, d);
  if (w + 2 * outer > mmToDotsFloor(profile.labelWmm, d) ||
      h + 2 * outer > mmToDotsFloor(profile.labelHmm, d)) {
    throw new Error("DOES_NOT_FIT");
  }
  if (w * h > MAX_BITMAP_PIXELS) {
    throw new Error("BITMAP_BUDGET_EXCEEDED");
  }

  const bitmap = new Uint8Array(w * h); // 0=white, 1=black ink
  const cellH = s.kind === "linear" ? barH : k;
  for (let r = 0; r < s.rows; r++) {
    let runStart = -1;
    for (let col = 0; col <= s.columns; col++) {
      const on = col < s.columns && s.bits[r * s.columns + col] === 1;
      if (on && runStart < 0) {
        runStart = col;
      } else if (!on && runStart >= 0) {
        const xStart = qL + runStart * k;
        // Apply validated safe software BWR (<=20% of k) strictly to 1D linear bar runs
        const rawWidth = (col - runStart) * k;
        const barWidth = s.kind === "linear" ? Math.max(1, rawWidth - bwrDots) : rawWidth;
        for (let y = qV + r * cellH; y < qV + (r + 1) * cellH; y++) {
          for (let xDot = xStart; xDot < xStart + barWidth; xDot++) {
            bitmap[y * w + xDot] = 1;
          }
        }
        runStart = -1;
      }
    }
  }

  const decoderResults = [];
  if (Array.isArray(decoders) && decoders.length > 0) {
    for (const decode of decoders) {
      const result = await decode(bitmap, w, h);
      if (!result || result.kind !== candidate.kind ||
          result.bytes.length !== expectedBytes.length ||
          result.bytes.some((b, idx) => b !== expectedBytes[idx])) {
        throw new Error("DECODE_MISMATCH");
      }
      decoderResults.push(result.decoder ?? "custom");
    }
  }

  const sha256 = await sha256Hex(bitmap);
  return {
    bitmap,
    widthDots: w,
    heightDots: h,
    quietLeftDots: qL,
    quietRightDots: qR,
    quietVerticalDots: qV,
    moduleDots: k,
    bwrDots,
    xMm: Number(x.toFixed(4)),
    widthMm: Number((w / d).toFixed(4)),
    heightMm: Number((h / d).toFixed(4)),
    quietLeftMm: Number((qL / d).toFixed(4)),
    quietRightMm: Number((qR / d).toFixed(4)),
    sha256,
    decodersVerified: decoderResults,
  };
}

/**
 * Generates a pixel-exact 1-bit SVG with embedded Quiet Zones, physical mm sizing
 * aligned to exact head dots/mm (no 25.4/203 beat-drift), and shape-rendering="crispEdges".
 */
function renderPixelExactSvg(approved, { symbols, dotsPerMm, hriText = "", includeTitle = true } = {}) {
  const { widthDots, heightDots, quietLeftDots, quietVerticalDots, moduleDots, bwrDots = 0 } = approved;
  const widthMm = (widthDots / dotsPerMm).toFixed(4);
  const barH = symbols.kind === "linear" ? (heightDots - 2 * quietVerticalDots) : moduleDots;

  const rects = [];
  for (let r = 0; r < symbols.rows; r++) {
    let runStart = -1;
    for (let col = 0; col <= symbols.columns; col++) {
      const on = col < symbols.columns && symbols.bits[r * symbols.columns + col] === 1;
      if (on && runStart < 0) runStart = col;
      else if (!on && runStart >= 0) {
        const x = quietLeftDots + runStart * moduleDots;
        const y = quietVerticalDots + r * barH;
        const rawW = (col - runStart) * moduleDots;
        const w = symbols.kind === "linear" ? Math.max(1, rawW - bwrDots) : rawW;
        rects.push(`<rect x="${x}" y="${y}" width="${w}" height="${barH}"/>`);
        runStart = -1;
      }
    }
  }
  const escXml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const extraH = hriText ? Math.max(18, Math.round(moduleDots * 6)) : 0;
  const totalH = heightDots + extraH;
  const totalHmm = (totalH / dotsPerMm).toFixed(4);
  const titleTag = includeTitle ? `<title>${escXml(hriText || "BQA Approved Barcode")}</title>` : "";
  const hriTag = hriText
    ? `<text x="${(widthDots / 2).toFixed(1)}" y="${heightDots + Math.round(extraH * 0.78)}" text-anchor="middle" font-family="Consolas,monospace" font-size="${Math.max(11, Math.round(moduleDots * 4.5))}" fill="#000">${escXml(hriText)}</text>`
    : "";

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${widthMm}mm" height="${totalHmm}mm" viewBox="0 0 ${widthDots} ${totalH}" shape-rendering="crispEdges" style="image-rendering:pixelated;background:#fff">${titleTag}<rect width="${widthDots}" height="${totalH}" fill="#fff"/><g fill="#000">${rects.join("")}</g>${hriTag}</svg>`;
}

/**
 * High-level 6-gate BQA validation & approval workflow for ALL 8 1D & 2D symbologies:
 * CODE128, GS1_128, CODE39, ITF14, EAN13, QR, DATAMATRIX, GS1_DATAMATRIX.
 */
async function validateAndApproveLabel({
  payload,
  symbology = "CODE128",
  printerProfileId = "toshiba-bfv4-gs-203",
  labelSpecId = "70x30",
  labelSpec: customLabelSpec = null,
  sstPresetId = null,
  moduleDots = null,
  barHeightMm = null,
  bwrDots = 0,
  qrEcc = "M",
  code39Mod43 = true,
  extraDecoders = [],
  renderSvg = true,
  renderPng = false,
  hriText = null,
} = {}) {
  const printer = getPrinterProfile(printerProfileId);
  const label = customLabelSpec ?? getLabelSpec(labelSpecId);
  const defaultSst = symbology === "QR"
    ? "mes-internal-2d-qr"
    : (symbology === "DATAMATRIX" || symbology === "GS1_DATAMATRIX")
      ? "mes-internal-2d-dm"
      : symbology === "EAN13"
        ? "gs1-sst1-pos-ean13"
        : "mes-internal-1d";
  const sst = getSstPreset(sstPresetId ?? defaultSst);
  const reasonCodes = [];
  let parsedGs1Fields = null;

  if (typeof payload !== "string" || payload.length === 0) {
    return {
      approved: false,
      reasonCodes: ["EMPTY_PAYLOAD"],
      profileVersion: `${printer.id}@${printer.version}`,
      encoderVersion: `mes-barcode-bqa@${BQA_ENGINE_VERSION}`,
      decoderVersions: [],
    };
  }

  // Validate custom labelSpec bounds
  if (!label || !Number.isFinite(label.widthMm) || label.widthMm <= 0 || label.widthMm > MAX_LABEL_MM ||
      !Number.isFinite(label.heightMm) || label.heightMm <= 0 || label.heightMm > MAX_LABEL_MM ||
      !Number.isFinite(label.marginMm ?? 0) || (label.marginMm ?? 0) < 0) {
    return {
      approved: false,
      reasonCodes: ["INVALID_LABEL_SPEC"],
      profileVersion: `${printer.id}@${printer.version}`,
      encoderVersion: `mes-barcode-bqa@${BQA_ENGINE_VERSION}`,
      decoderVersions: [],
    };
  }

  // Gate 1: GS1 grammar validation when GS1 symbology is requested
  const isGs1 = symbology === "GS1_128" || symbology === "GS1_DATAMATRIX";
  if (isGs1) {
    if (/^\][A-Za-z][0-9A-Za-z]/.test(payload)) {
      reasonCodes.push("GS1_AIM_PREFIX_NOT_ALLOWED_IN_ENCODER");
    } else {
      try {
        const gs1 = parseGs1ElementString(payload);
        parsedGs1Fields = gs1.fields;
      } catch (err) {
        reasonCodes.push(err.message);
      }
    }
  }

  // Gate 2: Printer max width & integer dot candidates
  if (label.widthMm > printer.maxPrintWidthMm + 1e-9) {
    reasonCodes.push("LABEL_EXCEEDS_PRINTER_MAX_WIDTH");
  }
  const dotCandidates = validIntegerDotCandidates(printer.dotsPerMm, sst.minXmm, sst.maxXmm);
  if (dotCandidates.length === 0) {
    reasonCodes.push("NO_INTEGER_DOT_CANDIDATE_FOR_PRINTER_AND_SST");
  }

  let chosenK = moduleDots;
  if (chosenK == null) {
    const targetCand = dotCandidates.find((c) => c.xMm >= (sst.targetXmm ?? sst.minXmm) - 1e-9) ?? dotCandidates[0];
    chosenK = targetCand ? targetCand.moduleDots : null;
  } else if (!whole(chosenK)) {
    reasonCodes.push("FRACTIONAL_MODULE_DOTS_BLOCKED");
  }

  if (symbology === "EAN13" && whole(chosenK)) {
    const pos = evaluateEan13PosCompliance(printer.dotsPerMm, chosenK);
    if (!pos.compliant) reasonCodes.push(pos.reason);
  }

  // Gate 3: Encode symbol & attach mandatory independent round-trip decoders
  let encoded = null;
  let decoders = [];
  const decoderNames = [];
  if (reasonCodes.length === 0) {
    try {
      if (symbology === "CODE128" || symbology === "GS1_128") {
        encoded = encodeCode128Optimal(payload, { gs1: symbology === "GS1_128" });
        decoders = [
          async (b, w, h) => decodeCode128TDistance(b, w, h, { strictQuietZone: true }),
          async (b, w, h) => decodeCode128Naive(b, w, h),
          ...extraDecoders,
        ];
        decoderNames.push("bqa-t-distance", "bqa-naive");
      } else if (symbology === "CODE39") {
        encoded = encodeCode39(payload, { mod43: code39Mod43, wideRatio: 3 });
        decoders = [async (b, w, h) => decodeCode39(b, w, h, { mod43: code39Mod43 }), ...extraDecoders];
        decoderNames.push("bqa-code39-verifier");
      } else if (symbology === "ITF14") {
        encoded = encodeItf14(payload, { wideRatio: 3 });
        decoders = [async (b, w, h) => decodeItf14(b, w, h), ...extraDecoders];
        decoderNames.push("bqa-itf14-verifier");
      } else if (symbology === "EAN13") {
        encoded = encodeEan13(payload);
        decoders = [async (b, w, h) => decodeEan13(b, w, h), ...extraDecoders];
        decoderNames.push("bqa-ean13-verifier");
      } else if (symbology === "QR") {
        encoded = encodeQrCode(payload, { ecc: qrEcc });
        decoders = [async (b, w, h) => verifyQrBitmap(b, w, h), ...extraDecoders];
        decoderNames.push("bqa-qr-rs-verifier");
      } else if (symbology === "DATAMATRIX" || symbology === "GS1_DATAMATRIX") {
        encoded = encodeDataMatrix(payload, { gs1: symbology === "GS1_DATAMATRIX" });
        decoders = [async (b, w, h) => verifyDataMatrixBitmap(b, w, h), ...extraDecoders];
        decoderNames.push("bqa-datamatrix-rs-verifier");
      } else {
        reasonCodes.push(`UNSUPPORTED_SYMBOLOGY:${symbology}`);
      }
    } catch (err) {
      reasonCodes.push(err.message);
    }
  }

  const buildFallback = () => {
    if (dotCandidates.length === 0 && sst.applicationTable === 4) {
      const c300 = validIntegerDotCandidates(11.8, sst.minXmm, sst.maxXmm);
      if (c300.length > 0) {
        return {
          action: "ROUTE_TO_300DPI_PRINTER",
          printerProfileId: "toshiba-bfv4-ts-300",
          symbology,
          moduleDots: c300[0].moduleDots,
          xMm: c300[0].xMm,
        };
      }
    }
    const usableW = label.widthMm - 2 * label.marginMm;
    const usableH = label.heightMm - 2 * label.marginMm;
    const isAscii = /^[\x00-\x7f]*$/.test(payload);
    if (!isAscii) {
      const qr = planQrSymbol({
        payloadBytes: new TextEncoder().encode(payload).length,
        dotsPerMm: printer.dotsPerMm,
        usableWmm: usableW,
        usableHmm: usableH,
        minXmm: 0.250,
        maxXmm: 0.625,
      });
      if (qr) return { action: "SWITCH_TO_QR_UTF8", ...qr };
      return null;
    }
    const dm = planDataMatrixSymbol({
      payload,
      dotsPerMm: printer.dotsPerMm,
      usableWmm: usableW,
      usableHmm: usableH,
      minXmm: 0.250,
      maxXmm: 0.625,
      gs1: isGs1,
    });
    if (dm) return { action: "SWITCH_TO_DATAMATRIX_ECC200", ...dm };
    return null;
  };

  if (reasonCodes.length > 0 || !encoded || !whole(chosenK)) {
    return {
      approved: false,
      reasonCodes,
      profileVersion: `${printer.id}@${printer.version}`,
      sstPresetId: sst.id,
      encoderVersion: `mes-barcode-bqa@${BQA_ENGINE_VERSION}`,
      decoderVersions: decoderNames,
      dotCandidates,
      recommendedFallback: buildFallback(),
    };
  }

  const isLinear = encoded.symbols.kind === "linear";
  const effBarHmm = isLinear ? (barHeightMm ?? Math.max(sst.minBarHmm || 12.7, 12.7)) : 0;
  const barHeightDots = isLinear ? mmToDotsCeil(effBarHmm, printer.dotsPerMm) : 0;
  const expectedBytes = new TextEncoder().encode(payload);
  const symQuiet = encoded.quietModules ?? sst.quietModules;
  const profileObj = {
    dotsPerMm: printer.dotsPerMm,
    labelWmm: label.widthMm,
    labelHmm: label.heightMm,
    marginMm: label.marginMm,
    minXmm: sst.minXmm,
    maxXmm: sst.maxXmm,
    quietModules: symQuiet,
    quietLeftModules: encoded.quietLeftModules ?? symQuiet,
    quietRightModules: encoded.quietRightModules ?? symQuiet,
    minBarHmm: isLinear ? sst.minBarHmm : 0,
  };

  try {
    const approved = await approve(
      { kind: encoded.kind, payload, symbols: encoded.symbols, moduleDots: chosenK, barHeightDots, bwrDots },
      profileObj,
      expectedBytes,
      decoders,
    );
    const expectedRawHex = [...expectedBytes].map((b) => b.toString(16).padStart(2, "0")).join("");
    const svg = renderSvg
      ? renderPixelExactSvg(approved, {
          symbols: encoded.symbols,
          dotsPerMm: printer.dotsPerMm,
          hriText: hriText ?? (isLinear ? payload : ""),
        })
      : null;
    const pngDataUrl = renderPng
      ? encode1BitPngDataUrl(approved.bitmap, approved.widthDots, approved.heightDots, { dotsPerMm: printer.dotsPerMm })
      : null;

    return {
      approved: true,
      reasonCodes: [],
      profileVersion: `${printer.id}@${printer.version}`,
      sstPresetId: sst.id,
      encoderVersion: `mes-barcode-bqa@${BQA_ENGINE_VERSION}`,
      decoderVersions: approved.decodersVerified,
      dotCandidates,
      artifact: {
        format: "DOTMAP_1BIT",
        symbology: encoded.kind,
        sha256: approved.sha256,
        moduleDots: approved.moduleDots,
        xMm: approved.xMm,
        widthDots: approved.widthDots,
        heightDots: approved.heightDots,
        widthMm: approved.widthMm,
        heightMm: approved.heightMm,
        quietLeftMm: approved.quietLeftMm,
        quietRightMm: approved.quietRightMm,
        barHeightDots,
        expectedRawHex,
        parsedGs1Fields,
        dataCodewordCount: encoded.dataCodewordCount ?? encoded.dataCodewords ?? null,
        version: encoded.version ?? null,
        ecc: encoded.ecc ?? null,
        svg,
        pngDataUrl,
        bitmap: approved.bitmap,
      },
    };
  } catch (err) {
    return {
      approved: false,
      reasonCodes: [err.message],
      profileVersion: `${printer.id}@${printer.version}`,
      sstPresetId: sst.id,
      encoderVersion: `mes-barcode-bqa@${BQA_ENGINE_VERSION}`,
      decoderVersions: decoderNames,
      dotCandidates,
      recommendedFallback: buildFallback(),
    };
  }
}

/**
 * Audits a rendered DOM/SVG label barcode specification (such as a multi-barcode 70x50 mm
 * rack/product label) for real-world thermal print defects:
 * - Nominal 25.4/203 DPI beat-frequency drift vs physical 8.0 / 11.8 dpmm head pitch
 * - Fractional module dot pitch (e.g. 1.5 dots)
 * - Negative CSS margin Quiet-Zone clipping
 * - Suboptimal unchecked CODE39 when DP-optimal CODE128 fits at wider integer dots
 */
function auditRenderedBarcodeSpec({
  payload,
  symbology = "CODE128",
  viewBoxModules,
  cssWidthMm,
  cssQuietMm = null,
  cssLeftOffsetMm = 0,
  barHeightMm = null,
  printerProfileId = "toshiba-bfv4-gs-203",
  usableWidthMm = 66,
} = {}) {
  const printer = getPrinterProfile(printerProfileId);
  const d = printer.dotsPerMm;
  const issues = [];
  const totalDotsFloat = cssWidthMm * d;
  const dotsPerModuleFloat = viewBoxModules > 0 ? totalDotsFloat / viewBoxModules : 0;
  const nearestIntK = Math.round(dotsPerModuleFloat);
  const totalPhaseDriftDots = Math.abs(totalDotsFloat - viewBoxModules * nearestIntK);

  if (Math.abs(dotsPerModuleFloat - nearestIntK) > 0.05 || nearestIntK < 2) {
    issues.push({
      code: "FRACTIONAL_OR_THIN_MODULE_DOTS",
      severity: "P0",
      detail: `Effective pitch is ${dotsPerModuleFloat.toFixed(4)} dots/module at ${d} dpmm (must be integer >= 2 dots).`,
    });
  } else if (totalPhaseDriftDots > 0.15) {
    issues.push({
      code: "NOMINAL_DPI_BEAT_DRIFT",
      severity: "P0",
      detail: `Width ${cssWidthMm} mm * ${d} dpmm = ${totalDotsFloat.toFixed(3)} dots drifts ${totalPhaseDriftDots.toFixed(3)} dots from exact ${viewBoxModules * nearestIntK} dots (likely 25.4/203 nominal DPI bug).`,
    });
  }

  if (cssLeftOffsetMm < -1e-6) {
    issues.push({
      code: "QUIET_ZONE_CLIPPED_NEGATIVE_MARGIN",
      severity: "P0",
      detail: `Negative left offset (${cssLeftOffsetMm.toFixed(4)} mm) shifts left Quiet Zone past frame boundary.`,
    });
  }

  if (cssQuietMm !== null && nearestIntK > 0) {
    const minQuietMm = (symbology === "QR" ? 4 : symbology === "DATAMATRIX" ? 1 : 10) * (nearestIntK / d);
    if (cssQuietMm + 0.01 < minQuietMm) {
      issues.push({
        code: "QUIET_ZONE_TOO_SMALL",
        severity: "P0",
        detail: `Quiet zone ${cssQuietMm} mm < required ${minQuietMm.toFixed(3)} mm.`,
      });
    }
  }

  if (barHeightMm !== null && ["CODE128", "GS1_128", "CODE39"].includes(symbology) && barHeightMm < 12.7) {
    issues.push({
      code: "BAR_HEIGHT_BELOW_INDUSTRIAL_MIN",
      severity: "P1",
      detail: `Bar height ${barHeightMm.toFixed(2)} mm is below 12.7 mm industrial recommendation.`,
    });
  }

  // Check if CODE39 can be upgraded to wider integer-dot CODE128 DP
  let upgradeOption = null;
  if (symbology === "CODE39" && typeof payload === "string" && payload.length > 0) {
    try {
      const c128 = encodeCode128Optimal(payload);
      const c128TotalMod = c128.columns + 20;
      const maxK = Math.floor((usableWidthMm * d) / c128TotalMod);
      if (maxK > nearestIntK) {
        upgradeOption = {
          symbology: "CODE128",
          moduleDots: Math.min(4, maxK),
          xMm: Number((Math.min(4, maxK) / d).toFixed(4)),
          widthMm: Number(((c128TotalMod * Math.min(4, maxK)) / d).toFixed(4)),
          totalModules: c128TotalMod,
          benefit: `Upgrades ${nearestIntK}-dot unchecked CODE39 (${viewBoxModules} mod) -> ${Math.min(4, maxK)}-dot Mod-103 CODE128 DP (${c128TotalMod} mod, T-distance immune).`,
        };
        issues.push({
          code: "SUBOPTIMAL_CODE39_UPGRADEABLE_TO_CODE128",
          severity: "P1",
          detail: upgradeOption.benefit,
        });
      }
    } catch { /* non-ASCII */ }
  }

  return {
    ok: issues.length === 0,
    printerProfileId,
    dotsPerMm: d,
    totalDotsExact: viewBoxModules * Math.max(2, nearestIntK),
    exactWidthMm: Number(((viewBoxModules * Math.max(2, nearestIntK)) / d).toFixed(4)),
    totalPhaseDriftDots: Number(totalPhaseDriftDots.toFixed(4)),
    issues,
    upgradeOption,
  };
}

// === lib/core/printers.mjs ===
/**
 * Native Thermal Printer Command Generators:
 * 1) TOSHIBA B-FV4 TPCL ([ESC] HD, D, C, XB, RB, SG 1-bit graphic dotmap, XS, WS)
 * 2) ZPL II (^XA, ^BY, ^BC Automatic mode, ^BQ QR, ^BX DataMatrix ECC200, ^XZ)
 *
 * Security & injection guards:
 * - Rejects raw control characters (< 0x20 except GS1 0x1D, and >= 0x7F)
 * - Validates all numeric geometry & copy parameters as finite bounded values (zero "0NaN")
 * - Separates ZPL hex escape indicator (^FH\) from ^BX escape character (_) to prevent _10 -> 0x10 corruption
 * - Escapes ZPL ^, ~, \, >, and literal _ cleanly; rejects ambiguous '>' in TPCL text mode (directing callers to [ESC] SG dotmap)
 */

function assertSafePrinterString(data, { allowGs = true, allowGt = true, label = "data" } = {}) {
  if (typeof data !== "string" || data.length === 0) {
    throw new Error(`PRINTER_EMPTY_${label.toUpperCase()}`);
  }
  for (let i = 0; i < data.length; i++) {
    const c = data.charCodeAt(i);
    if (allowGs && c === 0x1d) continue;
    if (c < 0x20 || c >= 0x7f) {
      throw new Error(`PRINTER_UNSAFE_CONTROL_CHAR:0x${c.toString(16).padStart(2, "0")}`);
    }
    if (!allowGt && c === 0x3e) {
      throw new Error("PRINTER_UNSAFE_ESCAPE_CHAR_GT");
    }
  }
}

function assertPositiveInt(val, name, max = 9999) {
  if (!Number.isInteger(val) || val <= 0 || val > max) {
    throw new Error(`PRINTER_INVALID_${name.toUpperCase()}`);
  }
}

function assertFiniteRange(val, name, min, max) {
  if (typeof val !== "number" || !Number.isFinite(val) || val < min || val > max) {
    throw new Error(`PRINTER_INVALID_${name.toUpperCase()}`);
  }
}

function escapeZplBackslashHex(ch) {
  return `\\${ch.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`;
}

/**
 * Builds TOSHIBA B-FV4 native TPCL 1D Code 128 command packet (terminator LF+NUL).
 * Rejects literal '>' (TPCL Code 128 escape prefix) — use buildTpclGraphicDotmap() for arbitrary payloads.
 */
function buildTpclLabel({
  pitchMm,
  printWidthMm,
  printHeightMm,
  barcodeType = "9", // '9' (Code 128 auto) or 'K' per B-FV4 firmware configuration
  xTenthMm = 40,
  yTenthMm = 30,
  narrowDots = 3,
  heightTenthMm = 130,
  data,
  copies = 1,
  includeHeadCheck = true,
  includeStatusRequest = true,
}) {
  assertFiniteRange(pitchMm, "pitchMm", 5, 999);
  assertFiniteRange(printWidthMm, "printWidthMm", 5, 999);
  assertFiniteRange(printHeightMm, "printHeightMm", 5, 999);
  assertFiniteRange(xTenthMm, "xTenthMm", 0, 9999);
  assertFiniteRange(yTenthMm, "yTenthMm", 0, 9999);
  assertFiniteRange(heightTenthMm, "heightTenthMm", 10, 9999);
  assertPositiveInt(narrowDots, "narrowDots", 99);
  assertPositiveInt(copies, "copies", 9999);
  if (!/^[0-9A-Za-z]$/.test(String(barcodeType))) throw new Error("TPCL_INVALID_BARCODE_TYPE");
  assertSafePrinterString(data, { allowGs: true, allowGt: false, label: "tpcl_data" });

  const ESC = "\x1b";
  const LF_NUL = "\n\0";
  const pad4 = (v) => String(Math.round(v)).padStart(4, "0");
  const pad2 = (v) => String(Math.round(v)).padStart(2, "0");
  const cmds = [];
  if (includeHeadCheck) cmds.push(`${ESC}HD${LF_NUL}`);
  cmds.push(`${ESC}D${pad4(pitchMm * 10)},${pad4(printWidthMm * 10)},${pad4(printHeightMm * 10)}${LF_NUL}`);
  cmds.push(`${ESC}C${LF_NUL}`);
  cmds.push(`${ESC}XB00;${pad4(xTenthMm)},${pad4(yTenthMm)},${barcodeType},1,${pad2(narrowDots)},0,${pad4(heightTenthMm)},+0000000000,000,1,00${LF_NUL}`);
  // Encode embedded 0x1D as TPCL FNC1 escape (>8)
  const tpclData = data.replace(/\x1d/g, ">8");
  cmds.push(`${ESC}RB00;${tpclData}${LF_NUL}`);
  cmds.push(`${ESC}XS;I,${pad4(copies)},0002C5200${LF_NUL}`);
  if (includeStatusRequest) cmds.push(`${ESC}WS${LF_NUL}`);
  return cmds.join("");
}

/**
 * Packs a BQA-approved 1-bit dotmap (0=white, 1=black) into row-major MSB-first bytes
 * and emits a lossless TOSHIBA TPCL [ESC] SG graphic packet (1:1 hardware dot transmission).
 * Immune to firmware symbology quirks, character encoding limits, and Code 128 escape ambiguities.
 */
function buildTpclGraphicDotmap({
  bitmap,
  widthDots,
  heightDots,
  pitchMm,
  printWidthMm,
  printHeightMm,
  xTenthMm = 20,
  yTenthMm = 20,
  copies = 1,
  includeHeadCheck = true,
}) {
  assertPositiveInt(widthDots, "widthDots", 9999);
  assertPositiveInt(heightDots, "heightDots", 9999);
  assertFiniteRange(pitchMm, "pitchMm", 5, 999);
  assertFiniteRange(printWidthMm, "printWidthMm", 5, 999);
  assertFiniteRange(printHeightMm, "printHeightMm", 5, 999);
  assertFiniteRange(xTenthMm, "xTenthMm", 0, 9999);
  assertFiniteRange(yTenthMm, "yTenthMm", 0, 9999);
  assertPositiveInt(copies, "copies", 9999);
  if (!(bitmap instanceof Uint8Array) || bitmap.length !== widthDots * heightDots) {
    throw new Error("INVALID_BITMAP_DIMENSIONS");
  }
  const bytesPerRow = Math.ceil(widthDots / 8);
  const packed = new Uint8Array(bytesPerRow * heightDots);
  for (let y = 0; y < heightDots; y++) {
    for (let x = 0; x < widthDots; x++) {
      if (bitmap[y * widthDots + x]) {
        packed[y * bytesPerRow + (x >> 3)] |= 0x80 >> (x & 7);
      }
    }
  }
  const hexData = [...packed].map((b) => b.toString(16).toUpperCase().padStart(2, "0")).join("");
  const ESC = "\x1b";
  const LF_NUL = "\n\0";
  const pad4 = (v) => String(Math.round(v)).padStart(4, "0");
  const cmds = [];
  if (includeHeadCheck) cmds.push(`${ESC}HD${LF_NUL}`);
  cmds.push(`${ESC}D${pad4(pitchMm * 10)},${pad4(printWidthMm * 10)},${pad4(printHeightMm * 10)}${LF_NUL}`);
  cmds.push(`${ESC}C${LF_NUL}`);
  cmds.push(`${ESC}SG;${pad4(xTenthMm)},${pad4(yTenthMm)},${pad4(widthDots)},${pad4(heightDots)},0,${hexData}${LF_NUL}`);
  cmds.push(`${ESC}XS;I,${pad4(copies)},0002C5200${LF_NUL}`);
  cmds.push(`${ESC}WS${LF_NUL}`);
  return {
    packet: cmds.join(""),
    bytesPerRow,
    totalGraphicBytes: packed.length,
  };
}

/**
 * Builds a ZPL II native Code 128 label command packet using Automatic mode (^BCN,...,A)
 * so alphanumeric and numeric payloads both encode accurately, with ^FH\ hex escaping
 * for ^, ~, \ and >0 escaping for literal '>' to prevent ZPL/Code128 command injection.
 */
function buildZplCode128Label({
  xDots = 32,
  yDots = 24,
  moduleDots = 3,
  barHeightDots = 104,
  data,
  gs1 = false,
  copies = 1,
  printHumanReadable = true,
}) {
  assertFiniteRange(xDots, "xDots", 0, 9999);
  assertFiniteRange(yDots, "yDots", 0, 9999);
  assertPositiveInt(moduleDots, "moduleDots", 10);
  assertPositiveInt(barHeightDots, "barHeightDots", 9999);
  assertPositiveInt(copies, "copies", 9999);
  assertSafePrinterString(data, { allowGs: true, allowGt: true, label: "zpl_data" });

  let safeFd = "";
  for (let i = 0; i < data.length; i++) {
    const ch = data[i];
    if (ch === "\x1d") safeFd += ">8";
    else if (ch === ">") safeFd += ">0"; // ZPL ^BC escape for literal '>'
    else if (ch === "^" || ch === "~" || ch === "\\") safeFd += escapeZplBackslashHex(ch);
    else safeFd += ch;
  }
  const prefix = gs1 ? ">8" : "";
  return [
    "^XA",
    `^FO${Math.round(xDots)},${Math.round(yDots)}`,
    `^BY${moduleDots},2,${barHeightDots}`,
    `^BCN,${barHeightDots},${printHumanReadable ? "Y" : "N"},N,N,A`,
    "^FH\\",
    `^FD${prefix}${safeFd}^FS`,
    `^PQ${copies},0,1,Y`,
    "^XZ",
  ].join("\n") + "\n";
}

/**
 * Builds native ZPL II 2D barcode commands (^BQ QR Code or ^BX Data Matrix ECC200).
 * Uses ^FH\ (backslash hex escape) separate from ^BX escape character '_' so GS1 FNC1 (_1)
 * NEVER collides with ^FH hex decoding (e.g. _10 is never misread as 0x10 DLE).
 */
function buildZpl2dLabel({
  symbology = "DATAMATRIX",
  xDots = 32,
  yDots = 24,
  moduleDots = 4,
  data,
  qrEcc = "M",
  gs1 = false,
  copies = 1,
}) {
  assertFiniteRange(xDots, "xDots", 0, 9999);
  assertFiniteRange(yDots, "yDots", 0, 9999);
  assertPositiveInt(moduleDots, "moduleDots", 99);
  assertPositiveInt(copies, "copies", 9999);
  assertSafePrinterString(data, { allowGs: true, allowGt: true, label: "zpl2d_data" });

  if (symbology === "QR") {
    let safeFd = "";
    for (let i = 0; i < data.length; i++) {
      const ch = data[i];
      if (ch === "\x1d") safeFd += "\\1D";
      else if (ch === "^" || ch === "~" || ch === "\\") safeFd += escapeZplBackslashHex(ch);
      else safeFd += ch;
    }
    const eccChar = ["L", "M", "Q", "H"].includes(qrEcc) ? qrEcc : "M";
    return [
      "^XA",
      `^FO${Math.round(xDots)},${Math.round(yDots)}`,
      `^BQN,2,${moduleDots}`,
      "^FH\\",
      `^FD${eccChar}A,${safeFd}^FS`,
      `^PQ${copies},0,1,Y`,
      "^XZ",
    ].join("\n") + "\n";
  }

  if (symbology === "DATAMATRIX" || symbology === "GS1_DATAMATRIX") {
    const isGs1 = gs1 || symbology === "GS1_DATAMATRIX";
    let safeFd = "";
    for (let i = 0; i < data.length; i++) {
      const ch = data[i];
      if (ch === "\x1d") safeFd += "_1"; // ISO 16022 FNC1 separator via ^BX escape '_'
      else if (ch === "_") safeFd += "__"; // Escape literal '_' for ^BX escape mode
      else if (ch === "^" || ch === "~" || ch === "\\") safeFd += escapeZplBackslashHex(ch);
      else safeFd += ch;
    }
    const prefix = isGs1 ? "_1" : "";
    return [
      "^XA",
      `^FO${Math.round(xDots)},${Math.round(yDots)}`,
      `^BXN,${moduleDots},200,,,,,_`,
      "^FH\\",
      `^FD${prefix}${safeFd}^FS`,
      `^PQ${copies},0,1,Y`,
      "^XZ",
    ].join("\n") + "\n";
  }

  throw new Error(`ZPL2D_UNSUPPORTED_SYMBOLOGY:${symbology}`);
}

/**
 * Builds native TOSHIBA B-FV4 TPCL 2D barcode commands ([ESC] XB with T=QR or Q=DataMatrix ECC200).
 * Rejects literal '>' in text mode; use buildTpclGraphicDotmap() for arbitrary binary/UTF-8 payloads.
 */
function buildTpcl2dLabel({
  symbology = "DATAMATRIX",
  pitchMm = 33,
  printWidthMm = 70,
  printHeightMm = 30,
  xTenthMm = 40,
  yTenthMm = 30,
  cellDots = 4,
  data,
  qrEcc = "M",
  copies = 1,
  includeHeadCheck = true,
}) {
  assertFiniteRange(pitchMm, "pitchMm", 5, 999);
  assertFiniteRange(printWidthMm, "printWidthMm", 5, 999);
  assertFiniteRange(printHeightMm, "printHeightMm", 5, 999);
  assertFiniteRange(xTenthMm, "xTenthMm", 0, 9999);
  assertFiniteRange(yTenthMm, "yTenthMm", 0, 9999);
  assertPositiveInt(cellDots, "cellDots", 99);
  assertPositiveInt(copies, "copies", 9999);
  assertSafePrinterString(data, { allowGs: true, allowGt: false, label: "tpcl2d_data" });

  const ESC = "\x1b";
  const LF_NUL = "\n\0";
  const pad4 = (v) => String(Math.round(v)).padStart(4, "0");
  const pad2 = (v) => String(Math.round(v)).padStart(2, "0");
  const cmds = [];
  if (includeHeadCheck) cmds.push(`${ESC}HD${LF_NUL}`);
  cmds.push(`${ESC}D${pad4(pitchMm * 10)},${pad4(printWidthMm * 10)},${pad4(printHeightMm * 10)}${LF_NUL}`);
  cmds.push(`${ESC}C${LF_NUL}`);
  if (symbology === "QR") {
    const eccChar = ["L", "M", "Q", "H"].includes(qrEcc) ? qrEcc : "M";
    cmds.push(`${ESC}XB00;${pad4(xTenthMm)},${pad4(yTenthMm)},T,${eccChar},${pad2(cellDots)},A,0${LF_NUL}`);
  } else if (symbology === "DATAMATRIX" || symbology === "GS1_DATAMATRIX") {
    cmds.push(`${ESC}XB00;${pad4(xTenthMm)},${pad4(yTenthMm)},Q,20,${pad2(cellDots)},05,0${LF_NUL}`);
  } else {
    throw new Error(`TPCL2D_UNSUPPORTED_SYMBOLOGY:${symbology}`);
  }
  const tpclData = data.replace(/\x1d/g, ">8");
  cmds.push(`${ESC}RB00;${tpclData}${LF_NUL}`);
  cmds.push(`${ESC}XS;I,${pad4(copies)},0002C5200${LF_NUL}`);
  cmds.push(`${ESC}WS${LF_NUL}`);
  return cmds.join("");
}

// === lib/core/degradations.mjs ===
/**
 * All 12 Deterministic Barcode Degradation Simulators (Grayscale 0..255 ink polarity: 255=dark ink, 0=white)
 * plus Stress-Test Profile Runner.
 *
 * Uses seeded mulberry32 PRNG for 100% reproducible regression testing across Node.js & Browsers.
 */

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function toGray255(binBitmap) {
  const out = new Uint8Array(binBitmap.length);
  for (let i = 0; i < binBitmap.length; i++) out[i] = binBitmap[i] ? 255 : 0;
  return out;
}

/** 1) Thermal ink spread / bar growth (1D horizontal dilation) */
function degInkSpread(gray, w, h, radiusPx = 1) {
  const out = new Uint8Array(gray.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let mx = 0;
      for (let dx = -radiusPx; dx <= radiusPx; dx++) {
        const nx = Math.max(0, Math.min(w - 1, x + dx));
        const v = gray[y * w + nx];
        if (v > mx) mx = v;
      }
      out[y * w + x] = mx;
    }
  }
  return out;
}

/** 2) Bar shrink / under-inking (1D horizontal erosion) */
function degBarShrink(gray, w, h, radiusPx = 1) {
  const out = new Uint8Array(gray.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let mn = 255;
      for (let dx = -radiusPx; dx <= radiusPx; dx++) {
        const nx = Math.max(0, Math.min(w - 1, x + dx));
        const v = gray[y * w + nx];
        if (v < mn) mn = v;
      }
      out[y * w + x] = mn;
    }
  }
  return out;
}

/** 3) Low contrast / faded ribbon / under-density */
function degLowDensity(gray, factor = 0.6) {
  return Uint8Array.from(gray, (v) => Math.round(v * factor));
}

/** 4) Over-density / darkened background + saturation */
function degOverDensity(gray, bias = 40) {
  return Uint8Array.from(gray, (v) => Math.min(255, Math.round(v * 1.15 + bias)));
}

/** 5) Linear horizontal motion blur (box PSF of length kernelLen) */
function degMotionBlur(gray, w, h, kernelLen = 3) {
  const out = new Uint8Array(gray.length);
  const half = Math.floor(kernelLen / 2);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let acc = 0;
      let cnt = 0;
      for (let dx = -half; dx < kernelLen - half; dx++) {
        const nx = Math.max(0, Math.min(w - 1, x + dx));
        acc += gray[y * w + nx];
        cnt++;
      }
      out[y * w + x] = Math.round(acc / cnt);
    }
  }
  return out;
}

/** 6) Salt-and-pepper + additive uniform sensor noise (deterministic seed) */
function degNoise(gray, amp = 20, spProb = 0.005, seed = 42) {
  const rnd = mulberry32(seed);
  return Uint8Array.from(gray, (v) => {
    const r = rnd();
    if (r < spProb / 2) return 0;
    if (r < spProb) return 255;
    return Math.max(0, Math.min(255, Math.round(v + (rnd() * 2 - 1) * amp)));
  });
}

/** 7) Thermal printhead missing dot (vertical dead column) */
function degMissingHeadDot(gray, w, h, deadX) {
  const out = gray.slice();
  const cx = Math.max(0, Math.min(w - 1, Math.round(deadX)));
  for (let y = 0; y < h; y++) out[y * w + cx] = 0;
  return out;
}

/** 8) Partial occlusion / label scratch patch */
function degPartialOcclusion(gray, w, h, x0, y0, pw, ph) {
  const out = gray.slice();
  for (let y = Math.max(0, y0); y < Math.min(h, y0 + ph); y++) {
    for (let x = Math.max(0, x0); x < Math.min(w, x0 + pw); x++) {
      out[y * w + x] = 0;
    }
  }
  return out;
}

/** 9) Rotation / skew (angleDeg in degrees, bilinear sampling) */
function degRotate(gray, w, h, angleDeg = 2.0) {
  const rad = (angleDeg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const cx = w / 2;
  const cy = h / 2;
  const out = new Uint8Array(gray.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const sx = Math.round(cx + (x - cx) * c + (y - cy) * s);
      const sy = Math.round(cy - (x - cx) * s + (y - cy) * c);
      out[y * w + x] = sx >= 0 && sx < w && sy >= 0 && sy < h ? gray[sy * w + sx] : 0;
    }
  }
  return out;
}

/** 10) Perspective foreshortening along X axis */
function degPerspective(gray, w, h, tilt = 0.08) {
  const out = new Uint8Array(gray.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const su = (u * (1 - tilt)) / (1 - tilt * u);
      const sx = Math.min(w - 1, Math.max(0, Math.round(su * w)));
      out[y * w + x] = gray[y * w + sx];
    }
  }
  return out;
}

/** 11) Fractional browser/driver rescaling (downsampling + nearest upsampling) */
function degFractionalScale(gray, w, h, scale = 0.5) {
  const sw = Math.max(1, Math.round(w * scale));
  const small = new Uint8Array(sw * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < sw; x++) {
      small[y * sw + x] = gray[y * w + Math.min(w - 1, Math.round(x / scale))];
    }
  }
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      out[y * w + x] = small[y * sw + Math.min(sw - 1, Math.round(x * scale))];
    }
  }
  return out;
}

/** 12a) Specular glare radial washout */
function degGlare(gray, w, h, gx, gy, radius) {
  const out = gray.slice();
  const r2 = radius * radius;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const d2 = (x - gx) ** 2 + (y - gy) ** 2;
      if (d2 <= r2) out[y * w + x] = Math.round(out[y * w + x] * (d2 / r2));
    }
  }
  return out;
}

/** 12b) Quiet-zone intrusion bar (adjacent text/border/barcode) */
function degQuietZoneIntrusion(gray, w, h, barX, barW = 4) {
  const out = gray.slice();
  for (let y = 0; y < h; y++) {
    for (let x = Math.max(0, barX); x < Math.min(w, barX + barW); x++) {
      out[y * w + x] = 255;
    }
  }
  return out;
}

/**
 * Generates all 13 deterministic degradation test variants (1..12a/12b) for a BQA-approved bitmap
 * and compares T-distance vs Naive (and optional custom cascade decoder) with zero-misread accounting.
 */
function buildDegradationSuite(bitmap, w, h) {
  const base = toGray255(bitmap);
  return [
    { id: "1.ink_spread_1px", label: "Ink Spread (+1px each side)", image: degInkSpread(base, w, h, 1) },
    { id: "2.bar_shrink_1px", label: "Bar Shrink (-1px each side)", image: degBarShrink(base, w, h, 1) },
    { id: "3.low_density_0.6", label: "Low Density (60% contrast)", image: degLowDensity(base, 0.6) },
    { id: "4.over_density_40", label: "Over Density (+40 background)", image: degOverDensity(base, 40) },
    { id: "5.motion_blur_3px", label: "Horizontal Motion Blur (3px)", image: degMotionBlur(base, w, h, 3) },
    { id: "6.noise_amp20", label: "Sensor Noise (amp=20, s&p=0.2%)", image: degNoise(base, 20, 0.002, 42) },
    { id: "7.missing_head_dot", label: "Missing Thermal Head Dot", image: degMissingHeadDot(base, w, h, Math.floor(w / 2)) },
    { id: "8.partial_occlusion_top", label: "Partial Occlusion (top scratch)", image: degPartialOcclusion(base, w, h, Math.floor(w * 0.2), 0, Math.floor(w * 0.2), Math.floor(h * 0.3)) },
    { id: "9.rotate_4deg", label: "Rotation Skew (4.0 deg)", image: degRotate(base, w, h, 4.0) },
    { id: "10.perspective_0.06", label: "Perspective Foreshortening (6%)", image: degPerspective(base, w, h, 0.06) },
    { id: "11.fractional_scale_0.45", label: "Fractional Rescaling (0.45x)", image: degFractionalScale(base, w, h, 0.45) },
    { id: "12a.glare_top", label: "Specular Glare Washout", image: degGlare(base, w, h, Math.floor(w * 0.5), Math.floor(h * 0.18), Math.min(20, Math.floor(h * 0.25))) },
    { id: "12b.quiet_zone_intrusion", label: "Quiet-Zone Intrusion", image: degQuietZoneIntrusion(base, w, h, 4, 4) },
  ];
}

function runDegradationStressSuite(bitmap, w, h, expectedPayload, { customDecoder = null } = {}) {
  const suite = buildDegradationSuite(bitmap, w, h);
  const results = [];
  let tOk = 0, naiveOk = 0, customOk = 0, misreads = 0;

  const classify = (res) => {
    if (!res) return "NO_READ";
    if (res.text === expectedPayload) return "OK";
    misreads++;
    return `MISREAD:${res.text}`;
  };

  for (const item of suite) {
    const rT = classify(decodeCode128TDistance(item.image, w, h, { strictQuietZone: true }));
    const rN = classify(decodeCode128Naive(item.image, w, h));
    const rC = customDecoder ? classify(customDecoder(item.image, w, h)) : null;
    if (rT === "OK") tOk++;
    if (rN === "OK") naiveOk++;
    if (rC === "OK") customOk++;
    results.push({
      id: item.id,
      label: item.label,
      tDistance: rT,
      naive: rN,
      ...(customDecoder ? { cascade: rC } : {}),
    });
  }

  return {
    totalCases: suite.length,
    tDistancePassed: tOk,
    naivePassed: naiveOk,
    ...(customDecoder ? { cascadePassed: customOk } : {}),
    misreads,
    results,
  };
}

// === lib/core/vision.mjs ===
/**
 * 3-Tier Adaptive Camera & Grayscale Barcode Recognition Cascade:
 * - Optical physics calculators (PPM, linear motion blur OTF sinc, 3-tier expected latency)
 * - Tier 1 (Fast Path): Subpixel grayscale T-distance multi-row consensus + aim-line collision filter
 *   (plus native BarcodeDetector polygon-cross filter with multi-barcode collision rejection)
 * - Tier 2 (Geometry & Contrast Rescue): 15-line angular fan (-14..+14 deg), glare/scratch row skipping,
 *   local contrast stretching, Laplacian variance Blur Gate (prevents clean-frame degradation),
 *   and 2-frame distinct-frame consensus gate (requestVideoFrameCallback aware)
 * - Tier 3 (Blur-Gated Async Hook): Pluggable ZXing-WASM / ONNX / OCR fallback with hard time budget
 */

// --- 1. Optical Physics & Cascade Latency Models ---

/** Modules-to-Pixels ratio: PPM = (sensorPixels * xMm) / fovMm */
function computePpm(sensorPixels, xMm, fovMm) {
  if (!(sensorPixels > 0) || !(xMm > 0) || !(fovMm > 0)) throw new Error("INVALID_OPTICAL_INPUT");
  const ppm = (sensorPixels * xMm) / fovMm;
  return {
    ppm: Number(ppm.toFixed(3)),
    status: ppm < 1.0 ? "NYQUIST_COLLAPSE" : (ppm < 1.5 ? "SUBPIXEL_MARGINAL" : (ppm < 3.0 ? "MINIMUM_READABLE" : "RECOMMENDED_INDUSTRIAL")),
  };
}

/**
 * Linear motion blur Optical Transfer Function at 1X fundamental frequency f0 = 1 / (2X):
 * H(f0) = sinc(0.5 * L_blur / X) = sin(pi * L_blur / (2X)) / (pi * L_blur / (2X))
 */
function computeMotionBlurOtf(blurLengthMm, xMm) {
  if (!(xMm > 0) || blurLengthMm < 0) throw new Error("INVALID_BLUR_INPUT");
  const ratio = blurLengthMm / xMm;
  if (ratio === 0) return { blurRatio: 0, otf: 1, otfPct: 100, regime: "SHARP" };
  const arg = Math.PI * 0.5 * ratio;
  const otf = Math.abs(Math.sin(arg) / arg);
  const regime = ratio <= 0.5 ? "CLASSICAL_EDGE_OK" : (ratio < 1.95 ? "DEBLUR_RECOVERABLE" : "SPECTRAL_NULL_UNRECOVERABLE");
  return {
    blurRatio: Number(ratio.toFixed(4)),
    otf: Number(otf.toFixed(6)),
    otfPct: Number((otf * 100).toFixed(2)),
    regime,
  };
}

/** 3-tier adaptive cascade expected latency E[L] = L1 + p2*L2 + p3*L3 */
function computeCascadeLatency({
  tier1Ms = 2.0,
  tier2AdditionalMs = 12.0,
  tier3AdditionalMs = 45.0,
  tier1SolveRate = 0.90,
  tier2SolveRate = 0.08,
} = {}) {
  const pEnter2 = Math.max(0, 1 - tier1SolveRate);
  const pEnter3 = Math.max(0, 1 - tier1SolveRate - tier2SolveRate);
  const expectedMs = tier1Ms + pEnter2 * tier2AdditionalMs + pEnter3 * tier3AdditionalMs;
  const alwaysTier3Ms = tier3AdditionalMs;
  return {
    expectedMs: Number(expectedMs.toFixed(2)),
    p50Ms: tier1Ms,
    p95Ms: Number((tier1Ms + tier2AdditionalMs).toFixed(2)),
    p99Ms: Number((tier1Ms + tier2AdditionalMs + tier3AdditionalMs).toFixed(2)),
    speedupVsAlwaysTier3: Number((alwaysTier3Ms / expectedMs).toFixed(2)),
  };
}

// --- 2. Fast Luminance Extraction & Laplacian Blur Gate ---

/** Converts RGBA ImageData buffer to 0..255 grayscale luminance: (R + 2G + B) >> 2 */
function rgbaToGrayscale(rgba, width, height) {
  const out = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < out.length; i++, p += 4) {
    out[i] = (rgba[p] + (rgba[p + 1] << 1) + rgba[p + 2]) >> 2;
  }
  return out;
}

/**
 * Computes 2D discrete Laplacian variance Var(∇²I) and dynamic contrast on grayscale ROI.
 * Implements the empirical Blur Gate (limousyf 2025-2026):
 * NEVER invoke aggressive neural deblurring on sharp frames (prevents 100% -> 31% collapse).
 */
function computeBlurMetrics(gray, width, height, { stride = 2, sharpThreshold = 180, severeThreshold = 25 } = {}) {
  if (width < 5 || height < 5) {
    return { laplacianVariance: 0, horizontalLaplacianVariance: 0, contrast: 0, glareRatio: 0, blurState: "low_contrast", shouldInvokeDeblur: false };
  }
  let count = 0;
  let sum = 0;
  let sumSq = 0;
  let hCount = 0;
  let hSum = 0;
  let hSumSq = 0;
  let minV = 255;
  let maxV = 0;
  let glareCount = 0;

  // Sample interior band (25%..75% height) for 1D horizontal sharpness so bar top/bottom borders don't mask horizontal motion blur
  const yStart = Math.max(1, Math.floor(height * 0.25));
  const yEnd = Math.min(height - 1, Math.ceil(height * 0.75));

  for (let y = 1; y < height - 1; y += stride) {
    const rowOff = y * width;
    const inMid = y >= yStart && y < yEnd;
    for (let x = 1; x < width - 1; x += stride) {
      const idx = rowOff + x;
      const c = gray[idx];
      if (c < minV) minV = c;
      if (c > maxV) maxV = c;
      if (c >= 250) glareCount++;
      const lap = -4 * c + gray[idx - 1] + gray[idx + 1] + gray[idx - width] + gray[idx + width];
      sum += lap;
      sumSq += lap * lap;
      count++;
      if (inMid) {
        const hLap = -2 * c + gray[idx - 1] + gray[idx + 1];
        hSum += hLap;
        hSumSq += hLap * hLap;
        hCount++;
      }
    }
  }
  if (count === 0) {
    return { laplacianVariance: 0, horizontalLaplacianVariance: 0, contrast: 0, glareRatio: 0, blurState: "low_contrast", shouldInvokeDeblur: false };
  }
  const mean = sum / count;
  const variance = Math.max(0, sumSq / count - mean * mean);
  const hMean = hCount ? hSum / hCount : 0;
  const hVariance = hCount ? Math.max(0, hSumSq / hCount - hMean * hMean) : variance;
  const effectiveSharpness = Math.min(variance, hVariance);
  const contrast = maxV - minV;
  const glareRatio = glareCount / count;

  let blurState = "sharp";
  if (contrast < 28) blurState = "low_contrast";
  else if (effectiveSharpness < severeThreshold) blurState = "severe_blur";
  else if (effectiveSharpness < sharpThreshold) blurState = "mild_blur";

  return {
    laplacianVariance: Number(variance.toFixed(2)),
    horizontalLaplacianVariance: Number(hVariance.toFixed(2)),
    contrast,
    glareRatio: Number(glareRatio.toFixed(4)),
    blurState,
    // Blur Gate: only allow Tier-3 deblurring when frame is actually blurred, never on sharp images
    shouldInvokeDeblur: blurState === "mild_blur" || blurState === "severe_blur",
  };
}

// --- 3. Local Contrast Normalization & Bilinear Angular Fan Sampling ---

/** 1D local window contrast normalization (handles uneven lighting and low-contrast labels) */
function normalizeScanlineContrast(line, windowRadius = 12) {
  const n = line.length;
  const out = new Float32Array(n);
  for (let x = 0; x < n; x++) {
    let mn = 255;
    let mx = 0;
    const x0 = Math.max(0, x - windowRadius);
    const x1 = Math.min(n - 1, x + windowRadius);
    for (let k = x0; k <= x1; k++) {
      const v = line[k];
      if (v < mn) mn = v;
      if (v > mx) mx = v;
    }
    const span = mx - mn;
    out[x] = span >= 16 ? ((line[x] - mn) / span) * 255 : line[x];
  }
  return out;
}

/** Extracts a 1D scanline rotated by angleDeg around (cx, cy) via bilinear interpolation */
function sampleRotatedScanline(gray, width, height, angleDeg, { cy = height * 0.5, length = width } = {}) {
  const rad = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const cx = width * 0.5;
  const half = length * 0.5;
  const line = new Float32Array(length);

  for (let i = 0; i < length; i++) {
    const t = i - half;
    const sx = cx + t * cos;
    const sy = cy + t * sin;
    const x0 = Math.floor(sx);
    const y0 = Math.floor(sy);
    if (x0 < 0 || x0 >= width - 1 || y0 < 0 || y0 >= height - 1) {
      line[i] = 0;
      continue;
    }
    const fx = sx - x0;
    const fy = sy - y0;
    const idx = y0 * width + x0;
    const v00 = gray[idx];
    const v10 = gray[idx + 1];
    const v01 = gray[idx + width];
    const v11 = gray[idx + width + 1];
    line[i] = (v00 * (1 - fx) + v10 * fx) * (1 - fy) + (v01 * (1 - fx) + v11 * fx) * fy;
  }
  return line;
}

/**
 * Checks whether a single 1D scanline contains two distinct side-by-side Code 128 barcodes.
 * Splits edges on wide whitespace gaps (>= 6 * estimatedModulePx) to detect adjacent labels.
 */
function detectSideBySideCollision(edges, firstHit, allowReverse) {
  if (!firstHit || !edges || edges.length < 40) return false;
  const mod = firstHit.estimatedModulePx || 2;
  const minGap = Math.max(8, mod * 6);

  // Check edges strictly to the right of firstHit.x1
  const rightStart = edges.findIndex((x, idx) => idx % 2 === 0 && x >= firstHit.x1 + minGap);
  if (rightStart >= 0) {
    const rightHit = decodeCode128EdgesTDistance(edges.slice(rightStart), { allowReverse });
    if (rightHit && rightHit.text !== firstHit.text) return true;
  }
  // Check edges strictly to the left of firstHit.x0
  let leftEnd = -1;
  for (let idx = edges.length - 1; idx >= 0; idx--) {
    if (idx % 2 === 1 && edges[idx] <= firstHit.x0 - minGap) {
      leftEnd = idx + 1;
      break;
    }
  }
  if (leftEnd >= 20) {
    const leftHit = decodeCode128EdgesTDistance(edges.slice(0, leftEnd), { allowReverse });
    if (leftHit && leftHit.text !== firstHit.text) return true;
  }
  return false;
}

/**
 * Tier 1: Multi-row horizontal T-distance consensus scanner with edge-clipping guard
 * and side-by-side multi-barcode collision rejection.
 */
function decode1DMultiRowConsensus(
  gray,
  width,
  height,
  {
    invertLuminance = false,
    allowReverse = true,
    rowFractions = [0.5, 0.44, 0.56, 0.36, 0.64, 0.28, 0.72],
    minAgreement = 2,
    edgeMarginRatio = 0.02,
    localNormalizeFallback = false,
  } = {},
) {
  const votes = new Map();
  const minX = width * edgeMarginRatio;
  const maxX = width * (1 - edgeMarginRatio);

  for (const frac of rowFractions) {
    const ry = Math.floor(height * frac);
    if (ry < 0 || ry >= height) continue;
    const rawRow = gray.subarray(ry * width, (ry + 1) * width);

    const tryRow = (line) => {
      const { edges, contrast } = extractSubpixelEdgesFromLine(line, { invertLuminance, adaptiveThreshold: true });
      if (contrast < 20 && !localNormalizeFallback) return null;
      const hit = decodeCode128EdgesTDistance(edges, { allowReverse });
      if (!hit) return null;
      // Reject edge-clipped codes (prevents truncated partial reads)
      if (hit.x0 < minX || hit.x1 > maxX) return null;
      // Detect adjacent side-by-side barcode collision on the same scanline
      if (detectSideBySideCollision(edges, hit, allowReverse)) {
        return { ambiguous: true };
      }
      return { hit, contrast, ry };
    };

    let res = tryRow(rawRow);
    if (!res && localNormalizeFallback) {
      res = tryRow(normalizeScanlineContrast(rawRow, 14));
    }
    if (!res) continue;
    if (res.ambiguous) {
      return { ok: false, ambiguous: true, code: "AMBIGUOUS_MULTI_BARCODE", tier: 1 };
    }
    const key = `${res.hit.kind}:${res.hit.text}`;
    const entry = votes.get(key) ?? { count: 0, hit: res.hit, rows: [] };
    entry.count++;
    entry.rows.push(res.ry);
    votes.set(key, entry);

    if (votes.size > 1) {
      // Two different barcodes crossed the aim band vertically
      return { ok: false, ambiguous: true, code: "AMBIGUOUS_MULTI_BARCODE", tier: 1 };
    }
    if (entry.count >= minAgreement) {
      return {
        ok: true,
        ambiguous: false,
        tier: 1,
        kind: entry.hit.kind,
        text: entry.hit.text,
        bytes: entry.hit.bytes,
        reversed: entry.hit.reversed,
        agreedRows: entry.rows,
        x0: entry.hit.x0,
        x1: entry.hit.x1,
        decoder: "bqa-t-distance-tier1",
      };
    }
  }
  return null;
}

/**
 * Tier 2: 15-Line Angular Fan Scanner (-14 deg to +14 deg in 2-deg steps)
 * with optional local contrast rescue. Recovers tilted 1D barcodes where
 * fixed horizontal scanlines fail, while still enforcing 2-line consensus.
 */
function decode1DAngularFan(
  gray,
  width,
  height,
  {
    invertLuminance = false,
    allowReverse = true,
    angles = [0, -2, 2, -4, 4, -6, 6, -8, 8, -10, 10, -12, 12, -14, 14],
    cyFractions = [0.5, 0.42, 0.58],
    minAgreement = 2,
    edgeMarginRatio = 0.015,
  } = {},
) {
  const votes = new Map();
  const minX = width * edgeMarginRatio;
  const maxX = width * (1 - edgeMarginRatio);

  for (const angle of angles) {
    for (const cyFrac of cyFractions) {
      const cy = height * cyFrac;
      const line = sampleRotatedScanline(gray, width, height, angle, { cy, length: width });
      const { edges } = extractSubpixelEdgesFromLine(line, { invertLuminance, adaptiveThreshold: true });
      let hit = decodeCode128EdgesTDistance(edges, { allowReverse });
      let usedEdges = edges;
      if (!hit) {
        const normLine = normalizeScanlineContrast(line, 14);
        const normEx = extractSubpixelEdgesFromLine(normLine, { invertLuminance, adaptiveThreshold: true });
        hit = decodeCode128EdgesTDistance(normEx.edges, { allowReverse });
        usedEdges = normEx.edges;
      }
      if (!hit) continue;
      if (hit.x0 < minX || hit.x1 > maxX) continue;
      if (detectSideBySideCollision(usedEdges, hit, allowReverse)) {
        return { ok: false, ambiguous: true, code: "AMBIGUOUS_MULTI_BARCODE", tier: 2 };
      }

      const key = `${hit.kind}:${hit.text}`;
      const entry = votes.get(key) ?? { count: 0, hit, angles: [] };
      entry.count++;
      entry.angles.push(angle);
      votes.set(key, entry);

      if (votes.size > 1) {
        return { ok: false, ambiguous: true, code: "AMBIGUOUS_MULTI_BARCODE", tier: 2 };
      }
      if (entry.count >= minAgreement) {
        return {
          ok: true,
          ambiguous: false,
          tier: 2,
          kind: entry.hit.kind,
          text: entry.hit.text,
          bytes: entry.hit.bytes,
          reversed: entry.hit.reversed,
          matchedAngles: entry.angles,
          decoder: "bqa-angular-fan-tier2",
        };
      }
    }
  }
  return null;
}

// --- 4. Native BarcodeDetector Aim-Line Crossing & Collision Filter ---

/**
 * Evaluates whether a BarcodeDetector result polygon strictly crosses the horizontal
 * aim line across >= 80% of the barcode's horizontal width inside the visible frame.
 */
function evaluateAimLineCross(points, frame) {
  if (!Array.isArray(points) || points.length < 3 || !frame) return false;
  const lineY = frame.y + frame.h / 2;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const q of points) {
    if (typeof q?.x !== "number" || typeof q?.y !== "number" || !Number.isFinite(q.x) || !Number.isFinite(q.y)) return false;
    if (q.x < x0) x0 = q.x;
    if (q.x > x1) x1 = q.x;
    if (q.y < y0) y0 = q.y;
    if (q.y > y1) y1 = q.y;
  }
  if (x0 < frame.x - 1 || x1 > frame.x + frame.w + 1 || y0 < frame.y - 1 || y1 > frame.y + frame.h + 1) return false;
  const wd = x1 - x0;
  if (!(wd > 0)) return false;
  if (y1 - y0 < wd * 0.06) return Math.abs((y0 + y1) / 2 - lineY) <= Math.max(3, frame.h * 0.03);
  const xs = [];
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    if (a.y === b.y) continue;
    if ((a.y - lineY) * (b.y - lineY) <= 0) {
      xs.push(a.x + ((lineY - a.y) * (b.x - a.x)) / (b.y - a.y));
    }
  }
  if (xs.length < 2) return false;
  return Math.max(...xs) - Math.min(...xs) >= wd * 0.8;
}

function selectSingleAimLineBarcode(detectedList, frame) {
  if (!Array.isArray(detectedList) || detectedList.length === 0) return null;
  const hits = [];
  for (const b of detectedList) {
    if (!b || !b.rawValue) continue;
    let pts = Array.isArray(b.cornerPoints) && b.cornerPoints.length >= 3 ? b.cornerPoints : null;
    if (!pts && b.boundingBox) {
      const bb = b.boundingBox;
      pts = [
        { x: bb.x, y: bb.y },
        { x: bb.x + bb.width, y: bb.y },
        { x: bb.x + bb.width, y: bb.y + bb.height },
        { x: bb.x, y: bb.y + bb.height },
      ];
    }
    if (pts && evaluateAimLineCross(pts, frame)) {
      if (!hits.some((x) => x.rawValue === b.rawValue)) hits.push(b);
    }
  }
  if (hits.length > 1) return { ok: false, ambiguous: true, code: "AMBIGUOUS_MULTI_BARCODE", tier: 1 };
  if (hits.length === 0) return null;
  return {
    ok: true,
    ambiguous: false,
    tier: 1,
    kind: String(hits[0].format || "UNKNOWN").toUpperCase(),
    text: hits[0].rawValue,
    bytes: new TextEncoder().encode(hits[0].rawValue),
    decoder: "native-barcode-detector",
  };
}

// --- 5. Distinct-Frame 2-Pass Consensus Gate (requestVideoFrameCallback aware) ---

class FrameConsensusGate {
  constructor({ maxWindowMs = 1200, minFallbackGapMs = 400 } = {}) {
    this.maxWindowMs = maxWindowMs;
    this.minFallbackGapMs = minFallbackGapMs;
    this.reset();
  }
  reset() {
    this.candText = "";
    this.candKind = "";
    this.candTime = 0;
    this.candFrameId = -1;
  }
  /**
   * Feeds one frame's decode outcome into the 2-frame consensus filter.
   * Rejects duplicate-frame confirmation when frameId is unchanged (frozen camera frame),
   * and immediately clears the candidate on AMBIGUOUS_MULTI_BARCODE so [A, MANY, A] cannot confirm A.
   */
  observe({ text = null, kind = "", ambiguous = false, frameId = -1, nowMs = Date.now(), lastDecodeMs = 0 } = {}) {
    if (ambiguous) {
      this.reset();
      return { confirmed: false, status: "AMBIGUOUS_MULTI_BARCODE" };
    }
    if (!text) {
      return { confirmed: false, status: "NO_READ" };
    }
    const windowLimit = this.maxWindowMs + 2 * Math.max(0, lastDecodeMs);
    if (text === this.candText && kind === this.candKind && nowMs - this.candTime <= windowLimit) {
      const distinctFrame = frameId < 0
        ? (nowMs - this.candTime >= this.minFallbackGapMs)
        : (frameId !== this.candFrameId || nowMs - this.candTime >= this.minFallbackGapMs);
      if (distinctFrame) {
        this.reset();
        return { confirmed: true, status: "CONFIRMED", text, kind };
      }
      return { confirmed: false, status: "WAITING_NEXT_FRAME" };
    }
    this.candText = text;
    this.candKind = kind;
    this.candTime = nowMs;
    this.candFrameId = frameId;
    return { confirmed: false, status: "CANDIDATE_BUFFERED" };
  }
}

// --- 6. Unified 3-Tier Adaptive Vision Cascade Runner ---

async function runVisionCascade({
  gray,
  width,
  height,
  invertLuminance = false,
  nativeDetections = null,
  nativeFrame = null,
  tier3Decoder = null,
  budgetMs = 80,
  minAgreement = 2,
} = {}) {
  const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
  const elapsed = () => (typeof performance !== "undefined" ? performance.now() : Date.now()) - t0;

  // Compute blur metrics early for telemetry and Tier-3 Blur Gate
  const blurMetrics = gray ? computeBlurMetrics(gray, width, height) : null;

  // Tier 1a: Native BarcodeDetector aim-line filter (when supplied by browser host)
  if (nativeDetections && nativeFrame) {
    const nat = selectSingleAimLineBarcode(nativeDetections, nativeFrame);
    if (nat) {
      return { ...nat, blurMetrics, elapsedMs: Number(elapsed().toFixed(2)) };
    }
  }

  // Tier 1b: Fast horizontal multi-row subpixel T-distance consensus
  if (gray && width >= 20 && height >= 3) {
    const t1 = decode1DMultiRowConsensus(gray, width, height, {
      invertLuminance,
      minAgreement,
      localNormalizeFallback: false,
    });
    if (t1) {
      return { ...t1, blurMetrics, elapsedMs: Number(elapsed().toFixed(2)) };
    }

    // Tier 2: Local-contrast rescue + 15-line angular fan (-14..+14 deg)
    if (elapsed() < budgetMs) {
      const t2Norm = decode1DMultiRowConsensus(gray, width, height, {
        invertLuminance,
        minAgreement,
        localNormalizeFallback: true,
        rowFractions: [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8, 0.15, 0.85],
      });
      if (t2Norm) {
        return { ...t2Norm, tier: 2, decoder: "bqa-local-contrast-tier2", blurMetrics, elapsedMs: Number(elapsed().toFixed(2)) };
      }
    }
    if (elapsed() < budgetMs) {
      const t2Fan = decode1DAngularFan(gray, width, height, {
        invertLuminance,
        minAgreement,
      });
      if (t2Fan) {
        return { ...t2Fan, blurMetrics, elapsedMs: Number(elapsed().toFixed(2)) };
      }
    }
  }

  // Tier 3: Optional pluggable decoder (e.g. ZXing-WASM / 2D QR / DataMatrix / Blur-gated deblurrer)
  // Enforces strict remaining time budget so main UI thread never stalls.
  const remaining = Math.max(0, budgetMs - elapsed());
  if (typeof tier3Decoder === "function" && remaining > 2) {
    let timerId = null;
    // Wrap tier3Promise so a late rejection after budgetMs timeout never triggers unhandledRejection
    const tier3Promise = Promise.resolve()
      .then(() => tier3Decoder({ gray, width, height, blurMetrics, remainingMs: remaining }))
      .catch((err) => ({ error: err instanceof Error ? err.message : String(err) }));
    const res = await Promise.race([
      tier3Promise,
      new Promise((resolve) => { timerId = setTimeout(() => resolve({ timedOut: true }), remaining); }),
    ]);
    if (timerId) clearTimeout(timerId);
    if (res?.error) {
      return { ok: false, ambiguous: false, code: `TIER3_ERROR:${res.error}`, tier: 3, blurMetrics, elapsedMs: Number(elapsed().toFixed(2)) };
    }
    if (res && !res.timedOut && res.text) {
      return {
        ok: true,
        ambiguous: false,
        tier: 3,
        kind: res.kind ?? "UNKNOWN",
        text: res.text,
        bytes: res.bytes ?? new TextEncoder().encode(res.text),
        decoder: res.decoder ?? "tier3-custom",
        blurMetrics,
        elapsedMs: Number(elapsed().toFixed(2)),
      };
    }
    if (res?.timedOut) {
      return { ok: false, ambiguous: false, code: "TIER3_TIMEOUT", tier: 3, blurMetrics, elapsedMs: Number(elapsed().toFixed(2)) };
    }
  }

  return { ok: false, ambiguous: false, code: "NO_READ", tier: 0, blurMetrics, elapsedMs: Number(elapsed().toFixed(2)) };
}

// === lib/core/scanner-input.mjs ===
/**
 * Lossless MES Barcode Scanner Input Layer:
 * 1) ScannerInputController:
 *    - Web Serial API (USB CDC Virtual COM) framed strictly on CR/LF (\r / \n),
 *      NEVER splitting on 0x1D (GS1 Group Separator), preserving raw HEX & leading zeros,
 *      with optional TRIGGER / NO_READ event separation for true FPRR denominator tracking.
 *    - USB HID Keyboard Wedge state machine with Korean IME / composition / blur diagnostics
 *      and inter-keystroke burst speed classifier (distinguishing scanner burst vs manual typing).
 * 2) KS X 5002 Korean 2-Beolsik Hardware Scancode ASCII Restoration (`installAsciiScanGuard`):
 *    - Recovers exact English ASCII characters from `KeyboardEvent.code` (`KeyA`–`KeyZ`) + `Shift`/`CapsLock`
 *      when Windows/OS IME is stuck in Korean mode during HID barcode scanning.
 *    - Accounts for compound vowels (ㅘ~ㅢ), compound finals (ㄳ~ㅄ), dokkaebibul splits,
 *      Enter-during-composition exact-count flush, and strips pasted/virtual Korean Hangul.
 */

const HAN_RE = /[\u1100-\u11ff\u3130-\u318f\uac00-\ud7a3]/;
const HAN_G_RE = /[\u1100-\u11ff\u3130-\u318f\uac00-\ud7a3]+/g;

const COMPOUND_JUNG = new Set([9, 10, 11, 14, 15, 16, 19]); // ㅘ ㅙ ㅚ ㅝ ㅞ ㅟ ㅢ
const COMPOUND_JONG = new Set([3, 5, 6, 9, 10, 11, 12, 13, 14, 15, 18]); // ㄳ ㄵ ㄶ ㄺ ㄻ ㄼ ㄽ ㄾ ㄿ ㅀ ㅄ
const COMPOUND_JAMO = new Set([
  0x3133, 0x3135, 0x3136, 0x313a, 0x313b, 0x313c, 0x313d, 0x313e, 0x313f, 0x3140, 0x3144,
  0x3158, 0x3159, 0x315a, 0x315d, 0x315e, 0x315f, 0x3162,
]);

function toHexUtf8(str) {
  return [...new TextEncoder().encode(str)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** Counts exact KS X 5002 2-beolsik hardware keystrokes represented by a Hangul string */
function hangulKeyCount(str) {
  let n = 0;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    if (c >= 0xac00 && c <= 0xd7a3) {
      const off = c - 0xac00;
      const jung = Math.floor((off % 588) / 28);
      const jong = off % 28;
      n += 1 + (COMPOUND_JUNG.has(jung) ? 2 : 1) + (jong === 0 ? 0 : (COMPOUND_JONG.has(jong) ? 2 : 1));
    } else if (c >= 0x3130 && c <= 0x318f) {
      n += COMPOUND_JAMO.has(c) ? 2 : 1;
    } else if (c >= 0x1100 && c <= 0x11ff) {
      n += 1;
    }
  }
  return n;
}

/** Maps KeyboardEvent.code (KeyA..KeyZ) + Shift/CapsLock state to exact ASCII letter */
function codeToAsciiAlpha(evt) {
  if (!evt || evt.ctrlKey || evt.altKey || evt.metaKey) return "";
  const m = /^Key([A-Z])$/.exec(evt.code || "");
  if (!m) return "";
  const caps = typeof evt.getModifierState === "function" ? !!evt.getModifierState("CapsLock") : !!evt.capsLock;
  const upper = Boolean(evt.shiftKey) !== caps;
  return upper ? m[1] : m[1].toLowerCase();
}

function isImeAlphaEvent(evt) {
  if (!evt || evt.ctrlKey || evt.altKey || evt.metaKey) return false;
  return Boolean(evt.isComposing || evt.key === "Process" || evt.keyCode === 229) && /^Key[A-Z]$/.test(evt.code || "");
}

/**
 * Unified Serial (USB CDC) + HID Keyboard Scanner Input State Machine.
 */
class ScannerInputController {
  constructor({
    onFrame = () => {},
    onDiagnostic = () => {},
    onTrigger = () => {},
    onNoRead = () => {},
    maxFrameBytes = 4096,
    scannerBurstMaxMs = 45,
    triggerToken = "\x02TRIGGER",
    noReadToken = "NO_READ",
  } = {}) {
    this.state = "ARMED";
    this.buffer = "";
    this.hidTimestamps = [];
    this.onFrame = onFrame;
    this.onDiagnostic = onDiagnostic;
    this.onTrigger = onTrigger;
    this.onNoRead = onNoRead;
    this.maxFrameBytes = maxFrameBytes;
    this.scannerBurstMaxMs = scannerBurstMaxMs;
    this.triggerToken = triggerToken;
    this.noReadToken = noReadToken;
  }

  reset() {
    this.state = "ARMED";
    this.buffer = "";
    this.rawByteBuffer = [];
    this.hidTimestamps = [];
  }

  /**
   * Feeds a raw string or Uint8Array chunk from Web Serial / USB CDC.
   * Terminates frames ONLY on CR (\r) or LF (\n) — NEVER splits on 0x1D (GS)!
   * Preserves exact raw wire bytes for Uint8Array chunks (no UTF-8 double-encoding on >=0x80).
   */
  feedSerialChunk(chunk) {
    if (!this.rawByteBuffer) this.rawByteBuffer = [];
    const bytes = chunk instanceof Uint8Array
      ? chunk
      : new TextEncoder().encode(String(chunk ?? ""));
    if ((this.state === "ARMED" || this.state === "REJECTED") && bytes.length > 0) {
      this.state = "RECEIVING";
    }
    for (let i = 0; i < bytes.length; i++) {
      const b = bytes[i];
      if (b === 0x0d || b === 0x0a) {
        if (this.rawByteBuffer.length > 0) {
          const frameBytes = Uint8Array.from(this.rawByteBuffer);
          this.rawByteBuffer = [];
          this.buffer = "";
          const raw = new TextDecoder("utf-8", { fatal: false }).decode(frameBytes);
          const hex = [...frameBytes].map((x) => x.toString(16).padStart(2, "0")).join("");
          this.state = "FRAME_COMPLETE";
          if (this.triggerToken && raw === this.triggerToken) {
            this.onTrigger({ source: "serial", at: Date.now() });
          } else if (this.noReadToken && raw === this.noReadToken) {
            this.onNoRead({ source: "serial", at: Date.now() });
            this.onDiagnostic({ code: "OPTICAL_NO_READ", source: "serial" });
          } else {
            this.onFrame({
              source: "serial",
              raw,
              hex,
              containsGs: frameBytes.includes(0x1d),
            });
          }
          this.state = "ARMED";
        }
      } else {
        if (this.rawByteBuffer.length >= this.maxFrameBytes) {
          this.onDiagnostic({ code: "FRAMING_BUFFER_OVERFLOW", maxFrameBytes: this.maxFrameBytes });
          this.rawByteBuffer = [];
          this.buffer = "";
          this.state = "REJECTED";
          return;
        }
        this.rawByteBuffer.push(b);
        this.buffer += String.fromCharCode(b);
      }
    }
  }

  /**
   * Feeds a HID keyboard event (or synthetic event in tests).
   * Detects Korean IME interference (and optionally recovers via scancode),
   * focus loss (`blur`), and classifies scanner burst vs manual typing.
   */
  handleHidEvent(evt, { recoverScancode = false } = {}) {
    if (!evt) return;
    const now = evt.timeStamp ?? Date.now();
    if (evt.type === "blur" && this.buffer.length > 0) {
      this.onDiagnostic({ code: "HID_FOCUS_LOST", partialLength: this.buffer.length });
      this.buffer = "";
      this.hidTimestamps = [];
      this.state = "ARMED";
      return;
    }
    if (evt.type === "compositionstart" || (evt.key && HAN_RE.test(evt.key))) {
      if (recoverScancode && isImeAlphaEvent(evt)) {
        const ch = codeToAsciiAlpha(evt);
        if (ch) {
          this.state = "RECEIVING";
          this.buffer += ch;
          this.hidTimestamps.push(now);
          this.onDiagnostic({ code: "HID_KOREAN_IME_RECOVERED", recovered: ch });
          return;
        }
      }
      this.onDiagnostic({ code: "HID_KOREAN_IME_INTERFERENCE", key: evt.key ?? "" });
      this.buffer = "";
      this.hidTimestamps = [];
      this.state = "REJECTED";
      return;
    }
    if (evt.type === "keydown") {
      if (recoverScancode && isImeAlphaEvent(evt)) {
        const ch = codeToAsciiAlpha(evt);
        if (ch) {
          this.state = "RECEIVING";
          this.buffer += ch;
          this.hidTimestamps.push(now);
          this.onDiagnostic({ code: "HID_KOREAN_IME_RECOVERED", recovered: ch });
          return;
        }
      }
      if (evt.key === "Enter" || evt.code === "Enter" || evt.code === "NumpadEnter") {
        if (this.buffer.length > 0) {
          const raw = this.buffer;
          const ts = this.hidTimestamps.slice();
          this.buffer = "";
          this.hidTimestamps = [];
          this.state = "FRAME_COMPLETE";
          let avgGapMs = null;
          if (ts.length >= 2) {
            let sum = 0;
            for (let i = 1; i < ts.length; i++) sum += Math.max(0, ts[i] - ts[i - 1]);
            avgGapMs = Number((sum / (ts.length - 1)).toFixed(2));
          }
          this.onFrame({
            source: "hid",
            raw,
            hex: toHexUtf8(raw),
            containsGs: raw.includes("\x1d"),
            avgKeyGapMs: avgGapMs,
            likelyScannerBurst: avgGapMs !== null && ts.length >= 4 && avgGapMs <= this.scannerBurstMaxMs,
          });
          this.state = "ARMED";
        }
      } else if (evt.key && evt.key.length === 1 && !evt.ctrlKey && !evt.altKey && !evt.metaKey) {
        if (HAN_RE.test(evt.key)) {
          this.onDiagnostic({ code: "HID_KOREAN_IME_INTERFERENCE", key: evt.key });
          this.buffer = "";
          this.hidTimestamps = [];
          this.state = "REJECTED";
          return;
        }
        if (this.buffer.length >= this.maxFrameBytes) {
          this.onDiagnostic({ code: "FRAMING_BUFFER_OVERFLOW", maxFrameBytes: this.maxFrameBytes });
          this.buffer = "";
          this.hidTimestamps = [];
          this.state = "REJECTED";
          return;
        }
        this.state = "RECEIVING";
        this.buffer += evt.key;
        this.hidTimestamps.push(now);
      }
    }
  }
}

function replaceSpan(str, target, repl, hintStart, sel) {
  if (!target) return null;
  let idx = -1;
  if (typeof hintStart === "number" && hintStart >= 0 && str.slice(hintStart, hintStart + target.length) === target) {
    idx = hintStart;
  } else if (typeof sel === "number" && sel >= target.length && str.slice(sel - target.length, sel) === target) {
    idx = sel - target.length;
  } else {
    idx = str.lastIndexOf(target);
  }
  if (idx < 0) return null;
  const next = str.slice(0, idx) + repl + str.slice(idx + target.length);
  const endOfTarget = idx + target.length;
  const caret = typeof sel === "number" && sel > endOfTarget ? sel + (repl.length - target.length) : idx + repl.length;
  return { value: next, caret };
}

/**
 * Installs a DOM hardware-scancode ASCII restoration guard on an HTMLInputElement.
 * Recovers English barcode scans typed while OS IME is in Korean 2-beolsik mode,
 * strips pasted/virtual Hangul, and emits structured diagnostics.
 * Returns a cleanup() function that removes all listeners.
 */
function installAsciiScanGuard(el, {
  onSubmit = () => {},
  onDiagnostic = () => {},
  clearOnSubmit = false,
  selectOnFocus = false,
} = {}) {
  let composing = false;
  let compStart = 0;
  let lastCompData = "";
  let flushing = false;
  let inFlushBlur = false;
  let sawCompEnd = false;
  let flushTimer = null;
  let blurTimer = null;
  let suppressFocusSelect = false;
  const imeQueue = [];

  const setCaret = (pos) => {
    if (typeof el.setSelectionRange !== "function") return;
    try { el.setSelectionRange(pos, pos); } catch { /* noop */ }
  };
  const resetIme = () => {
    composing = false;
    compStart = 0;
    lastCompData = "";
    imeQueue.length = 0;
  };
  const clearFlush = () => {
    flushing = false;
    sawCompEnd = false;
    if (flushTimer) { clearTimeout(flushTimer); flushTimer = null; }
  };
  const stripHangulValue = (emitDiag) => {
    const v = el.value || "";
    if (!HAN_RE.test(v)) return false;
    const sel = typeof el.selectionStart === "number" ? el.selectionStart : v.length;
    const before = v.slice(0, sel).replace(HAN_G_RE, "");
    el.value = v.replace(HAN_G_RE, "");
    setCaret(before.length);
    if (emitDiag) onDiagnostic({ code: "HID_KOREAN_IME_STRIPPED", valueAfter: el.value });
    return true;
  };
  const flushOsIme = (active) => {
    if (!active) return;
    flushing = true;
    sawCompEnd = false;
    if (flushTimer) clearTimeout(flushTimer);
    flushTimer = setTimeout(() => { flushing = false; sawCompEnd = false; flushTimer = null; }, 120);
    if (typeof el.blur === "function" && typeof el.focus === "function") {
      inFlushBlur = true;
      suppressFocusSelect = true;
      try { el.blur(); el.focus(); } finally { inFlushBlur = false; suppressFocusSelect = false; }
    }
    resetIme();
    if (sawCompEnd) clearFlush();
  };

  const onFocus = () => {
    if (blurTimer) { clearTimeout(blurTimer); blurTimer = null; }
    if (selectOnFocus && !suppressFocusSelect && typeof el.select === "function") el.select();
  };
  const onBlur = () => {
    if (inFlushBlur) return;
    if (composing || imeQueue.length > 0) {
      onDiagnostic({ code: "HID_FOCUS_LOST", partialImeKeys: imeQueue.length });
      if (blurTimer) clearTimeout(blurTimer);
      blurTimer = setTimeout(() => { resetIme(); blurTimer = null; }, 80);
    }
  };
  const onCompStart = () => {
    if (flushing) return;
    composing = true;
    compStart = typeof el.selectionStart === "number" ? el.selectionStart : (el.value || "").length;
    lastCompData = "";
  };
  const onCompUpdate = (e) => {
    if (flushing) return;
    composing = true;
    lastCompData = e.data || "";
  };
  const onCompEnd = (e) => {
    const data = e.data || lastCompData || "";
    if (flushing) {
      sawCompEnd = true;
      stripHangulValue(false);
      clearFlush();
      return;
    }
    composing = false;
    lastCompData = "";
    if (!data || !HAN_RE.test(data)) {
      imeQueue.length = 0;
      return;
    }
    const need = hangulKeyCount(data);
    if (need > 0 && imeQueue.length >= need) {
      const repl = imeQueue.splice(0, need).join("");
      const sel = typeof el.selectionStart === "number" ? el.selectionStart : (el.value || "").length;
      const rep = replaceSpan(el.value || "", data, repl, compStart, sel);
      if (rep) {
        el.value = rep.value;
        setCaret(rep.caret);
        onDiagnostic({ code: "HID_KOREAN_IME_RECOVERED", recovered: repl });
        return;
      }
    }
    imeQueue.length = 0;
    stripHangulValue(true);
  };
  const onKeyDown = (e) => {
    const isEnter = e.key === "Enter" || e.code === "Enter" || e.code === "NumpadEnter";
    if (isImeAlphaEvent(e)) {
      const ch = codeToAsciiAlpha(e);
      if (ch) imeQueue.push(ch);
      return;
    }
    if (isEnter) {
      e.preventDefault();
      const activeComp = composing || e.isComposing || e.key === "Process" || e.keyCode === 229;
      if (activeComp) {
        const curVal = el.value || "";
        const target = lastCompData && HAN_RE.test(lastCompData) ? lastCompData : (curVal.match(HAN_G_RE)?.[0] || "");
        const need = hangulKeyCount(target);
        if (target && need > 0 && imeQueue.length === need) {
          const repl = imeQueue.splice(0, need).join("");
          const sel = typeof el.selectionStart === "number" ? el.selectionStart : curVal.length;
          const rep = replaceSpan(curVal, target, repl, compStart, sel);
          if (rep) {
            el.value = rep.value;
            setCaret(rep.caret);
            flushOsIme(true);
            const val = el.value;
            if (clearOnSubmit) el.value = "";
            onSubmit(val, { recoveredIme: true });
            return;
          }
        }
        flushOsIme(true);
        el.value = "";
        onDiagnostic({ code: "HID_KOREAN_IME_MISMATCH_CLEARED" });
        return;
      }
      stripHangulValue(true);
      const val = el.value || "";
      if (clearOnSubmit) el.value = "";
      onSubmit(val, { recoveredIme: false });
    }
  };
  const onInput = () => {
    if (composing) return;
    stripHangulValue(true);
  };

  el.addEventListener("focus", onFocus);
  el.addEventListener("blur", onBlur);
  el.addEventListener("compositionstart", onCompStart);
  el.addEventListener("compositionupdate", onCompUpdate);
  el.addEventListener("compositionend", onCompEnd);
  el.addEventListener("keydown", onKeyDown);
  el.addEventListener("input", onInput);

  return function cleanup() {
    clearFlush();
    if (blurTimer) { clearTimeout(blurTimer); blurTimer = null; }
    resetIme();
    el.removeEventListener("focus", onFocus);
    el.removeEventListener("blur", onBlur);
    el.removeEventListener("compositionstart", onCompStart);
    el.removeEventListener("compositionupdate", onCompUpdate);
    el.removeEventListener("compositionend", onCompEnd);
    el.removeEventListener("keydown", onKeyDown);
    el.removeEventListener("input", onInput);
  };
}

// === lib/core/telemetry.mjs ===
/**
 * Atomic Idempotent MES Scan Store, 8-Layer Failure Telemetry, 8-KPI Calculator,
 * Exact Clopper–Pearson One-Sided 95% LCL Binomial Solver, and ISO Verifier Grade Logger.
 */

const FAILURE_LAYERS = Object.freeze([
  "OPTICAL_NO_READ",
  "HID_FOCUS_LOST",
  "HID_KOREAN_IME",
  "FRAMING_TRUNCATED",
  "GS1_PARSE_ERROR",
  "MULTI_BARCODE_COLLISION",
  "API_COMMIT_FAIL",
  "DUPLICATE_SCAN",
]);

/**
 * Atomic idempotent scan registration store enforcing 4-tuple uniqueness:
 * (operationId, labelId, operationType, operationGeneration)
 * plus active-label / payload-hex / reissue-generation verification.
 */
class IdempotentScanStore {
  constructor({ maxLabels = 50000, maxCommits = 100000, maxVerifyRecords = 50000 } = {}) {
    this.labels = new Map();
    this.commits = new Map();
    this.verifyRecords = [];
    this.seq = 0;
    this.maxLabels = maxLabels;
    this.maxCommits = maxCommits;
    this.maxVerifyRecords = maxVerifyRecords;
  }

  addLabel(label) {
    if (!label?.labelId || !label?.payloadHex) throw new Error("INVALID_LABEL_RECORD");
    if (!this.labels.has(label.labelId) && this.labels.size >= this.maxLabels) {
      throw new Error("STORE_LABEL_CAPACITY_EXCEEDED");
    }
    this.labels.set(label.labelId, {
      active: true,
      reissueGeneration: 1,
      ...label,
    });
  }

  voidLabel(labelId, reason = "REISSUED") {
    const lbl = this.labels.get(labelId);
    if (!lbl) throw new Error("LABEL_NOT_FOUND");
    lbl.active = false;
    lbl.voidReason = reason;
    lbl.voidedAt = new Date().toISOString();
  }

  registerScan(req) {
    const label = this.labels.get(req.labelId);
    if (
      !label ||
      !label.active ||
      label.payloadHex !== req.rawPayloadHex ||
      label.reissueGeneration !== req.labelGeneration
    ) {
      throw new Error("LABEL_MISMATCH_OR_VOID");
    }
    // Use JSON array serialization so colons inside operationId/labelId never cause delimiter collisions
    const key = JSON.stringify([
      String(req.operationId ?? ""),
      String(req.labelId ?? ""),
      String(req.operationType ?? ""),
      req.operationGeneration,
    ]);
    if (this.commits.has(key)) {
      return { committedId: this.commits.get(key).id, duplicate: true, idempotencyKey: key };
    }
    if (this.commits.size >= this.maxCommits) {
      throw new Error("STORE_COMMIT_CAPACITY_EXCEEDED");
    }
    const id = ++this.seq;
    this.commits.set(key, { id, req, committedAt: new Date().toISOString() });
    return { committedId: id, duplicate: false, idempotencyKey: key };
  }

  recordVerifierResult(record) {
    const validated = validateIsoVerifierRecord(record);
    if (this.verifyRecords.length >= this.maxVerifyRecords) {
      this.verifyRecords.shift();
    }
    this.verifyRecords.push(validated);
    return validated;
  }
}

/**
 * Validates and normalizes physical ISO/IEC 15416:2025 / 15415:2024 / 29158:2025 verifier results.
 * Strictly rejects synthetic software decoding claiming to be an ISO certification grade.
 */
function validateIsoVerifierRecord(rec) {
  if (!rec || typeof rec !== "object") throw new Error("INVALID_VERIFIER_RECORD");
  if (rec.isSyntheticDecode === true || rec.verifierModel === "synthetic") {
    throw new Error("SYNTHETIC_DECODE_CANNOT_CLAIM_ISO_GRADE");
  }
  const allowedStandards = new Set(["ISO/IEC 15416:2025", "ISO/IEC 15415:2024", "ISO/IEC 29158:2025"]);
  if (!allowedStandards.has(rec.standard)) {
    throw new Error(`UNSUPPORTED_ISO_STANDARD:${rec.standard}`);
  }
  if (typeof rec.overallGrade !== "number" || !Number.isFinite(rec.overallGrade) || rec.overallGrade < 0 || rec.overallGrade > 4.0) {
    throw new Error("INVALID_ISO_CONTINUOUS_GRADE");
  }
  // ISO/IEC 29158:2025 mandates Always Round Down to 0.1
  const normalizedGrade = rec.standard === "ISO/IEC 29158:2025"
    ? Math.floor(rec.overallGrade * 10 + 1e-9) / 10
    : Math.round(rec.overallGrade * 10) / 10;

  const letter = normalizedGrade >= 3.5 ? "A" : (normalizedGrade >= 2.5 ? "B" : (normalizedGrade >= 1.5 ? "C" : (normalizedGrade >= 0.5 ? "D" : "F")));
  return {
    labelId: String(rec.labelId ?? ""),
    standard: rec.standard,
    verifierModel: String(rec.verifierModel ?? "UNSPECIFIED_ISO_15426_VERIFIER"),
    calibrationValidUntil: rec.calibrationValidUntil ?? null,
    apertureMil: rec.apertureMil ?? null,
    wavelengthNm: rec.wavelengthNm ?? 660,
    lightingAngle: rec.lightingAngle ?? "45Q",
    overallGrade: Number(normalizedGrade.toFixed(1)),
    letterGrade: letter,
    parameters: rec.parameters ?? {},
    recordedAt: rec.recordedAt ?? new Date().toISOString(),
  };
}

// --- Exact Clopper–Pearson One-Sided Binomial LCL Solver ---

function logFactorial(n) {
  // Exact sum of logs for n <= 400000 via Stirling for huge n, direct loop for exact small/medium
  if (n <= 1) return 0;
  if (n <= 2000) {
    let s = 0;
    for (let i = 2; i <= n; i++) s += Math.log(i);
    return s;
  }
  return n * Math.log(n) - n + 0.5 * Math.log(2 * Math.PI * n) + 1 / (12 * n) - 1 / (360 * n * n * n);
}

/** Exact log-domain binomial upper tail P(X <= c | n, failProb = 1 - p) */
function binomialFailureCdf(n, c, pSuccess) {
  if (pSuccess >= 1) return c >= 0 ? 1 : 0;
  if (pSuccess <= 0) return c >= n ? 1 : 0;
  const q = 1 - pSuccess;
  const logN = logFactorial(n);
  let total = 0;
  for (let k = 0; k <= Math.min(c, n); k++) {
    const logProb = logN - logFactorial(k) - logFactorial(n - k) + k * Math.log(q) + (n - k) * Math.log(pSuccess);
    total += Math.exp(logProb);
  }
  return Math.min(1, total);
}

/**
 * Exact minimum independent first-pass sample size n to prove true success rate >= targetRate
 * at one-sided confidence (1 - alpha) (default 95%, alpha = 0.05) with up to c observed failures.
 * Verified matches:
 *   99.0%: c=0 -> 299, c=1 -> 473, c=2 -> 628
 *   99.9%: c=0 -> 2995, c=1 -> 4742, c=2 -> 6294
 *   99.99%: c=0 -> 29956, c=1 -> 47437, c=2 -> 62956
 *   99.999%: c=0 -> 299572, c=1 -> 474385, c=2 -> 629578
 */
function clopperPearsonMinSamples(targetRate, maxFailures = 0, alpha = 0.05) {
  if (!(targetRate > 0 && targetRate < 1)) throw new Error("INVALID_TARGET_RATE");
  if (!Number.isInteger(maxFailures) || maxFailures < 0) throw new Error("INVALID_MAX_FAILURES");
  if (maxFailures === 0) {
    return Math.ceil(Math.log(alpha) / Math.log(targetRate));
  }
  let lo = maxFailures + 1;
  let hi = Math.max(lo * 2, Math.ceil((Math.log(alpha) / Math.log(targetRate)) * (maxFailures + 3)));
  while (binomialFailureCdf(hi, maxFailures, targetRate) > alpha) hi *= 2;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (binomialFailureCdf(mid, maxFailures, targetRate) <= alpha) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

/**
 * Computes exact one-sided (1 - alpha) Clopper–Pearson lower confidence bound on true success rate
 * given n independent trials and f observed failures.
 */
function clopperPearsonLowerBound(trials, failures, alpha = 0.05) {
  if (!Number.isInteger(trials) || trials <= 0) return 0;
  if (!Number.isInteger(failures) || failures < 0 || failures > trials) throw new Error("INVALID_FAILURES");
  // Always floor lower confidence bounds (never round up a conservative lower bound)
  const floor6 = (v) => Math.floor(v * 1e6 + 1e-12) / 1e6;
  if (failures === 0) return floor6(Math.pow(alpha, 1 / trials));
  if (failures === trials) return 0;
  // binomialFailureCdf(n, f, p) increases monotonically with success probability p:
  // lower bound p satisfies P(X <= failures | n, p) = alpha -> shrink hi when cdf > alpha, raise lo when cdf <= alpha.
  let lo = 0;
  let hi = 1;
  for (let iter = 0; iter < 60; iter++) {
    const mid = (lo + hi) / 2;
    if (binomialFailureCdf(trials, failures, mid) > alpha) hi = mid;
    else lo = mid;
  }
  return floor6((lo + hi) / 2);
}

// --- 8-KPI & Failure-Layer Telemetry Tracker ---

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(2));
}

const FAILURE_LAYER_SET = new Set(FAILURE_LAYERS);

class BarcodeTelemetryTracker {
  constructor({ maxAttempts = 100000, maxStrata = 10000 } = {}) {
    this.maxAttempts = maxAttempts;
    this.maxStrata = maxStrata;
    this.reset();
  }
  reset() {
    this.firstAttempts = [];
    this.negativeAttempts = [];
    this.layerCounts = Object.create(null);
    for (const k of FAILURE_LAYERS) this.layerCounts[k] = 0;
    this.strata = new Set();
  }

  recordLayerEvent(layer) {
    if (typeof layer !== "string" || !FAILURE_LAYER_SET.has(layer)) return false;
    this.layerCounts[layer] = (this.layerCounts[layer] ?? 0) + 1;
    return true;
  }

  recordFirstAttempt({
    outcome,
    e2eCommitted = outcome === "PASS",
    rescanNeeded = outcome !== "PASS",
    latencyMs = null,
    failureLayer = null,
    stratumKey = null,
  }) {
    if (!["PASS", "NO_READ", "MISREAD"].includes(outcome)) throw new Error(`INVALID_OUTCOME:${outcome}`);
    if (this.firstAttempts.length >= this.maxAttempts) this.firstAttempts.shift();
    this.firstAttempts.push({ outcome, e2eCommitted: Boolean(e2eCommitted), rescanNeeded: Boolean(rescanNeeded), latencyMs });
    if (failureLayer) this.recordLayerEvent(failureLayer);
    if (typeof stratumKey === "string" && stratumKey.length > 0 && stratumKey.length <= 128 && this.strata.size < this.maxStrata) {
      this.strata.add(stratumKey);
    }
  }

  /** Records a negative-test attempt (wrong label/barcode presented); accepted=true means False Acceptance */
  recordNegativeAttempt({ falseAccepted = false } = {}) {
    if (this.negativeAttempts.length >= this.maxAttempts) this.negativeAttempts.shift();
    this.negativeAttempts.push({ falseAccepted: Boolean(falseAccepted) });
  }

  computeKpis({ confidenceAlpha = 0.05 } = {}) {
    const n = this.firstAttempts.length;
    const pass = this.firstAttempts.filter((a) => a.outcome === "PASS").length;
    const noRead = this.firstAttempts.filter((a) => a.outcome === "NO_READ").length;
    const misread = this.firstAttempts.filter((a) => a.outcome === "MISREAD").length;
    const rescans = this.firstAttempts.filter((a) => a.rescanNeeded).length;
    const e2eOk = this.firstAttempts.filter((a) => a.e2eCommitted).length;
    const latencies = this.firstAttempts
      .filter((a) => a.outcome !== "NO_READ" && typeof a.latencyMs === "number" && Number.isFinite(a.latencyMs))
      .map((a) => a.latencyMs)
      .sort((a, b) => a - b);

    const negTotal = this.negativeAttempts.length;
    const negAccepted = this.negativeAttempts.filter((a) => a.falseAccepted).length;
    const meanLat = latencies.length ? Number((latencies.reduce((a, b) => a + b, 0) / latencies.length).toFixed(2)) : 0;

    return {
      totalFirstTriggers: n,
      strataObserved: this.strata.size,
      kpis: {
        fprr: n ? Number((pass / n).toFixed(6)) : 0,
        nrr: n ? Number((noRead / n).toFixed(6)) : 0,
        ser: n ? Number((misread / n).toFixed(6)) : 0,
        far: negTotal ? Number((negAccepted / negTotal).toFixed(6)) : 0,
        rescanRate: n ? Number((rescans / n).toFixed(6)) : 0,
        meanDecodeMs: meanLat,
        p95DecodeMs: percentile(latencies, 95),
        p99DecodeMs: percentile(latencies, 99),
        e2eFirstPassCommitRate: n ? Number((e2eOk / n).toFixed(6)) : 0,
      },
      fprrOneSidedLcl95: n ? clopperPearsonLowerBound(n, n - pass, confidenceAlpha) : 0,
      negativeTestsTotal: negTotal,
      negativeTestsFalseAccepted: negAccepted,
      failureLayers: { ...this.layerCounts },
    };
  }
}

// === lib/browser/mes-plugin.mjs ===
/**
 * Drop-In Web MES Browser Plugin (`mes-barcode-bqa`).
 *
 * Designed to plug cleanly into any browser-based manufacturing MES frontend:
 * - Safe drop-in SVG barcode renderer (replaces non-integer / margin:0 JsBarcode calls)
 * - 3-Tier Adaptive Camera Recognition Cascade (upgrades BarcodeDetector + ZXing camera modals)
 * - Unified HID Korean IME Hardware Scancode Guard + Web Serial API (USB CDC, 0x1D-safe)
 * - Structured GS1 R26.0 / MES Compound Payload Parser + 8-Layer Failure Telemetry
 */

/**
 * Renders a BQA-approved, pixel-exact 1-bit SVG into a container element (or replaces a placeholder <svg>).
 * Blocks fractional dots (e.g. 1.5-dot), enforces >=10X quiet zones, and verifies via dual decoders.
 */
async function renderApprovedSvg(targetEl, payload, options = {}) {
  const result = await validateAndApproveLabel({
    payload,
    symbology: options.symbology ?? "CODE128",
    printerProfileId: options.printerProfileId ?? "toshiba-bfv4-gs-203",
    labelSpecId: options.labelSpecId ?? "70x30",
    labelSpec: options.labelSpec ?? null,
    sstPresetId: options.sstPresetId ?? null,
    moduleDots: options.moduleDots ?? null,
    barHeightMm: options.barHeightMm ?? null,
    bwrDots: options.bwrDots ?? 0,
    qrEcc: options.qrEcc ?? "M",
    code39Mod43: options.code39Mod43 ?? true,
    renderSvg: true,
    renderPng: Boolean(options.renderPng),
    hriText: options.hriText ?? (options.displayValue === false ? "" : payload),
  });

  if (targetEl && result.approved && result.artifact) {
    if (options.renderPng && result.artifact.pngDataUrl && targetEl.ownerDocument) {
      const img = targetEl.ownerDocument.createElement("img");
      img.src = result.artifact.pngDataUrl;
      img.alt = options.ariaLabel || payload;
      img.style.width = `${result.artifact.widthMm}mm`;
      img.style.height = `${result.artifact.heightMm}mm`;
      img.style.imageRendering = "pixelated";
      img.style.display = "block";
      img.dataset.bqaSha256 = result.artifact.sha256;
      img.dataset.bqaSymbology = result.artifact.symbology;
      img.dataset.bqaModuleDots = String(result.artifact.moduleDots);
      if (String(targetEl.tagName || "").toUpperCase() === "SVG" && targetEl.parentNode) {
        targetEl.replaceWith(img);
      } else {
        targetEl.innerHTML = "";
        targetEl.appendChild(img);
      }
      return result;
    }
    if (result.artifact.svg) {
      if (String(targetEl.tagName || "").toUpperCase() === "SVG" && targetEl.parentNode) {
        const wrap = targetEl.ownerDocument.createElement("div");
        wrap.innerHTML = result.artifact.svg;
        const newSvg = wrap.firstElementChild;
        const existingClass = targetEl.getAttribute?.("class");
        if (existingClass) {
          newSvg.setAttribute("class", existingClass);
        }
        newSvg.dataset.bqaSha256 = result.artifact.sha256;
        newSvg.dataset.bqaSymbology = result.artifact.symbology;
        newSvg.dataset.bqaModuleDots = String(result.artifact.moduleDots);
        targetEl.replaceWith(newSvg);
      } else {
        targetEl.innerHTML = result.artifact.svg;
      }
    }
  }
  return result;
}

/**
 * Automatically selects the highest-readability BQA-approved symbology & integer-dot pitch
 * for a label payload (prefers Code 128 DP >= 3 dots over unchecked Code 39, falls back to
 * 2-dot Code 128 only if exact integer dots fit, and upgrades dense/long payloads to real
 * ISO/IEC 16022 Data Matrix ECC200 or ISO/IEC 18004 QR instead of ever printing 1.5 dots).
 */
async function approveOptimalLabelBarcode({
  payload,
  preferredSymbology = "CODE128",
  printerProfileId = "toshiba-bfv4-gs-203",
  labelSpecId = "70x50",
  labelSpec = null,
  barHeightMm = 12.7,
  allow2dFallback = true,
  renderPng = true,
} = {}) {
  const tryOrder = [];
  if (preferredSymbology === "QR" || preferredSymbology === "DATAMATRIX" || preferredSymbology === "GS1_DATAMATRIX") {
    tryOrder.push({ symbology: preferredSymbology, moduleDots: 4 });
    tryOrder.push({ symbology: preferredSymbology, moduleDots: 3 });
  } else {
    // 1D: try 3-dot Code 128 DP first (0.375mm @ 8dpmm), then 2-dot exact integer, then 2D ECC200
    tryOrder.push({ symbology: preferredSymbology === "GS1_128" ? "GS1_128" : "CODE128", moduleDots: 3 });
    tryOrder.push({ symbology: preferredSymbology === "GS1_128" ? "GS1_128" : "CODE128", moduleDots: 2 });
    if (allow2dFallback) {
      tryOrder.push({ symbology: preferredSymbology === "GS1_128" ? "GS1_DATAMATRIX" : "DATAMATRIX", moduleDots: 4 });
      tryOrder.push({ symbology: preferredSymbology === "GS1_128" ? "GS1_DATAMATRIX" : "DATAMATRIX", moduleDots: 3 });
      tryOrder.push({ symbology: "QR", moduleDots: 3 });
    }
  }
  let last = null;
  for (const step of tryOrder) {
    const res = await validateAndApproveLabel({
      payload,
      symbology: step.symbology,
      printerProfileId,
      labelSpecId,
      labelSpec,
      moduleDots: step.moduleDots,
      barHeightMm,
      renderSvg: true,
      renderPng,
      hriText: "",
    });
    if (res.approved) return res;
    last = res;
  }
  return last;
}

/**
 * Computes visible ROI rectangle on a <video> styled with `object-fit: cover`,
 * preventing out-of-frame adjacent labels from being decoded accidentally.
 */
function computeVisibleAimFrame(videoEl, widthRatio = 0.86, heightRatio = 0.60) {
  const W = videoEl.videoWidth || 0;
  const H = videoEl.videoHeight || 0;
  const bw = videoEl.clientWidth || W;
  const bh = videoEl.clientHeight || H;
  if (!(W > 0 && H > 0)) return { x: 0, y: 0, w: 0, h: 0 };
  const scale = bw > 0 && bh > 0 ? Math.max(bw / W, bh / H) : 0;
  const vw = scale ? Math.min(W, bw / scale) : W;
  const vh = scale ? Math.min(H, bh / scale) : H;
  const w = Math.max(1, Math.round(vw * widthRatio));
  const h = Math.max(1, Math.round(vh * heightRatio));
  return { x: Math.round((W - w) / 2), y: Math.round((H - h) / 2), w, h };
}

/**
 * Creates a reusable 3-tier camera recognition cascade controller for browser MES modals.
 * Upgrades naive BarcodeDetector / legacy ZXing loops with:
 * - Tier 1: Subpixel grayscale T-distance multi-row consensus + aim-line collision check
 * - Tier 2: Local-contrast rescue + 15-line angular fan (-14..+14 deg) + Laplacian Blur Gate
 * - Tier 3: Optional async hook (e.g. zxing-wasm / legacy ZXing) gated by remaining time budget
 * - Distinct-frame 2-pass consensus via requestVideoFrameCallback
 */
function createCameraCascade({
  formats = ["qr_code", "code_128", "code_39", "ean_13", "itf", "data_matrix"],
  budgetMs = 90,
  stripMaxWidth = 1280,
  stripHeightRatio = 0.24,
  tier3Decoder = null,
  parseOptions = {},
  telemetry = null,
  onConfirmed = () => {},
  onStatus = () => {},
} = {}) {
  const consensus = new FrameConsensusGate();
  let detector = null;
  let detectorChecked = false;
  let detectorErrors = 0;
  let canvas = null;
  let ctx = null;

  async function ensureNativeDetector() {
    if (detectorChecked) return detector;
    detectorChecked = true;
    try {
      if (typeof globalThis.BarcodeDetector === "undefined") return null;
      const supported = await globalThis.BarcodeDetector.getSupportedFormats();
      const filtered = formats.filter((f) => supported.includes(f));
      detector = filtered.length ? new globalThis.BarcodeDetector({ formats: filtered }) : null;
    } catch {
      detector = null;
    }
    return detector;
  }

  async function processVideoFrame(videoEl, { frameId = -1 } = {}) {
    if (!videoEl || videoEl.readyState < 2 || !videoEl.videoWidth) {
      return { confirmed: false, status: "VIDEO_NOT_READY" };
    }
    const frame = computeVisibleAimFrame(videoEl);
    if (frame.w < 20 || frame.h < 20) return { confirmed: false, status: "FRAME_TOO_SMALL" };

    // Extract aim-line strip into offscreen canvas (high horizontal resolution preserved for thin 1D bars)
    const stripH = Math.max(24, Math.round(frame.h * stripHeightRatio));
    const stripY = Math.max(0, Math.round(frame.y + (frame.h - stripH) / 2));
    const scale = Math.min(1, stripMaxWidth / frame.w);
    const cw = Math.max(20, Math.round(frame.w * scale));
    const ch = Math.max(24, Math.round(stripH * scale));

    if (!canvas && typeof document !== "undefined") {
      canvas = document.createElement("canvas");
      ctx = canvas.getContext("2d", { willReadFrequently: true });
    }
    let gray = null;
    if (canvas && ctx) {
      if (canvas.width !== cw) canvas.width = cw;
      if (canvas.height !== ch) canvas.height = ch;
      ctx.drawImage(videoEl, frame.x, stripY, frame.w, stripH, 0, 0, cw, ch);
      const imgData = ctx.getImageData(0, 0, cw, ch);
      gray = rgbaToGrayscale(imgData.data, cw, ch);
    }

    // Native BarcodeDetector (if available)
    let nativeDetections = null;
    const det = await ensureNativeDetector();
    if (det) {
      try {
        nativeDetections = await det.detect(videoEl);
        detectorErrors = 0;
      } catch {
        if (++detectorErrors >= 3) detector = null;
      }
    }

    const res = await runVisionCascade({
      gray,
      width: cw,
      height: ch,
      invertLuminance: true, // Camera image: black bars = low luminance (0), white paper = high luminance (255)
      nativeDetections,
      nativeFrame: frame,
      tier3Decoder: tier3Decoder
        ? (args) => tier3Decoder({ ...args, videoEl, frame })
        : null,
      budgetMs,
    });

    if (res.ambiguous) {
      telemetry?.recordLayerEvent("MULTI_BARCODE_COLLISION");
    }

    const gate = consensus.observe({
      text: res.ok ? res.text : null,
      kind: res.ok ? res.kind : "",
      ambiguous: Boolean(res.ambiguous),
      frameId,
      nowMs: typeof performance !== "undefined" ? performance.now() : Date.now(),
      lastDecodeMs: res.elapsedMs ?? 0,
    });

    onStatus({ ...gate, tier: res.tier, blurMetrics: res.blurMetrics, elapsedMs: res.elapsedMs });

    if (gate.confirmed) {
      const parsed = parseMesBarcodePayload(gate.text, parseOptions);
      if (!parsed.ok && parsed.kind === "GS1_ERROR") telemetry?.recordLayerEvent("GS1_PARSE_ERROR");
      telemetry?.recordFirstAttempt({
        outcome: "PASS",
        latencyMs: res.elapsedMs,
        e2eCommitted: true,
        rescanNeeded: false,
      });
      onConfirmed({ raw: gate.text, kind: gate.kind, tier: res.tier, parsed, blurMetrics: res.blurMetrics, elapsedMs: res.elapsedMs });
      return { ...gate, tier: res.tier, parsed, elapsedMs: res.elapsedMs };
    }
    return { ...gate, tier: res.tier, blurMetrics: res.blurMetrics, elapsedMs: res.elapsedMs };
  }

  return {
    processVideoFrame,
    reset: () => consensus.reset(),
  };
}

/**
 * Attaches hardware-scancode Korean IME ASCII recovery + unified MES/GS1 parsing
 * + failure-layer telemetry to any text input element (e.g. #snInput, #woInput, search box).
 */
function attachScanInput(inputEl, {
  onScan = () => {},
  onDiagnostic = () => {},
  parseOptions = {},
  telemetry = null,
  clearOnSubmit = false,
  selectOnFocus = false,
} = {}) {
  return installAsciiScanGuard(inputEl, {
    clearOnSubmit,
    selectOnFocus,
    onDiagnostic: (d) => {
      if (d.code?.startsWith("HID_KOREAN_IME")) telemetry?.recordLayerEvent("HID_KOREAN_IME");
      else if (d.code === "HID_FOCUS_LOST") telemetry?.recordLayerEvent("HID_FOCUS_LOST");
      onDiagnostic(d);
    },
    onSubmit: (raw, meta) => {
      const parsed = parseMesBarcodePayload(raw, parseOptions);
      if (!parsed.ok && parsed.kind === "GS1_ERROR") telemetry?.recordLayerEvent("GS1_PARSE_ERROR");
      onScan({ raw, parsed, ...meta });
    },
  });
}

/**
 * Connects a USB CDC Virtual COM barcode scanner via Browser Web Serial API.
 * Strictly preserves 0x1D (GS1 Group Separator) and emits clean CR/LF frames.
 */
async function connectWebSerialScanner({
  baudRate = 115200,
  onScan = () => {},
  onDiagnostic = () => {},
  onTrigger = () => {},
  onNoRead = () => {},
  parseOptions = {},
  telemetry = null,
  port = null,
} = {}) {
  if (!port) {
    if (typeof navigator === "undefined" || !navigator.serial?.requestPort) {
      throw new Error("WEB_SERIAL_UNSUPPORTED");
    }
    port = await navigator.serial.requestPort();
  }
  await port.open({ baudRate });
  const reader = port.readable.getReader();
  const controller = new ScannerInputController({
    onTrigger,
    onNoRead: (ev) => {
      telemetry?.recordFirstAttempt({ outcome: "NO_READ", failureLayer: "OPTICAL_NO_READ" });
      onNoRead(ev);
    },
    onDiagnostic: (d) => {
      if (d.code === "FRAMING_BUFFER_OVERFLOW") telemetry?.recordLayerEvent("FRAMING_TRUNCATED");
      onDiagnostic(d);
    },
    onFrame: (frame) => {
      const parsed = parseMesBarcodePayload(frame.raw, parseOptions);
      if (!parsed.ok && parsed.kind === "GS1_ERROR") telemetry?.recordLayerEvent("GS1_PARSE_ERROR");
      onScan({ ...frame, parsed });
    },
  });

  let closed = false;
  const readLoop = (async () => {
    try {
      while (!closed) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value) controller.feedSerialChunk(value);
      }
    } catch (err) {
      if (!closed) onDiagnostic({ code: "WEB_SERIAL_READ_ERROR", message: err.message });
    }
  })();

  return {
    port,
    controller,
    async disconnect() {
      closed = true;
      try { await reader.cancel(); } catch { /* noop */ }
      try { reader.releaseLock(); } catch { /* noop */ }
      try { await port.close(); } catch { /* noop */ }
      await readLoop.catch(() => {});
    },
  };
}

/**
 * Top-level drop-in Web MES plugin factory.
 */
function installMesBarcodePlugin(config = {}) {
  const telemetry = new BarcodeTelemetryTracker();
  const store = new IdempotentScanStore();
  const defaults = {
    printerProfileId: config.printerProfileId ?? "toshiba-bfv4-gs-203",
    labelSpecId: config.labelSpecId ?? "70x30",
    sstPresetId: config.sstPresetId ?? null,
    parseOptions: config.parseOptions ?? {},
  };

  return {
    version: BQA_ENGINE_VERSION,
    telemetry,
    store,
    parsePayload: (raw, opts) => parseMesBarcodePayload(raw, { ...defaults.parseOptions, ...opts }),
    approveLabel: (req) => validateAndApproveLabel({ ...defaults, ...req }),
    approveOptimalLabelBarcode: (req) => approveOptimalLabelBarcode({ ...defaults, ...req }),
    auditRenderedBarcodeSpec: (spec) => auditRenderedBarcodeSpec({ printerProfileId: defaults.printerProfileId, ...spec }),
    renderApprovedSvg: (el, payload, opts) => renderApprovedSvg(el, payload, { ...defaults, ...opts }),
    buildTpcl: (opts) => buildTpclLabel(opts),
    buildTpcl2d: (opts) => buildTpcl2dLabel(opts),
    buildTpclDotmap: (opts) => buildTpclGraphicDotmap(opts),
    buildZpl: (opts) => buildZplCode128Label(opts),
    buildZpl2d: (opts) => buildZpl2dLabel(opts),
    createCameraCascade: (opts) => createCameraCascade({ telemetry, parseOptions: defaults.parseOptions, ...opts }),
    attachScanInput: (el, opts) => attachScanInput(el, { telemetry, parseOptions: defaults.parseOptions, ...opts }),
    connectWebSerialScanner: (opts) => connectWebSerialScanner({ telemetry, parseOptions: defaults.parseOptions, ...opts }),
    getKpis: () => telemetry.computeKpis(),
  };
}

  const api = Object.freeze({ BQA_ENGINE_VERSION, GS1_RELEASE_DEFAULT, PRINTER_PROFILES, LABEL_SPECS, SST_PRESETS, getPrinterProfile, getLabelSpec, getSstPreset, mmToDotsCeil, mmToDotsFloor, validIntegerDotCandidates, code128Capacity, verifyGs1Mod10, computeGs1Mod10, parseGs1ElementString, parseMesBarcodePayload, CODE128_PATTERNS, encodeCode128Optimal, decodeCodewordsToString, extractSubpixelEdgesFromLine, decodeCode128EdgesTDistance, decodeCode128TDistance, decodeCode128Naive, computeCode39Mod43, encodeCode39, encodeItf14, encodeEan13, decodeCode39, decodeItf14, decodeEan13, evaluateEan13PosCompliance, planQrSymbol, planDataMatrixSymbol, encodeQrCode, verifyQrBitmap, encodeDataMatrix, verifyDataMatrixBitmap, encode1BitPng, encode1BitPngDataUrl, sha256Sync, sha256Hex, approve, renderPixelExactSvg, validateAndApproveLabel, auditRenderedBarcodeSpec, buildTpclLabel, buildTpclGraphicDotmap, buildZplCode128Label, buildZpl2dLabel, buildTpcl2dLabel, toGray255, degInkSpread, degBarShrink, degLowDensity, degOverDensity, degMotionBlur, degNoise, degMissingHeadDot, degPartialOcclusion, degRotate, degPerspective, degFractionalScale, degGlare, degQuietZoneIntrusion, buildDegradationSuite, runDegradationStressSuite, computePpm, computeMotionBlurOtf, computeCascadeLatency, rgbaToGrayscale, computeBlurMetrics, normalizeScanlineContrast, sampleRotatedScanline, decode1DMultiRowConsensus, decode1DAngularFan, evaluateAimLineCross, selectSingleAimLineBarcode, FrameConsensusGate, runVisionCascade, HAN_RE, HAN_G_RE, toHexUtf8, hangulKeyCount, codeToAsciiAlpha, isImeAlphaEvent, ScannerInputController, installAsciiScanGuard, FAILURE_LAYERS, IdempotentScanStore, validateIsoVerifierRecord, binomialFailureCdf, clopperPearsonMinSamples, clopperPearsonLowerBound, BarcodeTelemetryTracker, renderApprovedSvg, approveOptimalLabelBarcode, computeVisibleAimFrame, createCameraCascade, attachScanInput, connectWebSerialScanner, installMesBarcodePlugin });
  if (typeof globalScope !== "undefined") globalScope.MesBarcodeBqa = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : window);
