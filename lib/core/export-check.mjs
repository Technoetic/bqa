/**
 * Read the finished bytes, with no access to the encoder's symbol grid.
 * This is a deliberately small paint interpreter for BarcodeQA's dot SVG
 * dialect, not a viewer for arbitrary SVG. Nothing is injected into a DOM.
 */
import { readLabelPng } from "./png1bit.mjs";

// A record or a decoder result is not an order reference. This guards
// accidental self-comparison. The host controls the origin of these fields.
export function isSourceReference(ref) {
  return Boolean(ref && typeof ref === "object" && !Array.isArray(ref) &&
    Object.keys(ref).length === 3 && ["labelId","symbology","payloadDigest"].every(k=>Object.hasOwn(ref,k)) &&
    typeof ref.labelId === "string" && ref.labelId.trim() === ref.labelId &&
    ref.labelId.length > 0 && ref.labelId.length <= 160 && !/[\x00-\x1f\x7f]/.test(ref.labelId) &&
    typeof ref.payloadDigest === "string" && /^[0-9a-f]{64}$/.test(ref.payloadDigest) &&
    ["CODE128","GS1_128","CODE39","EAN13","ITF14","QR","DATAMATRIX","GS1_DATAMATRIX"].includes(ref.symbology));
}

export function matchesSourceReference(ref, {labelId, symbology, payloadDigest}) {
  return isSourceReference(ref) && (labelId === undefined || labelId === ref.labelId) &&
    ref.symbology === symbology && ref.payloadDigest === payloadDigest;
}

function svgCheck(ok) {
  if (!ok) throw new Error("INVALID_LABEL_SVG");
}

export function readLabelSvg(svg, {widthDots: w, heightDots: h, dotsPerMm: pitch, moduleDots: k}) {
  svgCheck(typeof svg === "string" && svg.length <= 8_000_000 &&
    Number.isSafeInteger(w) && w > 0 && Number.isSafeInteger(h) && h > 0 && w*h <= 4_000_000 &&
    Number.isFinite(pitch) && pitch > 0 && Number.isSafeInteger(k) && k > 0 && k <= 1024);
  const head = /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="(\d+\.\d{4})mm" height="(\d+\.\d{4})mm" viewBox="0 0 (\d+) (\d+)" shape-rendering="crispEdges" style="image-rendering:pixelated;background:#fff"><title>([^<]*)<\/title><rect width="(\d+)" height="(\d+)" fill="#fff"\/><g fill="#000">/.exec(svg);
  svgCheck(head);
  const [,mmW,mmH,viewW,viewH,title,bgW,bgH] = head;
  const total = Number(viewH);
  svgCheck(+viewW === w && bgW === viewW && bgH === viewH &&
    mmW === (w / pitch).toFixed(4) && mmH === (total / pitch).toFixed(4) &&
    (total === h || total === h + Math.max(18, 6*k)));
  let offset = head[0].length;
  const pixels = new Uint8Array(w*h);
  const rect = /<rect x="(\d{1,7})" y="(\d{1,7})" width="(\d{1,7})" height="(\d{1,7})"\/>/y;
  let painted = 0;
  while (svg.startsWith("<rect ", offset)) {
    rect.lastIndex = offset;
    const part = rect.exec(svg);
    svgCheck(part);
    offset = rect.lastIndex;
    const [,x,y,rw,rh] = part.map(Number);
    svgCheck(rw && rh && x + rw <= w && y + rh <= h);
    painted += rw * rh;
    svgCheck(painted <= pixels.length);
    for (let row = y; row < y + rh; row++) {
      const start = row*w + x;
      pixels.fill(1, start, start + rw);
    }
  }
  svgCheck(painted && svg.startsWith("</g>",offset));
  offset += 4;
  let hriText = "";
  if (total === h) {
    svgCheck(title === "BQA Approved Barcode" && svg.slice(offset) === "</svg>");
  } else {
    const caption = /^<text x="(\d+\.\d)" y="(\d+)" text-anchor="middle" font-family="Consolas,monospace" font-size="(\d+)"(?: textLength="(\d+)" lengthAdjust="spacingAndGlyphs")? fill="#000">([^<]+)<\/text><\/svg>$/.exec(svg.slice(offset));
    svgCheck(caption && offset + caption[0].length === svg.length && caption[5] === title &&
      +caption[1] === w/2 && +caption[2] === h + Math.round((total-h) * 0.78) &&
      +caption[3] === Math.max(11, Math.round(k * 4.5)) &&
      (caption[4] == null || +caption[4] === Math.max(1,w-2*k)));
    svgCheck(!/[<>"'\x00-\x1f\x7f-\x9f\ufffe\uffff]|&(?!(?:amp|lt|gt|quot|#39);)/.test(title));
    const entities = {amp:"&", lt:"<", gt:">", quot:'"', "#39":"'"};
    hriText = title.replace(/&(amp|lt|gt|quot|#39);/g, (_,key) => entities[key]);
  }
  return {bitmap:pixels, hriText};
}

export function labelPngBytes(url) {
  const prefix = "data:image/png;base64,";
  if (typeof url !== "string" || url.length > 12_000_000 || !url.startsWith(prefix)) {
    throw new Error("INVALID_LABEL_PNG");
  }
  const encoded = url.slice(prefix.length);
  try {
    const raw = atob(encoded);
    if (btoa(raw) === encoded) return Uint8Array.from(raw, c => c.charCodeAt(0));
  } catch { /* Malformed Base64 is a refused output. */ }
  throw new Error("INVALID_LABEL_PNG");
}

// Any difference, including a single correctable module or a quiet-zone
// intrusion, is a refusal. The same verified bytes must reach the user.
export function checkLabelExports(artifact) {
  const {svg, pngDataUrl, bitmap, hriText} = artifact;
  if (svg !== null) {
    const output = readLabelSvg(svg, artifact);
    if (output.hriText !== hriText || output.bitmap.some((dot,i) => dot !== bitmap[i])) {
      throw new Error("SVG_EXPORT_MISMATCH");
    }
  }
  if (pngDataUrl !== null) {
    const output = readLabelPng(labelPngBytes(pngDataUrl), artifact);
    if (output.some((dot,i) => dot !== bitmap[i])) throw new Error("PNG_EXPORT_MISMATCH");
  }
}
