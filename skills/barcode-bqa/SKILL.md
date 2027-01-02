---
name: barcode-bqa
description: Design and test MES 1D and 2D labels, GS1 strings, dot-pitch selection, offline approval, print packets, thermal degradation and first-pass measurement.
---

# BarcodeQA

Use the directory containing `package.json` and `scripts/barcode-bqa.mjs` as `<plugin-root>`. Keep the user's project separate. Run Node.js 22.16+ locally. Use synthetic identifiers for reproductions.

## Verify a saved label or investigate a defect

- Obtain the original order reference separately. Keep payloads local. Never derive the expected digest from the artifact under review.
- Use `approve --reference FILE --verification --record-out FILE --id RUN --label-id LABEL` with the requested export paths. Use `verify-export` to re-open exactly those files.
- Use `impact --in FILE` for exact component versions. Preserve previously affected records and link a new approval with `--supersedes`. Exit 2 requires rechecking. Report the scope of the supplied archive.
- Check the trusted reader registry and order before calling reader agreement independent. Software checks cannot establish a physical print grade. See [verification guide](../../docs/independent-verification.md).

## Investigate a missed scan

1. Separate a missing device read indication from missing characters, a rejected payload and an uncommitted MES transaction. Ask for the actual printer head density, stock and scanner configuration only when the workspace provides no evidence.
2. Inspect the label dimensions, physical margins, caption, minimum X dimension and fixed symbology. Keep identifiers as strings. For GS1, encode the element string and specify mandatory AIs. Keep ASCII 29 separators. Fail on invalid GTIN, dates or unsupported fields. Respect fixed customer formats.
3. Compare eligible pitches with `plan`. Inspect reasons for excluded candidates. Apply the selected integer pitch in a fresh approval. A 1-dot reduction on 2-dot bars removes half their width. Apply BWR only after measurement and within the supported 20% limit.
4. Run the local verifier and inspect the 13-case degradation report. A different accepted value blocks issuance. Set `--max-no-reads` only to the process owner's documented tolerance. Verify the original label and the final print path separately.
5. Use high-level printer jobs. Keep packets local unless explicitly authorized to send them. Raster jobs preserve the symbol and its margins. A separate caption may be needed in the host layout.
6. Report observed counts and test conditions. Only calibrated, physical measurements can establish print-quality grades. Do not infer first-attempt success from a log of accepted scans.

## Commands

```sh
node "<plugin-root>/scripts/barcode-bqa.mjs" profiles
node "<plugin-root>/scripts/barcode-bqa.mjs" plan --payload LOT-007 --label 70x30
node "<plugin-root>/scripts/barcode-bqa.mjs" approve --payload LOT-007 --dots 3 --stress --svg-out test-label.svg
node "<plugin-root>/scripts/barcode-bqa.mjs" tpcl --payload LOT-007 --raster --json
node "<plugin-root>/scripts/barcode-bqa.mjs" zpl --payload LOT-007 --raster --json
node "<plugin-root>/scripts/barcode-bqa.mjs" approve --symbology GS1_DATAMATRIX --payload "010950600013435210L1\x1d21S1" --required-ais 01,10,21 --stress
node "<plugin-root>/scripts/barcode-bqa.mjs" lcl --target 0.999
node "<plugin-root>/scripts/barcode-bqa.mjs" lcl --trials 2995 --failures 0 --anytime
node "<plugin-root>/scripts/barcode-bqa.mjs" diagnose --payload LOT-007 --dots 3 --orientation picket_fence
node "<plugin-root>/scripts/barcode-bqa.mjs" epc --to-urn "https://id.gs1.org/01/09506000134352/21/SN01"
node "<plugin-root>/scripts/barcode-bqa.mjs" epc --epcis-event --payload "https://id.gs1.org/01/09506000134352/21/SN01"
node "<plugin-root>/scripts/barcode-bqa.mjs" artwork --payload LOT-007 --dots 3 --iso2024 --qualify
node "<plugin-root>/scripts/barcode-bqa.mjs" explain --payload LOT-007 --printer toshiba-bfv4-ts-300 --dots 4 --replay
node "<plugin-root>/scripts/barcode-bqa.mjs" schema --target approval
node "<plugin-root>/scripts/barcode-bqa.mjs" patch --in request.json --ops '[{"op":"replace","path":"/moduleDots","value":4}]' --validate-approval
node "<plugin-root>/scripts/barcode-bqa.mjs" demo --out bqa-workbench.html
```

See [verification](../../docs/verification.md), [error codes](../../docs/reference/error-codes.md), [integration](../../docs/mes-integration.md), [source audit](../mes-barcode-audit/SKILL.md) and [scanner inputs](../mes-camera-scan/SKILL.md).
