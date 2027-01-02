/**
 * Drop-In Web MES Browser Plugin (`mes-barcode-bqa`).
 *
 * Designed to plug cleanly into any browser-based manufacturing MES frontend:
 * - Safe drop-in SVG barcode renderer (replaces non-integer / margin:0 JsBarcode calls)
 * - 3-Tier Adaptive Camera Recognition Cascade (upgrades BarcodeDetector + ZXing camera modals)
 * - Unified HID Korean IME Hardware Scancode Guard + Web Serial API (USB CDC, 0x1D-safe)
 * - Structured GS1 R26.0 / MES Compound Payload Parser + 8-Layer Failure Telemetry
 */

import {
  BQA_ENGINE_VERSION,
  getPrinterProfile,
  getSstPreset,
  defaultPresetFor,
  validIntegerDotCandidates,
  validateAndApproveLabel, recommendLabelPitch,
  isIssuedArtifact, matchesApprovedScan, decodeOfflineBarcode,
  createApprovalRecord, verifyLabelFiles, traceApprovalImpact, getApprovalVerification, approvalDependencies,
  recordScanAttempt, normalizeReaderHit, toHexUtf8,
  auditRenderedBarcodeSpec,
  buildApprovedPrinterJob,
  verifyPrinterDotmap,
  buildTpclLabel,
  buildTpcl2dLabel,
  buildTpclGraphicDotmap,
  buildZplCode128Label,
  buildZpl2dLabel,
  parseMesBarcodePayload,
  rgbaToGrayscale,
  runVisionCascade,
  FrameConsensusGate,
  ScannerInputController,
  installAsciiScanGuard,
  BarcodeTelemetryTracker,
  IdempotentScanStore,
} from "../core/index.mjs";

const renderSlots = new WeakMap();

function clearPrintSlot(el, state) {
  if (!el) return;
  if (String(el.tagName).toLowerCase() === "img") el.removeAttribute("src");
  else el.innerHTML = "";
  if (el.dataset) {
    delete el.dataset.bqaSha256;
    delete el.dataset.bqaModuleDots;
    delete el.dataset.bqaSymbology;
    el.dataset.bqaState = state;
  }
}

// A caller must retain the *current* approval object. Reusing a job with the
// same value must not re-enable an earlier print action.
function previewContents(el) {
  if (String(el.tagName).toLowerCase() === "img") return el.getAttribute("src");
  if (String(el.tagName).toLowerCase() === "svg" && el.getAttribute) {
    return [el.innerHTML, ...["width","height","viewBox"].map(k=>el.getAttribute(k))].join("\n");
  }
  return el.innerHTML;
}

export function isApprovedPrintTarget(el, result) {
  const slot = el && renderSlots.get(el);
  return Boolean(result?.approved && slot?.result === result && slot.artifact === result.artifact &&
    (!slot.attached || el.isConnected) && slot.preview === previewContents(el) && slot.hash === result.artifact?.sha256 &&
    (!el.dataset || el.dataset.bqaState === "approved" && el.dataset.bqaSha256 === slot.hash));
}

export async function renderApprovedSvg(targetEl, payload, options = {}) {
  const slot = {};
  if (targetEl) {
    renderSlots.set(targetEl, slot);
    clearPrintSlot(targetEl, "pending");
  }
  try {
    const isImage = String(targetEl?.tagName).toLowerCase() === "img";
    const result = await validateAndApproveLabel({
      ...options, payload, renderSvg: true, renderPng: isImage || Boolean(options.renderPng),
      hriText: options.hriText ?? (options.displayValue === false ? "" : null),
    });
    if (!targetEl) return result;
    if (renderSlots.get(targetEl) !== slot) return { approved: false, reasonCodes: ["RENDER_SUPERSEDED"] };
    const a = result.artifact;
    if (!result.approved || !a) return result;
    const doc = targetEl.ownerDocument;
    const isSvg = String(targetEl.tagName).toLowerCase() === "svg";
    if (isSvg && doc) {
      // Keep the same SVG node, id and listeners so the next render always
      // invalidates the live target, even if the caller cached its reference.
      const wrap = doc.createElement("div");
      wrap.innerHTML = a.svg;
      const svg = wrap.firstElementChild;
      for (const name of ["width", "height", "viewBox", "shape-rendering"]) {
        targetEl.setAttribute(name, svg.getAttribute(name));
      }
      targetEl.replaceChildren(...Array.from(svg.childNodes));
    } else if (a.pngDataUrl && doc) {
      const img = isImage ? targetEl : doc.createElement("img");
      img.src = a.pngDataUrl;
      img.alt = options.ariaLabel || a.hriText || payload;
      img.style.width = a.widthMm + "mm";
      img.style.height = a.bitmapHeightMm + "mm";
      img.style.imageRendering = "pixelated";
      img.style.display = "block";
      if (!isImage) targetEl.appendChild(img);
    } else {
      targetEl.innerHTML = a.svg;
    }
    if (targetEl.dataset) Object.assign(targetEl.dataset, {
      bqaState: "approved", bqaSha256: a.sha256,
      bqaSymbology: a.symbology, bqaModuleDots: String(a.moduleDots),
    });
    slot.hash = a.sha256;
    slot.artifact = a;
    slot.preview = previewContents(targetEl);
    slot.attached = targetEl.isConnected;
    slot.result = result;
    return result;
  } finally {
    if (targetEl && renderSlots.get(targetEl) === slot && !slot.result) clearPrintSlot(targetEl, "rejected");
  }
}

/**
 * Read one barcode from a locally selected photo. The whole photo must be
 * unambiguous. Do not silently select the first code in a shipping label.
 * The object URL never leaves the browser and the image is released on exit.
 */
export async function readBarcodePhoto(file, {approval=null, code39Mod43=false, recover=true}={}) {
  if (!(file instanceof Blob) || !/^image\/(jpeg|png|webp)$/i.test(file.type) ||
      file.size === 0 || file.size > 16*1024*1024) throw new Error("INVALID_BARCODE_PHOTO");
  if (approval && (!approval.approved || !isIssuedArtifact(approval.artifact))) throw new Error("PHOTO_APPROVAL_REQUIRED");
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const w=img.naturalWidth, h=img.naturalHeight;
    if (!w || !h || w*h > 48_000_000) throw new Error("PHOTO_SIZE_LIMIT");
    const scale = Math.min(1, 4096/Math.max(w,h), Math.sqrt(4_000_000/(w*h)));
    const width=Math.max(1,Math.floor(w*scale)), height=Math.max(1,Math.floor(h*scale));
    const canvas = document.createElement("canvas");
    canvas.width=width;
    canvas.height=height;
    const ctx=canvas.getContext("2d",{willReadFrequently:true});
    ctx.fillStyle="#fff";
    ctx.fillRect(0,0,width,height);
    ctx.drawImage(img,0,0,width,height);
    const gray=rgbaToGrayscale(ctx.getImageData(0,0,width,height).data,width,height);
    const hit = await decodeOfflineBarcode({gray,width,height,invertLuminance:true,recover,
      code39Mod43:approval?.artifact.code39Mod43 ?? code39Mod43});
    if (!hit?.ok) return hit ?? {ok:false, code:"NO_READ"};
    if (approval && !matchesApprovedScan(approval,hit)) return {ok:false,code:"LABEL_MISMATCH",kind:hit.kind};
    return {...hit, verified:!!approval};
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function invalidatePrintTarget(target) {
  if (!target) return;
  renderSlots.delete(target);
  clearPrintSlot(target,"stale");
}

// Preserve identifiers and explicitly selected profiles. Only geometric
// failures may use a different carrier. An internal non-ASCII Code 128 request
// may use UTF-8 QR, but never discard mandatory GS1 data or validation errors.
export async function approveOptimalLabelBarcode({
  symbology,
  preferredSymbology = symbology ?? "CODE128",
  printerProfileId = "toshiba-bfv4-gs-203",
  labelSpecId = "70x50",
  allow2dFallback = true,
  renderPng = true,
  ...options
} = {}) {
  const printer = getPrinterProfile(printerProfileId);
  const choices = [preferredSymbology];
  if (allow2dFallback && options.sstPresetId == null && options.moduleDots == null) {
    if (preferredSymbology === "GS1_128") choices.push("GS1_DATAMATRIX");
    if (preferredSymbology === "CODE128") choices.push("DATAMATRIX", "QR");
  }
  let last;
  for (const kind of choices) {
    const sst = getSstPreset(options.sstPresetId ?? defaultPresetFor(kind));
    const dots = validIntegerDotCandidates(printer.dotsPerMm, sst.minXmm, sst.maxXmm);
    // Keep the physical linear pitch stable across head densities. Give
    // matrix symbols more room where available, without exceeding the preset.
    const matrix = ["QR", "DATAMATRIX", "GS1_DATAMATRIX"].includes(kind);
    const target = matrix && !sst.applicationTable ? 0.5 : sst.targetXmm;
    const pitch = dots.find(c => c.xMm >= target - 1e-9) ?? dots.at(-1);
    const widths = options.moduleDots != null ? [options.moduleDots] :
      dots.filter(c => c.moduleDots <= pitch.moduleDots).map(c => c.moduleDots).reverse();
    if (!widths.length) widths.push(null);
    for (const moduleDots of widths) {
      last = await validateAndApproveLabel({
        hriText: "", ...options, symbology: kind, printerProfileId, labelSpecId, moduleDots, renderPng,
      });
      if (last.approved) return last;
      if (last.reasonCodes.length !== 1) return last;
      const code = last.reasonCodes[0];
      if (code === "DOES_NOT_FIT") continue;
      if (code === "GS1_128_TOO_LONG" || code === "DM_PAYLOAD_TOO_LARGE_FOR_44X44" ||
          code === "UNENCODABLE_CHARACTER" || code.startsWith("DM_NON_ASCII_CHAR:")) break;
      return last;
    }
  }
  return last;
}

/**
 * Computes visible ROI rectangle on a <video> styled with `object-fit: cover`,
 * preventing out-of-frame adjacent labels from being decoded accidentally.
 */
export function computeVisibleAimFrame(videoEl, widthRatio = 0.86, heightRatio = 0.60) {
  const W = videoEl.videoWidth || 0;
  const H = videoEl.videoHeight || 0;
  const bw = videoEl.clientWidth || W;
  const bh = videoEl.clientHeight || H;
  if (!(W > 0 && H > 0)) return { x: 0, y: 0, w: 0, h: 0 };
  const scale = bw > 0 && bh > 0 ? Math.max(bw / W, bh / H) : 0;
  const vw = scale ? Math.min(W, bw / scale) : W;
  const vh = scale ? Math.min(H, bh / scale) : H;
  const w = Math.max(1, Math.round(vw * widthRatio));
  const h = Math.max(1, Math.round(vh * heightRatio));
  return { x: Math.round((W - w) / 2), y: Math.round((H - h) / 2), w, h };
}

/**
 * Creates a reusable 3-tier camera recognition cascade controller for browser MES modals.
 * Upgrades naive BarcodeDetector / legacy ZXing loops with:
 * - Tier 1: Subpixel grayscale T-distance multi-row consensus + aim-line collision check
 * - Tier 2: Local-contrast rescue + 15-line angular fan (-14..+14 deg) + Laplacian Blur Gate
 * - Tier 3: Built-in offline reader or a custom async hook within the remaining budget
 * - Distinct-frame 2-pass consensus via requestVideoFrameCallback
 */
export function createCameraCascade({
  formats = ["qr_code", "code_128", "code_39", "ean_13", "itf", "data_matrix"],
  budgetMs = 90,
  stripMaxWidth = 1280,
  stripHeightRatio = 0.24,
  tier3Decoder = null,
  useNativeDetector = true,
  useOfflineReader = true,
  approval = null,
  code39Mod43 = approval?.artifact?.code39Mod43 ?? false,
  parseOptions = {},
  telemetry = null,
  onConfirmed = () => {},
  onStatus = () => {},
} = {}) {
  const consensus = new FrameConsensusGate();
  let detector = null;
  let detectorChecked = false;
  let detectorErrors = 0;
  let canvas = null;
  let ctx = null;

  async function ensureNativeDetector() {
    if (detectorChecked) return detector;
    detectorChecked = true;
    try {
      if (typeof globalThis.BarcodeDetector === "undefined") return null;
      const supported = await globalThis.BarcodeDetector.getSupportedFormats();
      const filtered = formats.filter((f) => supported.includes(f));
      detector = filtered.length ? new globalThis.BarcodeDetector({ formats: filtered }) : null;
    } catch {
      detector = null;
    }
    return detector;
  }

  let active = false;
  let epoch = 0;
  let confirmedKey = null;
  let hasFirstAttempt = false;
  function observeAttempt(observation) {
    if (!telemetry) return;
    if (!hasFirstAttempt) telemetry.recordFirstAttempt(observation);
    else telemetry.totalRetries++;
    hasFirstAttempt = true;
  }
  function reset() {
    ++epoch;
    confirmedKey = null;
    hasFirstAttempt = false;
    consensus.reset();
  }
  // Only a physical trigger timeout is a NO_READ. Empty video frames are not.
  function recordNoRead() {
    if (confirmedKey !== null) return false;
    ++epoch;
    consensus.reset();
    observeAttempt({outcome:"NO_READ",failureLayer:"OPTICAL_NO_READ"});
    return true;
  }

  async function readFrame(videoEl, frameId, currentEpoch) {
    if (!videoEl || videoEl.readyState < 2 || !videoEl.videoWidth)
      return { confirmed:false, status:"VIDEO_NOT_READY" };
    const frame = computeVisibleAimFrame(videoEl, 1, 1);
    if (frame.w < 20 || frame.h < 20) return { confirmed:false, status:"FRAME_TOO_SMALL" };
    const scale = Math.min(1, stripMaxWidth / frame.w, Math.sqrt(3_900_000 / (frame.w*frame.h)));
    const cw = Math.max(20, Math.round(frame.w * scale));
    const ch = Math.max(20, Math.round(frame.h * scale));
    const stripH = Math.min(ch, Math.max(24, Math.round(ch * stripHeightRatio)));
    const stripY = Math.floor((ch-stripH)/2);

    if (!canvas && typeof document !== "undefined") {
      canvas = document.createElement("canvas");
      ctx = canvas.getContext("2d", { willReadFrequently: true });
    }
    let gray = null;
    let readerFrame = null;
    if (canvas && ctx) {
      if (canvas.width !== cw) canvas.width = cw;
      if (canvas.height !== ch) canvas.height = ch;
      ctx.drawImage(videoEl, frame.x, frame.y, frame.w, frame.h, 0, 0, cw, ch);
      const all = rgbaToGrayscale(ctx.getImageData(0, 0, cw, ch).data, cw, ch);
      gray = all.subarray(stripY*cw, (stripY+stripH)*cw);
      readerFrame = {gray:all, width:cw, height:ch};
    }
    let nativeDetections = null;
    // Native detectors can suppress the GS1 AIM identifier and raw bytes.
    // When matching an approved job prefer the byte-preserving offline path.
    const det = useNativeDetector && !approval ? await ensureNativeDetector() : null;
    if (det) {
      try {
        nativeDetections = await det.detect(readerFrame ? canvas : videoEl);
        detectorErrors = 0;
      } catch {
        if (++detectorErrors >= 3) detector = null;
      }
    }
    const res = await runVisionCascade({
      gray, width:cw, height:stripH, readerFrame, aimLine:true,
      invertLuminance:true, formats, code39Mod43, useOfflineReader,
      nativeDetections, nativeFrame:readerFrame ? {x:0, y:0, w:cw, h:ch} : frame,
      tier3Decoder:tier3Decoder ? args => tier3Decoder({ ...args, videoEl, frame, readerFrame }) : null,
      budgetMs,
    });
    if (currentEpoch !== epoch) return {confirmed:false, status:"FRAME_SUPERSEDED"};
    if (res.ambiguous) telemetry?.recordLayerEvent("MULTI_BARCODE_COLLISION");
    const gate = consensus.observe({
      text:res.ok ? res.text : null, kind:res.ok ? res.kind : "",
      ambiguous:Boolean(res.ambiguous), frameId,
      nowMs:typeof performance !== "undefined" ? performance.now() : Date.now(),
      lastDecodeMs:res.elapsedMs ?? 0,
    });
    const details = {tier:res.tier, decoder:res.decoder, blurMetrics:res.blurMetrics, elapsedMs:res.elapsedMs};
    if (!gate.confirmed) return {...gate, ...details, code:res.code};
    const key = JSON.stringify([gate.kind,gate.text]);
    if (confirmedKey === key) return {confirmed:false,status:"ALREADY_CONFIRMED", ...details};
    if (confirmedKey !== null) hasFirstAttempt = false;
    confirmedKey = key;
    if (approval && !matchesApprovedScan(approval,res)) {
      observeAttempt({outcome:"MISREAD",latencyMs:res.elapsedMs});
      confirmedKey = null;
      return {confirmed:false,status:"PAYLOAD_REJECTED",code:"LABEL_MISMATCH", ...details};
    }
    const parsed = parseMesBarcodePayload(gate.text, {
      ...parseOptions, source:"camera",
      requireGs1:!!parseOptions.requireGs1 || gate.kind.startsWith("GS1_"),
    });
    if (!parsed.ok) {
      observeAttempt({outcome:"MISREAD",latencyMs:res.elapsedMs,
        failureLayer:parsed.kind === "GS1_ERROR" ? "GS1_PARSE_ERROR" : null});
      confirmedKey = null;
      return {confirmed:false,status:"PAYLOAD_REJECTED",code:parsed.code, ...details};
    }
    let committed = false;
    try {
      const ack = await onConfirmed({raw:gate.text,kind:gate.kind,parsed,...details});
      committed = ack === true || ack?.committed === true;
    } catch (err) {
      if (currentEpoch === epoch) {
        confirmedKey = null;
        observeAttempt({outcome:"PASS",e2eCommitted:false,rescanNeeded:true,latencyMs:res.elapsedMs,failureLayer:"API_COMMIT_FAIL"});
      }
      throw err;
    }
    if (currentEpoch !== epoch) return {confirmed:false,status:"FRAME_SUPERSEDED"};
    observeAttempt({outcome:"PASS",e2eCommitted:committed,latencyMs:res.elapsedMs,rescanNeeded:false});
    return {...gate, ...details, parsed, e2eCommitted:committed};
  }
  async function processVideoFrame(videoEl, {frameId = videoEl?.currentTime ?? -1} = {}) {
    if (active) return {confirmed:false,status:"FRAME_BUSY"};
    active = true;
    try {
      const status = await readFrame(videoEl, frameId, epoch);
      onStatus(status);
      return status;
    } finally {
      active = false;
    }
  }
  return { processVideoFrame, reset, recordNoRead };
}

// An HID/serial transport may report an AIM prefix or an extra check
// character. Only remove framing explicitly implied by the approved job
// and configured scanner. Always keep wire bytes separate from MES data.
export function validateScannerFrame(raw, {approval=null,source="hid",parseOptions={},
  code39CheckTransmitted=false}={}) {
  if (typeof raw!=="string" || !raw.isWellFormed()) return {ok:false,code:"INVALID_SCANNER_FRAME"};
  const a=approval?.artifact;
  let data=raw, detectedKind=null;
  if (approval) {
    if (!approval.approved || !isIssuedArtifact(a)) return {ok:false,code:"SCAN_APPROVAL_REQUIRED"};
    if ((a.symbology==="GS1_128" && raw.startsWith("]C1")) ||
        (a.symbology==="GS1_DATAMATRIX" && raw.startsWith("]d2"))) {
      data=raw.slice(3);
      detectedKind=a.symbology;
    }
    if (a.symbology==="CODE39" && a.code39Mod43 && code39CheckTransmitted) {
      const hit=normalizeReaderHit({kind:"CODE39",ok:true,text:data},{code39Mod43:true});
      if (!hit?.ok) return {ok:false,code:"CODE39_CHECKSUM_MISMATCH"};
      data=hit.text;
    }
    if (!matchesApprovedScan(approval,{ok:true,kind:a.symbology,text:data,bytes:new TextEncoder().encode(data)}))
      return {ok:false,code:"LABEL_MISMATCH"};
    if (a.requireSymbology && !detectedKind) return {ok:false,code:"SCAN_SYMBOLOGY_REQUIRED"};
  }
  const parsed=parseMesBarcodePayload(data,{
    ...parseOptions,source,requireGs1:!!parseOptions.requireGs1 || !!a?.symbology.startsWith("GS1_"),
  });
  if (!parsed.ok) return {ok:false,code:parsed.code,kind:parsed.kind};
  return {ok:true,raw,parsed,payload:data,rawPayloadHex:toHexUtf8(data),verified:!!approval,
    symbology:detectedKind,formatVerified:!!detectedKind};
}

/**
 * Attaches hardware-scancode Korean IME ASCII recovery + unified MES/GS1 parsing
 * + failure-layer telemetry to any text input element (e.g. #snInput, #woInput, search box).
 */
export function attachScanInput(inputEl, {
  approval = null, code39CheckTransmitted = false,
  onScan = () => {},
  onDiagnostic = () => {},
  parseOptions = {},
  telemetry = null,
  clearOnSubmit = false,
  selectOnFocus = false,
} = {}) {
  return installAsciiScanGuard(inputEl, {
    clearOnSubmit,
    selectOnFocus,
    onDiagnostic: (d) => {
      if (d.code?.startsWith("HID_KOREAN_IME")) telemetry?.recordLayerEvent("HID_KOREAN_IME");
      else if (d.code === "HID_FOCUS_LOST") telemetry?.recordLayerEvent("HID_FOCUS_LOST");
      onDiagnostic(d);
    },
    onSubmit: (raw, meta) => {
      const frame=validateScannerFrame(raw,{approval,parseOptions,code39CheckTransmitted,source:"hid"});
      if (!frame.ok) {
        if (frame.kind === "GS1_ERROR") telemetry?.recordLayerEvent("GS1_PARSE_ERROR");
        onDiagnostic({code:frame.code});
        return;
      }
      onScan({ ...meta, ...frame });
    },
  });
}

/**
 * Connects a USB CDC Virtual COM barcode scanner via Browser Web Serial API.
 * Strictly preserves 0x1D (GS1 Group Separator) and emits clean CR/LF frames.
 */
export async function connectWebSerialScanner({
  baudRate = 115200,
  approval = null, code39CheckTransmitted = false,
  triggerToken, noReadToken, maxFrameBytes,
  onScan = () => {},
  onDiagnostic = () => {},
  onTrigger = () => {},
  onNoRead = () => {},
  parseOptions = {},
  telemetry = null,
  port = null,
} = {}) {
  if (!port) {
    if (typeof navigator === "undefined" || !navigator.serial?.requestPort) {
      throw new Error("WEB_SERIAL_UNSUPPORTED");
    }
    port = await navigator.serial.requestPort();
  }
  await port.open({ baudRate });
  let reader;
  try {
    reader = port.readable.getReader();
  } catch(err) {
    await port.close().catch(()=>{});
    throw err;
  }
  const controller = new ScannerInputController({
    triggerToken, noReadToken, maxFrameBytes,
    onTrigger,
    // The host owns operation IDs and can distinguish a retry from a first
    // attempt. A standalone NO_READ token cannot establish that by itself.
    onNoRead,
    onDiagnostic: (d) => {
      if (d.code === "FRAMING_BUFFER_OVERFLOW") telemetry?.recordLayerEvent("FRAMING_TRUNCATED");
      onDiagnostic(d);
    },
    onFrame: (frame) => {
      const checked=validateScannerFrame(frame.raw,{approval,parseOptions,code39CheckTransmitted,source:"serial"});
      if (!checked.ok) {
        if (checked.kind === "GS1_ERROR") telemetry?.recordLayerEvent("GS1_PARSE_ERROR");
        onDiagnostic({code:checked.code});
        return;
      }
      onScan({ ...frame, ...checked });
    },
  });

  let closed = false;
  const readLoop = (async () => {
    try {
      while (!closed) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value) controller.feedSerialChunk(value);
      }
    } catch (err) {
      if (!closed) onDiagnostic({ code: "WEB_SERIAL_READ_ERROR", message: err.message });
    }
  })();

  return {
    port,
    controller,
    async disconnect() {
      if (closed) return;
      closed = true;
      try { await reader.cancel(); } catch { /* noop */ }
      try { reader.releaseLock(); } catch { /* noop */ }
      try { await port.close(); } catch { /* noop */ }
      await readLoop.catch(() => {});
    },
  };
}

/**
 * Top-level drop-in Web MES plugin factory.
 */
export function installMesBarcodePlugin(config = {}) {
  const telemetry = new BarcodeTelemetryTracker();
  const store = new IdempotentScanStore();
  const defaults = {
    requireSymbology:config.requireSymbology ?? false,
    runDegradations: config.runDegradations ?? false,
    maxNoReads: config.maxNoReads ?? null,
    printerProfileId: config.printerProfileId ?? "toshiba-bfv4-gs-203",
    labelSpecId: config.labelSpecId ?? "70x30",
    sstPresetId: config.sstPresetId ?? null,
    parseOptions: config.parseOptions ?? {},
  };

  return {
    version: BQA_ENGINE_VERSION,
    telemetry,
    store,
    parsePayload: (raw, opts) => parseMesBarcodePayload(raw, { ...defaults.parseOptions, ...opts }),
    approveLabel: (req) => validateAndApproveLabel({ ...defaults, ...req }),
    recommendLabelPitch: (req) => recommendLabelPitch({ ...defaults, ...req }),
    approveOptimalLabelBarcode: (req) => approveOptimalLabelBarcode({ ...defaults, ...req }),
    auditRenderedBarcodeSpec: (spec) => auditRenderedBarcodeSpec({ printerProfileId: defaults.printerProfileId, ...spec }),
    isApprovedPrintTarget,
    invalidatePrintTarget,
    matchesApprovedScan,
    createApprovalRecord, verifyLabelFiles, traceApprovalImpact, getApprovalVerification, approvalDependencies,
    readBarcodePhoto,
    buildApprovedPrinterJob,
    verifyPrinterDotmap,
    printJobForTarget: (el, result, opts) => {
      if (!isApprovedPrintTarget(el, result)) throw new Error("PRINT_TARGET_STALE");
      return buildApprovedPrinterJob(result, opts);
    },
    renderApprovedSvg: (el, payload, opts) => renderApprovedSvg(el, payload, { ...defaults, ...opts }),
    buildTpcl: (opts) => buildTpclLabel(opts),
    buildTpcl2d: (opts) => buildTpcl2dLabel(opts),
    buildTpclDotmap: (opts) => buildTpclGraphicDotmap(opts),
    buildZpl: (opts) => buildZplCode128Label(opts),
    buildZpl2d: (opts) => buildZpl2dLabel(opts),
    createCameraCascade: (opts) => createCameraCascade({ telemetry, parseOptions: defaults.parseOptions, ...opts }),
    attachScanInput: (el, opts) => attachScanInput(el, { telemetry, parseOptions: defaults.parseOptions, ...opts }),
    connectWebSerialScanner: (opts) => connectWebSerialScanner({ telemetry, parseOptions: defaults.parseOptions, ...opts }),
    registerApprovedLabel(approval, labelId, labelGeneration=1) {
      const a=approval?.artifact;
      if (!approval?.approved || !isIssuedArtifact(a)) throw new Error("SCAN_APPROVAL_REQUIRED");
      store.addLabel({labelId,reissueGeneration:labelGeneration,payloadHex:a.expectedRawHex,
        sha256:a.sha256,symbology:a.symbology,code39Mod43:a.code39Mod43,requireSymbology:a.requireSymbology});
    },
    recordScanAttempt: req => recordScanAttempt(store,telemetry,req),
    getKpis: opts => telemetry.computeKpis(opts),
  };
}
