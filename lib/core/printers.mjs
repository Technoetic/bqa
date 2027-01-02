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

import { isIssuedArtifact, sha256Sync } from "./approve.mjs";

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
export function buildTpclLabel({
  pitchMm,
  printWidthMm,
  printHeightMm,
  barcodeType = "9",
  symbology = "CODE128",
  gs1 = false,
  xTenthMm = 40,
  yTenthMm = 30,
  narrowDots = 3,
  heightTenthMm = 130,
  printHumanReadable = true,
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
  assertFiniteRange(heightTenthMm, "heightTenthMm", 1, 1000);
  assertPositiveInt(narrowDots, "narrowDots", 15);
  if (gs1 || symbology !== "CODE128") throw new Error("TPCL_REQUIRES_APPROVED_DOTMAP");
  assertPositiveInt(copies, "copies", 9999);
  if (barcodeType !== "9") throw new Error("TPCL_INVALID_BARCODE_TYPE");
  assertSafePrinterString(data, { allowGs: false, allowGt: false, label: "tpcl_data" });

  const ESC = "\x1b";
  const LF_NUL = "\n\0";
  const pad4 = (v) => String(Math.round(v)).padStart(4, "0");
  const pad2 = (v) => String(Math.round(v)).padStart(2, "0");
  const cmds = [];
  if (includeHeadCheck) cmds.push(`${ESC}HD${LF_NUL}`);
  cmds.push(`${ESC}D${pad4(pitchMm * 10)},${pad4(printWidthMm * 10)},${pad4(printHeightMm * 10)}${LF_NUL}`);
  cmds.push(`${ESC}C${LF_NUL}`);
  cmds.push(`${ESC}XB00;${pad4(xTenthMm)},${pad4(yTenthMm)},${barcodeType},1,${pad2(narrowDots)},0,${pad4(heightTenthMm)},+0000000000,000,${printHumanReadable ? 1 : 0},00${LF_NUL}`);
  cmds.push(`${ESC}RB00;${data}${LF_NUL}`);
  cmds.push(`${ESC}XS;I,${pad4(copies)},0002C5200${LF_NUL}`);
  if (includeStatusRequest) cmds.push(`${ESC}WS${LF_NUL}`);
  return cmds.join("");
}

/**
 * Packs a BQA-approved 1-bit dotmap (0=white, 1=black) into row-major MSB-first bytes
 * and emits a lossless TOSHIBA TPCL [ESC] SG graphic packet (1:1 hardware dot transmission).
 * Immune to firmware symbology quirks, character encoding limits, and Code 128 escape ambiguities.
 */
export function buildTpclGraphicDotmap({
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
  // B-FV4 Interface Specification §6.3.22, pp. 174–180. Mode 0 sends
  // high/low nibbles as 0x30..0x3F, with each scanline padded to eight dots.
  const { packed, bytesPerRow } = packPrintRows(bitmap, widthDots, heightDots);
  let nibbles = "";
  for (const b of packed) nibbles += String.fromCharCode(0x30 + (b >> 4), 0x30 + (b & 15));
  const ESC = "\x1b";
  const LF_NUL = "\n\0";
  const pad4 = (v) => String(Math.round(v)).padStart(4, "0");
  const cmds = [];
  if (includeHeadCheck) cmds.push(`${ESC}HD${LF_NUL}`);
  cmds.push(`${ESC}D${pad4(pitchMm * 10)},${pad4(printWidthMm * 10)},${pad4(printHeightMm * 10)}${LF_NUL}`);
  cmds.push(`${ESC}C${LF_NUL}`);
  cmds.push(`${ESC}SG;${pad4(xTenthMm)},${pad4(yTenthMm)},${pad4(widthDots)},${pad4(heightDots)},0,${nibbles}${LF_NUL}`);
  cmds.push(`${ESC}XS;I,${pad4(copies)},0002C5200${LF_NUL}`);
  cmds.push(`${ESC}WS${LF_NUL}`);
  return {
    packet: cmds.join(""),
    bytesPerRow,
    totalGraphicBytes: packed.length,
    wireGraphicBytes: nibbles.length,
  };
}

/**
 * Builds a ZPL II native Code 128 label command packet using Automatic mode (^BCN,...,A)
 * so alphanumeric and numeric payloads both encode accurately, with ^FH\ hex escaping
 * for ^, ~, \ and >0 escaping for literal '>' to prevent ZPL/Code128 command injection.
 */
export function buildZplCode128Label({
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
export function buildZpl2dLabel({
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
    if (gs1) throw new Error("GS1_QR_NOT_SUPPORTED");
    let safeFd = "";
    for (let i = 0; i < data.length; i++) {
      const ch = data[i];
      if (ch === "\x1d") safeFd += "\\1D";
      else if (ch === "^" || ch === "~" || ch === "\\") safeFd += escapeZplBackslashHex(ch);
      else safeFd += ch;
    }
    if (!["L", "M", "Q", "H"].includes(qrEcc)) throw new Error("QR_INVALID_ECC");
    const eccChar = qrEcc;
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
      `^BXN,${moduleDots},200,,,,_`,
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
export function buildTpcl2dLabel({
  symbology = "DATAMATRIX",
  pitchMm = 33,
  printWidthMm = 70,
  printHeightMm = 30,
  xTenthMm = 40,
  yTenthMm = 30,
  cellDots = 4,
  gs1 = false,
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
  if (gs1 || symbology === "GS1_DATAMATRIX") throw new Error("TPCL_REQUIRES_APPROVED_DOTMAP");
  if (symbology === "QR") assertPositiveInt(cellDots, "cellDots", 52);
  assertSafePrinterString(data, { allowGs: false, allowGt: false, label: "tpcl2d_data" });

  const ESC = "\x1b";
  const LF_NUL = "\n\0";
  const pad4 = (v) => String(Math.round(v)).padStart(4, "0");
  const pad2 = (v) => String(Math.round(v)).padStart(2, "0");
  const cmds = [];
  if (includeHeadCheck) cmds.push(`${ESC}HD${LF_NUL}`);
  cmds.push(`${ESC}D${pad4(pitchMm * 10)},${pad4(printWidthMm * 10)},${pad4(printHeightMm * 10)}${LF_NUL}`);
  cmds.push(`${ESC}C${LF_NUL}`);
  if (symbology === "QR") {
    if (!["L", "M", "Q", "H"].includes(qrEcc)) throw new Error("QR_INVALID_ECC");
    const eccChar = qrEcc;
    cmds.push(`${ESC}XB00;${pad4(xTenthMm)},${pad4(yTenthMm)},T,${eccChar},${pad2(cellDots)},A,0,M2${LF_NUL}`);
  } else if (symbology === "DATAMATRIX" || symbology === "GS1_DATAMATRIX") {
    cmds.push(`${ESC}XB00;${pad4(xTenthMm)},${pad4(yTenthMm)},Q,20,${pad2(cellDots)},05,0${LF_NUL}`);
  } else {
    throw new Error(`TPCL2D_UNSUPPORTED_SYMBOLOGY:${symbology}`);
  }
  cmds.push(`${ESC}RB00;${data}${LF_NUL}`);
  cmds.push(`${ESC}XS;I,${pad4(copies)},0002C5200${LF_NUL}`);
  cmds.push(`${ESC}WS${LF_NUL}`);
  return cmds.join("");
}

function packPrintRows(bitmap, widthDots, heightDots) {
  if (!(bitmap instanceof Uint8Array) || !Number.isSafeInteger(widthDots) || !Number.isSafeInteger(heightDots) ||
      widthDots < 1 || heightDots < 1 || bitmap.length !== widthDots * heightDots || bitmap.length > 4_000_000) {
    throw new Error("INVALID_BITMAP_DIMENSIONS");
  }
  const bytesPerRow = Math.ceil(widthDots / 8);
  const packed = new Uint8Array(bytesPerRow * heightDots);
  for (let y = 0; y < heightDots; y++) {
    for (let x = 0; x < widthDots; x++) {
      const bit = bitmap[y * widthDots + x];
      if (bit > 1) throw new Error("INVALID_BITMAP_PIXEL");
      if (bit) packed[y * bytesPerRow + (x >> 3)] |= 0x80 >> (x & 7);
    }
  }
  return { packed, bytesPerRow };
}

export function buildZplGraphicDotmap({ bitmap, widthDots, heightDots, xDots = 0, yDots = 0, copies = 1 }) {
  assertPositiveInt(copies, "copies", 9999);
  assertFiniteRange(xDots, "xDots", 0, 9999);
  assertFiniteRange(yDots, "yDots", 0, 9999);
  const { packed, bytesPerRow } = packPrintRows(bitmap, widthDots, heightDots);
  // Split only at row boundaries. Each ^GF byte count is limited to five digits.
  const rows = Math.floor(99999 / bytesPerRow);
  if (!rows) throw new Error("ZPL_GRAPHIC_ROW_TOO_WIDE");
  const lines = ["^XA"];
  for (let y = 0; y < heightDots; y += rows) {
    const block = packed.subarray(y * bytesPerRow, (y + rows) * bytesPerRow);
    const hex = Array.from(block, b => b.toString(16).toUpperCase().padStart(2, "0")).join("");
    lines.push("^FO" + Math.round(xDots) + "," + (Math.round(yDots) + y),
      "^GFA," + block.length + "," + block.length + "," + bytesPerRow + "," + hex + "^FS");
  }
  lines.push("^PQ" + copies + ",0,1,Y", "^XZ");
  return lines.join("\n") + "\n";
}

// Unpack the actual wire nibbles without calling the packer. Validate placement,
// stripe boundaries and all row padding, including non-byte-aligned symbols.
function checkPrinterRaster(a, packet, language, copies, pitchMm) {
  const w = a.widthDots, h = a.heightDots, stride = Math.ceil(w/8);
  const origin = Math.ceil(a.marginMm * a.dotsPerMm - 1e-9);
  const check = ok => { if (!ok) throw new Error("PRINTER_DOT_MISMATCH"); };
  let nextByte = 0;
  function compare(byte) {
    const row = Math.floor(nextByte / stride);
    const col = (nextByte++ % stride) * 8;
    for (let i=0; i<8; i++) {
      const expected = col + i < w ? a.bitmap[row*w + col + i] : 0;
      check(((byte >> (7-i)) & 1) === expected);
    }
  }
  check(typeof packet === "string" && Number.isInteger(copies) && copies >= 1 && copies <= 9999);
  if (language === "TPCL") {
    const mediaPitch = pitchMm === undefined ? a.labelHeightMm + 3 : pitchMm;
    if (!Number.isFinite(mediaPitch) || mediaPitch < a.labelHeightMm || mediaPitch < 5 || mediaPitch > 999) {
      throw new Error("PRINTER_INVALID_MEDIA_PITCH");
    }
    check(a.labelHeightMm >= 5 && a.labelHeightMm <= 999 && a.labelWidthMm >= 5 && a.labelWidthMm <= 999);
    const fields = /^\x1bHD\n\0\x1bD(\d{4}),(\d{4}),(\d{4})\n\0\x1bC\n\0\x1bSG;(\d{4}),(\d{4}),(\d{4}),(\d{4}),0,([\x30-\x3f]+)\n\0\x1bXS;I,(\d{4}),0002C5200\n\0\x1bWS\n\0$/.exec(packet);
    check(fields && fields[0].length === packet.length);
    const [,pitch,width,height,x,y,cols,rows,wire,count] = fields;
    const at = Math.round(origin * 10 / a.dotsPerMm);
    check(+pitch === Math.round(mediaPitch*10) &&
      +width === Math.round(a.labelWidthMm*10) && +height === Math.round(a.labelHeightMm*10) &&
      +x === at && +y === at && +cols === w && +rows === h && +count === copies &&
      wire.length === stride*h*2);
    for (let i=0; i<wire.length; i+=2) compare((wire.charCodeAt(i)-48)*16 + wire.charCodeAt(i+1)-48);
  } else {
    check(language === "ZPL" && packet.startsWith("^XA\n"));
    const stripe = /\^FO(\d+),(\d+)\n\^GFA,(\d+),(\d+),(\d+),([A-F0-9]+)\^FS\n/y;
    let index = 4;
    while (packet.startsWith("^FO",index)) {
      stripe.lastIndex = index;
      const m = stripe.exec(packet);
      check(m);
      const [,x,y,n,bytes,line,wire] = m;
      check(+x === origin && +y === origin + nextByte/stride && +n === +bytes &&
        +n <= 99999 && +line === stride && +n % stride === 0 && +n * 2 === wire.length &&
        nextByte + +n <= h*stride);
      for (let i=0; i<wire.length; i+=2) compare(Number.parseInt(wire.slice(i,i+2),16));
      index = stripe.lastIndex;
    }
    check(packet.slice(index) === "^PQ" + copies + ",0,1,Y\n^XZ\n");
  }
  check(nextByte === stride*h);
}

export function verifyPrinterDotmap(result, packet, {language, copies = 1, pitchMm} = {}) {
  const a = result?.artifact;
  if (!result?.approved || !isIssuedArtifact(a) || sha256Sync(a.bitmap) !== a.sha256) {
    throw new Error("PRINT_APPROVAL_REQUIRED");
  }
  checkPrinterRaster(a, packet, language, copies, pitchMm);
  return {language, bitmap:"matched", placement:"matched", physicalScan:"unmeasured", isCertification:false};
}

/**
 * Use one approved source for browser, CLI and HTTP printing. Native commands
 * are available for ordinary printable data. GS1 and BWR stay on the exact
 * verified raster, so code set, start FNC1, separator and bar widths survive.
 * The raster contains the symbol and its quiet zones. HRI belongs to the SVG.
 */
export function buildApprovedPrinterJob(result, {
  copies = 1, pitchMm, emitTpcl = true, emitZpl = false, forceDotmap = false,
} = {}) {
  const a = result?.artifact;
  if (!result?.approved || !isIssuedArtifact(a) || !(a.bitmap instanceof Uint8Array) ||
      a.bitmap.length !== a.widthDots * a.heightDots || sha256Sync(a.bitmap) !== a.sha256) {
    throw new Error("PRINT_APPROVAL_REQUIRED");
  }
  const data = new TextDecoder("utf-8", {fatal:true, ignoreBOM:true}).decode(
    Uint8Array.from(a.expectedRawHex.match(/../g), b => Number.parseInt(b, 16)));
  const symbology = a.symbology;
  const c128 = symbology === "CODE128";
  const nativeCaption = c128 && a.hriText === data;
  if (emitTpcl && pitchMm !== undefined && (!Number.isFinite(pitchMm) || pitchMm < a.labelHeightMm))
    throw new Error("PRINTER_INVALID_MEDIA_PITCH");
  const native = !forceDotmap && !a.bwrDots && /^[\x20-\x7e]+$/.test(data) &&
    (c128 || symbology === "DATAMATRIX" || symbology === "QR");
  const origin = Math.ceil(a.marginMm * a.dotsPerMm - 1e-9);
  const xDots = origin + a.quietLeftDots;
  const yDots = origin + a.quietVerticalDots;
  const moduleDots = a.moduleDots;
  const raster = {bitmap: a.bitmap, widthDots: a.widthDots, heightDots: a.heightDots, copies};
  const out = {};
  if (emitTpcl) {
    const sizing = {
      pitchMm: pitchMm ?? a.labelHeightMm + 3,
      printWidthMm: a.labelWidthMm,
      printHeightMm: a.labelHeightMm,
      copies,
    };
    const toTenths = dots => Math.round(dots * 10 / a.dotsPerMm);
    const placement = {xTenthMm: toTenths(xDots), yTenthMm: toTenths(yDots)};
    if (native && !data.includes(">") && (!c128 || moduleDots <= 15 && toTenths(a.barHeightDots) <= 1000)) {
      out.tpcl = c128
        ? buildTpclLabel({...sizing, ...placement, narrowDots:moduleDots, heightTenthMm:toTenths(a.barHeightDots), printHumanReadable:nativeCaption, data})
        : buildTpcl2dLabel({...sizing, ...placement, symbology, cellDots:moduleDots, qrEcc:a.ecc, data});
      out.tpclFormat = "NATIVE";
    } else {
      out.tpcl = buildTpclGraphicDotmap({...sizing, ...raster, xTenthMm:toTenths(origin), yTenthMm:toTenths(origin)}).packet;
      out.tpclFormat = "SG_DOTMAP";
      checkPrinterRaster(a, out.tpcl, "TPCL", copies, pitchMm);
    }
  }
  if (emitZpl) {
    if (native && moduleDots <= 10) {
      out.zpl = c128
        ? buildZplCode128Label({xDots, yDots, moduleDots, barHeightDots:a.barHeightDots, data, copies, printHumanReadable:nativeCaption})
        : buildZpl2dLabel({xDots, yDots, symbology, moduleDots, qrEcc:a.ecc, data, copies});
      out.zplFormat = "NATIVE";
    } else {
      out.zpl = buildZplGraphicDotmap({...raster, xDots:origin, yDots:origin});
      out.zplFormat = "GF_DOTMAP";
      checkPrinterRaster(a, out.zpl, "ZPL", copies);
    }
  }
  // The raster contains the symbol and its quiet zone. Label-layout software
  // must place a separate human-readable caption if the job needs one.
  if (a.hriText) {
    if (emitTpcl) out.tpclHri=nativeCaption && out.tpclFormat==="NATIVE" ? "FIRMWARE" : "SEPARATE_LAYOUT";
    if (emitZpl) out.zplHri=nativeCaption && out.zplFormat==="NATIVE" ? "FIRMWARE" : "SEPARATE_LAYOUT";
  }
  return out;
}
