---
name: barcode-bqa
description: Pre-print 1D/2D Barcode Quality Assurance (BQA) for manufacturing MES — integer-dot alignment, ISO/IEC 15417 Code 128 DP optimization, GS1 Release 26.0 Table 7-6 validation, TOSHIBA B-FV4 TPCL / ZPL II generation, 12 deterministic degradation stress tests, and Clopper–Pearson 95% LCL sample planning. Use when designing, generating, validating, or troubleshooting thermal barcode labels and pre-print BQA pipelines.
---

# MES Barcode BQA — Pre-Print Quality Assurance

Work on the user's manufacturing MES or label printing workspace while keeping the installed plugin root separate from the target project. Resolve `<plugin-root>` as the second parent of `skills/barcode-bqa/SKILL.md` (or `CLAUDE_PLUGIN_ROOT` when set). Zero external npm downloads are required (`Node.js >= 22.16.0`).

## Core Rules & Honest Boundaries

1. **Integer dot alignment is mandatory:** Never allow fractional module dots (e.g., `1.5` dots on 203 dpi = 8 dpmm). Always verify `k = X * dotsPerMm` is a positive integer within the active SST X-dimension range.
2. **Respect physical printer head density:** TOSHIBA B-FV4 GS (203 dpi) is `8.0 dpmm` (max width `108 mm`) and has **zero** integer dot candidates for GS1 SST 4 (`0.380–0.495 mm`). Route SST 4 2D jobs to 300 dpi (`11.8 dpmm` B-FV4 TS → 5 dots = `0.4237 mm`, or `12.0 dpmm` → 5 dots = `0.4167 mm`).
3. **Never recommend unconditional 1px BWR on 203 dpi:** On 2-dot (`0.25 mm`) barcodes, subtracting 1 dot causes a −50% bar collapse. Software BWR is only allowed when `bwrDots / moduleDots <= 0.20` after physical darkness/speed tuning and verifier confirmation.
4. **Software verification is NOT ISO certification:** Dual-decoder round-trip checks and 12-degradation simulations catch digital/geometric defects pre-print, but only a calibrated ISO/IEC 15426-1/-2 verifier measures physical ISO/IEC 15416:2025 / 15415:2024 / 29158:2025 grades.

## Quick Commands

```sh
# 1) Inspect printer profiles, label specs, SST presets, and 60/66 mm capacities
node "<plugin-root>/scripts/barcode-bqa.mjs" profiles

# 2) Run 6-gate pre-print approval + 12-degradation stress suite + SVG output
node "<plugin-root>/scripts/barcode-bqa.mjs" approve --payload "LOT202612210001" --printer toshiba-bfv4-gs-203 --label 70x30 --stress --svg-out approved-label.svg

# 3) Generate TOSHIBA B-FV4 native TPCL or ZPL II commands
node "<plugin-root>/scripts/barcode-bqa.mjs" tpcl --payload "LOT202612210001" --dots 3 --json
node "<plugin-root>/scripts/barcode-bqa.mjs" zpl --payload "LOT202612210001" --dots 3 --json

# 4) Validate GS1 Release 26.0 Table 7-6 element strings (preserving 0x1D and leading zeros)
node "<plugin-root>/scripts/barcode-bqa.mjs" gs1 --payload "]C1010950600013435210LOT009\x1d1727123121SN00042"

# 5) Compute Clopper-Pearson one-sided 95% LCL sample sizes (c=0, 1, 2)
node "<plugin-root>/scripts/barcode-bqa.mjs" lcl --target 0.999

# 6) Generate self-contained offline interactive HTML workbench
node "<plugin-root>/scripts/barcode-bqa.mjs" demo --out bqa-workbench.html
```

See also [mes-barcode-audit](../mes-barcode-audit/SKILL.md) and [mes-camera-scan](../mes-camera-scan/SKILL.md).
