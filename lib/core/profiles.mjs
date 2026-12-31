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

export const BQA_ENGINE_VERSION = "0.10.0";
export const GS1_RELEASE_DEFAULT = "26.0";

export const PRINTER_PROFILES = Object.freeze({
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

export const LABEL_SPECS = Object.freeze({
  "70x30": Object.freeze({ id: "70x30", widthMm: 70, heightMm: 30, marginMm: 2 }),
  "70x40": Object.freeze({ id: "70x40", widthMm: 70, heightMm: 40, marginMm: 2 }),
  "70x50": Object.freeze({ id: "70x50", widthMm: 70, heightMm: 50, marginMm: 2 }),
  "A6": Object.freeze({ id: "A6", widthMm: 105, heightMm: 148, marginMm: 2 }),
});

/**
 * GS1 General Specifications Release 26.0 Symbol Specification Table (SST) reference presets
 * plus internal MES operational profiles.
 */
export const SST_PRESETS = Object.freeze({
  "mes-internal-1d": Object.freeze({
    id: "mes-internal-1d",
    name: "MES Internal 1D Process Label (Code 128 / GS1-128 / Code 39 / ITF-14)",
    gs1Release: GS1_RELEASE_DEFAULT,
    applicationTable: null,
    symbologies: Object.freeze(["CODE128", "GS1_128", "CODE39", "ITF14"]),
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

export function getPrinterProfile(id) {
  const p = Object.hasOwn(PRINTER_PROFILES, id) && PRINTER_PROFILES[id];
  if (!p) throw new Error(`UNKNOWN_PRINTER_PROFILE:${id}`);
  return p;
}

export function getLabelSpec(id) {
  const s = Object.hasOwn(LABEL_SPECS, id) && LABEL_SPECS[id];
  if (!s) throw new Error(`UNKNOWN_LABEL_SPEC:${id}`);
  return s;
}

export function getSstPreset(id) {
  const s = Object.hasOwn(SST_PRESETS, id) && SST_PRESETS[id];
  if (!s) throw new Error(`UNKNOWN_SST_PRESET:${id}`);
  return s;
}

export function mmToDotsCeil(mm, dotsPerMm) {
  return Math.ceil(mm * dotsPerMm - 1e-9);
}

export function mmToDotsFloor(mm, dotsPerMm) {
  return Math.floor(mm * dotsPerMm + 1e-9);
}

/**
 * Returns every positive integer module-dot width k whose physical X = k / dotsPerMm
 * lies within [minXmm, maxXmm].
 * Returns [] for GS1 SST 4 (0.380–0.495 mm) on 8.0 dpmm (203 dpi).
 */
export function validIntegerDotCandidates(dotsPerMm, minXmm, maxXmm) {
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
export function code128Capacity(usableWidthMm, dotsPerMm, moduleDots, quietModules = 10) {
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
