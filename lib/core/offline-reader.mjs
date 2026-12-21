// ZXing-C++ reader embedded in the release. No network, CDN or external globals.
import { createEmbeddedReader } from "../../vendor/zxing-reader.mjs";
import { computeCode39Mod43 } from "./symbologies.mjs";
import { verifyGs1Mod10 } from "./gs1.mjs";

const READER_FORMATS = Object.freeze({
  CODE128: "Code128", GS1_128: "Code128", CODE39: "Code39Std", ITF14: "ITF",
  EAN13: "EAN13", QR: "QRCode", DATAMATRIX: "DataMatrix", GS1_DATAMATRIX: "DataMatrix",
});

let readerReady;
export async function prepareOfflineReader() {
  if (!globalThis.WebAssembly || typeof globalThis.atob !== "function") throw new Error("OFFLINE_READER_UNAVAILABLE");
  readerReady ??= createEmbeddedReader();
  await readerReady;
}

export function normalizeBarcodeKind(value) {
  const fmt = String(value).toUpperCase();
  return ({QR_CODE:"QR", QRCODE:"QR", CODE_39:"CODE39", CODE_128:"CODE128",
    EAN_13:"EAN13", ITF:"ITF14", DATA_MATRIX:"DATAMATRIX"})[fmt] ?? fmt;
}

export function formatAllowed(kind, formats) {
  if (formats == null) return true;
  return formats.some(value => {
    const name = normalizeBarcodeKind(value);
    return name === kind || (name === "CODE128" && kind === "GS1_128") ||
      (name === "DATAMATRIX" && kind === "GS1_DATAMATRIX");
  });
}

export function normalizeReaderHit(hit, {code39Mod43 = false, formats} = {}) {
  let { text, bytes, symbologyIdentifier } = hit;
  let kind = normalizeBarcodeKind(hit.kind);
  if (symbologyIdentifier === "]d2") kind = "GS1_DATAMATRIX";
  if (symbologyIdentifier === "]C1") kind = "GS1_128";
  if (!formatAllowed(kind, formats)) return null;
  if (kind === "CODE39" && code39Mod43) {
    const body = text.slice(0,-1);
    if (!body || !/^[A-Z0-9. $/+%-]+$/.test(body) || computeCode39Mod43(body) !== text.at(-1)) {
      return {ok:false, code:"CODE39_CHECKSUM_MISMATCH"};
    }
    text = body;
    bytes = new TextEncoder().encode(body);
  }
  if (kind === "ITF14" || kind === "EAN13") {
    if (text.length !== (kind === "ITF14" ? 14 : 13) || !verifyGs1Mod10(text)) {
      return {ok:false, code:"RETAIL_CHECKSUM_MISMATCH"};
    }
  }
  return { ...hit, kind, text, bytes };
}

function toReaderPixels(gray, invertLuminance) {
  const data = new Uint8ClampedArray(gray.length * 4);
  for (let i=0, offset=0; i<gray.length; i++, offset+=4) {
    const lum = invertLuminance ? gray[i] : 255-gray[i];
    data[offset] = data[offset+1] = data[offset+2] = lum;
    data[offset+3] = 255;
  }
  return data;
}

async function readOfflineFrame({
  gray, width, height, invertLuminance = false, formats, code39Mod43 = false, aimLine = false,
}) {
  if (!(gray instanceof Uint8Array || gray instanceof Uint8ClampedArray) ||
      !Number.isSafeInteger(width) || !Number.isSafeInteger(height) ||
      width < 1 || height < 1 || width * height > 4_000_000 || gray.length !== width*height) {
    throw new Error("INVALID_DECODE_INPUT");
  }
  // Detect the complete set before applying the caller's acceptance list.
  // Otherwise a format filter could make an adjacent label disappear.
  if (formats != null && !formats.some(k => READER_FORMATS[normalizeBarcodeKind(k)])) return null;
  const detectable = [...new Set(Object.values(READER_FORMATS))];
  await prepareOfflineReader();
  const read = await readerReady;
  const detections = await read({data:toReaderPixels(gray, invertLuminance),width,height},{
    formats:detectable, textMode:"Plain", maxNumberOfSymbols:8, tryHarder:true, tryRotate:true,
    tryInvert:true, tryCode39ExtendedMode:false, returnErrors:false,
  });
  const hits = detections.filter(hit => {
    if (!hit.isValid) return false;
    if (!aimLine) return true;
    const ys = Object.values(hit.position).map(p=>p.y);
    return Math.min(...ys) <= height/2 && Math.max(...ys) >= height/2;
  });
  if (!hits.length) return null;
  if (hits.length !== 1) return {ok:false, ambiguous:true, code:"AMBIGUOUS_MULTI_BARCODE"};
  const h = hits[0];
  const bytes = Uint8Array.from(h.bytes);
  let text;
  try {
    text = new TextDecoder("utf-8", {fatal:true,ignoreBOM:true}).decode(bytes);
  } catch {
    return {ok:false, code:"INVALID_SCANNED_UTF8"};
  }
  if (!text) return null;
  const kind = h.symbology === "EANUPC" ? "EAN13" : h.symbology;
  return normalizeReaderHit({ok:true, text, bytes, kind, symbologyIdentifier:h.symbologyIdentifier,
    decoder:"zxing-cpp-wasm", position:h.position}, {code39Mod43, formats});
}

// Retry only after a clean no-read. Preserve the input and check all viable
// corrections for disagreements. A printer can lose a whole column of dots,
// or produce slightly wider/narrower bars. Never use expected data as a hint.
function horizontalCorrection(gray, width, mode, invert) {
  const out = new Uint8Array(gray);
  let changed = false;
  const grow = (mode === "grow") !== invert;
  for (let i=1; i<gray.length-1; i++) {
    if (i%width === 0 || i%width === width-1) continue;
    const left = gray[i-1], right = gray[i+1], value = gray[i];
    const corrected = mode === "close"
      ? (invert ? Math.min(value, Math.max(left,right)) : Math.max(value, Math.min(left,right)))
      : (grow ? Math.max(left,value,right) : Math.min(left,value,right));
    if (Math.abs(corrected-value) > 16) changed = true;
    out[i] = corrected;
  }
  return changed ? out : null;
}

// A reflection compresses ink values near the paper's brightness. Estimate
// the paper and ink levels from the image, then stretch the faint end of the
// histogram. Skip flat or already binary images. A lookup table keeps this
// linear in frame size without any payload- or template-dependent threshold.
function recoverHighlights(gray,invert) {
  const counts = new Uint32Array(256);
  for (const value of gray) counts[invert ? 255-value : value]++;
  let paper=0, ink=255;
  const trim=Math.floor(gray.length * 0.01);
  let below=0, above=0;
  while (paper<255 && below+counts[paper]<=trim) below+=counts[paper++];
  while (ink>0 && above+counts[ink]<=trim) above+=counts[ink--];
  if (ink-paper < 24) return null;
  const lut=new Uint8Array(256);
  let changed=0;
  for (let v=0;v<=255;v++) {
    const fraction=Math.max(0,Math.min(1,(v-paper)/(ink-paper)));
    const adjusted=Math.round(255*Math.pow(fraction,0.3));
    if (Math.abs(adjusted-v)>12) changed+=counts[v];
    lut[invert ? 255-v : v]=invert ? 255-adjusted : adjusted;
  }
  return changed>0 ? gray.map(v=>lut[v]) : null;
}

// A second, opposite scan direction can locate a finder pattern that the
// first pass missed. Keep it restricted to error-corrected matrix symbols.
function reflectReaderFrame(gray,width) {
  const out=new Uint8Array(gray.length);
  for (let y=0;y<gray.length;y+=width) {
    for(let x=0;x<width;x++) out[y+x]=gray[y+width-1-x];
  }
  return out;
}

export async function decodeOfflineBarcode(options) {
  const {gray, width, height, invertLuminance=false, recover=true,
    remainingMs=()=>Infinity, code39Mod43=false} = options;
  const direct = await readOfflineFrame(options);
  if (direct || !recover || width*height > 1_000_000 || width < 16 || height < 8) return direct;
  // Do not try to reconstruct unchecked Code 39 payloads.
  const formats = (options.formats ?? Object.keys(READER_FORMATS))
    .filter(name=>code39Mod43 || normalizeBarcodeKind(name)!=="CODE39");
  if (!formats.length) return null;
  const matrix=formats.filter(name=>["QR","DATAMATRIX","GS1_DATAMATRIX"].includes(normalizeBarcodeKind(name)));
  let match = null;
  for (const mode of ["close","shrink","grow","highlights","reflect"]) {
    if (mode === "reflect" && !matrix.length) continue;
    if (remainingMs() <= 0) return match ? {ok:false, code:"TIER3_TIMEOUT"} : null;
    const corrected = mode === "highlights" ? recoverHighlights(gray,invertLuminance) :
      mode === "reflect" ? reflectReaderFrame(gray,width) : horizontalCorrection(gray,width,mode,invertLuminance);
    if (!corrected) continue;
    const hit = await readOfflineFrame({...options,formats:mode==="reflect" ? matrix : formats,gray:corrected});
    if (!hit) continue;
    if (!hit.ok) return hit;
    if (match && (match.kind !== hit.kind || match.text !== hit.text)) {
      return {ok:false, ambiguous:true, code:"CONFLICTING_RECOVERY_RESULTS"};
    }
    if (mode==="reflect" && hit.position) {
      const {topLeft,topRight,bottomLeft,bottomRight}=hit.position;
      const flip=p=>({x:width-1-p.x,y:p.y});
      hit.position={topLeft:flip(topRight),topRight:flip(topLeft),bottomLeft:flip(bottomRight),bottomRight:flip(bottomLeft)};
    }
    match ??= {...hit, recovery:mode};
  }
  return match;
}
