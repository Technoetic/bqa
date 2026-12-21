/**
 * ISO/IEC 15417 Code 128 / GS1-128:
 *  - Dynamic-Programming optimal Code Set A/B/C encoder (minimizing codeword count)
 *  - Independent subpixel T-distance (edge-to-similar-edge) ink-spread-invariant decoder
 *  - Independent naive bar-width decoder (for dual-decoder verification & A/B comparison)
 *  - Pure browser+Node isomorphic (zero node:* imports)
 */

export const CODE128_PATTERNS = Object.freeze([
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
export function encodeCode128Optimal(text, { gs1 = false } = {}) {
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

export function decodeCodewordsToString(vals) {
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
export function extractSubpixelEdgesFromLine(line, { invertLuminance = false, adaptiveThreshold = true } = {}) {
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
export function decodeCode128EdgesTDistance(edges, { allowReverse = true } = {}) {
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
export function decodeCode128TDistance(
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
export function decodeCode128Naive(bitmap, width, height, { invertLuminance = false } = {}) {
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
