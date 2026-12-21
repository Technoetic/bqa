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
export function buildTpclLabel({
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
export function buildTpcl2dLabel({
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
