# Security and data handling

`mes-barcode-bqa` includes a local command line tool, a browser bundle, an offline workbench, a static auditor and a loopback test service. The plugin does not open printers or update a production ledger. The host is responsible for authorizing issuance, transmitting printer packets and committing scans.

## Runtime and supply chain

The included [reader](THIRD_PARTY_NOTICES.txt) contains third-party JavaScript and WebAssembly. It loads locally without downloads. Node.js 22.16+ or a current browser with WebAssembly is required for high-level approval. Verify bundle freshness, reader hashes and notices with `npm run verify`. Retain the embedded licenses in distributions.

Keep the reader within the application's existing content security policy. If the browser blocks WASM compilation, approval stops. Review site policy with the application owner before enabling the reader. Artwork, barcode images and barcode values can contain sensitive identifiers. The offline demo processes selected files locally. Do not put production data in public issues, demonstrations or test fixtures.

## Host boundaries

- The auditor refuses symlinks and paths escaping the target workspace, limits file sizes and flags hidden directional or zero-width characters. Static findings need review in the context of the running application.
- The local HTTP service binds only to loopback. Configure `BQA_SERVER_TOKEN` with at least 16 characters through the environment. Bearer authentication applies to all API requests except health checks. CORS response headers are limited to explicitly allowed origins. Keep this service off public networks.
- Request bodies are limited to 256 KiB of JSON. The image decoder alone accepts up to 5,400,000 bytes for a single Base64 grayscale image of at most 4,000,000 pixels. Inputs require canonical Base64, and encoded textual payloads must be valid UTF-8.
- Print with `printJobForTarget` or `buildApprovedPrinterJob`. The high-level path checks the issued artifact and its bitmap hash. A bitmap hash alone cannot authenticate the operator, label generation, printer or order. Low-level command builders are for trusted integrations. Rasterize when relying on exact approved geometry. Keep human-readable captions in the host layout when the response indicates `SEPARATE_LAYOUT`.
- The in-memory store is process-local and loses state on restart. Preserve business idempotency and active label generations in the host database. Configure `requireSymbology:true` on the approval for format-sensitive operations. Persist trusted device evidence independently. The plugin cannot prove a caller-reported symbology or MES acknowledgement.
- Physical measurement records require a verifier model and a label ID when stored. Synthetic indicators are rejected. When a calibration deadline is supplied, the recorded time must fall within it. Missing illumination and calibration metadata remain unknown. Retain the source report and verify device calibration outside the application. Predicted artwork grades (`predicted:true` / `isCertification:false`) are rejected by `validateIsoVerifierRecord` and are never a physical ISO grade.
- v0.3.0 opt-in features stay offline and local: GS1 Digital Link parsing never calls a resolver; freshness checks never download or fetch; BioQ/AstroQ contracts use only structural patterns and host-provided local callbacks (no BioQ/AstroQ network API, data or credentials). The closed-set gate rejects only unregistered payload digests and cannot prove authenticity of a registered code; it must not be treated as anti-counterfeit proof. The strict verifier schema accepts summary histogram statistics only and rejects raw image arrays. No third-party code or dataset is bundled for the v0.3.0 references (GPL-3.0 `bashrc2/datamatrix` is concept-only, no code included).

## Private reports

Use [GitHub private reporting](https://github.com/Technoetic/mes-barcode-bqa/security/advisories/new) when enabled. Include a minimal synthetic example, the version and the observed result. Remove secrets, live labels, serial numbers and internal addresses.
