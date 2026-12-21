# Web MES Drop-In Integration Guide

`mes-barcode-bqa` ships a zero-dependency browser bundle (`dist/mes-barcode-bqa.global.js` and `dist/mes-barcode-bqa.mjs`) that upgrades every layer of a browser-based MES without requiring a framework migration or bundler.

## 1. Load the Plugin

```html
<!-- Vanilla / Legacy Web MES -->
<script src="/vendor/mes-barcode-bqa.global.js"></script>
<script>
  const bqa = window.MesBarcodeBqa.installMesBarcodePlugin({
    printerProfileId: "toshiba-bfv4-gs-203",
    labelSpecId: "70x30",
    sstPresetId: "mes-internal-1d",
  });
</script>
```

Or via ES Modules:

```js
import { installMesBarcodePlugin } from "./dist/mes-barcode-bqa.mjs";
const bqa = installMesBarcodePlugin({ printerProfileId: "toshiba-bfv4-gs-203" });
```

## 2. Replace Unsafe `JsBarcode(..., { margin: 0 })` SVG Label Previews & Native TPCL Printing

**Before (P0 Quiet Zone = 0 & fractional browser rescaling):**
```js
window.JsBarcode(svgEl, serialNo, { format: "CODE128", displayValue: false, height: 70, margin: 0, width: 2 });
window.print();
```

**After (6-gate BQA approval + ≥ 10X Quiet Zone + pixel-exact SVG + native TOSHIBA B-FV4 TPCL):**
```js
const approval = await bqa.renderApprovedSvg(svgEl, serialNo, {
  symbology: "CODE128",
  printerProfileId: "toshiba-bfv4-gs-203",
  labelSpecId: "70x30",
  moduleDots: 3, // 0.375 mm on 8 dpmm (integer dot enforced; 1.5-dot rejected)
});

if (!approval.approved) {
  showBanner(`Label blocked: ${approval.reasonCodes.join(", ")}`, approval.recommendedFallback);
} else {
  // Send lossless native TPCL to local print agent (wss://127.0.0.1 or loopback HTTP)
  const tpclPacket = bqa.buildTpcl({
    pitchMm: 33,
    printWidthMm: 70,
    printHeightMm: 30,
    narrowDots: approval.artifact.moduleDots,
    heightTenthMm: 130,
    data: serialNo,
    includeHeadCheck: true, // [ESC] HD thermal head broken-dot check
  });
  await sendToLocalPrintAgent(tpclPacket, approval.artifact.sha256);
}
```

## 3. Upgrade Browser Camera Scan Modals (3-Tier Adaptive Cascade)

Plug `createCameraCascade` directly into an existing `<video>` camera modal while keeping your existing 2D QR/DataMatrix decoder (such as `zxing-wasm` or `ZXing`) as a time-budgeted Tier 3 fallback:

```js
const cascade = bqa.createCameraCascade({
  budgetMs: 90,
  // Optional Tier 3 hook for 2D QR / Data Matrix when Tier 1 & Tier 2 1D T-distance do not match
  tier3Decoder: async ({ videoEl, frame, blurMetrics, remainingMs }) => {
    if (blurMetrics?.shouldInvokeDeblur) {
      // Blur Gate approved: safe to run contrast/deblur rescue only on genuinely blurred frames
    }
    return runOptional2dFallback(videoEl, frame, remainingMs);
  },
  onStatus: (st) => {
    if (st.status === "AMBIGUOUS_MULTI_BARCODE") showHint("Multiple barcodes on aim line — align only one.");
  },
  onConfirmed: ({ raw, kind, tier, parsed }) => {
    // Raw 0x1D preserved! parsed.kind is "GS1" | "SERIAL_WO" | "MES_COMPONENT" | "PLAIN_TOKEN"
    handleLookup(parsed);
  },
});

// Inside requestVideoFrameCallback loop:
await cascade.processVideoFrame(videoEl, { frameId: presentedFrames });
```

## 4. Upgrade USB HID Scan Inputs & Migrate Fixed Stations to Web Serial (USB CDC)

```js
// USB HID: KS X 5002 Korean IME hardware scancode ASCII recovery + GS1/MES parsing + blur telemetry
const detachSn = bqa.attachScanInput(document.getElementById("snInput"), {
  clearOnSubmit: true,
  onDiagnostic: (d) => console.warn("Scan diagnostic:", d.code),
  onScan: ({ raw, parsed, recoveredIme }) => {
    if (!parsed.ok) return showAlarm(parsed.code);
    submitTraceabilityScan(parsed);
  },
});

// USB CDC (Virtual COM): immune to OS IME, focus loss, and 0x1D stripping
const serialConn = await bqa.connectWebSerialScanner({
  baudRate: 115200,
  onScan: ({ raw, hex, parsed }) => submitTraceabilityScan(parsed, hex),
  onNoRead: () => console.info("Optical NO_READ recorded for accurate FPRR denominator"),
});
```

## 5. Local Loopback BQA Service (`barcode-bqa serve`)

For server-side approval, label SHA-256 sealing, and centralized 8-KPI / ISO verifier logging:

```sh
export BQA_SERVER_TOKEN="replace-with-32-byte-random-local-secret"
node scripts/barcode-bqa.mjs serve --host 127.0.0.1 --port 4318
```

Endpoints follow the §13.2 REST contract: `GET /bqa/v1/health`, `GET /bqa/v1/profiles`, `POST /bqa/v1/preview`, `POST /bqa/v1/validate`, `POST /bqa/v1/approve`, `POST /bqa/v1/decode`, `POST /bqa/v1/scan-attempts`, `GET /bqa/v1/kpi`, and `POST /bqa/v1/verify-results`.
