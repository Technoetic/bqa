# Standards Coverage, Physics & Mathematical Verification

The entries below identify the engineering references and assumptions used by the code. The implemented presets cover selected constraints. Confirm application-specific requirements against the applicable edition and trading-partner agreement. See [test methods](verification.md) for evidence and limits.

## 1. International Standards Reference Matrix (as of 2026-12-23)

| Standard | Reference edition | Enforced / Modeled in `mes-barcode-bqa` |
| :--- | :--- | :--- |
| **ISO/IEC 15416** | **2025 (3rd ed.)** | Continuous 0.1 grading (0.0–4.0) logged via `validateIsoVerifierRecord()`; synthetic decode explicitly refused as ISO grade. |
| **ISO/IEC 15415** | **2024 (3rd ed.)** | Continuous 0.1 grading (41 bands), PGH/PGV & CU metadata storage in `verify-results`. |
| **ISO/IEC 29158** | **2025 (2nd ed.)** | DPM continuous grading with mandatory **always-round-down** (`Math.floor(g * 10) / 10`). |
| **ISO/IEC 15417** | **2007 + Amd 1:2026** | DP-optimal Code 128 Set A/B/C encoder, `11n + 35` body + 20X QZ, Mod-103, T-distance decoder (`5,6,4,2,2` Stop). |
| **ISO/IEC 16388** | **2023** | Code 39 encoder with optional Mod-43 check character and integer wide-to-narrow dot enforcement. |
| **ISO/IEC 18004** | **2024** | QR Code v1–v10 (L/M/Q/H) encoder (GF(256) `0x11D` RS + 8-mask ISO penalty + BCH format/version) + independent RS syndrome & finder/format/version bitmap verifier with 4X quiet zone. |
| **ISO/IEC 16022** | **2024 (3rd ed.)** | Data Matrix ECC200 & GS1 DataMatrix (`10×10`–`44×44` single & `2×2` multi-region) encoder (GF(256) `0x12D` RS + Utah placement + FNC1) + independent RS syndrome verifier with 1X quiet zone. |
| **GS1 General Specs** | **Release 26.0 (2026-01)** | Supported subset of Table 7-6 predefined-length AIs, `0x1D` variable-length AI separation, Mod-10 GTIN/SSCC/GLN, YYMMDD date checks, SST 1/2/4/5 constraints. |

## 2. Physical Printhead Density & Integer-Dot Alignment

- **TOSHIBA B-FV4 GS (203 dpi):** `8.0 dots/mm` (`0.1250 mm/dot`), max print width `108.0 mm`.
  - **GS1 SST 4 (`0.380–0.495 mm`):** `3 dots = 0.375 mm < 0.380 mm`, `4 dots = 0.500 mm > 0.495 mm` → **0 integer dot candidates**.
  - **Code 128 capacity @ 2-dot (`0.250 mm`):** 60 mm usable = **16 Set B chars / 32 Set C digits**; 66 mm usable = **19 Set B chars / 38 Set C digits**.
  - **Code 128 capacity @ 3-dot (`0.375 mm`, recommended):** 66 mm usable = **11 Set B chars / 22 Set C digits**.
  - **EAN-13 POS compliance:** 2-dot (`0.250 mm`, **75.8%**) fails GS1 POS 80% minimum (`0.264 mm`).
- **TOSHIBA B-FV4 TS (300 dpi):** `11.8 dots/mm` (`0.0847 mm/dot`), max print width `105.7 mm`.
  - **GS1 SST 4:** **5 dots (`0.4237 mm`)** fits cleanly.
  - **EAN-13 POS compliance:** 3-dot (`0.2542 mm`, **77.0%**) fails 80% POS minimum; **4 dots (`0.3390 mm`, 102.7%)** passes.

## 3. Optical model and recognition

The projected pixels per module are `N_sensor × X / FOV` along the measurement axis. The uniform-motion model uses `|sinc(0.5 × L_blur / X)|` at the fundamental. A blur length of two modules produces the first null in this simplified model. Focus, motion, exposure and the scanner optics all influence actual reads. These predictions do not give a universal camera threshold.

The fast path considers native detections when enabled and multi-row Code 128 consensus. The next stage tries local contrast and an angular scan fan. The full-frame fallback uses the embedded ZXing-C++ reader or a custom decoder. The optional recovery passes try one-pixel horizontal corrections, contrast expansion and a reversed direction for matrix codes. Conflicting recovery results are rejected. A pristine image must decode without recovery for digital approval.

For an illustrative latency model, `2.0 + 0.10 × 12.0 + 0.02 × 45.0 = 4.10 ms`. Use measured tier frequencies, cold startup and actual frame times for capacity planning. The blur metric is diagnostic. The software performs no learned deblurring.

## 4. Clopper–Pearson Exact One-Sided 95% LCL Sample Sizes

| Target FPRR | Allowed Fail Rate | `c = 0` failures | `c = 1` failure | `c = 2` failures |
| :---: | :---: | :---: | :---: | :---: |
| **99.0%** | 1.0% | **299** | 473 | 628 |
| **99.9%** | 0.1% | **2,995** | 4,742 | 6,294 |
| **99.99%** | 0.01% | **29,956** | 47,437 | 62,956 |
| **99.999%** | 0.001% | **299,572** | 474,385 | 629,578 |

## 5. v0.3.0 opt-in additions (default path unchanged)

All additions below are **opt-in** and pure JavaScript (zero new runtime dependencies, offline). The 21 static controls (`B01`–`B21`), the 13-case degradation suite, `FAILURE_LAYERS` (8 layers), default approval/print/storage and `validateIsoVerifierRecord()` synthetic-decode rejection are unchanged.

### 5-1. Artwork pre-check (`artwork.mjs`)
- **660 nm contrast approximation**: the sRGB red channel is linearized (`v <= 0.04045 ? v/12.92 : ((v+0.055)/1.055)^2.4`) and trimmed 5%/95% percentiles estimate ink/paper reflectance. `symbolContrast = Rmax - Rmin`, `printContrastRatio = (Rmax - Rmin)/(Rmax + Rmin)`, minimum 0.20. Model id `srgb-r-channel-approx-660nm`. Red/yellow ink appears bright under 660 nm red light and yields low contrast; cyan/black ink yields high contrast. This is an approximation and not spectral measurement.
- **Geometry measurement**: ink bounding box, module pitch from low-percentile run length, quiet zone in modules, bar height, X size and margins in mm. Linear minimum bar height 12.7 mm (P1 finding), quiet zone requirement from the symbology (10 modules linear, 4 QR, 1 Data Matrix).
- **Predicted grade**: ISO/IEC 15416:2025 (linear) / ISO/IEC 15415:2024 (2D) simplified heuristic (contrast, modulation from local row contrast, quiet zone). Every result forces `predicted: true`, `isCertification: false`; `validateIsoVerifierRecord()` rejects any record with `predicted: true` or `isCertification: false` (`PREDICTED_GRADE_CANNOT_BE_VERIFIER_RECORD`). Line grade is capped at 4.0, letter bands A >= 3.5, B >= 2.5, C >= 1.5, D >= 0.5.
- **Phase sampling**: `sampleAtPhases()` bilinearly shifts by phase 0/0.25/0.5/0.75 px on `x`, `y` or `xy`. `runPhaseSweep()` rejects distinct phase results as `AMBIGUOUS_PHASE_RESULT`. `runVisionCascade({ phaseSweep: true })` runs after Tier 1/2 and inside the time budget.

### 5-2. Breakdown threshold (`breakdown.mjs`)
- Adds 14 parametric axes (modulePx, rotationDeg 0–270°, defocusSigma, motionBlurPx, noiseSigma, contrast, dotGain −55…+70%, damageRatio, jpegQuality, planeTiltDeg, cylinderArcDeg, waveModules, crumpleModules, inverted) while freezing the original 13-case suite.
- For each axis, points are evaluated outward from nominal and the first point whose read rate falls below `targetReadRate` (default 0.90) stops the scan. `breakdown.value` is the farthest contiguous passing value; `exhaustedTestedRange=true` means every tested point passed. `framesPerPoint` deterministic sub-pixel frames are generated per point (seed-controlled), and `misreads` is reported (expected 0).
- Synthetic parametric degradation only; it does not represent field read rate or physical print grade.

### 5-3. GS1 Digital Link and AIM table (`digital-link.mjs`, `gs1.mjs`)
- Offline parser for path form (`/01/<gtin>/10/<lot>?17=<date>`) and compressed query form (`?01=...&10=...`). No resolver or network call (`resolverCalled: false`).
- Order-independent: AIs are sorted numerically, variable-length values get `0x1D` except the last, duplicates rejected (`DL_DUPLICATE_AI:<ai>`), a primary key (00/01/253/255/401/402/414/415/417) is required. Mod-10/date/character-set checks reuse `parseGs1ElementString()` and map errors to `DL_*`.
- `parseMesBarcodePayload(..., { kinds: ["GS1_DIGITAL_LINK"] })` is opt-in (default 4 kinds unchanged). `validateAndApproveLabel({ payloadFormat: "digital-link" })` is opt-in for GS1 DataMatrix only and encodes the canonical element string while keeping the original URI on the artifact.
- AIM identifiers are table-based (`AIM_IDENTIFIERS`). The four GS1 meanings (`]C1`, `]d2`, `]Q3`, `]e0`) are preserved; non-GS1 and unknown identifiers are still rejected by the GS1 parser with `GS1_INVALID_AIM_PREFIX`.

### 5-4. Verifier record schema (`telemetry.mjs`)
- `validateVerifierParameters(record, { strict: true })` validates ISO/IEC 15415:2024, 15416:2025 and 29158:2025 parameter shapes/ranges. DPM fields: `wavelengthNm > 0`, `lightingAngle` in {90, 45}, `apertureMil > 0`, `cellShapeVariance >= 0`, `reflectanceHistogram` summary only (`bins/min/max/mean`; raw arrays rejected with `RAW_IMAGE_DATA_FORBIDDEN`), `dotConnectionUsed` boolean, optional `linkedCode`.
- Optional `composite: { linkageFlag, linkedCodePresent }`; `linkageFlag && !linkedCodePresent` adds warning `COMPOSITE_LINKAGE_WITHOUT_LINKED_CODE`. `strict: false` (default) keeps legacy records and free-form parameters unchanged. BQA never computes an ISO grade for verifier records.

### 5-5. Closed set and Tier 2.5 binarization (`vision.mjs`)
- `runVisionCascade({ closedSet: [sha256hex...] })` / `readClosedSet()` rejects decoded payloads outside the allowed list as `NOT_IN_CLOSED_SET` (ok=false, not ambiguous, not a misread). Limitation is fixed in the result: it only rejects unregistered codes and never proves authenticity of a registered code.
- `binarizeMultiStage()` produces CLAHE-like, adaptive Gaussian, adaptive Mean and Otsu masks. `runBinarizationVote()` (opt-in `binarizationVote: true`, Tier 2.5) adopts a result only when at least 3 of 4 masks agree on (symbology, text, bytes); otherwise `CONFLICTING_BINARIZATION_RESULTS` or no read. No learned detector or product database is used.

### 5-6. Offline verification/observation contracts (`contracts.mjs`)
- `buildMatchedControlSample()` — seed-reproducible matched-control allocation plan with tolerance-bucketed covariates; counts and exact Clopper–Pearson LCL only (no payload/PII); observational, not causal.
- `queryMultiLayerStatus()` — layers report `hit | miss | unavailable | timeout | error | not_applicable`; failed/timeout/error/unavailable are never merged into `miss`; `absentEverywhereProven` requires every applicable layer to answer `miss`. Host-provided callbacks are synchronous; the core never performs network calls.
- `detectLayerDisagreement()` — compares strata sharing covariates (default: all pipe segments except the last) using the one-sided Clopper–Pearson LCL; flags `UNEXPLAINED_READ_RATE_DROP` when the higher stratum LCL exceeds the lower observed rate; always `isIsoGrade: false`.
- `checkReaderFreshness()` / `generationLadder()` — offline freshness of embedded reader, GS1 release, profile generation, oracle fixture, standards editions and engine label (`fresh | stale | unknown`; `strict: true` blocks, default warns), plus the structured 0.1.0 → 0.2.0 → 0.2.1 synthetic benchmark ladder. No auto-download.
- **Excluded / roadmap**: PDF/SVG parsing, deep-learning detectors (YOLOv5/YOLOv10), GS1 resolver or BioQ/AstroQ network API calls, physical ISO verifier certification, DataBar/DotCode, and any code from GPL-3.0 `bashrc2/datamatrix`, BSD-3-Clause `bsafdi/axionMultiPhysics`, or Apache-2.0 `EvotecIT/CodeGlyphX`. Computer Optics 2025 (#32, fast Hough + adaptive grid Data Matrix) and the projection + EWMA grid correction ideas (#58) remain experimental roadmap items. No new static controls (B22+) were added.
- **v0.4.0 strict input & patch contracts** (`lib/core/diagnostics.mjs`, `lib/core/design-tools.mjs`):
  - **Strict RFC 8259 duplicate-key rejection** (`parseStrictJson`): unlike standard `JSON.parse` (which silently keeps the last key), object members with repeated names fail closed with `json.duplicate_key` and the exact RFC 6901 JSON Pointer (`where`) up to nesting depth 64 (`json.depth_exceeded`).
  - **Atomic RFC 6902 JSON Patch** (`applyAtomicJsonPatch`): applies `add`/`remove`/`replace`/`move`/`copy`/`test` operations on a deep clone with RFC 6901 unescaping (`~0`/`~1`), refuses prototype-pollution keys (`__proto__`, `constructor`, `prototype`), validates the post-patch state before committing, and emits deterministic sorted-key canonical JSON.

## 6. v0.5.0 additions (sequential statistics, RS erasure, ISO/IEC 15415:2024, EPC/EPCIS 2.0.1)

- **SAVi Anytime-Valid Lower Confidence Sequence (`anytimeValidLowerBound`)**: inverts the Beta(1, 1) mixture martingale e-process (`anytimeBetaMartingaleLogE`), giving closed-form `(alpha / (n + 1))^(1/n)` at `f = 0` and guaranteeing `SAVi <= Clopper-Pearson` uniformly across arbitrary stopping times.
- **Sequential Change Detection (`runEDetectorShift`, `detectBayesianBlocks`)**: implements the Shiryaev–Roberts e-detector (`ARL0 >= 1/alpha`) for streaming downward FPRR drops and exact O(N^2) Bernoulli dynamic-programming Bayesian Blocks segmentation without arbitrary sliding windows.
- **Multiple-Testing & Readiness Contracts (`holmBonferroniAdjust`, `assessStatisticalReadiness`, `assessPrintReadiness`, `classifyGenerationRevisit`)**: opt-in Holm (1979) step-down FWER adjustment and hypergeometric seeded permutation null inside `detectLayerDisagreement()`; independence/multi-lot readiness gates refusing population LCL claims on non-independent batches; separation of censored (`timeout`/`blur_rejected`) from exact records; and 8-class generational exclusion taxonomy preventing aggregate gains from masking `vanished` or `misread_introduced` regressions.
- **GF(256) Reed-Solomon Error-and-Erasure Decoding & UEC (`lib/core/rs-erasure.mjs`)**: Berlekamp–Massey + Chien + Forney decoder correcting any `(e, s)` with `2e + s <= ecCount` across both QR (`poly = 0x11d, fcr = 0`) and Data Matrix ECC200 (`poly = 0x12d, fcr = 1`), verifying post-correction zero syndromes fail-closed, and computing ISO/IEC 15415 Unused Error Correction `UEC = 1 - (2e + s) / ecCount` (`A >= 0.62`, `B >= 0.50`, `C >= 0.37`, `D >= 0.25`, `F < 0.25`).
- **Opt-In ISO/IEC 15415:2024 Pre-Print Metrics, Multi-Scale Qualification & Thermal Orientation (`artwork.mjs`, `degradations.mjs`)**: opt-in `iso2024Metrics: true` emits predicted PG/ANU/GNU/MOD-RM (`predicted: true, isCertification: false`); `qualifyExportedArtwork()` checks exact decode on original, 50% downscaled, and 3×3 blurred renders; `degDeadDotOrientation()` / `assessThermalOrientationRisk()` model `picket_fence` vs `ladder` dead-heating-element failure modes.
- **Offline GS1 TDS 2.3 EPC URN & EPCIS 2.0.1 Bridge (`lib/core/digital-link.mjs`)**: bijective offline translation for SGTIN (`01`+`21`), LGTIN (`01`+`10`), SSCC (`00`), and SGLN (`414`) with Mod-10 check-digit verification/recomputation (`companyPrefixLength` 6..12), plus EPCIS 2.0.1 / CBV 2.0.0 JSON-LD `ObjectEvent` generation (`epcList` for instance identifiers, `quantityList` for class identifiers) honoring `SOURCE_DATE_EPOCH`.

## 7. v0.6.0 additions (periodic defects, O(N) bursts, fleet meta-analysis, multi-frame lucky stacking, 1D RL, RCR, Modified Radon)

- **Floating-Mean & Multi-Instrument GLS + Rare-Event Poisson FAP (`detectPeriodicDefect`, `lib/core/telemetry.mjs`)**: solves the floating-mean Generalized Lomb–Scargle periodogram (`arXiv:0901.2573`, `arXiv:1703.09824`) and closed-form Multi-Instrument GLS (`arXiv:2608.20436`) via weighted per-instrument Frisch–Waugh–Lovell offset projection (`y_i = a cos(ωt_i) + b sin(ωt_i) + c_{g(i)}`) in O(N) per frequency without K×K matrix inversion. Evaluates sampling window-function power `W(ω*)` to flag cadence aliasing (`aliasingWarning`), computes analytical Baluev/Sidak FAP upper bounds, and in rare binary/count failure regimes (`arXiv:2611.05510`) adds an analytical Chernoff–Poisson linear-detection FAP bound, taking the conservative maximum of Gaussian and Poisson bounds.
- **Linear O(N) Irregular-Timestamp Burst Segmentation (`detectBurstSegmentsLinear`, `lib/core/telemetry.mjs`)**: two-pointer sliding time-window rate-excess scan with hysteresis region growth, linear merge, and Bonferroni-adjusted exact one-sided binomial tail pruning (`arXiv:2605.02843`), scaling linearly up to 200,000 events alongside O(N^2) Bayesian Blocks.
- **DerSimonian–Laird Fleet Heterogeneity & Independent-Run Recurrence Gate (`assessFleetHeterogeneity`, `classifyRecurrenceIndependence`, `lib/core/contracts.mjs`)**: inverse-variance weighted fixed and random-effects meta-analysis on logit or rate scale (Haldane–Anscombe 0.5 continuity correction on 0/N boundary cells), computing Cochran's Q, exact chi-square upper-tail p-value via regularized incomplete gamma Q(df/2, Q/2), between-stratum variance τ², and Higgins–Thompson I² (`fleetHeterogeneityHigh` when I² > 50%). Recurrence gating separates single-lot/single-run `adjacent_single_run` (`no_claim`) bursts from cross-run `distant_cross_run` (`systemic_claimable`, >= 3 independent runs) recurrences while reporting `singleValueAxes` hardware hints.
- **DONUTS 1D Sub-Pixel Registration & Hybrid Lucky Imaging Stacking (`estimateShift1DProjection`, `luckyStackFrames`, `lib/core/vision.mjs`)**: collapses 2D grayscale ROIs to zero-mean X/Y 1D projections with parabolic sub-pixel NCC refinement (`arXiv:1304.2405`, `arXiv:1804.00174`), ranks up to 64 burst frames by glare-penalized Laplacian sharpness (`arXiv:2012.05480`), aligns top frames bilinearly, and combines pixels via median (default), trimmed mean, or mean (`claimType: "multi_frame_stacked_bytes"`).
- **Regularized 1D Richardson–Lucy Scanline Deconvolution (`deconvolve1DScanline`, `lib/core/vision.mjs`)**: pure-JS multiplicative Bayesian-regularized 1D RL deconvolution (`arXiv:1905.07096`, `arXiv:2411.00991`) supporting `gaussian` (defocus) and `box` (linear motion blur) PSFs with TV-like damping and early L1 convergence stopping; opt-in `deconvolve1D: true` inside `runVisionCascadeCore` is gated by `blurMetrics.shouldInvokeDeblur` and dual multi-row Mod-103 agreement.
- **Robust Chauvenet Rejection Reflectance & Glare-Resistant Modified Radon Orientation (`robustChauvenetFilter`, `robustReflectanceBounds`, `estimateOrientationRadon`)**: clean-room iterative median/MAD/IQR Chauvenet rejection (`arXiv:2301.07838`, `erfc` Abramowitz–Stegun 7.1.26) separating specular glare and dust outliers in opt-in `analyzeArtwork({ robustReflectance: true })` without altering strict ISO percentile defaults; Modified Radon Transform (`arXiv:2602.17816`) combining local high-pass subtraction, RCR amplitude winsorization, and length-normalized projection gradient energy for sub-degree `scanlineAngleDeg` estimation under specular glare (opt-in `radonOrientation: true` in `runVisionCascadeCore`).
