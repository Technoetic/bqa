/**
 * Pure Zero-Dependency Isomorphic 1-Bit Lossless PNG Encoder (Node.js & Browser).
 *
 * Emits a crisp 1-bit grayscale/indexed PNG (exact hardware dot grid, zero anti-aliasing,
 * zero browser SVG scaling distortion) with physical pHYs chunk encoding real dots/mm!
 *
 * Uses uncompressed zlib stored blocks (RFC 1950/1951) + exact CRC-32 & Adler-32 so it runs
 * identically in Node.js 22 and offline browsers with 0 external dependencies.
 */

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  CRC_TABLE[n] = c >>> 0;
}

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function adler32(bytes) {
  let a = 1;
  let b = 0;
  for (let i = 0; i < bytes.length; i++) {
    a = (a + bytes[i]) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

function zlibStore(raw) {
  const maxBlock = 65535;
  const blocks = [];
  for (let off = 0; off < raw.length; off += maxBlock) {
    const len = Math.min(maxBlock, raw.length - off);
    const isFinal = off + len >= raw.length ? 1 : 0;
    const hdr = new Uint8Array(5);
    hdr[0] = isFinal;
    hdr[1] = len & 0xff;
    hdr[2] = (len >>> 8) & 0xff;
    const nlen = (~len) & 0xffff;
    hdr[3] = nlen & 0xff;
    hdr[4] = (nlen >>> 8) & 0xff;
    blocks.push(hdr, raw.subarray(off, off + len));
  }
  const adler = adler32(raw);
  const totalLen = 2 + blocks.reduce((s, b) => s + b.length, 0) + 4;
  const out = new Uint8Array(totalLen);
  out[0] = 0x78; // CMF: deflate, 32K window
  out[1] = 0x01; // FLG: no dict, check bits valid (0x7801 % 31 === 0)
  let p = 2;
  for (const b of blocks) { out.set(b, p); p += b.length; }
  out[p] = (adler >>> 24) & 0xff;
  out[p + 1] = (adler >>> 16) & 0xff;
  out[p + 2] = (adler >>> 8) & 0xff;
  out[p + 3] = adler & 0xff;
  return out;
}

function pngChunk(typeStr, data) {
  const out = new Uint8Array(12 + data.length);
  const v = new DataView(out.buffer);
  v.setUint32(0, data.length, false);
  for (let i = 0; i < 4; i++) out[4 + i] = typeStr.charCodeAt(i);
  out.set(data, 8);
  v.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)), false);
  return out;
}

/**
 * Encodes a 0=white / 1=black-ink bitmap into an exact 1-bit monochrome PNG with pHYs DPI metadata.
 */
export function encode1BitPng(bitmap, width, height, { dotsPerMm = 8.0 } = {}) {
  if (
    !Number.isInteger(width) || width <= 0 ||
    !Number.isInteger(height) || height <= 0 ||
    !Number.isFinite(dotsPerMm) || dotsPerMm <= 0 ||
    !(bitmap instanceof Uint8Array) || bitmap.length !== width * height
  ) {
    throw new Error("INVALID_PNG_BITMAP");
  }
  const rowBytes = Math.ceil(width / 8);
  const raw = new Uint8Array((1 + rowBytes) * height);
  for (let y = 0; y < height; y++) {
    const rowOff = y * (1 + rowBytes);
    raw[rowOff] = 0; // filter type None
    for (let x = 0; x < width; x++) {
      // PNG 1-bit grayscale: 0 = black ink, 1 = white background!
      if (!bitmap[y * width + x]) {
        raw[rowOff + 1 + (x >> 3)] |= 0x80 >> (x & 7);
      }
    }
    // Pad trailing unused bits in last byte with 1 (white)
    const rem = width & 7;
    if (rem !== 0) {
      raw[rowOff + rowBytes] |= (0xff >>> rem);
    }
  }

  // IHDR: bit depth 1, color type 0 (grayscale)
  const ihdr = new Uint8Array(13);
  const iv = new DataView(ihdr.buffer);
  iv.setUint32(0, width, false);
  iv.setUint32(4, height, false);
  ihdr[8] = 1; // bit depth = 1
  ihdr[9] = 0; // color type = grayscale

  // pHYs: physical pixels per meter = round(dotsPerMm * 1000)
  const phys = new Uint8Array(9);
  const pv = new DataView(phys.buffer);
  const ppm = Math.round(dotsPerMm * 1000);
  pv.setUint32(0, ppm, false);
  pv.setUint32(4, ppm, false);
  phys[8] = 1; // unit = meter

  const idat = zlibStore(raw);
  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const c1 = pngChunk("IHDR", ihdr);
  const c2 = pngChunk("pHYs", phys);
  const c3 = pngChunk("IDAT", idat);
  const c4 = pngChunk("IEND", new Uint8Array(0));

  const out = new Uint8Array(sig.length + c1.length + c2.length + c3.length + c4.length);
  let p = 0;
  for (const part of [sig, c1, c2, c3, c4]) { out.set(part, p); p += part.length; }
  return out;
}

export function encode1BitPngDataUrl(bitmap, width, height, opts = {}) {
  const bytes = encode1BitPng(bitmap, width, height, opts);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  const b64 = typeof btoa === "function" ? btoa(bin) : Buffer.from(bytes).toString("base64");
  return `data:image/png;base64,${b64}`;
}

// Deliberately accept only the non-interlaced, stored-block grayscale profile
// emitted above. Never allocate from dimensions or lengths supplied by the file.
export function readLabelPng(bytes, {widthDots: w, heightDots: h, dotsPerMm: pitch}) {
  function check(ok) {
    if (!ok) throw new Error("INVALID_LABEL_PNG");
  }
  check(bytes instanceof Uint8Array && Number.isSafeInteger(w) && w > 0 &&
    Number.isSafeInteger(h) && h > 0 && w * h <= 4_000_000 && Number.isFinite(pitch) && pitch > 0);
  const row = 1 + Math.ceil(w / 8);
  const size = row * h;
  const compressed = size + 6 + 5 * Math.ceil(size / 65535);
  check(bytes.length === 8 + 4 * 12 + 13 + 9 + compressed);
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  check(v.getUint32(0) === 0x89504e47 && v.getUint32(4) === 0x0d0a1a0a);
  let pos = 8;
  function read(name, length) {
    check(v.getUint32(pos) === length &&
      String.fromCharCode(...bytes.subarray(pos + 4, pos + 8)) === name);
    const offset = pos + 8;
    const end = offset + length;
    check(crc32(bytes.subarray(pos + 4, end)) === v.getUint32(end));
    pos = end + 4;
    return offset;
  }
  const ihdr = read("IHDR", 13);
  check(v.getUint32(ihdr) === w && v.getUint32(ihdr + 4) === h &&
    bytes[ihdr + 8] === 1 && v.getUint32(ihdr + 9) === 0);
  const phys = read("pHYs", 9);
  const density = Math.round(pitch * 1000);
  check(v.getUint32(phys) === density && v.getUint32(phys + 4) === density && bytes[phys + 8] === 1);
  let p = read("IDAT", compressed);
  const end = p + compressed;
  read("IEND", 0);
  check(pos === bytes.length && v.getUint16(p) === 0x7801);
  p += 2;
  const raw = new Uint8Array(size);
  for (let next = 0; next < size;) {
    const n = v.getUint16(p + 1, true);
    check(n > 0 && n <= size - next && p + 5 + n <= end - 4 &&
      v.getUint16(p + 3, true) === 65535 - n && bytes[p] === Number(next + n === size));
    raw.set(bytes.subarray(p + 5, p + 5 + n), next);
    next += n;
    p += 5 + n;
  }
  check(p + 4 === end && adler32(raw) === v.getUint32(p));
  const bitmap = new Uint8Array(w * h);
  const padding = (1 << ((8 - w % 8) % 8)) - 1;
  for (let y = 0; y < h; y++) {
    const off = row * y;
    check(raw[off] === 0 && (raw[off + row - 1] & padding) === padding);
    for (let x = 0; x < w; x++) {
      bitmap[y * w + x] = (raw[off + 1 + (x >> 3)] & (128 >> (x % 8))) ? 0 : 1;
    }
  }
  return bitmap;
}
