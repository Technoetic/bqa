# Verification and field acceptance

## Reproduce a clean run

Run `npm run verify` from a clean checkout using Node.js 22.16 or later. No package installation or network fetch is needed for this command. It checks the browser bundles, artifact pins and documentation, runs the Node tests, checks a fixed PNG corpus, tests camera scenes and executes two synthetic scan benchmarks. The CI workflow also audits the good and bad MES examples.

| Command | Evidence |
| --- | --- |
| `node scripts/verify-labels.mjs` | 311 fixed requests, 296 expected approvals and 15 specified rejections. The verifier reads PNG chunks, CRCs, dot density, pixel polarity, bytes and kind. |
| `node scripts/verify-camera.mjs --details` | 32 single-symbol and eight two-symbol 1280×720 frames. Includes identical Code 128 labels, neighboring QR, Data Matrix and Code 39, in both orders. |
| `node scripts/benchmark-labels.mjs --details` | 90 controls and 1,170 degraded images across Code 128, QR and Data Matrix. |
| `node scripts/benchmark-labels.mjs --extended --details` | 96 controls and 1,248 degraded images across all eight formats. Includes check digits, Korean text, separator bytes and four QR ECC settings. |
| `node scripts/check-digital-link-oracle.mjs` | 24 recorded GS1 Digital Link input → expectation vectors (7 accepted path/compressed/SSCC/GLN cases with round-trip, 17 explicit `DL_*` rejections). No package, network or resolver call. |
| `node scripts/bench-breakdown.mjs --check` | Representative breakdown-threshold axes (13 axes, 162 frames, 3 frames/point): 90% read-rate thresholds and 0 misreads. Full 14-axis grid is available locally via `barcode-bqa breakdown`. |
| `node scripts/barcode-bqa.mjs demo --out workbench.html` | Offline browser checks for approval, pitch selection, photo matching, scanner input and confidence bounds. |

For the additional CI check, use an isolated CPython 3.12 environment on Windows AMD64 or Linux x86_64. These three pinned packages are confined to verification. The deployed CLI and browser still run offline without Python. Use a new output directory.

```sh
python -m pip install --only-binary=:all: --require-hashes --no-deps -r scripts/verification-requirements.txt
node scripts/verify-labels.mjs --out bqa-corpus
python -I -B scripts/verify-images.py bqa-corpus
```

The Python checker first verifies the manifest and all export hashes against the pre-change [v0.11.0 baseline](https://github.com/Technoetic/bqa/tree/809e90386f6fbe9ae26061279b08656e4df9864e). A deliberate change of expected outputs requires review of both pins. Only this synthetic corpus enters resvg. At 8 dots/mm, compare every symbol and quiet-zone pixel with Pillow's 1-bit PNG pixels. The separate caption below the symbol is outside the pixel comparison. Native ZXing-C++ and the embedded WASM reader are two execution paths in one reader family. The in-project verifier is the other family. See [detached file verification](independent-verification.md) for the separate order contract, mutation tests and impact analysis.

The Python check validates all 296 XML documents, one 1-bit PNG per approval, bitmap hashes and one matching barcode per image. It computes Code 39 Mod43 separately for the 21 cases with a transmitted check character. The other 21 Code 39 cases have no check character. Eight 2-dot EAN-13 requests fall below the configured physical minimum, three GS1-128 requests exceed usable space and four unsupported non-ASCII Data Matrix requests are rejected. Rejected requests must leave no printable files.

## Interpretation of the benchmark

The baseline is `99f216ae0f295dfcf4db6653a4bdc32b4fa1bab1`. For comparison, copy the same `scripts/benchmark-labels.mjs` into a separate export of that revision and run it without `--check`. The baseline exits with code 2 because its built-in path misses the clean 2D controls. Its optional external reader is not connected. This comparison measures the default shipped software path. Running a separate reader on the PNGs is a different experiment.

The standard fixture uses the same ten strings for each of three kinds at 2, 3 and 4 dots on a 70×50 mm profile. The 1,260 input images, including controls, were byte-identical across the two revisions. Each condition runs through `runVisionCascade` with a 200 ms dispatch budget and no supplied native detections. No expected payload is passed to the decoder. A match requires the symbology, the complete text and every original byte. An accepted different result counts as a misread. A rejected, ambiguous or timed-out result counts as a miss. Detailed reports identify the condition and error code.

| Synthetic fixture | Exact clean | Exact degraded | Degraded misses | Misreads |
| --- | ---: | ---: | ---: | ---: |
| 0.1.0 standard | 30 / 90 | 326 / 1,170 | 844 | 0 |
| 0.2.0 standard | 90 / 90 | 981 / 1,170 | 189 | 0 |
| 0.2.0 extended | 96 / 96 | 1,091 / 1,248 | 157 | 0 |

In the standard fixture, 60 misses came from spread and shrinkage, 56 from fractional scaling, 40 from intrusion into the quiet zone, 32 from partial occlusion and one from motion blur. Loss of a full bar, finder region or necessary contrast can defeat any recovery step. Avoid fractional rescaling before print. Keep objects outside the required margins. Select a physically suitable pitch and confirm it on the line.

`--check` rejects a clean miss, any observed misread and drops below the recorded per-format match counts. Keep the fixtures stable and investigate changes before revising the limits. The 13 deterministic variants share parent images. They are regression cases and cannot serve as independent samples for a field success probability.

The separate camera check supplies the same center strip and full grayscale buffer as the camera adapter. The clean poses are upright and rotated 90 degrees. The tilted poses combine non-integer scaling, a horizontal offset, a brightness gradient and seeded noise. The decoder receives no reference bytes or expected format. Each single code must match in kind, text and bytes. An ordinary miss in a two-code scene fails the test because ambiguity must be explicit. The 500 ms test budget accommodates CI machines and is not a camera latency target. Browser access, autofocus, rolling shutter and real sensor behavior still need device testing.

## GS1 syntax cross-check (offline)

The [regression fixture](../test/fixtures/gs1-oracle/cases.json) compares BQA's element-string parser with the official [GS1 Barcode Syntax Engine](https://github.com/gs1/gs1-syntax-engine) and [Syntax Dictionary](https://github.com/gs1/gs1-syntax-dictionary), referenced by the EPCIS axis in [Reference Atlas](https://technoetic.github.io/reference-atlas/?view=sources&plugin=epcis). Normal tests replay the recorded reference results without a compiler, network, or production data. The engine is not bundled or used in production.

The official engine runs with default validations and with **only** requisite-AI checking disabled; the latter is not a standards-conformance verdict. BQA runs with and without a sample MES profile that requires AI 01 (GTIN), 10 (lot) and 21 (serial). The native adapter adds the GS1 DataMatrix AIM prefix to samples with no prefix, without changing the data bytes. Explicit GS1-128, GS1 DataMatrix and GS1 QR prefixes are preserved.

| Classification | Count | Interpretation |
| --- | ---: | --- |
| Same decision | 23 | Exact ordered AI data on acceptance, or both reject. |
| GS1 requisite association | 2 | BQA parses an isolated lot or serial field; the GS1 default profile requires an associated identifier. |
| BQA MES profile | 2 | Mandatory serial catches an absent AI 21, including when a missing ASCII 29 separator makes the would-be serial part of the lot string. |
| BQA stricter input | 2 | The pinned GS1 engine accepts the tested trailing separator and repeated identical AI; BQA rejects those inputs. |
| Outside BQA's AI subset | 1 | GS1 accepts AI 235 with GTIN; BQA currently does not implement AI 235. |

These are observations from 30 synthetic input strings, not barcode image tests, production statistics or certification. The test does not expand BQA's supported AI list or change the approval rules. A separator that is missing between variable-length fields can be indistinguishable from a valid value without the MES profile's required AIs; do not guess the original field boundary.

To reproduce the official results, obtain the indicated public Git commits once into separate checkouts. Then execute the comparison locally without network access (Git, GNU Make, a C compiler and tar required; tested on Linux):

```sh
git clone https://github.com/gs1/gs1-syntax-engine.git ../gs1-syntax-engine
git -C ../gs1-syntax-engine checkout --detach b8c559a796b82f95343aa1769c383ac3debccab4
git clone https://github.com/gs1/gs1-syntax-dictionary.git ../gs1-syntax-dictionary
git -C ../gs1-syntax-dictionary checkout --detach d8d212a56f1c11d50fdd1a43ed6bb5176f64554e
node scripts/check-gs1-oracle.mjs ../gs1-syntax-engine ../gs1-syntax-dictionary
```

Run the example from the BQA repository, or supply absolute paths to pre-existing checkouts outside it. The verifier checks both revisions and the dictionary SHA-256, compiles only the pinned Git objects in a temporary directory, then compares all 60 native decisions and cleans up. It does not refresh expected results automatically; review upstream differences before changing the fixture.

## v0.3.0 opt-in additions (offline checks)

The v0.3.0 additions are opt-in and leave the 0.2.1 baseline above unchanged (13 degradation cases, 21 static controls, 8 `FAILURE_LAYERS`, default approval/print/storage, same benchmark floors). The Node suite now contains 22 test files / 102 top-level `test()` cases (16 files / 77 cases plus 6 new files / 25 cases: artwork 660nm, breakdown threshold, GS1 Digital Link/AIM, closed-set & binarization vote, verifier parameter schema, offline contracts).

- **GS1 Digital Link offline fixture** (`test/fixtures/gs1-digital-link/cases.json`, 24 cases): path and compressed query forms, order-independent canonical element string with `0x1D` separators, percent-encoding, SSCC-00 and GLN-414 primary keys, and 17 explicit `DL_*` error codes (check digit, date, duplicate AI, unknown AI, scheme/HTTPS, encoding, credentials, fragment, character set, primary key). `node scripts/check-digital-link-oracle.mjs` replays it and checks canonical element string → URI → same `byAi` round-trips. No external package or resolver is used; these are recorded expectations, not a third-party conformance certification.
- **Breakdown threshold** (`node scripts/bench-breakdown.mjs --check`, Data Matrix `BQA-DM-036`, 3 dots, 162 frames, seed 42): 90% read-rate thresholds on representative points were modulePx 1 px/module, rotation 45°, defocus 1 px, motion blur 4 px, noise 48 gray-levels, contrast 0.1×, dot gain −30%, damage 7%, JPEG quality 20, plane tilt 40°, cylinder arc 90°, wave 0.5 module, crumple 0.5 module, inverted frame accepted; misreads 0. The check pins conservative floors (e.g., rotation ≥ 30°, noise ≥ 32, damage ≥ 3%, cylinder ≥ 60°) so a regression in any axis fails CI. These are synthetic parametric degradations, not field read rates.
- **Artwork 660nm approximation** (`test/artwork-660nm.test.mjs`): red/yellow ink is flagged `LOW_660NM_CONTRAST`, cyan and black-on-yellow pass; truncated bar height and quiet-zone intrusion are detected; every result carries `predicted: true`, `isCertification: false`, and the predicted grade object is rejected by `validateIsoVerifierRecord()` (`PREDICTED_GRADE_CANNOT_BE_VERIFIER_RECORD`).
- **Closed set and Tier 2.5 binarization** (`test/closed-set-and-binarization.test.mjs`): clean QR adopts 4/4 masks; a low-contrast variant falls below the 3-of-4 majority and returns `CONFLICTING_BINARIZATION_RESULTS`; registered payload digest passes, an unregistered digest returns `NOT_IN_CLOSED_SET` (ok=false, not misread); divergent phase results return `AMBIGUOUS_PHASE_RESULT`.
- **Verifier parameter schema & composite linkage** (`test/verifier-parameters-strict.test.mjs`): strict ISO/IEC 15415:2024 / 15416:2025 / 29158:2025 ranges, summary-only reflectance histogram, `COMPOSITE_LINKAGE_WITHOUT_LINKED_CODE` warning, legacy records unchanged.
- **Offline contracts** (`test/offline-contracts.test.mjs`): matched-control seed reproducibility and tolerance bucketing, `failed !== miss` and `absentEverywhereProven` conditions, covariate-grouped `UNEXPLAINED_READ_RATE_DROP` signal with `isIsoGrade:false`, freshness `fresh/stale/unknown` with strict-mode blocking and the 0.1.0 → 0.2.0 → 0.2.1 generation ladder.

The generation ladder returned by `generationLadder()` pins the same synthetic table shown above plus the 0.2.1 row (oracle cross-check added; benchmark fixture unchanged). It is a structured view only and does not change any benchmark floor.

## v0.4.0 verification architecture and compatibility gates

- **G0 3-Tier Compatibility Gate** (`scripts/g0-compat.mjs`, `test/compat/{corpus,masks,baseline}.json`):
  - **Tier A** verifies CLI outputs and an 8-case refusal corpus (`FRACTIONAL_MODULE_DOTS_BLOCKED`, `NO_INTEGER_DOT_CANDIDATE_FOR_PRINTER_AND_SST`, `GS1_VAR_LEN_ERROR:10`, `GS1_CHECK_DIGIT_ERROR:01`, `DL_CREDENTIALS_NOT_ALLOWED`, `profile.unknown_preset`, `json.duplicate_key`, `fault.unknown_hook`).
  - **Tier B** executes each artifact-producing command twice in temporary directories with different path lengths and fails closed with `compat.non_reproducible` if any unmasked SVG/PNG/TPCL/ZPL byte or stdout digest differs.
  - **Tier C** checks cross-platform structural equality (strict booleans, strings, object key order, array lengths, integers) with bounded float tolerances.
  - `test/compat/masks.json` is monotonically shrinking: only `timing` / `run_identity` leaves may be masked, physics/approval/digest keys are forbidden, and expanding the mask list fails with `compat.mask_expansion_forbidden` unless `--allow-new-masks` is passed explicitly.
- **Prescribed 4-Column Benchmark Harness** (`scripts/bench-runner.mjs`, `benchmarks/cases/*.json`):
  - Pins every input fixture/reader file by SHA-256 before execution (`compat.baseline_mismatch` on drift).
  - Separates evidence into four non-substitutable columns: `self_consistency`, `synthetic_stress`, `cross_code`, and `field_instrument` (which remains `UNMEASURED` unless populated by calibrated physical ISO/IEC 15426-1/-2 verifier records).
  - Reduced `--quick` runs always stamp `status: "SMOKE"` (never `"PASS"`).
- **Anti-Silent-Skip CI Test Manifest** (`scripts/check-test-manifest.mjs`, `test/manifest.json`): every `test/*.test.mjs` file must be declared in `required` or `excluded` (with a written reason), and any TAP `# SKIP` or `# TODO` during `npm run check:manifest` fails closed with `coverage_lost`.
- **Single-Source Error Catalogue, Cascade Trace & Fault Hooks** (`test/v040-*.test.mjs`, [error-codes.md](reference/error-codes.md)): enforces strict duplicate-key JSON rejection (`json.duplicate_key`), opt-in `recordAttempts` attempt tracing with non-refusal `info` findings, fail-closed `BQA_TEST_FAULT` validation, and `test/process-and-license-rule.test.mjs` isomorphic/license isolation.

## v0.5.0 sequential statistics, diagnostics, RS erasure, EPC, and property-based checks

All v0.5.0 additions are opt-in or new entrypoints leaving the 21 static controls, 13 frozen degradation cases, 8 `FAILURE_LAYERS`, and 21 G0 compatibility cases unchanged. The live test inventory is now **30 required files / 139 top-level `test()` cases** with 0 skips.

- **Sequential statistics & multi-testing** (`test/v050-sequential-stats-and-contracts.test.mjs`): verifies SAVi anytime-valid lower confidence bounds (`anytimeValidLowerBound <= clopperPearsonLowerBound` across ranges and closed-form `f = 0`), Shiryaev–Roberts E-detector (`runEDetectorShift` silent on stationary 99% streams and rapid alarm on downward drop), Bernoulli Bayesian Blocks (`detectBayesianBlocks` exact planted change-point recovery), `assessStatisticalReadiness` (`absent | no_claim | weak | testable`), opt-in Holm–Bonferroni FWER adjustment + seeded permutation null in `detectLayerDisagreement`, censored-measurement separation in `assessPrintReadiness`, and 8-class generational revisit diff (`classifyGenerationRevisit`, `scripts/bench-runner.mjs compare`).
- **GF(256) RS error-and-erasure decoder, ISO/IEC 15415:2024 metrics, thermal orientation & multi-axis `diagnose`** (`test/v050-diagnose-rs-erasure-artwork.test.mjs`): verifies 2× erasure capacity (`s = ecCount`) and mixed `2e + s = ecCount` recovery + UEC grading + fail-closed post-syndrome verification on both QR (`0x11d, fcr = 0`) and Data Matrix (`0x12d, fcr = 1`), opt-in ISO 15415:2024 artwork metrics (`iso2024Metrics: true`, stamped `predicted: true, isCertification: false`), 3-stage multi-scale qualification (`qualifyExportedArtwork`), `picket_fence` vs `ladder` dead-dot modeling, spotlighting (`spotlightUntrustedData`), ordinary-explanation elimination (`diagnoseScanDiscrepancy`), and 6-panel separate-score-space convergence overlay (`overlayLabelDiagnostics`).
- **EPC URN / EPCIS 2.0.1, `SOURCE_DATE_EPOCH`, REST `/ready` + budget guard, and seeded property/metamorphic tests** (`test/v050-epc-rest-and-property-metamorphic.test.mjs`): verifies SGTIN/LGTIN/SSCC/SGLN bijective translation & EPCIS 2.0.1 JSON-LD events offline, `SOURCE_DATE_EPOCH` deterministic clock & provenance envelopes, REST `/bqa/v1/ready` (`503 -> 200`), pre-execution compute budget rejection (`server.compute_budget_exceeded`), `/bqa/v1/diagnose`, and seeded property-based + metamorphic invariants (Code 128/DM/QR scale monotonicity, 40-case Digital Link path↔compressed & EPC round-trip bijection, 30-case RFC 6902 patch add/remove reversibility, deterministic counterexample shrinking).

## v0.6.0 periodic telemetry, fleet heterogeneity, multi-frame lucky stacking, 1D RL, RCR & Modified Radon checks

All v0.6.0 additions are opt-in or new entrypoints (`periodic` CLI subcommand, opt-in flags in `analyzeArtwork` / `runVisionCascade` / `overlayLabelDiagnostics` / REST `/bqa/v1/diagnose` & `/bqa/v1/decode`) leaving the 21 static controls, 13 frozen degradation cases, 8 `FAILURE_LAYERS`, pinned `vendor/zxing-reader.mjs` SHA-256, and 21 G0 compatibility cases unchanged. The live test inventory is now **32 required files / 154 top-level `test()` cases** with 0 skips.

- **Periodic GLS / Multi-Instrument GLS, Rare-Event Poisson FAP, O(N) Burst Segmentation, Fleet Meta-Analysis & Recurrence Gate** (`test/v060-periodic-and-heterogeneity.test.mjs`): verifies exact planted roller-period recovery on irregular timestamps, inter-printer baseline offset removal in Multi-Instrument GLS (`arXiv:2608.20436`), window-function aliasing suppression (`aliasingWarning`), conservative rare-Poisson FAP upper bounding (`arXiv:2611.05510`), O(N) PDRS burst recovery and 50,000-sample linear scaling (`arXiv:2605.02843`), DerSimonian–Laird analytical `Q` / `pValueQ` / `tau2` / `i2Pct` verification across homogeneous vs heterogeneous fleets, `adjacent_single_run` vs `distant_cross_run` recurrence gating, opt-in `overlayLabelDiagnostics` 9-panel convergence without breaking 6-panel defaults, and `barcode-bqa periodic` CLI strict JSON + provenance output.
- **DONUTS 1D Sub-Pixel Alignment, Hybrid Lucky Stacking, 1D Richardson–Lucy Deconvolution, RCR Reflectance & Modified Radon Orientation** (`test/v060-vision-lucky-rl-rcr-radon.test.mjs`): verifies sub-pixel shift accuracy (`<= 0.15 px` sharp / `<= 0.20 px` defocused on shifted barcodes), multi-frame median Lucky Stacking rescue of glare-corrupted & noisy Code 128 burst frames with 0 misreads, 1D regularized Richardson–Lucy motion-blur scanline recovery (both direct and opt-in `deconvolve1D: true` cascade gated by Blur Gate with 0 misreads), Robust Chauvenet glare/dust outlier rejection (`robustChauvenetFilter`, `robustReflectanceBounds`, `artwork --robust-reflectance` without mutating ISO defaults), Modified Radon angle recovery within `<= 1.5°` under injected specular glare + opt-in `radonOrientation: true` cascade rescue at `36°` steep tilt (beyond ±14° default angular fan), browser bundle export parity, and fail-closed compute-limit guards.

## v0.7.0 BLS/L1 periodic dip, spatial vetting, ensemble drift, optical restoration & conformal calibration checks

All v0.7.0 additions are opt-in or new entrypoints (`calibrate` CLI subcommand, extended `periodic --mode bls|sbls|l1|drift|cooccur`, opt-in flags in `runVisionCascade` / `deconvolve1DScanline` / `detectPeriodicDefect` / `overlayLabelDiagnostics` / REST `/bqa/v1/decode` & `/bqa/v1/diagnose`) leaving the 21 static controls, 13 frozen degradation cases, 8 `FAILURE_LAYERS`, pinned `vendor/zxing-reader.mjs` SHA-256, default 6-panel `diagnose`, and 21 G0 compatibility cases unchanged. The live test inventory is now **34 required files / 176 top-level `test()` cases** with 0 skips.

- **BLS / Sparse BLS / L1 Periodograms, Spatial Vetting, Ensemble Drift & Calibration Basis** (`test/v070-bls-spatial-drift-calibration.test.mjs`): verifies binned BLS + TLS trapezoid ramp-edge (`arXiv:astro-ph/0206099`, `arXiv:1901.02015`) and unbinned Sparse BLS (`arXiv:2103.06193`) planted periodic notch recovery, fail-closed grid-budget enforcement (`PERIODIC_GRID_LIMIT_EXCEEDED`), L1 IRLS outlier resistance (`arXiv:2405.12324`), spatial ROI-vs-quiet-zone attribution (`localized_on_target_column` vs `off_target_contamination` vs `global_uniform_degradation`, `arXiv:2509.10619`), multi-device robust ensemble drift & gapped coherence (`arXiv:2502.15074`, `arXiv:2505.06368`), stratified predictor reliability & `informationValue` asymmetry, 5-rung `VERIFICATION_BASIS_LADDER` + `weakBasisPromotion` flagging, `with`/`without` failure co-occurrence + seeded permutation null, finite-sample Split/Weighted/Measurement-Error conformal grade intervals (`arXiv:2609.11401`, `arXiv:2412.10544`, strictly `predicted: true, isIsoGrade: false, isCertification: false`), opt-in 13-panel `overlayLabelDiagnostics`, and `barcode-bqa periodic` / `calibrate` CLI outputs.
- **L.A.Cosmic Glare Mask → RS Erasures, 2D Illumination Flattening, Projective Homography, 2D Upsampled DFT & BID/MISE** (`test/v070-vision-glare-illumination-homography.test.mjs`): verifies 0 false glare masks on clean 0/255 barcodes and accurate specular hotspot masking (`arXiv:astro-ph/0108003`), end-to-end `mapGlareMaskToCodewordErasures` → `rsDecodeWithErasures` 2× erasure recovery, `flattenIllumination2D` vignetting/gradient restoration + opt-in `runVisionCascade({ flattenIllumination: true, evidenceBlocks: true })` non-merged 3-block reporting, `rectifyPerspective2D` quad unwarping and fail-closed `INVALID_HOMOGRAPHY_QUAD` on non-convex/collinear quads, `estimateShift2DPhaseCorrelation` sub-pixel accuracy (`<= 0.15 px`, `DOI:10.1364/OL.33.000156`), `deconvolve1DBid` & `deconvolve1DScanline({ autoStopMise: true })` (`arXiv:2312.11784`, `arXiv:2505.10283`), browser bundle export parity for all v0.7.0 exports, and REST `/bqa/v1/decode` & `/bqa/v1/diagnose` opt-in v0.7.0 flags.

## What to test on an actual line

1. Print current and proposed labels on the same printer, resolution, media, ribbon, speed and darkness. Include the longest allowed strings and neighboring labels. Randomize the order. Use a test operation namespace and no production transactions.
2. Count each physical trigger once. Capture the device's read indication, raw bytes and symbology where available, parsing, expected label and host commit acknowledgement. Retain trigger IDs for retries. Collect missing read signals from the device log or an observer.
3. Group observations by printer, scanner, preset, shift and conditions. First-pass read rate is correct first attempts divided by all first attempts. Report optical misses, misreads, missing format evidence, false acceptance of deliberate wrong labels, retries and committed first attempts separately. Stop automatic issuance for an affected combination if a wrong label is accepted.
4. Compute a one-sided 95% Clopper–Pearson lower bound on independent first attempts per condition. For example, 2,995 successes without failures support a 99.9% lower bound. Choose the production threshold for each process.
5. Measure physical print quality on a calibrated instrument appropriate for the symbol. Use [GS1's print-quality guidance](https://support.gs1.org/support/solutions/articles/43000734152-how-can-i-measure-the-quality-of-my-printed-barcodes-). Record actual geometry, lighting, calibration and the instrument's grade. An absent field remains unknown. An instrument name supplied in JSON cannot independently establish calibration.

## Implementation references

- [GS1 syntax dictionary](https://github.com/gs1/gs1-syntax-dictionary) and [GS1 DataMatrix FNC1 guidance](https://support.gs1.org/support/solutions/articles/43000734429-does-datamatrix-require-the-use-of-the-function-1-character-) inform supported AI and separator handling.
- The Toshiba B-FV series [barcode format command](https://business.toshiba.com/downloads/KB/f1Ulds/12666/B-FV4_IF_Spec_2nd.pdf#page=76) and [graphic data command](https://business.toshiba.com/downloads/KB/f1Ulds/12666/B-FV4_IF_Spec_2nd.pdf#page=174) describe the native and SG paths. [Zebra's ^GF reference](https://docs.zebra.com/us/en/printers/software/zpl-pg/c-zpl-zpl-commands/r-zpl-gf.html) describes the ZPL graphic field. Tests unpack the graphic payloads and compare every pixel. Physical print jobs remain a separate acceptance step.
- The [reader notices](../THIRD_PARTY_NOTICES.txt) pin the upstream versions and package integrity. To rebuild, unpack `zxing-wasm@3.1.9` into a temporary directory and pass its extracted `package` directory to `node scripts/vendor-reader.mjs <directory>`. The script checks the JS, WASM and license hashes, removes the remote fallback and writes `vendor/zxing-reader.mjs`. Run `npm run build:browser` and `npm run verify` after regeneration. Review third-party notices whenever upgrading the reader.

## v0.8.0 evidence scope regression

`test/v080-evidence-calibration-scope.test.mjs` exercises bare physical/dual labels, expired and conflicting verifier provenance, duplicate identities including cross-stratum duplicates, repeated observation units, 9 paper vs 100 film records, CLI/core/bundle parity, diagnostic stratum propagation, UNKNOWN/conflicting outcomes, missing run/event IDs, unmatched runs and deterministic within-run permutation under an explicit assumption. Existing positive synthetic fixtures now contain distinct declared record identities; they are not field measurements. The [input contract](calibration-evidence.md) describes abstention and the unverified statistical/device assumptions.

## v0.11.0 statistical evidence regressions

`test/v0110-statistical-readiness.test.mjs`, `test/v0110-matched-controls.test.mjs` and `test/v0110-stratified-comparison.test.mjs` exercise default independence abstention, zero/unknown denominators, delimiter/type collisions, null/invalid covariates, duplicate identities, incomplete fixed-mix coverage, the Simpson reversal and paired image outcome transitions. See [statistical comparison](statistical-comparison.md). These offline controls do not verify live MES, physical scanner/label performance, or ISO grades.
