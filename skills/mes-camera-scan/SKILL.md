---
name: mes-camera-scan
description: Upgrade browser camera barcode scanning, USB HID Korean IME input handling, and Web Serial (USB CDC) barcode integration in Web MES apps using the zero-dependency mes-barcode-bqa browser bundle (3-tier T-distance + 15-line angular fan + Laplacian Blur Gate + 2-frame consensus + KS X 5002 scancode ASCII restoration + 0x1D-safe framing).
---

# MES Barcode BQA — Camera Recognition Cascade & Lossless Scanner Input

Use this skill when improving first-pass read rate (FPRR) in Web MES frontends (mobile/tablet camera scan modals, USB HID traceability terminals, or Web Serial stations).

## Integration Checklist

1. **Drop in the zero-dependency bundle:** Copy `dist/mes-barcode-bqa.global.js` (IIFE exposing `window.MesBarcodeBqa`) or import `dist/mes-barcode-bqa.mjs` (ESM). No npm install or bundler required.
2. **Upgrade camera recognition (`createCameraCascade`):**
   - **Tier 1:** Multi-row subpixel grayscale T-distance 1D decoding (survives ink spread up to `+0.67X` and low contrast where `HybridBinarizer` collapses) + native `BarcodeDetector` aim-line `>= 80%` crossing & side-by-side multi-barcode collision rejection (`AMBIGUOUS_MULTI_BARCODE`).
   - **Tier 2:** Local-contrast stretch + **15-line angular fan (`-14°..+14°`)** for tilted labels + **Laplacian variance Blur Gate** (`shouldInvokeDeblur` returns `false` on sharp frames to prevent clean-frame degradation) + `requestVideoFrameCallback`-aware **2-distinct-frame consensus**.
   - **Tier 3:** Plug existing `zxing-wasm` or legacy `ZXing` 2D QR/DataMatrix reader into `tier3Decoder` with a strict `budgetMs` timeout so mobile UI never freezes.
3. **Preserve `0x1D` and recover Korean IME scans:**
   - Replace blanket `replace(/[\x00-\x1f]+/g, " ")` with `parseMesBarcodePayload(raw)` so GS1-128 / GS1 DataMatrix `0x1D` separators and AIM IDs (`]C1`, `]d2`, `]Q3`) parse cleanly into structured AIs.
   - Attach `attachScanInput(inputEl, { onScan, onDiagnostic })` to all barcode inputs for KS X 5002 `KeyA`–`KeyZ` hardware scancode ASCII recovery, virtual/pasted Hangul stripping, and `HID_FOCUS_LOST` telemetry.
   - For fixed stations, migrate USB HID → USB CDC Virtual COM with `connectWebSerialScanner({ baudRate: 115200, onScan })`.
4. **Replace unsafe `JsBarcode(..., { margin: 0 })` calls:** Use `renderApprovedSvg(svgEl, payload, { printerProfileId, labelSpecId })` for preview and send TPCL (`buildTpclLabel` / `buildTpclGraphicDotmap`) or ZPL II to the local print agent for production thermal printing.

Refer to [docs/mes-integration.md](../../docs/mes-integration.md) for drop-in code examples.
