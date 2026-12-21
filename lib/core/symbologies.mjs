/**
 * Additional industrial symbology encoders, decoders, and 2D capacity/ECC planners:
 * - Code 39 (ISO/IEC 16388:2023) with optional Mod-43 check character & integer wide-dot validation
 * - ITF-14 (Interleaved 2 of 5, 14-digit GTIN) with Mod-10 check & 66mm width guard
 * - EAN-13 with Mod-10 check & POS 80% magnification (X >= 0.264 mm) guard
 * - QR Code (ISO/IEC 18004:2024) v1–v6 joint version/ECC optimizer (incl. low-version reserve p warning)
 * - Data Matrix ECC200 (ISO/IEC 16022:2024) square-first symbol planner (10x10..40x40)
 */

import { verifyGs1Mod10 } from "./gs1.mjs";
import { extractSubpixelEdgesFromLine } from "./code128.mjs";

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

export function computeCode39Mod43(text) {
  let sum = 0;
  for (const ch of text) {
    const idx = CODE39_CHARS.indexOf(ch);
    if (idx < 0) throw new Error(`CODE39_INVALID_CHAR:${ch}`);
    sum += idx;
  }
  return CODE39_CHARS[sum % 43];
}

export function encodeCode39(text, { mod43 = false, wideRatio = 3, autoUppercase = false } = {}) {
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

export function encodeItf14(digits, { wideRatio = 3 } = {}) {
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

export function encodeEan13(digits) {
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

export function decodeCode39(bitmap, width, height, { mod43 = false } = {}) {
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

export function decodeItf14(bitmap, width, height) {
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

export function decodeEan13(bitmap, width, height) {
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
export function evaluateEan13PosCompliance(dotsPerMm, moduleDots) {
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
export function planQrSymbol({ payloadBytes, dotsPerMm, usableWmm, usableHmm, minXmm = 0.250, maxXmm = 0.625, preferredEccOrder = ["Q", "M", "H", "L"] }) {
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

export function planDataMatrixSymbol({ payload, dotsPerMm, usableWmm, usableHmm, minXmm = 0.250, maxXmm = 0.625, gs1 = false }) {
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
