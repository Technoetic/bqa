# Standards Coverage, Physics & Mathematical Verification

All formulas and tables implemented in `mes-barcode-bqa` are verified against primary ISO/IEC catalogues, GS1 General Specifications Release 26.0, Toshiba Tec B-FV4 specifications, and exact numerical computation.

## 1. International Standards Reference Matrix (as of 2026-12-21)

| Standard | Active Edition | Enforced / Modeled in `mes-barcode-bqa` |
| :--- | :--- | :--- |
| **ISO/IEC 15416** | **2025 (3rd ed.)** | Continuous 0.1 grading (0.0–4.0) logged via `validateIsoVerifierRecord()`; synthetic decode explicitly refused as ISO grade. |
| **ISO/IEC 15415** | **2024 (3rd ed.)** | Continuous 0.1 grading (41 bands), PGH/PGV & CU metadata storage in `verify-results`. |
| **ISO/IEC 29158** | **2025 (2nd ed.)** | DPM continuous grading with mandatory **always-round-down** (`Math.floor(g * 10) / 10`). |
| **ISO/IEC 15417** | **2007 + Amd 1:2026** | DP-optimal Code 128 Set A/B/C encoder, `11n + 35` body + 20X QZ, Mod-103, ink-spread-invariant T-distance decoder (`5,6,4,2,2` Stop). |
| **ISO/IEC 16388** | **2023** | Code 39 encoder with optional Mod-43 check character and integer wide-to-narrow dot enforcement. |
| **ISO/IEC 18004** | **2024** | Full QR Code v1–v10 (L/M/Q/H) encoder (GF(256) `0x11D` RS + 8-mask ISO penalty + BCH format/version) + independent RS syndrome & finder/format/version bitmap verifier with 4X quiet zone. |
| **ISO/IEC 16022** | **2024 (3rd ed.)** | Full Data Matrix ECC200 & GS1 DataMatrix (`10×10`–`44×44` single & `2×2` multi-region) encoder (GF(256) `0x12D` RS + Utah placement + FNC1) + independent RS syndrome verifier with 1X quiet zone. |
| **GS1 General Specs** | **Release 26.0 (2026-01)** | Table 7-6 predefined-length AIs, `0x1D` variable-length AI separation, Mod-10 GTIN/SSCC/GLN, YYMMDD date checks, SST 1/2/4/5 constraints. |

## 2. Physical Printhead Density & Integer-Dot Alignment

- **TOSHIBA B-FV4 GS (203 dpi):** `8.0 dots/mm` (`0.1250 mm/dot`), max print width `108.0 mm`.
  - **GS1 SST 4 (`0.380–0.495 mm`):** `3 dots = 0.375 mm < 0.380 mm`, `4 dots = 0.500 mm > 0.495 mm` → **0 integer dot candidates**.
  - **Code 128 capacity @ 2-dot (`0.250 mm`):** 60 mm usable = **16 Set B chars / 32 Set C digits**; 66 mm usable = **19 Set B chars / 38 Set C digits**.
  - **Code 128 capacity @ 3-dot (`0.375 mm`, recommended):** 66 mm usable = **11 Set B chars / 22 Set C digits**.
  - **EAN-13 POS compliance:** 2-dot (`0.250 mm`, **75.8%**) fails GS1 POS 80% minimum (`0.264 mm`).
- **TOSHIBA B-FV4 TS (300 dpi):** `11.8 dots/mm` (`0.0847 mm/dot`), max print width `105.7 mm`.
  - **GS1 SST 4:** **5 dots (`0.4237 mm`)** fits cleanly.
  - **EAN-13 POS compliance:** 3-dot (`0.2542 mm`, **77.0%**) fails 80% POS minimum; **4 dots (`0.3390 mm`, 102.7%)** passes.

## 3. Optical Physics & 3-Tier Vision Cascade

1. **Modules-to-Pixels (PPM):** `PPM = (N_sensor * X) / FOV`. Single-frame optical collapse occurs near `PPM < 1.0` (`MTF50 < 0.25`).
2. **Linear Motion Blur OTF:** `H(f0) = |sinc(0.5 * L_blur / X)|`.
   - `L_blur / X = 0.50` → `90.03%` (classical edge-decoder limit)
   - `L_blur / X = 1.00` → `63.66%`
   - `L_blur / X = 2.00` → `0.00%` (first spectral null — physically unrecoverable)
3. **3-Tier Expected Latency:** `2.0 + 0.10 * 12.0 + 0.02 * 45.0 = 4.10 ms` (`10.98×` speedup vs unconditional 45 ms Tier 3).
4. **Blur Gate:** `computeBlurMetrics()` computes 2D discrete Laplacian variance `Var(∇²I)` and sets `shouldInvokeDeblur = false` on sharp frames to prevent clean-frame degradation (`100% → 31%` observed in `limousyf` 2025–2026).

## 4. Clopper–Pearson Exact One-Sided 95% LCL Sample Sizes

| Target FPRR | Allowed Fail Rate | `c = 0` failures | `c = 1` failure | `c = 2` failures |
| :---: | :---: | :---: | :---: | :---: |
| **99.0%** | 1.0% | **299** | 473 | 628 |
| **99.9%** | 0.1% | **2,995** | 4,742 | 6,294 |
| **99.99%** | 0.01% | **29,956** | 47,437 | 62,956 |
| **99.999%** | 0.001% | **299,572** | 474,385 | 629,578 |
