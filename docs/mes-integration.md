# Web MES integration

Use Node.js 22.16+ or a current browser with WebAssembly, typed arrays and UTF-8 support. Choose the [standalone ES module](../dist/mes-barcode-bqa.mjs) or the [classic script](../dist/mes-barcode-bqa.global.js) exposing `window.MesBarcodeBqa`. Ship the bundle and [notices](../THIRD_PARTY_NOTICES.txt) together. The reader is embedded and requires no CDN. Test WebAssembly under the site's existing content security policy before rollout. If compilation is blocked, high-level approval fails closed.

## 1. Load and prepare

```js
import * as B from "./dist/mes-barcode-bqa.mjs";
await B.prepareOfflineReader();
const bqa = B.installMesBarcodePlugin({
  printerProfileId: "toshiba-bfv4-gs-203",
  labelSpecId: "70x30",
  runDegradations: true,
});
```

Prewarm once before accepting scans. The first compilation costs more than a warm read. A synchronous WASM call can run past a frame budget. Keep expensive photo or batch work away from the camera loop. The timer controls the next attempt and custom asynchronous decoders. It cannot interrupt a synchronous computation.

## 2. Keep the print button tied to the active job

Here `preview` is a dedicated DOM element, `print` is a button, and `sendToPrinter` is the host's binary transport. Preserve the exact TPCL terminators. Call `invalidate` on every payload, job, profile or label change. Check the slot immediately before sending.

```js
let current;
function invalidate() {
  current = null;
  print.disabled = true;
  bqa.invalidatePrintTarget(preview);
}
async function selectLabel(value) {
  invalidate();
  const next = await bqa.renderApprovedSvg(preview, value, {
    symbology: "GS1_DATAMATRIX",
    requiredAis: ["01", "10", "21"],
  });
  if (!bqa.isApprovedPrintTarget(preview, next)) return next.reasonCodes;
  current = next;
  print.disabled = false;
  return [];
}
print.addEventListener("click", async () => {
  if (!bqa.isApprovedPrintTarget(preview, current)) return;
  print.disabled = true;
  const job = bqa.printJobForTarget(preview, current, {forceDotmap: true});
  await sendToPrinter(new TextEncoder().encode(job.tpcl));
});
await selectLabel("010950600013435210L1\x1d21S1");
```

- `validateAndApproveLabel` and `approveLabel` require an independent read of the original bitmap. Extra decoders receive copies. A rejection has no printable artifact. `buildApprovedPrinterJob` checks the issued in-memory artifact and its bitmap hash. The hash covers the pixels. Other job fields remain bound to the issued artifact. For an HTTP flow, use the packet returned by `/approve` directly.
- `recommendLabelPitch({payload, symbology})` compares permitted integer pitches for one format and label. It returns no print authorization. Apply its `recommendedModuleDots` to a new approval when non-null. Every candidate has an eligibility result. Lower simulated no-reads rank first. Ties favor the preset's target size.
- `approveOptimalLabelBarcode` is the fit-oriented helper. It preserves a locked pitch or preset. A GS1-128 size failure can fall back to GS1 DataMatrix only when fallback is enabled and both pitch and preset are unlocked. Invalid GS1 data fails immediately. Set `allow2dFallback:false` for a fixed scanner fleet.
- Use a supported GS1 symbology, pass element strings with actual ASCII 29 separators and set `requiredAis` for application-specific requirements. Parentheses belong in human-readable text. The encoder supplies initial FNC1. The scanner's AIM prefix belongs to received frames. The parser covers a subset of the [GS1 Syntax Dictionary](https://github.com/gs1/gs1-syntax-dictionary). Ambiguous variable-length input needs a business schema.
- SVG includes optional human-readable text. Compare `heightMm` or `svgHeightMm` with the usable label height. `bitmapHeightMm` refers to the bare symbol including its quiet zones. PNG and raster printer jobs encode this symbol. Provide separate space for extra text on a physical label. When a caption is requested, `tpclHri` and `zplHri` report `FIRMWARE` or `SEPARATE_LAYOUT` for the selected output.
- For exact symbol pixels, use `forceDotmap:true` (CLI `--raster`). Native commands let firmware choose the final encoding. Test those commands on the intended head density, firmware and stock. GS1, Unicode, bar-width reduction, Code 39, EAN-13 and ITF-14 use raster output. Verify media pitch, coordinates and printable area before production. Packet construction never opens a printer.

## 3. Camera and photos

```js
const approval = current;
const camera = bqa.createCameraCascade({
  approval,
  onConfirmed: async ({raw, kind, parsed}) => {
    const saved = await saveInMes({raw, kind, parsed});
    return {committed: saved.committed === true};
  },
});
async function readFrame(video, metadata) {
  return camera.processVideoFrame(video, {frameId: metadata.presentedFrames});
}
const result = await bqa.readBarcodePhoto(selectedFile, {approval});
```

Take `presentedFrames` from `requestVideoFrameCallback` or pass the video timestamp. Require two distinct frames. Passing the same ID twice cannot confirm a read. Without frame IDs the consensus gate uses a minimum time gap. A frame with several eligible codes resets the candidate. The fast linear reader inspects a central strip, and the matrix reader uses the visible image from that same capture. Keep one label inside the aim area.

By default, a native or fast linear hit is cross-checked on the unmodified frame before consensus. A second detected symbol crossing the aim line blocks the read, even when both labels encode the same value or the second format is outside the acceptance list. A format filter controls which values may be accepted. It does not hide neighboring symbols from the offline reader. If a reader cannot detect a damaged neighbor there is no evidence of that neighbor. Never use this check to justify a crowded aim area. Disabling the offline reader also disables this cross-format check.

A custom tier 3 decoder must report multiple detections as `{ambiguous:true}`. Supply `kind` and UTF-8 `text`. Optional raw `bytes` must match the text, and the host applies the configured format allowlist and checksum policy. Report a Code 39 check character as transmitted when Mod43 is enabled.

Use one controller per active approval. Call `reset()` before the next operation or when closing the modal. A callback already executing in the host can still commit, so keep server-side operation keys. Call `camera.recordNoRead()` only for a real failed trigger or the end of a defined acquisition window. Empty video frames do not represent physical attempts. Set `telemetry:null` if an external system counts operations.

`readBarcodePhoto` reads a local PNG, JPEG or WebP up to 16 MiB. It rejects images above 48 megapixels and limits the working image to 4 megapixels. A matched result has `verified:true`. Missing, conflicting or multiple reads do not authorize a transaction. No image upload is needed.

## 4. USB HID and Web Serial

```js
const stop = bqa.attachScanInput(input, {
  approval,
  clearOnSubmit: true,
  onScan: ({raw, payload, rawPayloadHex, parsed}) => {
    showVerifiedScan({raw, payload, rawPayloadHex, parsed});
  },
  onDiagnostic: issue => showInputError(issue.code),
});
// Call stop() when the input unmounts.
```

A configured keyboard scanner can send the GS character via Ctrl+]. A lost focus or unresolvable composition event discards the interrupted frame. Set `source:"serial"` or `source:"camera"` when parsing intentionally non-ASCII QR data outside the built-in adapters. For a serial scanner, call `connectWebSerialScanner` from a user gesture. Feed its `onTrigger`, `onNoRead`, `onDiagnostic` and `onScan` callbacks into one operation tracker. Set `triggerToken` and `noReadToken` to the device protocol. Set either to `null` when unsupported. Call `disconnect()` when finished.

With an approval, `validateScannerFrame` checks the exact data bytes before delivery. It removes the matching GS1 prefix `]C1` or `]d2` for this comparison and preserves the wire value in `raw`. Serial events also expose wire `hex`. If a Code 39 scanner transmits its check character, configure `code39CheckTransmitted:true`. For image readers `code39Mod43:true` validates and removes the final character. Without a declared policy raw Code 39 data is preserved. Keyboard and serial text alone cannot prove a symbol type that the device did not transmit.

## 5. Count a physical first attempt once

```js
const ops = B.installMesBarcodePlugin();
const ref = await ops.approveLabel({payload: "LINE01"});
ops.registerApprovedLabel(ref, "label-7", 1);
const operation = {
  operationId: "job-9", operationType: "ISSUE", operationGeneration: 1,
  labelId: "label-7", labelGeneration: 1, stratumKey: "P1|S3|A",
};
const miss = {...operation, triggerId: "trigger-1", outcome: "NO_READ"};
ops.recordScanAttempt(miss);
ops.recordScanAttempt(miss); // retransmission
ops.recordScanAttempt({...operation, triggerId: "trigger-2", outcome: "PASS",
  rawPayloadHex: "4c494e453031", e2eCommitted: true});
const kpis = ops.getKpis(); // one failed first attempt, one physical retry
```

Operation identity consists of `operationId`, `labelId`, `operationType` and `operationGeneration`. Advance the operation generation for a new business action. Advance `labelGeneration` to reissue a label. Reuse one trigger ID for network retransmissions and allocate a new one for each physical retry. Omitting the trigger ID allows legacy outcome deduplication only. Conflicting submissions fail. Supply a known `symbology` to catch same-payload format mismatches. For format-sensitive operations, set `requireSymbology:true` on the approval. The label generation then requires reported format evidence for a successful scan. A missing format with correct bytes returns 409 and increments `unverifiedFirstTriggers` if it was the first attempt. It cannot create a commit. HID and serial adapters only set `formatVerified` for recognized GS1 AIM evidence. For other formats use a reader providing the symbol type. Never fill this field from the expected label.

Only set `e2eCommitted:true` after the actual MES acknowledges durable storage. An in-memory receipt proves local acceptance only. The first attempt is immutable. Device signals, host confirmations and decoded payloads belong to the same operation. For failures with no device signal, use a separate trigger log or an observer. Use `stratumKey` only for non-sensitive device, stock or shift categories. A bounded tracker reports `evictedFirstAttempts` when older observations roll off. Retry and layer counters are cumulative since reset.

## 6. Loopback service

Configure `BQA_SERVER_TOKEN` through the host's secret store, then run `node scripts/barcode-bqa.mjs serve`. The default address is `127.0.0.1:4318`. Use the `Authorization` header with a Bearer token on all routes except `GET /bqa/v1/health`. JSON endpoints use the `/bqa/v1` prefix.

| Method and route | Contract |
| --- | --- |
| `GET /profiles` | Printers, presets and label sizes |
| `POST /preview`, `POST /validate` | Preview or validate without registering a label |
| `POST /approve` | Accept `payload` or canonical UTF-8 `payloadBytesBase64`. If both are supplied they must agree. Supports `qrEcc`, `code39Mod43`, `requiredAis`, `labelId`, `labelGeneration`, `emitZpl` and `forceDotmap`. The 13-case test runs by default. `maxNoReads` always enables it. |
| `POST /decode` | One byte per pixel via `grayBase64`, `width` and `height`. By default ink is 255. Use `invertLuminance:true` for ordinary grayscale. Passing `labelId` with `labelGeneration` checks the current format and bytes, including the stored Code 39 policy. |
| `POST /scan-attempts` | Use the operation contract above. A mismatch counts as MISREAD, returns 409 and creates no local commit. |
| `GET /kpi` | First-attempt counts, per-stratum rates, latency, failure layers and conditional legacy bounds; use [kpiEvidence](statistical-comparison.md) for measurement scope and null-on-unmeasured fields |
| `POST /verify-results` | Provide `labelId`, `verifierModel`, `standard` and `overallGrade`. Supplied calibration dates are checked against `recordedAt`. Synthetic flags are rejected. |

The service is process-local. Keep durable uniqueness constraints, rollback handling and audit history in the host MES. Never send a production label to a public demo. See [data handling](../SECURITY.md).
