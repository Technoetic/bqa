/**
 * 6-Gate Pre-Print Barcode Quality Assurance (BQA) Engine — Full 1D & 2D Edition:
 * Supports ALL 8 industrial symbologies with REAL encoders + independent round-trip verifiers:
 * - 1D: CODE128, GS1_128, CODE39 (Mod-43), ITF14, EAN13
 * - 2D: QR (ISO/IEC 18004:2024), DATAMATRIX & GS1_DATAMATRIX (ISO/IEC 16022:2024 ECC200)
 *
 * Emits pixel-exact 1-bit SVG (`shape-rendering="crispEdges"`), lossless 1-bit PNG data URL
 * (with physical `pHYs` real dots/m metadata), and deterministic SHA-256 artifact sealing.
 */

import { BQA_ENGINE_VERSION, getLabelSpec, getPrinterProfile, getSstPreset, mmToDotsCeil, mmToDotsFloor, validIntegerDotCandidates } from "./profiles.mjs";
import { encodeCode128Optimal, decodeCode128TDistance, decodeCode128Naive } from "./code128.mjs";
import { encodeCode39, decodeCode39, encodeItf14, decodeItf14, encodeEan13, decodeEan13, evaluateEan13PosCompliance, planQrSymbol, planDataMatrixSymbol } from "./symbologies.mjs";
import { encodeQrCode, verifyQrBitmap } from "./qr.mjs";
import { encodeDataMatrix, verifyDataMatrixBitmap } from "./datamatrix.mjs";
import { encode1BitPngDataUrl } from "./png1bit.mjs";
import { checkLabelExports, matchesSourceReference } from "./export-check.mjs";
import { parseGs1ElementString } from "./gs1.mjs";
import { parseGs1DigitalLink } from "./digital-link.mjs";
import { decodeOfflineBarcode } from "./offline-reader.mjs";
import { runBarcodeStressSuite, toGray255 } from "./degradations.mjs";

// Native printer fields (including payload and ECC) must belong to the exact
// in-memory approval. A JSON lookalike or a copied, edited artifact is stale.
const issuedArtifacts = new WeakMap();
export function isIssuedArtifact(artifact) {
  return issuedArtifacts.has(artifact);
}

// Read evidence captured at issuance, never the caller's editable result fields.
export function getApprovalVerification(result) {
  const a = result?.artifact;
  const evidence = issuedArtifacts.get(a);
  if (result?.approved !== true || !evidence || sha256Sync(a.bitmap) !== a.sha256) {
    throw new Error("PRINT_APPROVAL_REQUIRED");
  }
  return evidence;
}

export function matchesApprovedScan(approval, hit) {
  const a = approval?.artifact;
  if (!approval?.approved || !isIssuedArtifact(a) || !hit?.ok || hit.kind !== a.symbology ||
      !(hit.bytes instanceof Uint8Array) || typeof hit.text !== "string") return false;
  const textBytes = new TextEncoder().encode(hit.text);
  return hit.bytes.length * 2 === a.expectedRawHex.length && hit.bytes.length === textBytes.length &&
    hit.bytes.every((b,i)=>b===textBytes[i] && b===Number.parseInt(a.expectedRawHex.slice(2*i,2*i+2),16));
}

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

export function sha256Sync(bytes) {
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

export async function sha256Hex(bytes) {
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
export async function approve(candidate, profile, expectedBytes, decoders) {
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
      h + (candidate.hriDots ?? 0) + 2 * outer > mmToDotsFloor(profile.labelHmm, d)) {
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
      const result = await decode(bitmap.slice(), w, h);
      if (!result || result.ok === false || !(result.bytes instanceof Uint8Array) || result.kind !== candidate.kind ||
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

function safeHriText(value) {
  // Control bytes remain in the symbol. XML text is a separate human-readable view.
  return String(value ?? "").toWellFormed().replace(/[\x00-\x1f\x7f-\x9f\ufffe\uffff]/g, (c) =>
    c === "\x1d" ? "[GS]" : "\ufffd");
}

function hriLineDots(text, k) {
  return text ? Math.max(18, Math.round(k * 6)) : 0;
}

/**
 * Generates a pixel-exact 1-bit SVG with embedded Quiet Zones, physical mm sizing
 * aligned to exact head dots/mm (no 25.4/203 beat-drift), and shape-rendering="crispEdges".
 */
export function renderPixelExactSvg(approved, { symbols, dotsPerMm, hriText = "", includeTitle = true } = {}) {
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
  hriText = safeHriText(hriText);
  const extraH = hriLineDots(hriText, moduleDots);
  const totalH = heightDots + extraH;
  const totalHmm = (totalH / dotsPerMm).toFixed(4);
  const titleTag = includeTitle ? `<title>${escXml(hriText || "BQA Approved Barcode")}</title>` : "";
  const fontSize = Math.max(11, Math.round(moduleDots * 4.5));
  const maxText = Math.max(1, widthDots-2*moduleDots);
  const estimated = [...hriText].reduce((n,c)=>n+(c.charCodeAt(0)<128?0.64:1),0)*fontSize;
  const fit = estimated>maxText ? ` textLength="${maxText}" lengthAdjust="spacingAndGlyphs"` : "";
  const hriTag = hriText
    ? `<text x="${(widthDots / 2).toFixed(1)}" y="${heightDots + Math.round(extraH * 0.78)}" text-anchor="middle" font-family="Consolas,monospace" font-size="${fontSize}"${fit} fill="#000">${escXml(hriText)}</text>`
    : "";

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${widthMm}mm" height="${totalHmm}mm" viewBox="0 0 ${widthDots} ${totalH}" shape-rendering="crispEdges" style="image-rendering:pixelated;background:#fff">${titleTag}<rect width="${widthDots}" height="${totalH}" fill="#fff"/><g fill="#000">${rects.join("")}</g>${hriTag}</svg>`;
}

export function defaultPresetFor(symbology) {
  if (symbology === "QR") return "mes-internal-2d-qr";
  if (symbology === "DATAMATRIX" || symbology === "GS1_DATAMATRIX") return "mes-internal-2d-dm";
  if (symbology === "EAN13") return "gs1-sst1-pos-ean13";
  return "mes-internal-1d";
}

/**
 * High-level 6-gate BQA validation & approval workflow for ALL 8 1D & 2D symbologies:
 * CODE128, GS1_128, CODE39, ITF14, EAN13, QR, DATAMATRIX, GS1_DATAMATRIX.
 */
export async function validateAndApproveLabel({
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
  requiredAis = [],
  requireGs1 = false,
  requireSymbology = false,
  runDegradations = false,
  maxNoReads = null,
  payloadFormat = "auto",
  sourceReference = null,
} = {}) {
  const printer = getPrinterProfile(printerProfileId);
  const label = customLabelSpec ?? getLabelSpec(labelSpecId);
  const sst = getSstPreset(sstPresetId ?? defaultPresetFor(symbology));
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

  if (!sst.symbologies.includes(symbology)) reasonCodes.push("SST_SYMBOLOGY_MISMATCH");
  if (!payload.isWellFormed()) reasonCodes.push("INVALID_UNICODE_PAYLOAD");
  if (payload.length > 4096) reasonCodes.push("PAYLOAD_LIMIT_EXCEEDED");

  // Opt-in GS1 Digital Link payload format (default "auto" keeps payload byte-for-byte).
  let encodingPayload = payload;
  let digitalLinkInfo = null;
  if (payloadFormat !== "auto") {
    if (payloadFormat === "digital-link") {
      if (symbology !== "GS1_DATAMATRIX") {
        reasonCodes.push("DIGITAL_LINK_FORMAT_UNSUPPORTED");
      } else {
        const dl = parseGs1DigitalLink(payload);
        if (!dl.ok) {
          reasonCodes.push(dl.code);
        } else {
          encodingPayload = dl.canonicalElementString;
          digitalLinkInfo = {
            originalDigitalLink: payload,
            canonicalElementString: dl.canonicalElementString,
            format: dl.format,
          };
        }
      }
    } else {
      reasonCodes.push("INVALID_PAYLOAD_FORMAT");
    }
  }
  if (typeof runDegradations !== "boolean" || (maxNoReads !== null &&
      (!Number.isInteger(maxNoReads) || maxNoReads < 0 || maxNoReads > 13))) {
    reasonCodes.push("INVALID_STRESS_POLICY");
  }
  if (typeof requireSymbology !== "boolean") reasonCodes.push("INVALID_SYMBOLOGY_POLICY");
  if (typeof code39Mod43 !== "boolean") reasonCodes.push("INVALID_CODE39_MOD43");
  if (!Array.isArray(requiredAis)) reasonCodes.push("GS1_INVALID_REQUIRED_AIS");
  // Gate 1: GS1 grammar validation when GS1 symbology is requested
  const isGs1 = symbology === "GS1_128" || symbology === "GS1_DATAMATRIX";
  if (!isGs1 && (requireGs1 || requiredAis?.length)) reasonCodes.push("GS1_SYMBOLOGY_REQUIRED");
  if (isGs1) {
    if (/^\][A-Za-z][0-9A-Za-z]/.test(encodingPayload)) {
      reasonCodes.push("GS1_AIM_PREFIX_NOT_ALLOWED_IN_ENCODER");
    } else {
      try {
        const gs1 = parseGs1ElementString(encodingPayload, { requiredAis });
        parsedGs1Fields = gs1.fields;
        if (symbology === "GS1_128" && encodingPayload.replace(/\x1d/g, "").length > 48) reasonCodes.push("GS1_128_TOO_LONG");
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
        encoded = encodeCode128Optimal(encodingPayload, { gs1: symbology === "GS1_128" });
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
        encoded = encodeDataMatrix(encodingPayload, { gs1: symbology === "GS1_DATAMATRIX" });
        decoders = [async (b, w, h) => verifyDataMatrixBitmap(b, w, h), ...extraDecoders];
        decoderNames.push("bqa-datamatrix-rs-verifier");
      } else {
        reasonCodes.push(`UNSUPPORTED_SYMBOLOGY:${symbology}`);
      }
    } catch (err) {
      reasonCodes.push(err.message);
    }
  }

  const buildFallback = (issues = reasonCodes) => {
    if (!issues.every(code => ["DOES_NOT_FIT", "NO_INTEGER_DOT_CANDIDATE_FOR_PRINTER_AND_SST", "GS1_128_TOO_LONG", "UNENCODABLE_CHARACTER"].includes(code))) return null;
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
    if (sstPresetId != null || !["CODE128", "GS1_128"].includes(symbology)) return null;
    const usableW = label.widthMm - 2 * (label.marginMm ?? 0);
    const usableH = label.heightMm - 2 * (label.marginMm ?? 0);
    const isAscii = /^[\x00-\x7f]*$/.test(encodingPayload);
    if (!isAscii) {
      if (isGs1) return null;
      const qr = planQrSymbol({
        payloadBytes: new TextEncoder().encode(encodingPayload).length,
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
      payload: encodingPayload,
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
  const expectedBytes = new TextEncoder().encode(encodingPayload);
  // Capture the order before any asynchronous or application-supplied reader
  // runs. Otherwise a changed order could be credited to the earlier artwork.
  const source = sourceReference === null ? null : {...sourceReference};
  const defaultHri = parsedGs1Fields
    ? parsedGs1Fields.map(f => "(" + f.ai + ")" + f.value).join("")
    : payload;
  const displayText = safeHriText(hriText ?? (isLinear ? defaultHri : ""));
  const hriDots = hriLineDots(displayText, chosenK);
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
    // Require a separate reader on the original dots. Never repair defects
    // when certifying the digital master. Code 39 stripping is explicit.
    decoders.push(async (bitmap, width, height) => {
      try {
        return await decodeOfflineBarcode({gray:toGray255(bitmap),width,height,
          code39Mod43:symbology === "CODE39" && code39Mod43,recover:false});
      } catch {
        throw new Error("OFFLINE_READER_UNAVAILABLE");
      }
    });
    const approved = await approve(
      { kind: encoded.kind, payload, symbols: encoded.symbols, moduleDots: chosenK, barHeightDots, bwrDots, hriDots },
      profileObj,
      expectedBytes,
      decoders,
    );
    const expectedRawHex = [...expectedBytes].map((b) => b.toString(16).padStart(2, "0")).join("");
    const payloadDigest = sha256Sync(expectedBytes);
    if (source !== null && !matchesSourceReference(source, {
      symbology:encoded.kind, payloadDigest,
    })) throw new Error("SOURCE_REFERENCE_MISMATCH");
    const svg = renderSvg
      ? renderPixelExactSvg(approved, {
          symbols: encoded.symbols,
          dotsPerMm: printer.dotsPerMm,
          hriText: displayText,
        })
      : null;
    const pngDataUrl = renderPng
      ? encode1BitPngDataUrl(approved.bitmap, approved.widthDots, approved.heightDots, { dotsPerMm: printer.dotsPerMm })
      : null;

    const result = {
      approved: true,
      reasonCodes: [],
      profileVersion: `${printer.id}@${printer.version}`,
      sstPresetId: sst.id,
      encoderVersion: `mes-barcode-bqa@${BQA_ENGINE_VERSION}`,
      decoderVersions: approved.decodersVerified,
      dotCandidates,
      artifact: Object.freeze({
        format: "DOTMAP_1BIT",
        printerProfileId: printer.id,
        dotsPerMm: printer.dotsPerMm,
        labelWidthMm: label.widthMm,
        labelHeightMm: label.heightMm,
        marginMm: label.marginMm ?? 0,
        quietLeftDots: approved.quietLeftDots,
        quietVerticalDots: approved.quietVerticalDots,
        symbology: encoded.kind,
        requireSymbology,
        sha256: approved.sha256,
        moduleDots: approved.moduleDots,
        xMm: approved.xMm,
        widthDots: approved.widthDots,
        heightDots: approved.heightDots,
        widthMm: approved.widthMm,
        heightMm: Number(((approved.heightDots + hriDots) / printer.dotsPerMm).toFixed(4)),
        bitmapHeightMm: approved.heightMm,
        svgHeightMm: renderSvg ? Number(((approved.heightDots + hriDots) / printer.dotsPerMm).toFixed(4)) : null,
        hriText: displayText,
        bwrDots,
        code39Mod43: symbology === "CODE39" ? code39Mod43 : null,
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
        ...(digitalLinkInfo ? { digitalLink: digitalLinkInfo } : {}),
      }),
    };
    checkLabelExports(result.artifact);
    if (runDegradations || maxNoReads !== null) {
      const stress = await runBarcodeStressSuite(result.artifact);
      result.stressProfile = stress;
      if (!stress.baseCascadeOk) result.reasonCodes.push("STRESS_BASE_DECODE_FAILED");
      if (stress.misreads > 0 || stress.base.verdict === "MISREAD") result.reasonCodes.push("STRESS_MISREAD");
      if (maxNoReads !== null && stress.noReads > maxNoReads) result.reasonCodes.push("STRESS_NO_READ_LIMIT");
      if (result.reasonCodes.length) {
        result.approved = false;
        delete result.artifact;
        return result;
      }
    }
    // Only the mandatory built-ins count here. Additional application decoders
    // cannot assert a new implementation family by changing their display name.
    const readers = approved.decodersVerified;
    const builtIn = readers.slice(0, decoderNames.length);
    if (!builtIn.length || builtIn.length !== decoderNames.length || readers.at(-1) !== "zxing-cpp-wasm") {
      throw new Error("DECODE_MISMATCH");
    }
    issuedArtifacts.set(result.artifact, Object.freeze({
      symbology: encoded.kind, payloadDigest, bitmapDigest: approved.sha256,
      profileVersion: result.profileVersion, sstPresetId: sst.id, gs1Release: sst.gs1Release,
      engineVersion: BQA_ENGINE_VERSION,
      readers: Object.freeze([
        ...builtIn.map(engine => Object.freeze({engine, version: BQA_ENGINE_VERSION, family: "barcodeqa"})),
        Object.freeze({engine: "zxing-wasm", version: "3.1.9", family: "zxing"}),
      ]),
      inputBytes: "matched", readerAgreement: "matched", readerFamilies: "distinct_software",
      sourceReference: source === null ? "not_provided" : "matched",
      sourceLabelId: source?.labelId ?? null,
      svg: svg === null ? "not_requested" : "matched",
      png: pngDataUrl === null ? "not_requested" : "matched",
      physicalScan: "unmeasured", isoGrade: "unmeasured", isCertification: false,
    }));
    return result;
  } catch (err) {
    return {
      approved: false,
      reasonCodes: [err.message],
      profileVersion: `${printer.id}@${printer.version}`,
      sstPresetId: sst.id,
      encoderVersion: `mes-barcode-bqa@${BQA_ENGINE_VERSION}`,
      decoderVersions: decoderNames,
      dotCandidates,
      recommendedFallback: buildFallback([err.message]),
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
export function auditRenderedBarcodeSpec({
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

// Compare only pitches that are legal for this printer and this preset.
// A recommendation never issues an image or authorizes a print operation.
export async function recommendLabelPitch(options={}) {
  if (options.moduleDots != null) throw new Error("FIXED_MODULE_DOTS");
  const symbology=options.symbology ?? "CODE128";
  const printer=getPrinterProfile(options.printerProfileId ?? "toshiba-bfv4-gs-203");
  const sst=getSstPreset(options.sstPresetId ?? defaultPresetFor(symbology));
  const pitches=validIntegerDotCandidates(printer.dotsPerMm,sst.minXmm,sst.maxXmm);
  const candidates=[];
  for (const {moduleDots,xMm} of pitches) {
    const trial=await validateAndApproveLabel({...options,symbology,moduleDots,runDegradations:true,
      renderPng:false,renderSvg:false});
    const s=trial.stressProfile;
    candidates.push({moduleDots,xMm,eligible:trial.approved,reasonCodes:trial.reasonCodes,
      ...(trial.approved ? {widthMm:trial.artifact.widthMm,heightMm:trial.artifact.heightMm} : {}),
      ...(s ? {correct:s.cascadePassed,noReads:s.noReads,misreads:s.misreads,total:s.totalCases} : {}),
    });
  }
  const distance=c=>Math.abs(sst.targetXmm-c.xMm);
  const eligible=candidates.filter(c=>c.eligible);
  eligible.sort((a,b)=>a.noReads-b.noReads || distance(a)-distance(b) || b.moduleDots-a.moduleDots);
  const recommendedModuleDots=eligible[0]?.moduleDots ?? null;
  return {
    symbology,printerProfileId:printer.id,sstPresetId:sst.id, recommendedModuleDots,candidates,
    reasonCodes:recommendedModuleDots ? [] : candidates.length ?
      [...new Set(candidates.flatMap(c=>c.reasonCodes))] : ["NO_INTEGER_DOT_CANDIDATE_FOR_PRINTER_AND_SST"],
  };
}
