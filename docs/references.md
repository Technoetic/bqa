# Standards, manuals, research and software

This bibliography lists the project's background references. [Verification](verification.md) describes the actual test conditions and links to the implementation sources used for 0.2.0 and the opt-in 0.3.0 additions. See [third-party notices](../THIRD_PARTY_NOTICES.txt) for the packaged reader. Reference #32 remains the implementation basis for the experimental Data Matrix grid extractor roadmap.

## International Standards & GS1 Specifications
1. **ISO/IEC JTC 1/SC 31 Catalogue** (ISO/IEC 15416:2025, 15415:2024, 15426-1:2006, 15426-2:2023, 15417:2007/Amd 1:2026, 16388:2023, 18004:2024, 16022:2024, 15438:2015, 29158:2025) — https://www.iso.org/committee/45332/x/catalogue/
2. **ISO/IEC 24458:2022** (*Bar code printer and bar code reader performance testing specifications*) — https://www.iso.org/standard/78819.html
3. **ISO/IEC 29158:2025 Public Sample** (2nd ed., 2025-03) — https://cdn.standards.iteh.ai/samples/87123/95e7f4c6516b436685501fe759e0b8be/ISO-IEC-29158-2025.pdf
4. **GS1 General Specifications Release 26.0** (2026-01; §§1.4.2, 2, 3, 5.12.3 SST, 7.8 Table 7-6) — https://ref.gs1.org/standards/genspecs/
5. **GS1 1D Barcode Verification Guideline** — https://ref.gs1.org/guidelines/barcode-verification/1D/
6. **GS1 2D Barcode Verification Guideline** — https://ref.gs1.org/guidelines/barcode-verification/2D/
7. **GS1 GSCN-23-112** (*Magnification Factors / X-Dimension & Printer Dot Tables*) — https://www.gs1.org/docs/barcodes/GSCN-23-112-MagFactor.pdf
8. **GS1 Korea**, *Application Identifier (AI) Guide* — https://www.gs1kr.org/front/service/File/%EC%9D%91%EC%9A%A9%EC%8B%9D%EB%B3%84%EC%9E%90(AI)%20%ED%99%9C%EC%9A%A9%20%EA%B0%80%EC%9D%B4%EB%93%9C.pdf

## Printer, Scanner & Verifier Manufacturer Documentation
9. **Toshiba Tec**, *B-FV4 Series Specifications & External Equipment Interface Specification* (8 / 11.8 dpmm, 108 / 105.7 mm, TPCL) — https://www.toshibatec.com/products_overseas/bar_code/b-fv4/
10. **Keyence (2025)**, *1D Barcode Verification: ISO/IEC 15416 Grading Guide* — https://www.keyence.com/resources/barcode-2d-code-verification-guide_689418001.jsp
11. **Keyence (2025)**, *2D Code & DPM Verification: ISO/IEC 15415 / 29158 Guide* — https://www.keyence.com/resources/barcode-2d-code-verification-guide_689418002.jsp
12. **REA JET (2025)**, *ISO/IEC 15415 & 15416: Updates for Greater Precision & Stability* — https://www.rea-jet.co.uk/iso-iec-15415-15416-updates-for-greater-precision-and-stability/
13. **Cognex**, *PowerGrid Whitepaper & Modular Vision Tunnels* — https://www.cognex.com/en/tools-and-resources/whitepapers/powergrid-white-paper
14. **Cognex Documentation**, *ISO/IEC 15416 & ISO/IEC 15415 Verifier Grading Parameters* — https://docs.cognex.com/is_651/web/EN/ise/Content/Reference/iso-iec-15416.htm
15. **Keyence Korea (2025)**, *AI Code Reader SR-X Series* — https://www.keyence.co.kr/products/barcode/barcode-readers/sr-x/
16. **Zebra Technologies**, *PRZM Intelligent Imaging Platform & SE4850* — https://www.zebra.com/ap/en/software/scanner-software/przm-intelligent-imaging-platform.html
17. **Honeywell Automation**, *SwiftDecoder Datasheet* — https://automation.honeywell.com/content/dam/honeywell-edam/sps/siot/en-us/campaigns/swiftdecoder/documents/sps-ast-swiftdecoder-datasheet.pdf
18. **MVTec Software (2024)**, *HALCON Solution Guide II-C: 2D Data Codes* — https://www.mvtec.com/fileadmin/Redaktion/mvtec.com/products/halcon/documentation/solution_guide/solution_guide_ii_c_2d_data_codes.pdf
19. **Dynamsoft (2026-11)**, *Python Barcode Library Benchmark (ZXing-C++ vs PyZBar vs Dynamsoft)* — https://www.dynamsoft.com/codepool/python-zxing-zbar-barcode.html
20. **Scandit**, *SparkScan & Linux SDK Developer Documentation* — https://www.scandit.com/products/sparkscan/
21. **Technical Disclosure Commons (2026-12)**, *Learned Exposure and Per-Emitter Illumination Control for Image-Based Barcode Readers* — https://www.tdcommons.org/cgi/viewcontent.cgi?article=15401&context=dpubs_series

## Academic Papers & Empirical Benchmarks
22. **MDPI Sensors (2022, 22(19):7230)**, *Performance of QR Code Detectors near Nyquist Limits* — https://www.mdpi.com/1424-8220/22/19/7230
23. **Vezzali et al. (EAAI, 2025)**, *BarBeR: State-of-the-art review and benchmarking of barcode localization* — https://iris.unimore.it/retrieve/handle/11380/1372451/747770/1-s2.0-S0952197625002593-main.pdf
24. **Zeng et al. (arXiv:2610.34788v2, 2026)**, *Decoding Motion-Blurred QR Codes: Motion-Parameter Error Tolerance and Model-Based Recovery* — https://arxiv.org/html/2610.34788v2
25. **ACM (2024)**, *BARGAIN: A Super-Resolution Technique to Gain High-Resolution Images for Barcodes* — https://dl.acm.org/doi/10.1145/3632410.3632461
26. **ETRI Journal (2025)**, *UP-Net: A multi-head architecture for reading and efficiently segmenting distorted QR codes* — https://onlinelibrary.wiley.com/doi/full/10.4218/etrij.2023-0540
27. **PMC12192636 (2025)**, *Reconstructing unreadable QR codes: a deep learning based super-resolution approach* — https://pmc.ncbi.nlm.nih.gov/articles/PMC12192636/
28. **limousyf (2025–2026)**, *Reconstructing Blurred Barcodes with Generative Models (14 Architectures & Blur Gate)* — https://medium.com/@limousyf/reconstructing-blurred-barcodes-with-generative-models-what-14-architectures-and-a-pile-of-07caa72734fb
29. **ResearchSquare Preprint (2025)**, *A distorted QR code correction method based on heatmap regression and TPS* — https://assets-eu.researchsquare.com/files/rs-7398424/v1_covered_62691f16-fb05-48cc-b2f8-408893e032e0.pdf
30. **Tekin & Coughlan (PMC2859730, 2009)**, *A Bayesian Algorithm for Reading 1D Barcodes* — https://pmc.ncbi.nlm.nih.gov/articles/PMC2859730/
31. **Simsekli & Birdal (ICASSP, 2015)**, *A Unified Probabilistic Framework for Robust Decoding of Linear Barcodes (H-HMM)* — https://www.di.ens.fr/umut.simsekli/resources/icassp2015_simsekli_birdal.pdf
32. **Computer Optics (2025, Vol. 49(6))**, *Improving Data Matrix mobile recognition via fast Hough transform and cascaded grid extractors* — https://computeroptics.ru/KO/PDF/KO49-6/490635.pdf
33. **Applied Sciences (MDPI, 2022, 12(5):2291)**, *Data Extraction Method for Industrial Data Matrix Codes Based on Relative Polarity CNN* — https://www.mdpi.com/2076-3417/12/5/2291
34. **Svarnovics (Univ. of Twente, 2021)**, *DataMatrix Barcode Read Rate Improvement Using Image Restoration* — https://essay.utwente.nl/fileshare/file/88947/Svarnovics_MA_EEMCS.pdf
35. **Clinical Chemistry (2009)**, *Patient Misidentifications Caused by Errors in Standard Bar Code Technology* — https://www.researchgate.net/publication/45629690_Patient_Misidentifications_Caused_by_Errors_in_Standard_Bar_Code_Technology
36. **Fales (JBMS, Vol. 6(3))**, *Reed-Solomon Based Bar Code Character Substitution Rates* — https://pubs.sciepub.com/jbms/6/3/1/index.html
37. **comcomponent.com**, *QR Code Error Correction and Validating the Value (ISO/IEC 18004 Reserve Codewords p)* — https://comcomponent.com/en/blog/qr-decoded-value-validation/
38. **Wu (IEEE Trans. Comm., 2012)**, *Fast Chase Decoding Algorithms and Architectures for Reed-Solomon Codes* — https://www.researchgate.net/publication/224257638_Fast_Chase_Decoding_Algorithms_and_Architectures_for_Reed-Solomon_Codes
39. **ARM64 NEON 4-bit Split-Table GF(2^8) Benchmark** — https://gist.github.com/coad1024-cmd/d2c65b043dac6692ce2935d1d2d9b191
40. **Shiny Controls (v2)**, *Long-Range Barcode Scanning Pipeline (Structure Tensor, 15-Line Fan, AutoZoom)* — https://github.com/shinyorg/controls/blob/v2/docs/controls/long-range-barcode.md

## Open-Source Libraries
41. **bwip-js** (MIT) — https://github.com/metafloor/bwip-js
42. **BWIPP** (MIT / X-Consortium) — https://github.com/bwipp/postscriptbarcode
43. **Zint** (BSD-3-Clause core / GPL-3.0+ CLI) — https://github.com/zint/zint
44. **JsBarcode** (MIT) — https://github.com/lindell/JsBarcode
45. **ZXing-C++** ([Apache-2.0](https://github.com/zxing-cpp/zxing-cpp/tree/16f1d281f280700abb73ea14b16f6af197a98a09)) and **zxing-wasm** ([MIT](https://github.com/Sec-ant/zxing-wasm/tree/2c002980a06a7159f30965837ad8fe91ce060101))
46. **ZXing (Java, Maintenance Mode)** (Apache-2.0) — https://github.com/zxing/zxing
47. **ZBar** (LGPL-2.1+) — https://github.com/mchehab/zbar
48. **libdmtx** (Simplified BSD) — https://github.com/dmtx/libdmtx
49. **OpenCV & WeChatQRCode** (Apache-2.0) — https://github.com/opencv/opencv
50. **BoofCV** (Apache-2.0) — https://boofcv.org/index.php?title=Performance:QrCode

## v0.3.0 additions (opt-in artwork, breakdown, Digital Link, verifier schema, offline contracts)

> `trulyfinal/barcode-grader`, `libscanner/datamatrix-benchmark` and `arisk/aidc` are referenced for behavior and report-field concepts only; no code or dataset is copied or bundled. `bashrc2/datamatrix` is **GPL-3.0**: concept reference only for report field composition, no code copied (개념 참고, 코드 미포함). No external package is installed for any entry below.
51. **trulyfinal/barcode-grader** (MIT) — https://github.com/trulyfinal/barcode-grader — 660 nm contrast / bar height / quiet zone / predicted ISO grade and multi-phase sampling concept reference (`lib/core/artwork.mjs`).
52. **libscanner/datamatrix-benchmark** (MIT-0) — https://github.com/libscanner/datamatrix-benchmark — 1,368-image Data Matrix benchmark and 90% read-rate breakdown-threshold concept reference (`lib/core/breakdown.mjs`).
53. **arisk/aidc** (MIT) — https://github.com/arisk/aidc — GS1 Digital Link URI (path/compressed) and AIM symbology identifier behavior reference; recorded offline vectors only (`test/fixtures/gs1-digital-link/cases.json`).
54. **bashrc2/datamatrix** (GPL-3.0) — https://github.com/bashrc2/datamatrix — DPM/GS1 verifier report JSON field composition concept only; no code included.
55. **Axicon 15000 v8.0–v9.2 release notes** — https://axicon.com/release-notes-2d — ISO/IEC 15415:2024 / 15416:2025 / 29158:2025 parameter and composite linkage-flag concepts.
56. **Paes, A. (Zenodo, 2026-11-16)**, *Cascading Edge-to-Cloud Resolution and Deterministic Offline-First Parsing for GS1 Digital Link 2D Barcodes* — https://doi.org/10.5281/zenodo.24270285 — offline-first deterministic Digital Link parsing principles.
57. **Sadat Hosseini & Aghili (Research Square preprint, v1)**, *Closed-Set DataMatrix Recognition on Patterned Industrial Surfaces via Hierarchical Rule Matching and Multi-Stage Adaptive Thresholding* — https://doi.org/10.21203/rs.3.rs-9784665/v1 — closed-set gate and four-stage adaptive binarization vote (Tier 2.5).
58. **Hu, Zhong, Chen, Chen (MDPI Electronics, 2025, 14(12):2395)**, *DataMatrix Code Recognition Method Based on Coarse Positioning of Images* — https://www.mdpi.com/2079-9292/14/12/2395 — projection waveform / EWMA grid correction concept (experimental roadmap).
59. **Han, Liu, Yu (IEEE ONCON 2025)**, *Robust Industrial Localization of Dot-Pattern Data Matrix Codes on Metallic Surfaces* — https://doi.org/10.1109/oncon68412.2025.11384492 — dot-pattern metallic DPM localization roadmap (deep learning / RANSAC homography excluded).

## v0.4.0 additions (verification architecture, compatibility gate, diagnostics, agent CLI)

> `bsafdi/axionMultiPhysics` is **BSD-3-Clause**: referenced strictly for verification architecture and CLI/diagnostic design concepts (G0 3-tier baseline + refusal corpus + monotonically shrinking masks, single-source error-code catalogue with `where`/`hint`/`details`, strict duplicate-key JSON parsing, non-refusal `findings[]`, prescribed SHA-256-pinned 4-column benchmark harness with `--quick` `SMOKE` isolation, `explain`/`schema`/`patch` CLI trio, deterministic warning-stamped fault-injection hooks, anti-silent-skip test manifest, and doc/anchor/table parity). Clean-room JavaScript implementation; no upstream code is copied or bundled.
60. **bsafdi/axionMultiPhysics** (BSD-3-Clause) — https://github.com/bsafdi/axionMultiPhysics — G0 compatibility gate, single-source error catalogue, strict JSON duplicate-key rejection, cascade attempt trace & non-refusal findings, prescribed benchmark harness, `explain`/`schema`/`patch` CLI workflow, fault-injection contract, and CI anti-silent-skip test manifest concepts (`lib/core/diagnostics.mjs`, `lib/core/design-tools.mjs`, `scripts/g0-compat.mjs`, `scripts/bench-runner.mjs`, `scripts/check-test-manifest.mjs`).

## v0.5.0 additions (sequential statistics, diagnostics, RS erasure, ISO 15415:2024, EPC/EPCIS 2.0.1, API patterns)

> All v0.5.0 entries are clean-room JavaScript implementations with zero runtime dependencies and zero upstream code copied or bundled. BioQ and AstroQ are referenced strictly for public API design and epistemic honesty patterns (no BioQ/AstroQ network requests, data, or credentials are embedded).
61. **Ramdas, Grünwald, Vovk, Shafer (Statistical Science, 2023)**, *Game-Theoretic Statistics and Safe Anytime-Valid Inference (SAVi)* — https://doi.org/10.1214/23-STS894 — Beta-Binomial mixture martingale e-process and anytime-valid lower confidence sequence (`anytimeValidLowerBound`, `lib/core/telemetry.mjs`).
62. **Shin, Ramdas, Rinaldo (arXiv:2203.03532, 2022)**, *E-detectors: A Nonparametric Framework for Sequential Change Detection* — https://arxiv.org/abs/2203.03532 — Shiryaev–Roberts e-detector for downward FPRR regime shift monitoring (`runEDetectorShift`, `lib/core/telemetry.mjs`).
63. **Scargle, Norris, Jackson, Chiang (ApJ 2013, arXiv:1207.5578)**, *Studies in Astronomical Time Series Analysis. VI. Bayesian Block Representations* — https://arxiv.org/abs/1207.5578 — Exact Bernoulli dynamic-programming change-point segmentation (`detectBayesianBlocks`, `lib/core/telemetry.mjs`).
64. **Holm, S. (Scandinavian Journal of Statistics, 1979)**, *A Simple Sequentially Rejective Multiple Test Procedure* — https://www.jstor.org/stable/4615733 — Step-down FWER multiple-testing adjustment for multi-stratum read-rate disagreement (`holmBonferroniAdjust`, `detectLayerDisagreement`, `lib/core/contracts.mjs`).
65. **Hines et al. (Microsoft Research, arXiv:2403.14720, 2024)**, *Defending Against Indirect Prompt Injection Attacks With Spotlighting* — https://arxiv.org/abs/2403.14720 — Data-vs-instruction spotlighting envelope for untrusted scanned/encoded barcode strings (`spotlightUntrustedData`, `lib/core/diagnose.mjs`).
66. **Reproducible Builds Project**, *`SOURCE_DATE_EPOCH` Specification* — https://reproducible-builds.org/specs/source-date-epoch/ — Deterministic build and audit timestamp resolution (`resolveDeterministicNow`, `buildProvenanceEnvelope`, `lib/core/diagnostics.mjs`).
67. **GS1 EPCIS 2.0.1 / CBV 2.0.0 & Tag Data Standard (TDS 2.3)** (with `openepcis/openepcis-epc-digitallink-translator` concept reference) — https://ref.gs1.org/standards/epcis/ and https://ref.gs1.org/standards/tds/ — Offline SGTIN/LGTIN/SSCC/SGLN EPC URN ↔ Digital Link translation and EPCIS 2.0.1 JSON-LD `ObjectEvent` emission (`digitalLinkToEpcUrn`, `epcUrnToDigitalLink`, `buildEpcisObjectEvent`, `lib/core/digital-link.mjs`).
68. **Cognex TruCheck / ISO/IEC 15415:2024 Technical Guide (2025)**, *Print Growth (PG), Axial/Grid Nonuniformity (ANU/GNU), Combined Modulation/Reflectance Margin (MOD-RM), and Unused Error Correction (UEC)* — https://www.cognex.com/resources/interactive-tools/free-barcode-generator and ISO/IEC 15415:2024 — Opt-in pre-print ISO 2024 heuristic metrics and exact GF(256) RS error-and-erasure UEC grading (`lib/core/artwork.mjs`, `lib/core/rs-erasure.mjs`).
69. **EvotecIT/CodeGlyphX** (Apache-2.0) — https://github.com/EvotecIT/CodeGlyphX — Concept reference for 3-stage multi-scale export self-qualification (original, 50% downscale, 3×3 blur; `qualifyExportedArtwork`, `lib/core/artwork.mjs`); no upstream code copied.
70. **Videojet Technologies**, *Thermal Transfer Printhead Orientation & Barcode Verification (Picket-Fence vs Ladder)* — https://www.videojet.com/us/homepage/resources/white-papers.html — Orientation-specific dead-dot thermal failure physics (`degDeadDotOrientation`, `assessThermalOrientationRisk`, `lib/core/degradations.mjs`).
71. **MacIver, Hatfield-Dodds & Contributors (JOSS, 2019) & Chen et al. (ACM CSUR, 2018)**, *Hypothesis Property-Based Testing* (https://doi.org/10.21105/joss.01891) & *Metamorphic Testing: A Review of Challenges and Opportunities* (https://doi.org/10.1145/3143561) — Seeded property-based shrinking and scale/permutation metamorphic invariants (`test/v050-epc-rest-and-property-metamorphic.test.mjs`).
72. **BioQ & AstroQ Public API Design Patterns** (https://bioq.bio/docs, https://astroq.ai3discovery.com/docs) — Architectural design reference only (offline, no network calls or credentials): non-failing multi-axis overlay with >=2-axis convergence leads and separate score spaces, statistical/print readiness with censored-measurement separation, ordinary-explanation elimination, 8-class generational revisit taxonomy, 3-way replay commands, `/ready` gate, pre-execution compute budget guard, and provenance envelopes (`lib/core/diagnose.mjs`, `lib/core/contracts.mjs`, `lib/core/telemetry.mjs`, `lib/server/bqa-server.mjs`).
