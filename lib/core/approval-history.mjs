/**
 * Portable evidence for a digital approval. Records do not authorize printing.
 * Keep the source reference and the append-only archive under host control.
 */
import { getApprovalVerification, sha256Sync } from "./approve.mjs";
import { readLabelPng } from "./png1bit.mjs";
import { readLabelSvg, labelPngBytes, matchesSourceReference } from "./export-check.mjs";
import { decodeOfflineBarcode } from "./offline-reader.mjs";
import { toGray255 } from "./degradations.mjs";
import { decodeCode128TDistance, decodeCode128Naive } from "./code128.mjs";
import { decodeCode39, decodeItf14, decodeEan13 } from "./symbologies.mjs";
import { verifyDataMatrixBitmap } from "./datamatrix.mjs";
import { verifyQrBitmap } from "./qr.mjs";
import { BQA_ENGINE_VERSION } from "./profiles.mjs";

const historyId = value => typeof value === "string" && value.length > 0 &&
  value.length <= 160 && value.trim() === value && !/[\u0000-\u001f\u007f]/.test(value);
const historyDigest = value => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
const historyKinds = new Set(["CODE128","GS1_128","CODE39","ITF14","EAN13","QR","DATAMATRIX","GS1_DATAMATRIX"]);
const historyTypes = new Set(["engine","encoder","printer","sst","syntax","reader","exporter"]);

function historyRequire(condition, code = "INVALID_APPROVAL_RECORD") {
  if (!condition) throw new Error(code);
}

// Key order in a JSON store is immaterial. This checksum detects accidental
// edits only. It is not a signature, authentication or a substitute for custody.
function historyCanonical(value) {
  if (Array.isArray(value)) return "[" + value.map(historyCanonical).join(",") + "]";
  if (value && typeof value === "object") return "{" + Object.keys(value).sort()
    .map(k => JSON.stringify(k) + ":" + historyCanonical(value[k])).join(",") + "}";
  return JSON.stringify(value);
}

export function createApprovalRecord(result, {id, labelId, supersedes = null,
  includeSvg = result?.artifact?.svg != null, includePng = result?.artifact?.pngDataUrl != null} = {}) {
  const evidence = getApprovalVerification(result);
  const a = result.artifact;
  historyRequire(historyId(id) && historyId(labelId) &&
    (supersedes === null || (historyId(supersedes) && supersedes !== id)) &&
    (!evidence.sourceLabelId || evidence.sourceLabelId === labelId) &&
    typeof includeSvg === "boolean" && typeof includePng === "boolean" &&
    (!includeSvg || a.svg != null) && (!includePng || a.pngDataUrl != null));
  const record = {
    schema: "bqa.approval/1", id, labelId, supersedes,
    ...evidence,
    widthDots: a.widthDots, heightDots: a.heightDots, moduleDots: a.moduleDots,
    dotsPerMm: a.dotsPerMm, code39Mod43: a.code39Mod43, hriDigest: sha256Sync(a.hriText),
    svgDigest: includeSvg ? sha256Sync(a.svg) : null,
    pngDigest: includePng ? sha256Sync(labelPngBytes(a.pngDataUrl)) : null,
  };
  const sealed = Object.freeze({...record, recordDigest: sha256Sync(historyCanonical(record))});
  readHistoryRecord(sealed);
  return sealed;
}

function readHistoryRecord(record) {
  historyRequire(record && typeof record === "object" && record.schema === "bqa.approval/1" &&
    historyId(record.id) && historyId(record.labelId) && historyKinds.has(record.symbology) &&
    (record.supersedes === null || historyId(record.supersedes) && record.supersedes !== record.id) &&
    historyId(record.engineVersion) && historyId(record.sstPresetId) && historyId(record.gs1Release) &&
    historyId(record.profileVersion) && /^[^@]+@[^@]+$/.test(record.profileVersion) &&
    [record.bitmapDigest,record.payloadDigest,record.hriDigest,record.recordDigest].every(historyDigest) &&
    [record.svgDigest,record.pngDigest].every(d => d === null || historyDigest(d)) &&
    [record.widthDots,record.heightDots,record.moduleDots].every(n => Number.isSafeInteger(n) && n > 0) &&
    record.widthDots * record.heightDots <= 4_000_000 &&
    Number.isFinite(record.dotsPerMm) && record.dotsPerMm > 0 &&
    record.inputBytes === "matched" && record.readerAgreement === "matched" && record.isCertification === false &&
    record.readerFamilies === "distinct_software" && record.physicalScan === "unmeasured" && record.isoGrade === "unmeasured" &&
    (record.sourceReference === "matched" && record.sourceLabelId === record.labelId ||
      record.sourceReference === "not_provided" && record.sourceLabelId === null) &&
    (record.symbology === "CODE39" ? typeof record.code39Mod43 === "boolean" : record.code39Mod43 === null) &&
    [record.svg,record.png].every(s => s === "matched" || s === "not_requested") &&
    (record.svgDigest === null || record.svg === "matched") && (record.pngDigest === null || record.png === "matched") &&
    Array.isArray(record.readers) && record.readers.length ===
      (["CODE128","GS1_128"].includes(record.symbology) ? 3 : 2) &&
    record.readers.slice(0,-1).every(r => r?.family === "barcodeqa") &&
    record.readers.at(-1)?.family === "zxing" && record.readers.at(-1)?.engine === "zxing-wasm" &&
    new Set(record.readers.map(r => r?.engine)).size === record.readers.length &&
    record.readers.every(r => r && [r.engine,r.version,r.family].every(historyId)));
  const {recordDigest, ...data} = record;
  historyRequire(sha256Sync(historyCanonical(data)) === recordDigest, "APPROVAL_RECORD_CHANGED");
  historyRequire(record.readers.slice(0,-1).every(r => r.version === record.engineVersion));
  return record;
}

function readLocalSymbol(dots, r) {
  const w = r.widthDots, h = r.heightDots;
  switch (r.symbology) {
    case "GS1_128": case "CODE128": return decodeCode128TDistance(dots,w,h,{strictQuietZone:true});
    case "CODE39": return decodeCode39(dots,w,h,{mod43:r.code39Mod43});
    case "ITF14": return decodeItf14(dots,w,h);
    case "EAN13": return decodeEan13(dots,w,h);
    case "QR": return verifyQrBitmap(dots,w,h);
    case "GS1_DATAMATRIX": case "DATAMATRIX": return verifyDataMatrixBitmap(dots,w,h);
  }
}

// Re-open detached exports. Neither a successful re-read nor a matching file
// hash on its own suffices. The caller supplies the separate order reference.
export async function verifyLabelFiles(record, {svg, png} = {}, sourceReference) {
  const r = {...readHistoryRecord(record)};
  historyRequire(matchesSourceReference(sourceReference, r), "SOURCE_REFERENCE_MISMATCH");
  historyRequire((r.svgDigest !== null || r.pngDigest !== null) &&
    (r.svgDigest !== null) === (svg !== undefined) && (r.pngDigest !== null) === (png !== undefined),
    "EXPORT_SET_MISMATCH");
  const bitmaps = [];
  if (svg !== undefined) {
    const output = readLabelSvg(svg,r);
    historyRequire(sha256Sync(output.hriText) === r.hriDigest && sha256Sync(svg) === r.svgDigest,
      "SVG_EXPORT_MISMATCH");
    bitmaps.push(output.bitmap);
  }
  if (png !== undefined) {
    const bitmap = readLabelPng(png,r);
    historyRequire(sha256Sync(png) === r.pngDigest,"PNG_EXPORT_MISMATCH");
    bitmaps.push(bitmap);
  }
  for (const bitmap of bitmaps) {
    historyRequire(sha256Sync(bitmap) === r.bitmapDigest, "EXPORT_DOT_MISMATCH");
  }
  // All requested files have the same verified raster. Repeat the mandatory
  // readers without counting two local implementations as different families.
  const dots = bitmaps[0];
  const local = [readLocalSymbol(dots.slice(),r)];
  if (r.symbology === "CODE128" || r.symbology === "GS1_128") {
    local.push(decodeCode128Naive(dots.slice(), r.widthDots, r.heightDots));
  }
  const offline = await decodeOfflineBarcode({
    gray: toGray255(dots), width:r.widthDots, height:r.heightDots,
    code39Mod43:r.code39Mod43 === true, recover:false,
  });
  for (const hit of [...local,offline]) {
    historyRequire(hit && hit.ok !== false && hit.kind === r.symbology &&
      hit.bytes instanceof Uint8Array && sha256Sync(hit.bytes) === r.payloadDigest, "DECODE_MISMATCH");
  }
  return {id:r.id, labelId:r.labelId, verified:true, verifierVersion:BQA_ENGINE_VERSION,
    svg: svg === undefined ? "not_requested" : "matched",
    png: png === undefined ? "not_requested" : "matched",
    sourceReference:"matched", readerFamilies:["barcodeqa","zxing"],
    physicalScan:"unmeasured", isoGrade:"unmeasured", isCertification:false};
}

// Structured identities avoid prefix matching and separator collisions.
// BQA implementations are versioned with the engine. GS1 uses its release.
export function approvalDependencies(record) {
  const r = readHistoryRecord(record);
  const [printer, revision] = r.profileVersion.split("@");
  const deps = [
    {type:"engine", name:"barcodeqa", version:r.engineVersion},
    {type:"encoder", name:r.symbology, version:r.engineVersion},
    {type:"printer", name:printer, version:revision},
    {type:"sst", name:r.sstPresetId, version:r.engineVersion},
    ...r.readers.map(reader => ({type:"reader", name:reader.engine, version:reader.version})),
  ];
  if (r.symbology.startsWith("GS1_")) deps.push({type:"syntax", name:"gs1", version:r.gs1Release});
  for (const name of ["svg","png"]) {
    if (r[name + "Digest"] !== null) deps.push({type:"exporter",name,version:r.engineVersion});
  }
  return deps;
}

/** Evaluate notices against a complete chronological archive, without mutating
 * it or granting print authority. A replacement never erases an old finding. */
export function traceApprovalImpact({records, notices} = {}) {
  historyRequire(Array.isArray(records) && Array.isArray(notices) && notices.length, "INVALID_IMPACT_INPUT");
  const byComponent = new Map(), noticeIds = new Set(), byId = new Map();
  const key = d => JSON.stringify([d.type,d.name,d.version]);
  for (const n of notices) {
    historyRequire(n && historyId(n.id) && !noticeIds.has(n.id) && historyId(n.reason) &&
      historyTypes.has(n.type) && historyId(n.name) && historyId(n.version) &&
      !/[*?]/.test(n.name + n.version) &&
      (n.symbology === undefined || historyKinds.has(n.symbology)) &&
      Object.keys(n).every(k => ["id","type","name","version","symbology","reason"].includes(k)),
      "INVALID_IMPACT_NOTICE");
    noticeIds.add(n.id);
    const k = key(n);
    if (!byComponent.has(k)) byComponent.set(k, []);
    byComponent.get(k).push(n);
  }
  const rows = [];
  for (const record of records) {
    const dependencies = approvalDependencies(record);
    historyRequire(!byId.has(record.id), "DUPLICATE_APPROVAL_ID");
    if (record.supersedes !== null) {
      const prev = byId.get(record.supersedes);
      historyRequire(prev && prev.labelId === record.labelId && prev.payloadDigest === record.payloadDigest &&
        prev.symbology === record.symbology && !prev.row.replacedBy, "INVALID_APPROVAL_LINK");
      prev.row.replacedBy = record.id;
    }
    const hits = dependencies.flatMap(d => byComponent.get(key(d)) ?? [])
      .filter(n => !n.symbology || n.symbology === record.symbology)
      .map(n => ({noticeId:n.id,reason:n.reason,type:n.type,name:n.name,version:n.version}));
    const row = {id:record.id, labelId:record.labelId, supersedes:record.supersedes, replacedBy:null,
      status:hits.length ? "recheck_required" : "no_match", hits};
    rows.push(row);
    byId.set(record.id,{...record,row});
  }
  return {checked:rows.length, affected:rows.filter(r=>r.hits.length).length, rows,
    scope:"supplied_archive_only", printAuthorized:false};
}
