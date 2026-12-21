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
  validateAndApproveLabel,
  auditRenderedBarcodeSpec,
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

/**
 * Renders a BQA-approved, pixel-exact 1-bit SVG into a container element (or replaces a placeholder <svg>).
 * Blocks fractional dots (e.g. 1.5-dot), enforces >=10X quiet zones, and verifies via dual decoders.
 */
export async function renderApprovedSvg(targetEl, payload, options = {}) {
  const result = await validateAndApproveLabel({
    payload,
    symbology: options.symbology ?? "CODE128",
    printerProfileId: options.printerProfileId ?? "toshiba-bfv4-gs-203",
    labelSpecId: options.labelSpecId ?? "70x30",
    labelSpec: options.labelSpec ?? null,
    sstPresetId: options.sstPresetId ?? null,
    moduleDots: options.moduleDots ?? null,
    barHeightMm: options.barHeightMm ?? null,
    bwrDots: options.bwrDots ?? 0,
    qrEcc: options.qrEcc ?? "M",
    code39Mod43: options.code39Mod43 ?? true,
    renderSvg: true,
    renderPng: Boolean(options.renderPng),
    hriText: options.hriText ?? (options.displayValue === false ? "" : payload),
  });

  if (targetEl && result.approved && result.artifact) {
    if (options.renderPng && result.artifact.pngDataUrl && targetEl.ownerDocument) {
      const img = targetEl.ownerDocument.createElement("img");
      img.src = result.artifact.pngDataUrl;
      img.alt = options.ariaLabel || payload;
      img.style.width = `${result.artifact.widthMm}mm`;
      img.style.height = `${result.artifact.heightMm}mm`;
      img.style.imageRendering = "pixelated";
      img.style.display = "block";
      img.dataset.bqaSha256 = result.artifact.sha256;
      img.dataset.bqaSymbology = result.artifact.symbology;
      img.dataset.bqaModuleDots = String(result.artifact.moduleDots);
      if (String(targetEl.tagName || "").toUpperCase() === "SVG" && targetEl.parentNode) {
        targetEl.replaceWith(img);
      } else {
        targetEl.innerHTML = "";
        targetEl.appendChild(img);
      }
      return result;
    }
    if (result.artifact.svg) {
      if (String(targetEl.tagName || "").toUpperCase() === "SVG" && targetEl.parentNode) {
        const wrap = targetEl.ownerDocument.createElement("div");
        wrap.innerHTML = result.artifact.svg;
        const newSvg = wrap.firstElementChild;
        const existingClass = targetEl.getAttribute?.("class");
        if (existingClass) {
          newSvg.setAttribute("class", existingClass);
        }
        newSvg.dataset.bqaSha256 = result.artifact.sha256;
        newSvg.dataset.bqaSymbology = result.artifact.symbology;
        newSvg.dataset.bqaModuleDots = String(result.artifact.moduleDots);
        targetEl.replaceWith(newSvg);
      } else {
        targetEl.innerHTML = result.artifact.svg;
      }
    }
  }
  return result;
}

/**
 * Automatically selects the highest-readability BQA-approved symbology & integer-dot pitch
 * for a label payload (prefers Code 128 DP >= 3 dots over unchecked Code 39, falls back to
 * 2-dot Code 128 only if exact integer dots fit, and upgrades dense/long payloads to real
 * ISO/IEC 16022 Data Matrix ECC200 or ISO/IEC 18004 QR instead of ever printing 1.5 dots).
 */
export async function approveOptimalLabelBarcode({
  payload,
  preferredSymbology = "CODE128",
  printerProfileId = "toshiba-bfv4-gs-203",
  labelSpecId = "70x50",
  labelSpec = null,
  barHeightMm = 12.7,
  allow2dFallback = true,
  renderPng = true,
} = {}) {
  const tryOrder = [];
  if (preferredSymbology === "QR" || preferredSymbology === "DATAMATRIX" || preferredSymbology === "GS1_DATAMATRIX") {
    tryOrder.push({ symbology: preferredSymbology, moduleDots: 4 });
    tryOrder.push({ symbology: preferredSymbology, moduleDots: 3 });
  } else {
    // 1D: try 3-dot Code 128 DP first (0.375mm @ 8dpmm), then 2-dot exact integer, then 2D ECC200
    tryOrder.push({ symbology: preferredSymbology === "GS1_128" ? "GS1_128" : "CODE128", moduleDots: 3 });
    tryOrder.push({ symbology: preferredSymbology === "GS1_128" ? "GS1_128" : "CODE128", moduleDots: 2 });
    if (allow2dFallback) {
      tryOrder.push({ symbology: preferredSymbology === "GS1_128" ? "GS1_DATAMATRIX" : "DATAMATRIX", moduleDots: 4 });
      tryOrder.push({ symbology: preferredSymbology === "GS1_128" ? "GS1_DATAMATRIX" : "DATAMATRIX", moduleDots: 3 });
      tryOrder.push({ symbology: "QR", moduleDots: 3 });
    }
  }
  let last = null;
  for (const step of tryOrder) {
    const res = await validateAndApproveLabel({
      payload,
      symbology: step.symbology,
      printerProfileId,
      labelSpecId,
      labelSpec,
      moduleDots: step.moduleDots,
      barHeightMm,
      renderSvg: true,
      renderPng,
      hriText: "",
    });
    if (res.approved) return res;
    last = res;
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
 * - Tier 3: Optional async hook (e.g. zxing-wasm / legacy ZXing) gated by remaining time budget
 * - Distinct-frame 2-pass consensus via requestVideoFrameCallback
 */
export function createCameraCascade({
  formats = ["qr_code", "code_128", "code_39", "ean_13", "itf", "data_matrix"],
  budgetMs = 90,
  stripMaxWidth = 1280,
  stripHeightRatio = 0.24,
  tier3Decoder = null,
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

  async function processVideoFrame(videoEl, { frameId = -1 } = {}) {
    if (!videoEl || videoEl.readyState < 2 || !videoEl.videoWidth) {
      return { confirmed: false, status: "VIDEO_NOT_READY" };
    }
    const frame = computeVisibleAimFrame(videoEl);
    if (frame.w < 20 || frame.h < 20) return { confirmed: false, status: "FRAME_TOO_SMALL" };

    // Extract aim-line strip into offscreen canvas (high horizontal resolution preserved for thin 1D bars)
    const stripH = Math.max(24, Math.round(frame.h * stripHeightRatio));
    const stripY = Math.max(0, Math.round(frame.y + (frame.h - stripH) / 2));
    const scale = Math.min(1, stripMaxWidth / frame.w);
    const cw = Math.max(20, Math.round(frame.w * scale));
    const ch = Math.max(24, Math.round(stripH * scale));

    if (!canvas && typeof document !== "undefined") {
      canvas = document.createElement("canvas");
      ctx = canvas.getContext("2d", { willReadFrequently: true });
    }
    let gray = null;
    if (canvas && ctx) {
      if (canvas.width !== cw) canvas.width = cw;
      if (canvas.height !== ch) canvas.height = ch;
      ctx.drawImage(videoEl, frame.x, stripY, frame.w, stripH, 0, 0, cw, ch);
      const imgData = ctx.getImageData(0, 0, cw, ch);
      gray = rgbaToGrayscale(imgData.data, cw, ch);
    }

    // Native BarcodeDetector (if available)
    let nativeDetections = null;
    const det = await ensureNativeDetector();
    if (det) {
      try {
        nativeDetections = await det.detect(videoEl);
        detectorErrors = 0;
      } catch {
        if (++detectorErrors >= 3) detector = null;
      }
    }

    const res = await runVisionCascade({
      gray,
      width: cw,
      height: ch,
      invertLuminance: true, // Camera image: black bars = low luminance (0), white paper = high luminance (255)
      nativeDetections,
      nativeFrame: frame,
      tier3Decoder: tier3Decoder
        ? (args) => tier3Decoder({ ...args, videoEl, frame })
        : null,
      budgetMs,
    });

    if (res.ambiguous) {
      telemetry?.recordLayerEvent("MULTI_BARCODE_COLLISION");
    }

    const gate = consensus.observe({
      text: res.ok ? res.text : null,
      kind: res.ok ? res.kind : "",
      ambiguous: Boolean(res.ambiguous),
      frameId,
      nowMs: typeof performance !== "undefined" ? performance.now() : Date.now(),
      lastDecodeMs: res.elapsedMs ?? 0,
    });

    onStatus({ ...gate, tier: res.tier, blurMetrics: res.blurMetrics, elapsedMs: res.elapsedMs });

    if (gate.confirmed) {
      const parsed = parseMesBarcodePayload(gate.text, parseOptions);
      if (!parsed.ok && parsed.kind === "GS1_ERROR") telemetry?.recordLayerEvent("GS1_PARSE_ERROR");
      telemetry?.recordFirstAttempt({
        outcome: "PASS",
        latencyMs: res.elapsedMs,
        e2eCommitted: true,
        rescanNeeded: false,
      });
      onConfirmed({ raw: gate.text, kind: gate.kind, tier: res.tier, parsed, blurMetrics: res.blurMetrics, elapsedMs: res.elapsedMs });
      return { ...gate, tier: res.tier, parsed, elapsedMs: res.elapsedMs };
    }
    return { ...gate, tier: res.tier, blurMetrics: res.blurMetrics, elapsedMs: res.elapsedMs };
  }

  return {
    processVideoFrame,
    reset: () => consensus.reset(),
  };
}

/**
 * Attaches hardware-scancode Korean IME ASCII recovery + unified MES/GS1 parsing
 * + failure-layer telemetry to any text input element (e.g. #snInput, #woInput, search box).
 */
export function attachScanInput(inputEl, {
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
      const parsed = parseMesBarcodePayload(raw, parseOptions);
      if (!parsed.ok && parsed.kind === "GS1_ERROR") telemetry?.recordLayerEvent("GS1_PARSE_ERROR");
      onScan({ raw, parsed, ...meta });
    },
  });
}

/**
 * Connects a USB CDC Virtual COM barcode scanner via Browser Web Serial API.
 * Strictly preserves 0x1D (GS1 Group Separator) and emits clean CR/LF frames.
 */
export async function connectWebSerialScanner({
  baudRate = 115200,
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
  const reader = port.readable.getReader();
  const controller = new ScannerInputController({
    onTrigger,
    onNoRead: (ev) => {
      telemetry?.recordFirstAttempt({ outcome: "NO_READ", failureLayer: "OPTICAL_NO_READ" });
      onNoRead(ev);
    },
    onDiagnostic: (d) => {
      if (d.code === "FRAMING_BUFFER_OVERFLOW") telemetry?.recordLayerEvent("FRAMING_TRUNCATED");
      onDiagnostic(d);
    },
    onFrame: (frame) => {
      const parsed = parseMesBarcodePayload(frame.raw, parseOptions);
      if (!parsed.ok && parsed.kind === "GS1_ERROR") telemetry?.recordLayerEvent("GS1_PARSE_ERROR");
      onScan({ ...frame, parsed });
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
    approveOptimalLabelBarcode: (req) => approveOptimalLabelBarcode({ ...defaults, ...req }),
    auditRenderedBarcodeSpec: (spec) => auditRenderedBarcodeSpec({ printerProfileId: defaults.printerProfileId, ...spec }),
    renderApprovedSvg: (el, payload, opts) => renderApprovedSvg(el, payload, { ...defaults, ...opts }),
    buildTpcl: (opts) => buildTpclLabel(opts),
    buildTpcl2d: (opts) => buildTpcl2dLabel(opts),
    buildTpclDotmap: (opts) => buildTpclGraphicDotmap(opts),
    buildZpl: (opts) => buildZplCode128Label(opts),
    buildZpl2d: (opts) => buildZpl2dLabel(opts),
    createCameraCascade: (opts) => createCameraCascade({ telemetry, parseOptions: defaults.parseOptions, ...opts }),
    attachScanInput: (el, opts) => attachScanInput(el, { telemetry, parseOptions: defaults.parseOptions, ...opts }),
    connectWebSerialScanner: (opts) => connectWebSerialScanner({ telemetry, parseOptions: defaults.parseOptions, ...opts }),
    getKpis: () => telemetry.computeKpis(),
  };
}
