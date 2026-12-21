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
export function encodeDataMatrix(payload, { gs1 = false } = {}) {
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
export function verifyDataMatrixBitmap(bitmap, width, height) {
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
