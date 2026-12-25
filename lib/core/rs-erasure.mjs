/**
 * Pure Zero-Dependency GF(2^8) Reed-Solomon Error-and-Erasure Decoder + ISO/IEC 15415 UEC Calculator (v0.5.0).
 *
 * Supports both:
 * - ISO/IEC 18004 QR Code (`poly = 0x11D`, `fcr = 0`)
 * - ISO/IEC 16022 Data Matrix ECC200 (`poly = 0x12D`, `fcr = 1`)
 *
 * Simultaneously corrects `e` unknown errors and `s` known-position erasures whenever
 * `2*e + s <= ecCount`, unlocking up to 2x recovery capacity when low-modulation cells
 * are flagged as erasures, and computes exact ISO/IEC 15415 Unused Error Correction (UEC).
 *
 * Isomorphic pure JS, zero node:* imports.
 */

const _rseTables = new Map();

function _rseGetField(poly) {
  if (_rseTables.has(poly)) return _rseTables.get(poly);
  const exp = new Uint8Array(512);
  const log = new Uint8Array(256);
  let x = 1;
  for (let i = 0; i < 255; i++) {
    exp[i] = x;
    log[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= poly;
  }
  for (let i = 255; i < 512; i++) exp[i] = exp[i - 255];
  const tbl = { exp, log };
  _rseTables.set(poly, tbl);
  return tbl;
}

function _rseMul(tbl, a, b) {
  if (a === 0 || b === 0) return 0;
  return tbl.exp[tbl.log[a] + tbl.log[b]];
}

function _rseDiv(tbl, a, b) {
  if (b === 0) throw new Error("GF256_DIV_ZERO");
  if (a === 0) return 0;
  return tbl.exp[(tbl.log[a] + 255 - tbl.log[b]) % 255];
}

function _rsePow(tbl, a, n) {
  if (n === 0) return 1;
  if (a === 0) return 0;
  const e = ((tbl.log[a] * n) % 255 + 255) % 255;
  return tbl.exp[e];
}

function _rsePolyMul(tbl, a, b) {
  const out = new Uint8Array(a.length + b.length - 1);
  for (let i = 0; i < a.length; i++) {
    if (a[i] === 0) continue;
    for (let j = 0; j < b.length; j++) {
      if (b[j] === 0) continue;
      out[i + j] ^= _rseMul(tbl, a[i], b[j]);
    }
  }
  return out;
}

function _rsePolyEvalAsc(tbl, poly, x) {
  // poly[0] + poly[1]*x + poly[2]*x^2 + ...
  let acc = 0;
  let xp = 1;
  for (let i = 0; i < poly.length; i++) {
    if (poly[i] !== 0) acc ^= _rseMul(tbl, poly[i], xp);
    xp = _rseMul(tbl, xp, x);
  }
  return acc;
}

/**
 * Computes Reed-Solomon syndromes S_0 .. S_{ecCount-1} for codeword vector `cw`
 * (highest-degree coefficient at index 0, matching QR and DataMatrix transmission order).
 */
export function rsComputeSyndromes(codewords, ecCount, { poly = 0x11d, fcr = 0 } = {}) {
  if (!(codewords instanceof Uint8Array || Array.isArray(codewords))) throw new Error("INVALID_RS_CODEWORDS");
  if (!Number.isInteger(ecCount) || ecCount < 1 || ecCount >= codewords.length) throw new Error("INVALID_RS_EC_COUNT");
  const tbl = _rseGetField(poly);
  const syn = new Uint8Array(ecCount);
  for (let i = 0; i < ecCount; i++) {
    const root = tbl.exp[(fcr + i) % 255];
    let acc = 0;
    for (let j = 0; j < codewords.length; j++) {
      acc = _rseMul(tbl, acc, root) ^ (codewords[j] & 0xff);
    }
    syn[i] = acc;
  }
  return syn;
}

/**
 * Computes ISO/IEC 15415 Unused Error Correction (UEC) fraction and continuous/letter grade.
 * UEC = 1 - (2 * errorsCorrected + erasuresCorrected) / ecCount.
 */
export function computeUecGrade(errorsCorrected, erasuresCorrected, ecCount) {
  if (!Number.isInteger(ecCount) || ecCount < 1) throw new Error("INVALID_RS_EC_COUNT");
  const used = 2 * Math.max(0, errorsCorrected) + Math.max(0, erasuresCorrected);
  const uec = Math.max(0, Math.min(1, 1 - used / ecCount));
  const pct = Number((uec * 100).toFixed(2));
  let letter = "F";
  let grade = 0.0;
  if (uec >= 0.62) {
    letter = "A";
    grade = 4.0;
  } else if (uec >= 0.50) {
    letter = "B";
    grade = 3.0 + (uec - 0.50) / 0.12;
  } else if (uec >= 0.37) {
    letter = "C";
    grade = 2.0 + (uec - 0.37) / 0.13;
  } else if (uec >= 0.25) {
    letter = "D";
    grade = 1.0 + (uec - 0.25) / 0.12;
  } else {
    letter = "F";
    grade = Math.max(0, uec / 0.25);
  }
  return {
    uec: Number(uec.toFixed(4)),
    uecPct: pct,
    grade: Math.floor(grade * 10 + 1e-9) / 10,
    letterGrade: letter,
  };
}

/**
 * Decodes a GF(256) Reed-Solomon block with optional known erasure positions.
 * Corrects any combination of `e` errors and `s` erasures with `2*e + s <= ecCount`,
 * and re-verifies all syndromes === 0 before returning success.
 *
 * @param {Uint8Array|number[]} codewords Received block (index 0 = highest degree x^{n-1})
 * @param {number} ecCount Number of parity codewords (n - k)
 * @param {number[]} [erasurePositions=[]] 0-based indices into `codewords` flagged as erasures
 * @param {object} [options] `{ poly: 0x11d (QR) | 0x12d (DM), fcr: 0 (QR) | 1 (DM) }`
 */
export function rsDecodeWithErasures(codewords, ecCount, erasurePositions = [], {
  poly = 0x11d,
  fcr = 0,
} = {}) {
  const cw = Uint8Array.from(codewords, (v) => v & 0xff);
  const n = cw.length;
  if (!Number.isInteger(ecCount) || ecCount < 1 || ecCount >= n || n > 255) {
    return { ok: false, code: "INVALID_RS_PARAMETERS" };
  }
  const uniqueErasures = [...new Set(erasurePositions)].filter((pos) => Number.isInteger(pos) && pos >= 0 && pos < n);
  if (uniqueErasures.length !== erasurePositions.length) {
    return { ok: false, code: "INVALID_ERASURE_POSITIONS" };
  }
  if (uniqueErasures.length > ecCount) {
    return { ok: false, code: "TOO_MANY_ERASURES", ecCount, erasureCount: uniqueErasures.length };
  }

  const tbl = _rseGetField(poly);
  const syn = rsComputeSyndromes(cw, ecCount, { poly, fcr });
  if (syn.every((v) => v === 0)) {
    return {
      ok: true,
      corrected: cw,
      errorsCorrected: 0,
      erasuresCorrected: 0,
      ecCount,
      ...computeUecGrade(0, 0, ecCount),
    };
  }

  // Build erasure locator Lambda_E(x) = prod_{j in E} (1 - X_j * x), where X_j = alpha^{n - 1 - j}
  let lambdaE = new Uint8Array([1]);
  const erasureXSet = new Set();
  for (const pos of uniqueErasures) {
    const power = n - 1 - pos;
    const Xj = tbl.exp[power % 255];
    erasureXSet.add(Xj);
    lambdaE = _rsePolyMul(tbl, lambdaE, new Uint8Array([1, Xj]));
  }

  // Forney modified syndromes T(x) = S(x) * Lambda_E(x) mod x^{ecCount}
  const prodSE = _rsePolyMul(tbl, syn, lambdaE);
  const modSyn = new Uint8Array(ecCount);
  for (let i = 0; i < ecCount; i++) modSyn[i] = i < prodSE.length ? prodSE[i] : 0;

  // Berlekamp-Massey for unknown error locator Lambda_U(x) over syndromes [s..ecCount-1]
  const sCount = uniqueErasures.length;
  let C = new Uint8Array([1]);
  let B = new Uint8Array([1]);
  let L = 0;
  let m = 1;
  let b = 1;
  for (let r = sCount; r < ecCount; r++) {
    let d = modSyn[r];
    for (let i = 1; i <= L; i++) {
      d ^= _rseMul(tbl, C[i] ?? 0, modSyn[r - i]);
    }
    if (d === 0) {
      m++;
    } else {
      const T = C.slice();
      const coef = _rseDiv(tbl, d, b);
      const nextLen = Math.max(C.length, B.length + m);
      const nextC = new Uint8Array(nextLen);
      nextC.set(C);
      for (let i = 0; i < B.length; i++) {
        nextC[i + m] ^= _rseMul(tbl, coef, B[i]);
      }
      C = nextC;
      if (2 * L <= r - sCount) {
        L = r - sCount + 1 - L;
        B = T;
        b = d;
        m = 1;
      } else {
        m++;
      }
    }
  }

  // Trim trailing zeros on Lambda_U
  let degU = C.length - 1;
  while (degU > 0 && C[degU] === 0) degU--;
  const lambdaU = C.subarray(0, degU + 1);

  if (2 * degU + sCount > ecCount) {
    return { ok: false, code: "UNCORRECTABLE_RS_BLOCK", ecCount, erasureCount: sCount, estimatedErrors: degU };
  }

  // Combined locator Psi(x) = Lambda_E(x) * Lambda_U(x)
  const psi = _rsePolyMul(tbl, lambdaE, lambdaU);
  let degPsi = psi.length - 1;
  while (degPsi > 0 && psi[degPsi] === 0) degPsi--;
  const psiTrim = psi.subarray(0, degPsi + 1);

  // Chien search over codeword positions 0..n-1: root x = X_j^{-1} = alpha^{-(n - 1 - pos)}
  const errLocations = [];
  for (let pos = 0; pos < n; pos++) {
    const power = n - 1 - pos;
    const xInv = tbl.exp[(255 - (power % 255)) % 255];
    if (_rsePolyEvalAsc(tbl, psiTrim, xInv) === 0) {
      errLocations.push({ pos, X: tbl.exp[power % 255], xInv });
    }
  }
  if (errLocations.length !== degPsi) {
    return { ok: false, code: "RS_CHIEN_ROOT_MISMATCH", expectedRoots: degPsi, foundRoots: errLocations.length };
  }

  // Error evaluator Omega(x) = S(x) * Psi(x) mod x^{ecCount}
  const omegaFull = _rsePolyMul(tbl, syn, psiTrim);
  const omega = new Uint8Array(ecCount);
  for (let i = 0; i < ecCount; i++) omega[i] = i < omegaFull.length ? omegaFull[i] : 0;

  // Formal derivative Psi'(x) in characteristic 2: keep odd-degree terms shifted down by 1
  const psiPrime = new Uint8Array(Math.max(1, psiTrim.length - 1));
  for (let i = 1; i < psiTrim.length; i += 2) {
    psiPrime[i - 1] = psiTrim[i];
  }

  // Forney error magnitudes: e_j = X_j^{1 - fcr} * Omega(X_j^{-1}) / Psi'(X_j^{-1})
  let actualErrors = 0;
  let actualErasures = 0;
  for (const { pos, X, xInv } of errLocations) {
    const num = _rsePolyEvalAsc(tbl, omega, xInv);
    const den = _rsePolyEvalAsc(tbl, psiPrime, xInv);
    if (den === 0) return { ok: false, code: "RS_FORNEY_ZERO_DERIVATIVE" };
    const scale = fcr === 0 ? X : (fcr === 1 ? 1 : _rsePow(tbl, X, 1 - fcr));
    const mag = _rseMul(tbl, scale, _rseDiv(tbl, num, den));
    cw[pos] ^= mag;
    if (mag !== 0) {
      if (erasureXSet.has(X)) actualErasures++;
      else actualErrors++;
    }
  }

  // Final mandatory syndrome check (fail closed on miscorrection!)
  const postSyn = rsComputeSyndromes(cw, ecCount, { poly, fcr });
  if (!postSyn.every((v) => v === 0)) {
    return { ok: false, code: "RS_POST_SYNDROME_NONZERO" };
  }

  return {
    ok: true,
    corrected: cw,
    errorsCorrected: actualErrors,
    erasuresCorrected: actualErasures,
    ecCount,
    ...computeUecGrade(actualErrors, actualErasures, ecCount),
  };
}

/**
 * Selects up to `maxErasures` codeword indices whose minimum cell modulation falls below `minModulation`
 * so RS erasure decoding can recover up to 2x damaged codewords from low-contrast/damaged modules.
 */
export function selectModulationErasures(codewordModulations, {
  maxErasures = 4,
  minModulation = 0.20,
} = {}) {
  if (!Array.isArray(codewordModulations) || !Number.isInteger(maxErasures) || maxErasures < 0) {
    throw new Error("INVALID_MODULATION_INPUT");
  }
  return codewordModulations
    .map((mod, idx) => ({ idx, mod: Number(mod) }))
    .filter((entry) => Number.isFinite(entry.mod) && entry.mod < minModulation)
    .sort((a, b) => a.mod - b.mod || a.idx - b.idx)
    .slice(0, maxErasures)
    .map((entry) => entry.idx);
}
