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
export function encodeQrCode(payload, { ecc = "M", minVersion = 1, maxVersion = 10 } = {}) {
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
export function verifyQrBitmap(bitmap, width, height) {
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
