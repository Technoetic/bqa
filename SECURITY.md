# Security Policy

## Scope

`mes-barcode-bqa` is a zero-dependency Node.js/Browser barcode quality assurance library, CLI, 21-control static codebase auditor, loopback-only local BQA HTTP server, and offline HTML workbench.

## Built-in Safety Boundaries

1. **Zero external runtime dependencies:** Both the Node.js engine (`>=22.16.0`) and browser bundle (`dist/mes-barcode-bqa.global.js`) use only built-in platform APIs and download nothing at runtime.
2. **Untrusted workspace boundary (`lib/audit/workspace.mjs`):** The static auditor rejects symlinks, refuses paths escaping the target project root, enforces per-file (2 MiB), total-scan (32 MiB), and file-count (5,000) budgets, and flags hidden bidirectional / zero-width Unicode control characters.
3. **Loopback-only HTTP server (`lib/server/bqa-server.mjs`):** `barcode-bqa serve` strictly refuses any non-loopback bind host (only `127.0.0.1`, `::1`, or `localhost` are allowed), requires a Bearer token of at least 16 characters verified via `crypto.timingSafeEqual` (passed via `BQA_SERVER_TOKEN`, never CLI flags), enforces a 256 KiB JSON request limit, sets `X-Content-Type-Options: nosniff` / `Cache-Control: no-store`, and emits CORS headers only for explicitly opted-in origins.
4. **Thermal printer command-injection defense (`lib/core/printers.mjs`):** TPCL and ZPL II generators reject raw control characters (`< 0x20` except GS1 `0x1D`, and `>= 0x7F`), validate numeric dot parameters as finite positive integers, reject `>` in TPCL text mode, and hex-escape ZPL `^`, `~`, and `\` via `^FH\` (plus `>0` for literal `>` in `^BC` and `__` for literal `_` in `^BX`).
5. **Strict separation of synthetic decode vs ISO verification (`lib/core/telemetry.mjs`):** `validateIsoVerifierRecord()` explicitly rejects records marked `isSyntheticDecode: true` or `verifierModel: "synthetic"` so software pre-print checks can never masquerade as physical ISO/IEC 15416 / 15415 / 29158 verifier grades.
6. **No production or company data:** Bundled fixtures and demos use exclusively synthetic identifiers. Never commit live customer orders, production serials, or credentials to public repositories.

## Reporting a Vulnerability

Please open a GitHub Security Advisory on `Technoetic/mes-barcode-bqa` with a minimal synthetic reproduction rather than posting live production data or credentials in public issues.
