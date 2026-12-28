/**
 * Opt-in v0.7.0 Optical Restoration, Glare Masking -> RS Erasure Bridge,
 * 2D Illumination Flattening, 4-Point Projective Homography Rectification,
 * 2D Upsampled DFT Sub-Pixel Shift, and Boundary-Safe BID / MISE Deconvolution.
 *
 * Pure isomorphic JS, zero node:* imports, zero external runtime dependencies.
 * Conceptually informed by:
 * - van Dokkum (PASP 2001, arXiv:astro-ph/0108003, DOI:10.1086/323894) — L.A.Cosmic Laplacian edge rejection
 * - astropy/photutils (BSD-3-Clause, concept only) & TEMPLATES (arXiv:2312.12518) — 2D sigma-clipped mesh illumination flattening
 * - dlbeer/quirc (ISC, concept only) & WanzenBug/rqrr (Apache-2.0, concept only) — 4-point projective homography unwarping
 * - Guizar-Sicairos, Thurman & Fienup (Optics Letters 2008, DOI:10.1364/OL.33.000156) — upsampled matrix-DFT 2D subpixel registration
 * - Basic Iterative Deconvolution (2024, arXiv:2312.11784) — FOV-boundary-corrected iterative PSF deconvolution
 * - MISE-guided Richardson-Lucy stopping (2025, arXiv:2505.10283) — automatic ringing-prevention stop rule
 *
 * Clean-room JavaScript implementation; no upstream code is copied or bundled.
 */

const _vrMaxPixels = 4_000_000;
const _vrMaxDftSide = 256;
const _vrMaxDeconvLen = 16_384;

function _vrCheckGray(gray, width, height) {
  const ok = gray instanceof Uint8Array || gray instanceof Uint8ClampedArray || gray instanceof Float32Array;
  if (!ok || !Number.isSafeInteger(width) || !Number.isSafeInteger(height) ||
      width < 2 || height < 2 || width * height > _vrMaxPixels || gray.length !== width * height) {
    throw new Error("INVALID_DECODE_INPUT");
  }
}

function _vrMedianFloat(arr) {
  if (!arr.length) return 0;
  const s = Float64Array.from(arr).sort();
  const m = s.length >> 1;
  return (s.length & 1) ? s[m] : 0.5 * (s[m - 1] + s[m]);
}

function _vrMedian3x3At(gray, width, height, x, y) {
  const vals = [];
  for (let dy = -1; dy <= 1; dy++) {
    const yy = y + dy < 0 ? 0 : (y + dy >= height ? height - 1 : y + dy);
    const row = yy * width;
    for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx < 0 ? 0 : (x + dx >= width ? width - 1 : x + dx);
      vals.push(gray[row + xx]);
    }
  }
  vals.sort((a, b) => a - b);
  return vals[4];
}

function _vrMedian5x5At(gray, width, height, x, y) {
  const vals = [];
  for (let dy = -2; dy <= 2; dy++) {
    const yy = y + dy < 0 ? 0 : (y + dy >= height ? height - 1 : y + dy);
    const row = yy * width;
    for (let dx = -2; dx <= 2; dx++) {
      const xx = x + dx < 0 ? 0 : (x + dx >= width ? width - 1 : x + dx);
      vals.push(gray[row + xx]);
    }
  }
  vals.sort((a, b) => a - b);
  return vals[vals.length >> 1];
}

/**
 * Clean-room L.A.Cosmic 2x-subsampled Laplacian edge detector for isolating
 * sharp specular glare hotspots, dust specks, and dead camera/sensor pixels
 * without masking genuine barcode bar edges (van Dokkum 2001 arXiv:astro-ph/0108003).
 *
 * Returns a binary pixel mask (`mask`: 1 = glare/spike outlier) plus a median-inpainted
 * grayscale copy (`inpaintedGray`) that preserves clean barcode structure.
 */
export function detectGlareMaskLaplacian(gray, width, height, {
  sigmaClip = 4.5,
  structureRatio = 2.0,
  polarity = "bright",
  minGlareLevel = 220,
  maxIterations = 2,
} = {}) {
  _vrCheckGray(gray, width, height);
  if (!["bright", "both"].includes(polarity)) throw new Error("INVALID_DECODE_INPUT");
  if (!Number.isFinite(sigmaClip) || sigmaClip < 1.5 || sigmaClip > 20) throw new Error("INVALID_DECODE_INPUT");
  if (!Number.isFinite(structureRatio) || structureRatio < 0.5 || structureRatio > 20) throw new Error("INVALID_DECODE_INPUT");
  if (!Number.isSafeInteger(maxIterations) || maxIterations < 1 || maxIterations > 4) throw new Error("INVALID_DECODE_INPUT");

  const total = width * height;
  const work = new Float32Array(total);
  for (let i = 0; i < total; i++) work[i] = gray[i];
  const mask = new Uint8Array(total);

  // Estimate global baseline noise sigma from 3x3 median residuals
  const residuals = [];
  const step = Math.max(1, Math.floor(Math.sqrt(total / 2500)));
  for (let y = 1; y < height - 1; y += step) {
    for (let x = 1; x < width - 1; x += step) {
      residuals.push(Math.abs(work[y * width + x] - _vrMedian3x3At(work, width, height, x, y)));
    }
  }
  const medRes = _vrMedianFloat(residuals);
  const baseNoise = Math.max(4.0, 1.4826 * medRes);

  const lapDown = new Float32Array(total);

  for (let iter = 0; iter < maxIterations; iter++) {
    // 2x subsampled nearest-neighbor expansion -> discrete Laplacian -> 2x block average
    // Algebraically equivalent to van Dokkum (2001) Eq. (5)-(7) without allocating full 4x image
    for (let y = 0; y < height; y++) {
      const ym = y > 0 ? y - 1 : 0;
      const yp = y + 1 < height ? y + 1 : height - 1;
      const r0 = y * width;
      const rm = ym * width;
      const rp = yp * width;
      for (let x = 0; x < width; x++) {
        const xm = x > 0 ? x - 1 : 0;
        const xp = x + 1 < width ? x + 1 : width - 1;
        const c = work[r0 + x];
        // On a 2x subsampled grid, each subpixel (2x+dx, 2y+dy) has 2 neighbors equal to c and 2 neighbors in adjacent pixels:
        // average of the 4 subpixel Laplacians is 0.25 * (4*c - (L + R + U + D)) = c - 0.25*(L+R+U+D)
        const lap = c - 0.25 * (work[r0 + xm] + work[r0 + xp] + work[rm + x] + work[rp + x]);
        const val = polarity === "both" ? Math.abs(lap) : Math.max(0, lap);
        lapDown[r0 + x] = val;
      }
    }

    // Estimate normal diffuse white level (85th percentile) so clean 0/255 binary barcodes
    // never false-trigger specular glare-core masking.
    const sortedSample = [];
    for (let y = 0; y < height; y += step) {
      for (let x = 0; x < width; x += step) sortedSample.push(work[y * width + x]);
    }
    sortedSample.sort((a, b) => a - b);
    const diffuseWhite = sortedSample.length ? sortedSample[Math.floor(sortedSample.length * 0.85)] : 255;

    let newlyMasked = 0;
    const toInpaint = [];
    for (let y = 1; y < height - 1; y++) {
      const row = y * width;
      for (let x = 1; x < width - 1; x++) {
        const idx = row + x;
        if (mask[idx]) continue;
        const c = work[idx];
        const lV = work[idx - 1];
        const rV = work[idx + 1];
        const uV = work[idx - width];
        const dV = work[idx + width];
        // Continuous 1D bar spine or any uniform >=2x2 2D module corner/interior is never a 1px spike
        const onVerticalBar = Math.abs(c - uV) < 15 && Math.abs(c - dV) < 15;
        const onHorizontalBar = Math.abs(c - lV) < 15 && Math.abs(c - rV) < 15;
        const inUniform2x2Block =
          (Math.abs(c - lV) < 15 && Math.abs(c - uV) < 15 && Math.abs(c - work[idx - width - 1]) < 15) ||
          (Math.abs(c - rV) < 15 && Math.abs(c - uV) < 15 && Math.abs(c - work[idx - width + 1]) < 15) ||
          (Math.abs(c - lV) < 15 && Math.abs(c - dV) < 15 && Math.abs(c - work[idx + width - 1]) < 15) ||
          (Math.abs(c - rV) < 15 && Math.abs(c - dV) < 15 && Math.abs(c - work[idx + width + 1]) < 15);

        const m3 = _vrMedian3x3At(work, width, height, x, y);
        const m5 = _vrMedian5x5At(work, width, height, x, y);
        const localScale = Math.max(baseNoise, 0.25 * Math.abs(m3 - m5));
        const sPrime = lapDown[idx] / (2 * localScale);
        const fine = Math.max(baseNoise * 0.5, Math.abs(m3 - m5));
        const ratio = lapDown[idx] / fine;

        const glareJump = c - m5;
        const isLapSpike = !onVerticalBar && !onHorizontalBar && !inUniform2x2Block &&
          sPrime >= sigmaClip && ratio >= structureRatio &&
          (polarity === "both" || c >= minGlareLevel || glareJump >= sigmaClip * baseNoise);
        const isSpecularCore = c >= minGlareLevel &&
          c >= diffuseWhite + 15 &&
          glareJump >= Math.max(20, sigmaClip * baseNoise * 0.6);

        if (isLapSpike || isSpecularCore) {
          mask[idx] = 1;
          toInpaint.push(idx);
          newlyMasked++;
        }
      }
    }

    if (newlyMasked === 0) break;
    // Inpaint newly masked pixels with local unmasked 5x5 median
    for (let k = 0; k < toInpaint.length; k++) {
      const idx = toInpaint[k];
      const x = idx % width;
      const y = (idx - x) / width;
      const neigh = [];
      for (let dy = -2; dy <= 2; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= height) continue;
        for (let dx = -2; dx <= 2; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= width) continue;
          const nIdx = yy * width + xx;
          if (!mask[nIdx]) neigh.push(work[nIdx]);
        }
      }
      work[idx] = neigh.length ? _vrMedianFloat(neigh) : _vrMedian5x5At(work, width, height, x, y);
    }
  }

  let maskedCount = 0;
  const inpaintedGray = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    if (mask[i]) maskedCount++;
    inpaintedGray[i] = Math.max(0, Math.min(255, Math.round(work[i])));
  }

  return {
    algorithm: "lacosmic-laplacian-glare-mask",
    width,
    height,
    polarity,
    sigmaClip,
    structureRatio,
    baseNoiseSigma: Number(baseNoise.toFixed(4)),
    mask,
    maskedCount,
    maskedFraction: Number((maskedCount / total).toFixed(6)),
    inpaintedGray,
    isIsoGrade: false,
    isCertification: false,
    means: "L.A.Cosmic-style Laplacian glare/spike mask isolating specular hotspots and dust while preserving barcode bars; observational preprocessing, not an ISO grade.",
  };
}

/**
 * Bridges pixel-level glare/occlusion mask (`mask`) directly into 2D symbol module
 * coordinates and Reed-Solomon codeword erasure indices for `rsDecodeWithErasures()`.
 */
export function mapGlareMaskToCodewordErasures(mask, width, height, {
  gridOriginX = 0,
  gridOriginY = 0,
  modulePxX,
  modulePxY = null,
  cols,
  rows,
  codewordMap = null,
  cellGlareThreshold = 0.25,
  maxErasures = null,
} = {}) {
  if (!(mask instanceof Uint8Array) || mask.length !== width * height) throw new Error("INVALID_DECODE_INPUT");
  const stepX = Number(modulePxX);
  const stepY = Number(modulePxY ?? modulePxX);
  if (!Number.isFinite(stepX) || !(stepX > 0) || !Number.isFinite(stepY) || !(stepY > 0)) {
    throw new Error("INVALID_DECODE_INPUT");
  }
  if (!Number.isSafeInteger(cols) || cols < 1 || !Number.isSafeInteger(rows) || rows < 1) {
    throw new Error("INVALID_DECODE_INPUT");
  }
  if (!Number.isFinite(cellGlareThreshold) || cellGlareThreshold <= 0 || cellGlareThreshold > 1) {
    throw new Error("INVALID_DECODE_INPUT");
  }

  const flaggedModules = [];
  const codewordScores = new Map();

  for (let r = 0; r < rows; r++) {
    const y0 = Math.max(0, Math.floor(gridOriginY + r * stepY));
    const y1 = Math.min(height, Math.ceil(gridOriginY + (r + 1) * stepY));
    for (let c = 0; c < cols; c++) {
      const x0 = Math.max(0, Math.floor(gridOriginX + c * stepX));
      const x1 = Math.min(width, Math.ceil(gridOriginX + (c + 1) * stepX));
      let hit = 0;
      let cnt = 0;
      for (let y = y0; y < y1; y++) {
        const rowOff = y * width;
        for (let x = x0; x < x1; x++) {
          if (mask[rowOff + x]) hit++;
          cnt++;
        }
      }
      const frac = cnt > 0 ? hit / cnt : 0;
      if (frac >= cellGlareThreshold) {
        flaggedModules.push({ row: r, col: c, glareFraction: Number(frac.toFixed(4)) });
        if (codewordMap) {
          const cwIdx = typeof codewordMap === "function" ? codewordMap(r, c) : codewordMap[r * cols + c];
          if (Number.isInteger(cwIdx) && cwIdx >= 0) {
            codewordScores.set(cwIdx, Math.max(codewordScores.get(cwIdx) ?? 0, frac));
          }
        }
      }
    }
  }

  let erasurePositions = [...codewordScores.entries()]
    .sort((a, b) => b[1] - a[1] || a[0] - b[0])
    .map(([cwIdx]) => cwIdx);
  if (maxErasures != null && Number.isSafeInteger(maxErasures) && maxErasures >= 0) {
    erasurePositions = erasurePositions.slice(0, maxErasures);
  }
  erasurePositions.sort((a, b) => a - b);

  return {
    algorithm: "glare-mask-to-rs-erasures",
    rows,
    cols,
    flaggedModuleCount: flaggedModules.length,
    flaggedModules,
    erasurePositions,
    erasureCount: erasurePositions.length,
    isIsoGrade: false,
    isCertification: false,
  };
}

/**
 * 2D sigma-clipped mesh background illumination estimator & flattener
 * (conceptually informed by astropy/photutils Background2D BSD-3-Clause and
 * TEMPLATES layered sigma clipping arXiv:2312.12518).
 *
 * Estimates the smooth local substrate illumination envelope across coarse tiles
 * using iterative sigma clipping on the upper reflectance distribution (ignoring
 * dark barcode bars), bilinearly interpolates the 2D illumination map, and normalizes
 * uneven factory lighting, vignetting, or cast shadows.
 */
export function flattenIllumination2D(gray, width, height, {
  boxSize = null,
  sigmaClip = 2.5,
  clipIterations = 3,
  targetWhite = 235,
  minBackgroundFloor = 24,
} = {}) {
  _vrCheckGray(gray, width, height);
  if (!Number.isFinite(sigmaClip) || sigmaClip < 1 || sigmaClip > 10) throw new Error("INVALID_DECODE_INPUT");
  if (!Number.isSafeInteger(clipIterations) || clipIterations < 1 || clipIterations > 8) throw new Error("INVALID_DECODE_INPUT");
  if (!Number.isFinite(targetWhite) || targetWhite < 64 || targetWhite > 255) throw new Error("INVALID_DECODE_INPUT");
  if (!Number.isFinite(minBackgroundFloor) || minBackgroundFloor < 1 || minBackgroundFloor > 200) throw new Error("INVALID_DECODE_INPUT");

  const autoBox = Math.max(12, Math.min(64, Math.floor(Math.min(width, height) / 4)));
  const bSize = boxSize != null ? Math.floor(boxSize) : autoBox;
  if (!Number.isSafeInteger(bSize) || bSize < 4 || bSize > Math.max(width, height)) {
    throw new Error("INVALID_DECODE_INPUT");
  }

  const meshCols = Math.max(2, Math.ceil(width / bSize));
  const meshRows = Math.max(2, Math.ceil(height / bSize));
  const meshBg = new Float64Array(meshCols * meshRows);

  for (let mr = 0; mr < meshRows; mr++) {
    const y0 = Math.floor((mr * height) / meshRows);
    const y1 = Math.max(y0 + 1, Math.floor(((mr + 1) * height) / meshRows));
    for (let mc = 0; mc < meshCols; mc++) {
      const x0 = Math.floor((mc * width) / meshCols);
      const x1 = Math.max(x0 + 1, Math.floor(((mc + 1) * width) / meshCols));
      const vals = [];
      for (let y = y0; y < y1; y++) {
        const rowOff = y * width;
        for (let x = x0; x < x1; x++) vals.push(gray[rowOff + x]);
      }
      vals.sort((a, b) => a - b);
      // Focus on upper 45% (light substrate pixels) then apply iterative sigma-clipping
      const startUpper = Math.floor(vals.length * 0.55);
      let active = vals.slice(startUpper);
      if (active.length < 3) active = vals;
      for (let it = 0; it < clipIterations && active.length >= 4; it++) {
        const med = active[active.length >> 1];
        const devs = active.map((v) => Math.abs(v - med)).sort((a, b) => a - b);
        const sig = Math.max(1.5, 1.4826 * devs[devs.length >> 1]);
        const kept = active.filter((v) => Math.abs(v - med) <= sigmaClip * sig);
        if (kept.length < 3 || kept.length === active.length) break;
        active = kept;
      }
      // Mean of sigma-clipped substrate estimate
      let sum = 0;
      for (let i = 0; i < active.length; i++) sum += active[i];
      meshBg[mr * meshCols + mc] = Math.max(minBackgroundFloor, sum / active.length);
    }
  }

  // Smooth the coarse mesh with a 3x3 median filter (Photutils filter_size=3 pattern)
  const smoothMesh = new Float64Array(meshCols * meshRows);
  for (let mr = 0; mr < meshRows; mr++) {
    for (let mc = 0; mc < meshCols; mc++) {
      const nb = [];
      for (let dr = -1; dr <= 1; dr++) {
        const rr = Math.max(0, Math.min(meshRows - 1, mr + dr));
        for (let dc = -1; dc <= 1; dc++) {
          const cc = Math.max(0, Math.min(meshCols - 1, mc + dc));
          nb.push(meshBg[rr * meshCols + cc]);
        }
      }
      smoothMesh[mr * meshCols + mc] = _vrMedianFloat(nb);
    }
  }

  // Bilinearly interpolate coarse background mesh to every pixel & divide-normalize
  const illuminationMap = new Float32Array(width * height);
  const out = new Uint8Array(width * height);
  let minBg = Infinity;
  let maxBg = -Infinity;

  for (let y = 0; y < height; y++) {
    const fyFull = ((y + 0.5) / height) * meshRows - 0.5;
    const r0 = Math.max(0, Math.min(meshRows - 1, Math.floor(fyFull)));
    const r1 = Math.max(0, Math.min(meshRows - 1, r0 + 1));
    const ty = Math.max(0, Math.min(1, fyFull - r0));
    const rowOff = y * width;
    for (let x = 0; x < width; x++) {
      const fxFull = ((x + 0.5) / width) * meshCols - 0.5;
      const c0 = Math.max(0, Math.min(meshCols - 1, Math.floor(fxFull)));
      const c1 = Math.max(0, Math.min(meshCols - 1, c0 + 1));
      const tx = Math.max(0, Math.min(1, fxFull - c0));

      const b00 = smoothMesh[r0 * meshCols + c0];
      const b10 = smoothMesh[r0 * meshCols + c1];
      const b01 = smoothMesh[r1 * meshCols + c0];
      const b11 = smoothMesh[r1 * meshCols + c1];
      const bg = (b00 * (1 - tx) + b10 * tx) * (1 - ty) + (b01 * (1 - tx) + b11 * tx) * ty;
      illuminationMap[rowOff + x] = bg;
      if (bg < minBg) minBg = bg;
      if (bg > maxBg) maxBg = bg;

      const norm = (gray[rowOff + x] / Math.max(minBackgroundFloor, bg)) * targetWhite;
      out[rowOff + x] = Math.max(0, Math.min(255, Math.round(norm)));
    }
  }

  return {
    algorithm: "sigma-clipped-2d-mesh-illumination",
    width,
    height,
    boxSize: bSize,
    meshCols,
    meshRows,
    minBackground: Number(minBg.toFixed(3)),
    maxBackground: Number(maxBg.toFixed(3)),
    shadingRatio: Number((maxBg / Math.max(1e-6, minBg)).toFixed(4)),
    illuminationMap,
    gray: out,
    isIsoGrade: false,
    isCertification: false,
    means: "2D sigma-clipped mesh illumination flattening for non-uniform lighting and vignetting; preprocessing aid only, not an ISO grade.",
  };
}

function _vrSolveLinear8(A, b) {
  // Gaussian elimination with partial pivoting on an 8x8 dense system
  const n = 8;
  const M = Array.from({ length: n }, (_, i) => [...A[i], b[i]]);
  let maxPivot = 0;
  let minPivot = Infinity;

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let pivotAbs = Math.abs(M[col][col]);
    for (let r = col + 1; r < n; r++) {
      const v = Math.abs(M[r][col]);
      if (v > pivotAbs) {
        pivotAbs = v;
        pivotRow = r;
      }
    }
    if (pivotAbs < 1e-10) throw new Error("INVALID_HOMOGRAPHY_QUAD");
    if (pivotAbs > maxPivot) maxPivot = pivotAbs;
    if (pivotAbs < minPivot) minPivot = pivotAbs;
    if (pivotRow !== col) {
      const tmp = M[col];
      M[col] = M[pivotRow];
      M[pivotRow] = tmp;
    }
    const diag = M[col][col];
    for (let r = col + 1; r < n; r++) {
      const f = M[r][col] / diag;
      if (f === 0) continue;
      for (let c = col; c <= n; c++) M[r][c] -= f * M[col][c];
    }
  }

  const x = new Float64Array(n);
  for (let i = n - 1; i >= 0; i--) {
    let s = M[i][n];
    for (let j = i + 1; j < n; j++) s -= M[i][j] * x[j];
    x[i] = s / M[i][i];
    if (!Number.isFinite(x[i])) throw new Error("INVALID_HOMOGRAPHY_QUAD");
  }
  return { x, conditionProxy: maxPivot / Math.max(1e-12, minPivot) };
}

function _vrQuadAreaAndConvex(pts) {
  let area2 = 0;
  let pos = 0;
  let neg = 0;
  for (let i = 0; i < 4; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % 4];
    const c = pts[(i + 2) % 4];
    area2 += a[0] * b[1] - b[0] * a[1];
    const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (cross > 1e-9) pos++;
    else if (cross < -1e-9) neg++;
  }
  return { area: Math.abs(area2) * 0.5, convex: (pos === 4 || neg === 4) };
}

/**
 * 4-point projective homography solver & bilinear inverse perspective rectifier
 * (conceptually informed by dlbeer/quirc ISC and WanzenBug/rqrr Apache-2.0).
 *
 * Maps destination rectangle `(0,0),(outWidth-1,0),(outWidth-1,outHeight-1),(0,outHeight-1)`
 * back to the 4 clockwise source corners `[tl, tr, br, bl]` in `gray`.
 */
export function rectifyPerspective2D(gray, width, height, corners, {
  outWidth = null,
  outHeight = null,
  fillValue = 255,
} = {}) {
  _vrCheckGray(gray, width, height);
  if (!Array.isArray(corners) || corners.length !== 4) throw new Error("INVALID_HOMOGRAPHY_QUAD");
  const pts = corners.map((pt) => {
    const x = Array.isArray(pt) ? Number(pt[0]) : Number(pt?.x);
    const y = Array.isArray(pt) ? Number(pt[1]) : Number(pt?.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error("INVALID_HOMOGRAPHY_QUAD");
    return [x, y];
  });
  const { area, convex } = _vrQuadAreaAndConvex(pts);
  if (!convex || !(area >= 16)) throw new Error("INVALID_HOMOGRAPHY_QUAD");

  const topLen = Math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]);
  const botLen = Math.hypot(pts[2][0] - pts[3][0], pts[2][1] - pts[3][1]);
  const leftLen = Math.hypot(pts[3][0] - pts[0][0], pts[3][1] - pts[0][1]);
  const rightLen = Math.hypot(pts[2][0] - pts[1][0], pts[2][1] - pts[1][1]);
  const dstW = outWidth != null ? Math.round(outWidth) : Math.max(8, Math.round(Math.max(topLen, botLen)));
  const dstH = outHeight != null ? Math.round(outHeight) : Math.max(8, Math.round(Math.max(leftLen, rightLen)));
  if (!Number.isSafeInteger(dstW) || !Number.isSafeInteger(dstH) || dstW < 4 || dstH < 4 || dstW * dstH > _vrMaxPixels) {
    throw new Error("INVALID_DECODE_INPUT");
  }

  // Destination (u, v) -> source (x, y) homography H (h22 = 1)
  const dst = [
    [0, 0],
    [dstW - 1, 0],
    [dstW - 1, dstH - 1],
    [0, dstH - 1],
  ];
  const A = [];
  const b = [];
  for (let i = 0; i < 4; i++) {
    const [u, v] = dst[i];
    const [x, y] = pts[i];
    A.push([u, v, 1, 0, 0, 0, -x * u, -x * v]);
    b.push(x);
    A.push([0, 0, 0, u, v, 1, -y * u, -y * v]);
    b.push(y);
  }
  const { x: h, conditionProxy } = _vrSolveLinear8(A, b);
  const H = Float64Array.from([h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1]);

  const out = new Uint8Array(dstW * dstH);
  const fill = Math.max(0, Math.min(255, Math.round(fillValue)));
  const wm1 = width - 1;
  const hm1 = height - 1;

  for (let v = 0; v < dstH; v++) {
    const rowOut = v * dstW;
    for (let u = 0; u < dstW; u++) {
      const denom = H[6] * u + H[7] * v + 1;
      if (Math.abs(denom) < 1e-9) {
        out[rowOut + u] = fill;
        continue;
      }
      const sx = (H[0] * u + H[1] * v + H[2]) / denom;
      const sy = (H[3] * u + H[4] * v + H[5]) / denom;
      if (sx < 0 || sy < 0 || sx > wm1 || sy > hm1) {
        out[rowOut + u] = fill;
        continue;
      }
      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const x1 = x0 < wm1 ? x0 + 1 : wm1;
      const y1 = y0 < hm1 ? y0 + 1 : hm1;
      const fx = sx - x0;
      const fy = sy - y0;
      const r0 = y0 * width;
      const r1 = y1 * width;
      const top = gray[r0 + x0] * (1 - fx) + gray[r0 + x1] * fx;
      const bot = gray[r1 + x0] * (1 - fx) + gray[r1 + x1] * fx;
      out[rowOut + u] = Math.max(0, Math.min(255, Math.round(top * (1 - fy) + bot * fy)));
    }
  }

  return {
    algorithm: "projective-4pt-homography",
    width: dstW,
    height: dstH,
    gray: out,
    homography: H,
    quadAreaPx: Number(area.toFixed(2)),
    conditionProxy: Number(conditionProxy.toFixed(2)),
    isIsoGrade: false,
    isCertification: false,
    means: "4-point projective homography inverse warp rectifying tilted planar barcodes; preprocessing aid only, not an ISO grade.",
  };
}

// --- Pure-JS Radix-2 FFT + Guizar-Sicairos (2008) 2D Upsampled Matrix-DFT Registration ---

function _vrFft1D(re, im, invert) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let tr = re[i]; re[i] = re[j]; re[j] = tr;
      let ti = im[i]; im[i] = im[j]; im[j] = ti;
    }
  }
  const sign = invert ? 1 : -1;
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (sign * 2 * Math.PI) / len;
    const wLenRe = Math.cos(ang);
    const wLenIm = Math.sin(ang);
    const half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let wRe = 1;
      let wIm = 0;
      for (let j = 0; j < half; j++) {
        const uRe = re[i + j];
        const uIm = im[i + j];
        const vRe = re[i + j + half] * wRe - im[i + j + half] * wIm;
        const vIm = re[i + j + half] * wIm + im[i + j + half] * wRe;
        re[i + j] = uRe + vRe;
        im[i + j] = uIm + vIm;
        re[i + j + half] = uRe - vRe;
        im[i + j + half] = uIm - vIm;
        const nextRe = wRe * wLenRe - wIm * wLenIm;
        wIm = wRe * wLenIm + wIm * wLenRe;
        wRe = nextRe;
      }
    }
  }
  if (invert) {
    for (let i = 0; i < n; i++) {
      re[i] /= n;
      im[i] /= n;
    }
  }
}

function _vrFft2D(re, im, w, h, invert) {
  const rowRe = new Float64Array(w);
  const rowIm = new Float64Array(w);
  for (let y = 0; y < h; y++) {
    const off = y * w;
    for (let x = 0; x < w; x++) { rowRe[x] = re[off + x]; rowIm[x] = im[off + x]; }
    _vrFft1D(rowRe, rowIm, invert);
    for (let x = 0; x < w; x++) { re[off + x] = rowRe[x]; im[off + x] = rowIm[x]; }
  }
  const colRe = new Float64Array(h);
  const colIm = new Float64Array(h);
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) { colRe[y] = re[y * w + x]; colIm[y] = im[y * w + x]; }
    _vrFft1D(colRe, colIm, invert);
    for (let y = 0; y < h; y++) { re[y * w + x] = colRe[y]; im[y * w + x] = colIm[y]; }
  }
}

function _vrPow2Floor(v) {
  let p = 1;
  while ((p << 1) <= v) p <<= 1;
  return p;
}

/**
 * 2D sub-pixel image registration via upsampled matrix-multiply DFT
 * (Guizar-Sicairos, Thurman & Fienup, Optics Letters 2008, DOI:10.1364/OL.33.000156).
 *
 * Same shift convention as `estimateShift1DProjection`: a feature at `(x, y)` in
 * `refGray` moved to `(x + dx, y + dy)` in `targetGray` reports `(dx, dy)`.
 */
export function estimateShift2DPhaseCorrelation(refGray, targetGray, width, height, {
  upsampleFactor = 10,
  maxSide = 128,
} = {}) {
  _vrCheckGray(refGray, width, height);
  _vrCheckGray(targetGray, width, height);
  if (!Number.isSafeInteger(upsampleFactor) || upsampleFactor < 1 || upsampleFactor > 50) {
    throw new Error("INVALID_DECODE_INPUT");
  }
  if (!Number.isSafeInteger(maxSide) || maxSide < 16 || maxSide > _vrMaxDftSide) {
    throw new Error("INVALID_DECODE_INPUT");
  }
  if (width < 8 || height < 8) throw new Error("INVALID_DECODE_INPUT");

  const w = Math.min(_vrPow2Floor(width), _vrPow2Floor(maxSide));
  const h = Math.min(_vrPow2Floor(height), _vrPow2Floor(maxSide));
  const xOff = Math.floor((width - w) / 2);
  const yOff = Math.floor((height - h) / 2);
  const n = w * h;

  const rRe = new Float64Array(n);
  const rIm = new Float64Array(n);
  const tRe = new Float64Array(n);
  const tIm = new Float64Array(n);

  let rMean = 0;
  let tMean = 0;
  for (let y = 0; y < h; y++) {
    const srcRow = (y + yOff) * width + xOff;
    for (let x = 0; x < w; x++) {
      rMean += refGray[srcRow + x];
      tMean += targetGray[srcRow + x];
    }
  }
  rMean /= n;
  tMean /= n;

  // Apply 2D Hann window to suppress periodic wrap-around border edges
  let rEnergy = 0;
  let tEnergy = 0;
  for (let y = 0; y < h; y++) {
    const wy = 0.5 * (1 - Math.cos((2 * Math.PI * y) / Math.max(1, h - 1)));
    const srcRow = (y + yOff) * width + xOff;
    const dstRow = y * w;
    for (let x = 0; x < w; x++) {
      const wx = 0.5 * (1 - Math.cos((2 * Math.PI * x) / Math.max(1, w - 1)));
      const win = wx * wy;
      const rv = (refGray[srcRow + x] - rMean) * win;
      const tv = (targetGray[srcRow + x] - tMean) * win;
      rRe[dstRow + x] = rv;
      tRe[dstRow + x] = tv;
      rEnergy += rv * rv;
      tEnergy += tv * tv;
    }
  }

  if (rEnergy < 1e-9 || tEnergy < 1e-9) {
    return {
      algorithm: "guizar-sicairos-2d-upsampled-dft",
      dx: 0,
      dy: 0,
      integerDx: 0,
      integerDy: 0,
      upsampleFactor,
      peakCorrelation: 0,
      workSize: [w, h],
      constantImage: true,
    };
  }

  _vrFft2D(rRe, rIm, w, h, false);
  _vrFft2D(tRe, tIm, w, h, false);

  // Cross-power spectrum CC = conj(F_ref) * F_tgt (peaks at (+dx, +dy) when tgt(x) = ref(x - shift))
  const ccRe = new Float64Array(n);
  const ccIm = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    ccRe[i] = rRe[i] * tRe[i] + rIm[i] * tIm[i];
    ccIm[i] = rRe[i] * tIm[i] - rIm[i] * tRe[i];
  }

  const spRe = Float64Array.from(ccRe);
  const spIm = Float64Array.from(ccIm);
  _vrFft2D(spRe, spIm, w, h, true);

  let bestX = 0;
  let bestY = 0;
  let bestMag = -1;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const mag = Math.hypot(spRe[row + x], spIm[row + x]);
      if (mag > bestMag) {
        bestMag = mag;
        bestX = x;
        bestY = y;
      }
    }
  }

  const intDx = bestX > w / 2 ? bestX - w : bestX;
  const intDy = bestY > h / 2 ? bestY - h : bestY;
  let dx = intDx;
  let dy = intDy;
  let peakVal = bestMag;

  // Guizar-Sicairos matrix-multiply DFT local upsampling in a 1.5 x 1.5 pixel window around (intDx, intDy)
  if (upsampleFactor > 1) {
    const m = Math.ceil(upsampleFactor * 1.5);
    const halfM = Math.floor(m / 2);
    const xShifts = new Float64Array(m);
    const yShifts = new Float64Array(m);
    for (let k = 0; k < m; k++) {
      xShifts[k] = intDx + (k - halfM) / upsampleFactor;
      yShifts[k] = intDy + (k - halfM) / upsampleFactor;
    }

    // Frequency indices in signed order: 0..w/2-1, -w/2..-1
    const freqX = new Float64Array(w);
    for (let kx = 0; kx < w; kx++) freqX[kx] = kx < w / 2 ? kx : kx - w;
    const freqY = new Float64Array(h);
    for (let ky = 0; ky < h; ky++) freqY[ky] = ky < h / 2 ? ky : ky - h;

    // Separable matrix DFT: first collapse along x -> tmp[ky, ux] (h x m), then along y -> out[uy, ux] (m x m)
    const tmpRe = new Float64Array(h * m);
    const tmpIm = new Float64Array(h * m);
    for (let ux = 0; ux < m; ux++) {
      const sx = xShifts[ux];
      const exRe = new Float64Array(w);
      const exIm = new Float64Array(w);
      for (let kx = 0; kx < w; kx++) {
        const ang = (2 * Math.PI * freqX[kx] * sx) / w;
        exRe[kx] = Math.cos(ang);
        exIm[kx] = Math.sin(ang);
      }
      for (let ky = 0; ky < h; ky++) {
        const off = ky * w;
        let accRe = 0;
        let accIm = 0;
        for (let kx = 0; kx < w; kx++) {
          const a = ccRe[off + kx];
          const b = ccIm[off + kx];
          accRe += a * exRe[kx] - b * exIm[kx];
          accIm += a * exIm[kx] + b * exRe[kx];
        }
        tmpRe[ky * m + ux] = accRe;
        tmpIm[ky * m + ux] = accIm;
      }
    }

    let upBestMag = -1;
    let upBestX = intDx;
    let upBestY = intDy;
    for (let uy = 0; uy < m; uy++) {
      const sy = yShifts[uy];
      const eyRe = new Float64Array(h);
      const eyIm = new Float64Array(h);
      for (let ky = 0; ky < h; ky++) {
        const ang = (2 * Math.PI * freqY[ky] * sy) / h;
        eyRe[ky] = Math.cos(ang);
        eyIm[ky] = Math.sin(ang);
      }
      for (let ux = 0; ux < m; ux++) {
        let accRe = 0;
        let accIm = 0;
        for (let ky = 0; ky < h; ky++) {
          const a = tmpRe[ky * m + ux];
          const b = tmpIm[ky * m + ux];
          accRe += a * eyRe[ky] - b * eyIm[ky];
          accIm += a * eyIm[ky] + b * eyRe[ky];
        }
        const mag = Math.hypot(accRe, accIm) / n;
        if (mag > upBestMag) {
          upBestMag = mag;
          upBestX = xShifts[ux];
          upBestY = yShifts[uy];
        }
      }
    }
    dx = upBestX;
    dy = upBestY;
    peakVal = upBestMag;
  }

  const normCorr = Math.min(1, peakVal / Math.sqrt(rEnergy * tEnergy));
  return {
    algorithm: "guizar-sicairos-2d-upsampled-dft",
    dx: Number(dx.toFixed(4)),
    dy: Number(dy.toFixed(4)),
    integerDx: intDx,
    integerDy: intDy,
    upsampleFactor,
    peakCorrelation: Number(normCorr.toFixed(6)),
    workSize: [w, h],
    constantImage: false,
  };
}

function _vrBuildPsf1D(psfType, blurRadiusPx) {
  if (psfType === "box") {
    const half = blurRadiusPx;
    const r = Math.max(1, Math.ceil(half));
    const k = new Float64Array(2 * r + 1);
    let sum = 0;
    for (let d = -r; d <= r; d++) {
      const ad = Math.abs(d);
      let w = 0;
      if (ad + 0.5 <= half) w = 1;
      else if (ad - 0.5 < half) w = Math.max(0, half - (ad - 0.5));
      k[d + r] = w;
      sum += w;
    }
    if (sum <= 0) { k[r] = 1; return { kernel: k, radius: r }; }
    for (let i = 0; i < k.length; i++) k[i] /= sum;
    return { kernel: k, radius: r };
  }
  const sigma = blurRadiusPx;
  const r = Math.max(1, Math.ceil(2.5 * sigma));
  const k = new Float64Array(2 * r + 1);
  const denom = 2 * sigma * sigma;
  let sum = 0;
  for (let d = -r; d <= r; d++) {
    const w = Math.exp(-(d * d) / denom);
    k[d + r] = w;
    sum += w;
  }
  for (let i = 0; i < k.length; i++) k[i] /= sum;
  return { kernel: k, radius: r };
}

/**
 * Basic Iterative Deconvolution (BID, 2024 arXiv:2312.11784) with explicit
 * out-of-FOV sensitivity correction and MISE-based noise-amplification stopping
 * (2025 arXiv:2505.10283) for 1D blurred barcode scanlines near frame boundaries.
 */
export function deconvolve1DBid(signal, {
  psfType = "gaussian",
  blurRadiusPx = 1.5,
  maxIterations = 12,
  damping = 0.02,
  boundaryMode = "reflect",
  autoStopMise = true,
} = {}) {
  const isTyped = ArrayBuffer.isView(signal) && !(signal instanceof DataView);
  if (!Array.isArray(signal) && !isTyped) throw new Error("INVALID_DECODE_INPUT");
  const n = signal.length;
  if (n < 16) throw new Error("INVALID_DECODE_INPUT");
  if (n > _vrMaxDeconvLen) throw new Error("DECONVOLVE_SIGNAL_LIMIT_EXCEEDED");
  if (!["gaussian", "box"].includes(psfType)) throw new Error("INVALID_DECODE_INPUT");
  if (!["reflect", "fov_zero"].includes(boundaryMode)) throw new Error("INVALID_DECODE_INPUT");
  if (!Number.isFinite(blurRadiusPx) || blurRadiusPx < 0.25 || blurRadiusPx > 12) throw new Error("INVALID_DECODE_INPUT");
  if (!Number.isSafeInteger(maxIterations) || maxIterations < 1 || maxIterations > 40) throw new Error("INVALID_DECODE_INPUT");
  if (!Number.isFinite(damping) || damping < 0 || damping > 0.5) throw new Error("INVALID_DECODE_INPUT");

  const raw = new Float64Array(n);
  let minV = Infinity;
  let maxV = -Infinity;
  for (let i = 0; i < n; i++) {
    const v = Number(signal[i]);
    if (!Number.isFinite(v)) throw new Error("INVALID_DECODE_INPUT");
    raw[i] = v;
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }
  const contrastBefore = maxV - minV;
  const upperClamp = maxV <= 1 && minV >= 0 ? 1 : 255;
  if (contrastBefore < 1e-6) {
    return {
      algorithm: "basic-iterative-deconvolution-1d",
      boundaryMode,
      line: Float32Array.from(raw),
      iterationsRun: 0,
      bestIteration: 0,
      stoppedByMise: false,
      noiseSigmaEstimate: 0,
      psfType,
      blurRadiusPx,
      contrastBefore: 0,
      contrastAfter: 0,
      isIsoGrade: false,
      isCertification: false,
    };
  }

  const { kernel, radius } = _vrBuildPsf1D(psfType, blurRadiusPx);
  // In "fov_zero" mode (Hofmeister 2023 Eq. 4), preserve exact non-negative linearity
  // relative to zero outside the FOV; in "reflect" mode (camera-cropped quiet zones),
  // shift to a positive floor while clamping/reflecting edges so quiet zones never blow up.
  const useZeroFov = boundaryMode === "fov_zero";
  const floor = useZeroFov ? (minV < 0 ? -minV + 1e-3 : 1e-3) : 1.0;
  const shiftBack = useZeroFov ? (minV < 0 ? minV - 1e-3 : -1e-3) : (minV - floor);
  const y = new Float64Array(n);
  for (let i = 0; i < n; i++) y[i] = useZeroFov ? Math.max(1e-3, raw[i] + (minV < 0 ? -minV + 1e-3 : 0)) : (raw[i] - minV + floor);

  // Estimate high-frequency noise sigma via second-difference MAD / sqrt(6)
  const diffs2 = new Float64Array(Math.max(1, n - 2));
  for (let i = 1; i < n - 1; i++) diffs2[i - 1] = Math.abs(y[i - 1] - 2 * y[i] + y[i + 1]);
  const sigmaNoise = (1.4826 * _vrMedianFloat(diffs2)) / Math.sqrt(6);

  // Sensitivity vector S[i]: <1 near edges in fov_zero (BID Eq. 4), 1.0 in reflect mode
  const sensitivity = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    if (!useZeroFov) {
      sensitivity[i] = 1.0;
    } else {
      let s = 0;
      for (let d = -radius; d <= radius; d++) {
        const j = i + d;
        if (j >= 0 && j < n) s += kernel[d + radius];
      }
      sensitivity[i] = Math.max(0.25, s);
    }
  }

  const convolveFov = (src, dst) => {
    for (let i = 0; i < n; i++) {
      let acc = 0;
      for (let d = -radius; d <= radius; d++) {
        const j = i + d;
        if (useZeroFov) {
          if (j >= 0 && j < n) acc += src[j] * kernel[d + radius];
        } else {
          const jc = j < 0 ? 0 : (j >= n ? n - 1 : j);
          acc += src[jc] * kernel[d + radius];
        }
      }
      dst[i] = acc;
    }
  };

  const xCur = Float64Array.from(y);
  const yHat = new Float64Array(n);
  const ratio = new Float64Array(n);
  const corr = new Float64Array(n);
  const bestX = Float64Array.from(xCur);
  let bestMise = Infinity;
  let bestIteration = 0;
  let iterationsRun = 0;
  let stoppedByMise = false;
  let prevMise = Infinity;
  const maxWorkVal = useZeroFov ? upperClamp + Math.abs(shiftBack) + 1 : (contrastBefore + floor + upperClamp);

  for (let it = 0; it < maxIterations; it++) {
    iterationsRun = it + 1;
    convolveFov(xCur, yHat);
    let mseData = 0;
    for (let i = 0; i < n; i++) {
      const err = y[i] - yHat[i];
      mseData += err * err;
      ratio[i] = y[i] / Math.max(yHat[i], 1e-6);
    }
    mseData /= n;
    convolveFov(ratio, corr);

    for (let i = 0; i < n; i++) {
      const update = corr[i] / sensitivity[i];
      // Damped BID multiplicative update
      const factor = 1 + (1 - damping) * (update - 1);
      xCur[i] = Math.max(1e-4, Math.min(maxWorkVal, xCur[i] * Math.max(0.25, Math.min(4.0, factor))));
    }
    // Compute roughness strictly on the completed iteration k+1 vector (no mixed k / k+1 terms)
    let roughEnergy = 0;
    for (let i = 1; i < n - 1; i++) {
      const d2 = xCur[i - 1] - 2 * xCur[i] + xCur[i + 1];
      roughEnergy += d2 * d2;
    }
    // MISE proxy balancing data fidelity against noise-amplified roughness penalty (arXiv:2505.10283)
    const miseProxy = mseData + (sigmaNoise * sigmaNoise) * (roughEnergy / Math.max(1, n - 2)) * 0.05;
    if (miseProxy < bestMise) {
      bestMise = miseProxy;
      bestIteration = iterationsRun;
      bestX.set(xCur);
    }
    if (autoStopMise && it >= 2 && sigmaNoise > 0.25 && mseData <= sigmaNoise * sigmaNoise * 0.9 && miseProxy > prevMise * 1.02) {
      stoppedByMise = true;
      break;
    }
    prevMise = miseProxy;
  }

  const finalBuf = autoStopMise ? bestX : xCur;
  const out = new Float32Array(n);
  let outMin = Infinity;
  let outMax = -Infinity;
  for (let i = 0; i < n; i++) {
    const restored = useZeroFov ? (minV < 0 ? finalBuf[i] + minV - 1e-3 : finalBuf[i]) : (finalBuf[i] - floor + minV);
    const v = Math.max(0, Math.min(upperClamp, restored));
    out[i] = v;
    if (v < outMin) outMin = v;
    if (v > outMax) outMax = v;
  }

  return {
    algorithm: "basic-iterative-deconvolution-1d",
    boundaryMode,
    line: out,
    iterationsRun,
    bestIteration,
    stoppedByMise,
    noiseSigmaEstimate: Number(sigmaNoise.toFixed(4)),
    psfType,
    blurRadiusPx,
    contrastBefore: Number(contrastBefore.toFixed(4)),
    contrastAfter: Number((outMax - outMin).toFixed(4)),
    isIsoGrade: false,
    isCertification: false,
    means: "Boundary-aware Basic Iterative Deconvolution with MISE ringing-prevention stopping; preprocessing aid only, not an ISO grade.",
  };
}
