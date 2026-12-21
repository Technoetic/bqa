---
name: mes-camera-scan
description: Integrate an offline MES camera and photo reader, USB HID keyboard wedge, Korean IME handling, Web Serial scanners, GS1 and per-operation first-attempt tracking.
---

# MES camera and scanner integration

## Select a read path

- Use `dist/mes-barcode-bqa.mjs` or `dist/mes-barcode-bqa.global.js` and initialize `prepareOfflineReader()` before acquisition. No network loader is needed. Confirm WASM execution works in the host environment.
- For a camera, use `createCameraCascade` with an approved reference when available. Read in the visible region, pass distinct frame IDs from `requestVideoFrameCallback` and reset on operation change. Preserve the full frame for QR and Data Matrix. Allow only one eligible code. The optional `tier3Decoder` replaces the bundled reader for that stage.
- For one photo, use `readBarcodePhoto(file,{approval})`. A plain decode without an approval cannot verify a specific operation.
- For a keyboard scanner, use `attachScanInput`. Preserve the GS separator, leading zeros and the physical key stream. Reject a disrupted or unrecoverable frame. Korean QR payloads use the serial or camera parser.
- For Web Serial, configure baud rate, trigger and no-read tokens for the actual device, pass `approval` to `connectWebSerialScanner` and disconnect on teardown. Keep raw transport bytes separate from the approved payload. Serial CR and LF frame boundaries never split on GS.
- Configure Code 39 Mod43 transmission to match the scanner. Only strip a check character after verifying it. When the workflow requires a format, set `requireSymbology:true` on the approval and retain device evidence. Text-only scanner data can be insufficient.

## Count attempts

Use one operation identity per business action and one trigger ID per physical attempt. A retry gets a new trigger ID. A network replay reuses its trigger ID. Acknowledge `e2eCommitted` only after the host confirms storage. If using the camera together with an external attempt tracker, pass `telemetry:null` to avoid counting twice. Count a failed trigger or a defined acquisition timeout, never every empty video frame.

Test loss of focus, Korean composition, split serial chunks, a missing separator, multiple labels, an old generation and an incorrect label with the same payload in a different format. Verify dispatch and callback behavior with synthetic records. Use [integration examples](../../docs/mes-integration.md) and the [field acceptance protocol](../../docs/verification.md).
