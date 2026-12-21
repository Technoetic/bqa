/**
 * 21 Deterministic Static Audit Controls (B01–B21) for Web MES Barcode Implementations.
 *
 * Audits HTML/JS/TS/CSS/JSON codebases for P0/P1/P2 defects documented in the
 * ISO/IEC 15416:2025, 15415:2024, 15417, 29158:2025 & GS1 R26.0 engineering report.
 */

import { scanWorkspaceFiles } from "./workspace.mjs";

export const AUDIT_CONTROLS = Object.freeze([
  { id: "B01", severity: "P0", category: "Print & Geometry", title: "Zero/Insufficient Quiet Zone in Barcode Rendering", remediation: "Enforce >= 10X left/right Quiet Zone (1D) or 1X/4X (2D); replace JsBarcode margin: 0 with renderApprovedSvg()." },
  { id: "B02", severity: "P0", category: "Print & Geometry", title: "Fractional Module Dot Width (e.g. 1.5-dot X-Dimension)", remediation: "Enforce positive integer moduleDots k = X * dotsPerMm via approve(); block fractional widths." },
  { id: "B03", severity: "P1", category: "Print & Geometry", title: "Browser window.print() Used for Barcode Labels", remediation: "Replace browser 96->203 dpi re-rasterization with native TPCL ([ESC] XB/SG) or ZPL II via local print agent." },
  { id: "B04", severity: "P0", category: "Print & Geometry", title: "Unsafe 1px Default BWR on 203 dpi / Thin Modules", remediation: "Never subtract 1 full dot on <= 2-dot symbols (-50% collapse). Tune printer darkness/speed first; limit BWR to <= 20% of X." },
  { id: "B05", severity: "P0", category: "Scanner Input & Framing", title: "Web Serial Flushes Frame on 0x1D (GS1 Group Separator)", remediation: "Buffer Web Serial chunks until CR/LF (\\r/\\n) only; preserve 0x1D bytes intact for GS1 Table 7-6 parsing." },
  { id: "B06", severity: "P0", category: "Scanner Input & Framing", title: "Control-Character Sanitizer Destroys 0x1D Before GS1 Parsing", remediation: "Parse GS1 element strings and AIM IDs before stripping control characters; never blanket-replace \\x00-\\x1f with spaces." },
  { id: "B07", severity: "P0", category: "Scanner Input & Framing", title: "Barcode Scan Input Lacks Korean IME / Composition Guard", remediation: "Attach installAsciiScanGuard() / attachScanInput() to restore KeyA-KeyZ scancodes and reject virtual/pasted Hangul." },
  { id: "B08", severity: "P1", category: "Scanner Input & Framing", title: "HID Scan Handler Lacks Focus-Loss (blur) Diagnostic Guard", remediation: "Detect mid-scan blur events via ScannerInputController / attachScanInput() and emit HID_FOCUS_LOST telemetry." },
  { id: "B09", severity: "P1", category: "Vision & Decoding", title: "Legacy JS ZXing-Library Used Without T-Distance / Blur-Gate Cascade", remediation: "Upgrade camera scanning with createCameraCascade() (T-distance Tier 1, 15-line angular fan + Blur Gate Tier 2, bounded Tier 3)." },
  { id: "B10", severity: "P1", category: "Vision & Decoding", title: "Camera Barcode Loop Lacks Multi-Frame Consensus Guard", remediation: "Use FrameConsensusGate + requestVideoFrameCallback so a single misread or frozen frame never commits." },
  { id: "B11", severity: "P0", category: "Data Integrity & GS1", title: "Numeric Coercion Strips Leading Zeros on Barcode/GTIN/LOT", remediation: "Keep barcode payloads, GTIN-14, LOT, and item codes as immutable strings; never wrap in Number() or parseInt()." },
  { id: "B12", severity: "P1", category: "Data Integrity & GS1", title: "GS1 Payload Accepted Without Mod-10 / Date AI Validation", remediation: "Validate GS1 strings with parseGs1ElementString() (Table 7-6 predefined lengths, Mod-10 check digit, YYMMDD date check)." },
  { id: "B13", severity: "P0", category: "MES Transaction Safety", title: "Scan Commit Endpoint/Handler Missing Idempotency Key", remediation: "Enforce 4-tuple idempotency key (operationId, labelId, operationType, operationGeneration) and DB UNIQUE constraint." },
  { id: "B14", severity: "P0", category: "MES Transaction Safety", title: "Optimistic UI Success / OK Beep Before DB Commit Response", remediation: "Trigger success status and OK beep strictly after awaiting verified server DB commit response." },
  { id: "B15", severity: "P0", category: "Print & Geometry", title: "GS1 SST 4 (0.380-0.495 mm) Assigned to 203 dpi (8 dpmm) Printer", remediation: "8 dpmm has 0 integer dots in [0.380, 0.495] mm. Route SST 4 2D labels to 300 dpi (11.8/12 dpmm, 5 dots)." },
  { id: "B16", severity: "P1", category: "Print & Geometry", title: "EAN-13 Printed Below 80% POS Minimum Magnification (0.264 mm)", remediation: "Block 203 dpi 2-dot (75.8%) and 300 dpi 3-dot (77.0%) EAN-13; require >= 3 dots at 203 dpi or >= 4 dots at 300 dpi." },
  { id: "B17", severity: "P1", category: "Print & Geometry", title: "Non-Standard / Placeholder Hash-Grid 2D Barcode Matrix", remediation: "Replace fake visual matrix placeholders with real ISO 18004 QR (encodeQrCode) or ISO 16022 Data Matrix ECC200 (encodeDataMatrix)." },
  { id: "B18", severity: "P2", category: "Print & Geometry", title: "SVG/Canvas Barcode Missing Crisp Pixel Rendering Hints", remediation: "Apply shape-rendering=\"crispEdges\" on SVG barcodes and image-rendering: pixelated on canvas/bitmap previews." },
  { id: "B19", severity: "P0", category: "Print & Geometry", title: "Nominal 25.4/203 DPI Pitch Causes Beat-Frequency Drift on 8 dpmm Heads", remediation: "Use physical printhead density (1 / 8.0 = 0.1250 mm/dot for 203 dpi, 1 / 11.8 for 300 dpi B-FV4 TS), never 25.4 / 203 (0.125123 mm/dot)." },
  { id: "B20", severity: "P0", category: "Print & Geometry", title: "Negative CSS Margin Clips Barcode Quiet Zone Past Label Frame", remediation: "Never shift barcode containers with negative margin-left (e.g. calc(ink - quiet)); keep full >=10X/4X/1X Quiet Zone inside physical printable area." },
  { id: "B21", severity: "P1", category: "Print & Geometry", title: "Unchecked Code 39 Preferred Over Optimal Code 128 DP on Dense Labels", remediation: "Default to DP-optimal Code 128 (Set A/B/C + Mod-103 + T-distance immunity) or 2D ECC200; reserve Code 39 (with Mod-43) strictly for legacy Code 39-only scanners." },
]);

function lineAt(content, index) {
  let line = 1;
  for (let i = 0; i < index && i < content.length; i++) {
    if (content.charCodeAt(i) === 10) line++;
  }
  return line;
}

function excerptAt(content, index) {
  const start = content.lastIndexOf("\n", index) + 1;
  const endIdx = content.indexOf("\n", index);
  const end = endIdx === -1 ? content.length : endIdx;
  return content.slice(start, end).trim().slice(0, 140);
}

function pushMatch(findings, controlId, fileRel, content, index, message) {
  const meta = AUDIT_CONTROLS.find((c) => c.id === controlId);
  findings.push({
    controlId,
    severity: meta.severity,
    category: meta.category,
    title: meta.title,
    file: fileRel,
    line: lineAt(content, index),
    snippet: excerptAt(content, index),
    message,
    remediation: meta.remediation,
  });
}

/**
 * Runs all 21 static controls against an in-memory file array or project directory.
 */
export function auditFiles(files) {
  const findings = [];

  for (const f of files) {
    const c = f.content;
    const isCode = [".js", ".mjs", ".cjs", ".ts", ".tsx", ".jsx", ".html", ".htm"].includes(f.ext);
    const isCss = f.ext === ".css";
    const isJson = f.ext === ".json";

    if (isCode) {
      // B01: JsBarcode with margin: 0 or margin < 10 (linear bounded window)
      for (const m of c.matchAll(/\bJsBarcode\s*\(/g)) {
        const win = c.slice(m.index, m.index + 260);
        const mm = /\bmargin\s*:\s*([0-9]+(?:\.[0-9]+)?)/.exec(win);
        if (mm && Number(mm[1]) < 10) {
          pushMatch(findings, "B01", f.rel, c, m.index + mm.index, `JsBarcode margin=${mm[1]} violates ISO/IEC 15417 >= 10X Quiet Zone.`);
        }
      }

      // B02: Fractional barcode module width (e.g. width: 1.5, moduleDots: 1.5, or fallback `: 1.5) * dotMm`)
      for (const m of c.matchAll(/(?:\bmoduleDots|\bnarrowDots|\bbarWidth)\s*[:=]\s*(\d+\.\d+)|(?:\?\s*\w+\s*:\s*)(1\.5)\s*\)\s*\*\s*[\w.]*dotMm/g)) {
        const val = m[1] || m[2];
        if (val && !Number.isInteger(Number(val))) {
          pushMatch(findings, "B02", f.rel, c, m.index, `Fractional module width (${val}) produces asymmetric dot jitter on thermal printheads.`);
        }
      }
      for (const m of c.matchAll(/\bJsBarcode\s*\(/g)) {
        const win = c.slice(m.index, m.index + 240);
        const wm = /\bwidth\s*:\s*(\d+\.\d+)/.exec(win);
        if (wm && !Number.isInteger(Number(wm[1]))) {
          pushMatch(findings, "B02", f.rel, c, m.index + wm.index, `Fractional module width (${wm[1]}) produces asymmetric dot jitter on thermal printheads.`);
        }
      }

      // B03: window.print() coupled with barcode/label printing without native TPCL/ZPL
      if (/\bwindow\.print\s*\(/.test(c) && /(?:barcode|JsBarcode|label|printLabel|labelPrint|현품표|바코드|라벨)/i.test(c) && !/(?:buildTpcl|buildZpl|\x1bXB|\^BC)/.test(c)) {
        const m = /\bwindow\.print\s*\(/.exec(c);
        pushMatch(findings, "B03", f.rel, c, m.index, "Browser window.print() detected in barcode/label code without native TPCL/ZPL path.");
      }

      // B04: Unsafe 1px BWR default subtraction on 203 dpi or <=2-dot barcodes
      for (const m of c.matchAll(/(?:bwr|barWidthReduction)\s*[:=]\s*1\b|(?:width|barWidth)\s*-\s*1\s*(?:px)?[^\n]{0,40}(?:bwr|203|2-?dot)/gi)) {
        if (!/bwrDots\s*\/\s*k|UNSAFE_BWR_RATIO|<=?\s*0\.20/.test(c)) {
          pushMatch(findings, "B04", f.rel, c, m.index, "Unconditional 1-dot/1px BWR subtraction risks -50% bar collapse on 203 dpi 2-dot barcodes.");
        }
      }

      // B05: Web Serial splitting/flushing on 0x1D (Group Separator)
      for (const m of c.matchAll(/(?:char\s*===\s*['"]\\x1d['"]|String\.fromCharCode\s*\(\s*29\s*\)|===?\s*0x1d\b)[^\n]{0,120}(?:flush|processBarcode|handleScan|emit|buffer\s*=\s*['"]{2})/gi)) {
        pushMatch(findings, "B05", f.rel, c, m.index, "Web Serial stream flushes on 0x1D (GS), truncating multi-AI GS1 barcodes.");
      }

      // B06: Control-character sanitizer replacing \x00-\x1f or \u0000-\u001f (including 0x1D) with space/empty
      for (const m of c.matchAll(/\.replace\(\s*\/\[(?:\\u0000-\\u001f|\\x00-\\x1f)[^\]]*\]\+?\s*\/[gi]*\s*,\s*["'][^"']*["']\s*\)/g)) {
        if (!/parseGs1ElementString|parseMesBarcodePayload/.test(c)) {
          pushMatch(findings, "B06", f.rel, c, m.index, "Control-character sanitizer destroys 0x1D (GS1 Group Separator) before GS1 parsing.");
        }
      }

      // B07: Barcode scan input lacking Korean IME / composition guard
      const hasScanInput = /(?:snInput|woInput|barcodeInput|scanInput|scanQuery|scan-q)/i.test(c);
      if (hasScanInput && !/(?:installAsciiScanGuard|attachScanInput|compositionend|HID_KOREAN_IME)/.test(c)) {
        const m = /(?:snInput|woInput|barcodeInput|scanInput|scanQuery|scan-q)/i.exec(c);
        pushMatch(findings, "B07", f.rel, c, m.index, "Barcode scan input lacks hardware-scancode Korean IME guard.");
      }

      // B08: HID keydown scan handler without blur / focus-loss diagnostic
      if (/(?:snInput|woInput|barcodeInput|scanInput|handleHidEvent)/i.test(c) && /addEventListener\s*\(\s*["']keydown["']/.test(c) && !/addEventListener\s*\(\s*["']blur["']|evt\.type\s*===\s*["']blur["']|HID_FOCUS_LOST/.test(c)) {
        const m = /addEventListener\s*\(\s*["']keydown["']/.exec(c);
        pushMatch(findings, "B08", f.rel, c, m.index, "HID scan keydown listener lacks blur/focus-loss handling.");
      }

      // B09: Legacy JS zxing-library without T-distance / Blur Gate cascade
      for (const m of c.matchAll(/(?:zxing-library|new\s+ZXing\.MultiFormatReader|new\s+ZXing\.HybridBinarizer)/g)) {
        if (!/(?:createCameraCascade|runVisionCascade|decodeCode128TDistance|computeBlurMetrics)/.test(c)) {
          pushMatch(findings, "B09", f.rel, c, m.index, "Legacy JS ZXing reader used without subpixel T-distance / Blur-Gate adaptive cascade.");
        }
      }

      // B10: Camera BarcodeDetector.detect() loop without multi-frame consensus (requestVideoFrameCallback / FrameConsensusGate)
      if (/\.detect\s*\(\s*[a-zA-Z_$][\w$]*\s*\)/.test(c) && /BarcodeDetector/.test(c) && !/(?:FrameConsensusGate|requestVideoFrameCallback|candF|candFrameId)/.test(c)) {
        const m = /\.detect\s*\(\s*[a-zA-Z_$][\w$]*\s*\)/.exec(c);
        pushMatch(findings, "B10", f.rel, c, m.index, "Camera BarcodeDetector loop lacks distinct-frame multi-frame consensus guard.");
      }

      // B11: Numeric coercion stripping leading zeros on barcode/GTIN/LOT/itemCode
      for (const m of c.matchAll(/(?:Number|parseInt)\s*\(\s*(?:gtin|barcode|lotId|serialNo|itemCode|matCode|scanValue|rawBarcode)\b/g)) {
        pushMatch(findings, "B11", f.rel, c, m.index, "Numeric coercion on barcode/GTIN/LOT/itemCode strips leading zeros.");
      }

      // B12: GS1 AI string parsing via naive regex without Mod-10 check or Table 7-6 parser
      if (/(?:gs1|gtin|\]C1|\]d2)/i.test(c) && /(?:parse|extract|decode)/i.test(c) && !/(?:verifyGs1Mod10|parseGs1ElementString|parseMesBarcodePayload|mod10)/i.test(c) && /(?:ai01|gtin\s*=|gs1\s*=)/i.test(c)) {
        const m = /(?:ai01|gtin\s*=|gs1\s*=)/i.exec(c);
        pushMatch(findings, "B12", f.rel, c, m.index, "GS1/GTIN handling detected without Mod-10 check digit and Table 7-6 validation.");
      }

      // B13: Scan POST API call missing idempotency key / operationGeneration (linear bounded slice, zero ReDoS)
      for (const m of c.matchAll(/\bfetch\s*\(\s*["']([^"'\r\n]{1,512})["']/g)) {
        if (!/(?:scan|mapping|trace)/i.test(m[1])) continue;
        const win = c.slice(m.index, m.index + 420);
        if (!/\bmethod\s*:\s*["']POST["']/i.test(win)) continue;
        if (!/(?:idempotencyKey|operationGeneration|attemptId|IdempotentScanStore|X-Idempotency-Key)/i.test(win)) {
          pushMatch(findings, "B13", f.rel, c, m.index, "Scan/mapping POST request lacks idempotency key or operationGeneration guard.");
        }
      }

      // B14: Optimistic UI success / OK beep before awaiting DB commit response
      for (const m of c.matchAll(/(?:beep\s*\(\s*["']ok["']\s*\)|setStatus\s*\([^)]*["']ok["']\))[^\n]{0,160}\n[^\n]{0,160}fetch\s*\(\s*["'][^"']*(?:scan|mapping|trace)/gi)) {
        pushMatch(findings, "B14", f.rel, c, m.index, "OK beep / success UI fired optimistically before awaiting server DB commit.");
      }

      // B15: GS1 SST 4 assigned to 8 dpmm / 203 dpi printer profile
      for (const m of c.matchAll(/(?:sst4|sst-4|gs1-sst4)[^\n]{0,120}(?:203|8\s*dpmm|bfv4-gs)|(?:203|8\s*dpmm|bfv4-gs)[^\n]{0,120}(?:sst4|sst-4|gs1-sst4)/gi)) {
        if (!/validIntegerDotCandidates|NO_INTEGER_DOT|BLOCKED|fail|reject|0\s*integer/i.test(excerptAt(c, m.index))) {
          pushMatch(findings, "B15", f.rel, c, m.index, "GS1 SST 4 (0.380-0.495 mm) cannot be satisfied with integer dots on 203 dpi (8 dpmm).");
        }
      }

      // B16: EAN-13 with 203 dpi 2-dot or 300 dpi 3-dot (below 80% POS min; linear bounded slice)
      if (!/evaluateEan13PosCompliance|BELOW_POS|reject|assert/i.test(c)) {
        for (const m of c.matchAll(/\bEAN13\b/gi)) {
          const win = c.slice(m.index, m.index + 160);
          if (/\bdotsPerMm\s*:\s*8\b/.test(win) && /\bmoduleDots\s*:\s*2\b/.test(win)) {
            pushMatch(findings, "B16", f.rel, c, m.index, "EAN-13 dot configuration falls below GS1 POS 80% minimum magnification (0.264 mm).");
          } else if (/\bdotsPerMm\s*:\s*11\.8\b/.test(win) && /\bmoduleDots\s*:\s*3\b/.test(win)) {
            pushMatch(findings, "B16", f.rel, c, m.index, "EAN-13 dot configuration falls below GS1 POS 80% minimum magnification (0.264 mm).");
          }
        }
      }

      // B17: Placeholder / fake FNV/LCG hash-grid 2D matrix rendered instead of real QR/DataMatrix (linear bounded slice)
      for (const m of c.matchAll(/\b(?:2166136261|16777619)\b/g)) {
        const win = c.slice(m.index, m.index + 440);
        if (/(?:fake-qr|qr-grid|matrix-placeholder|placeholder|자리표시)/i.test(win)) {
          pushMatch(findings, "B17", f.rel, c, m.index, "Placeholder hash-grid 2D matrix rendered instead of real ISO 18004/16022 barcode.");
          break;
        }
      }

      // B18: SVG barcode element missing crispEdges / pixelated rendering hint (linear single-pass tag scan, zero ReDoS)
      if (!/renderApprovedSvg|renderPixelExactSvg/.test(c)) {
        for (const m of c.matchAll(/<svg\b[^>]{0,1024}>/gi)) {
          const tag = m[0];
          if (/\bclass\s*=\s*["'][^"']*(?:bc|barcode)[^"']*["']/i.test(tag) && !/shape-rendering\s*=\s*["']crispEdges["']/i.test(tag)) {
            pushMatch(findings, "B18", f.rel, c, m.index, "Barcode <svg> lacks shape-rendering=\"crispEdges\" anti-aliasing guard.");
          }
        }
      }

      // B19: Nominal 25.4 / 203 pitch instead of exact physical 1 / 8.0 (0.125 mm/dot)
      for (const m of c.matchAll(/\b25\.4\s*\/\s*203\b/g)) {
        pushMatch(findings, "B19", f.rel, c, m.index, "Nominal 25.4/203 (0.125123 mm) pitch causes cumulative beat-frequency drift on physical 8.0 dpmm heads.");
      }

      // B21: Unchecked Code 39 chosen before Code 128 on alphanumeric/numeric labels
      if (/\bCODE39\b/.test(c) && !/computeCode39Mod43|mod43\s*:\s*true/.test(c)) {
        const m = /(?:preferCode39|defaultSymbology\s*[:=]\s*["']CODE39["']|fallbackSymbology\s*[:=]\s*["']CODE39["']|format\s*:\s*["']CODE39["'])/i.exec(c);
        if (m) {
          pushMatch(findings, "B21", f.rel, c, m.index, "Unchecked CODE39 preferred over DP-optimal CODE128 (forces thinner bars without Mod-103 or T-distance immunity).");
        }
      }
    }

    if (isCss) {
      // B18 in CSS: barcode SVG/canvas styling missing image-rendering: pixelated / crispEdges
      for (const m of c.matchAll(/\.(?:lbl|barcode)\s+(?:svg|canvas)\s*\{[^}]*\}/gi)) {
        if (!/image-rendering\s*:\s*pixelated|shape-rendering\s*:\s*crispEdges/i.test(m[0])) {
          pushMatch(findings, "B18", f.rel, c, m.index, "Barcode CSS rule lacks shape-rendering: crispEdges / image-rendering: pixelated.");
        }
      }
      // B20 in CSS: negative margin-left subtracting quiet zone variable past frame edge
      for (const m of c.matchAll(/margin-left\s*:\s*calc\s*\([^;]*-\s*var\s*\(\s*--[a-z-]*quiet/gi)) {
        pushMatch(findings, "B20", f.rel, c, m.index, "Negative margin-left subtracting Quiet Zone clips barcode Quiet Zone past label frame.");
      }
    }

    if (isJson) {
      // B15 in JSON printer config (either key ordering)
      for (const m of c.matchAll(/"sstPresetId"\s*:\s*"gs1-sst4[^"]*"[\s\S]{0,160}"printerProfileId"\s*:\s*"toshiba-bfv4-gs-203"|"printerProfileId"\s*:\s*"toshiba-bfv4-gs-203"[\s\S]{0,160}"sstPresetId"\s*:\s*"gs1-sst4[^"]*"/g)) {
        pushMatch(findings, "B15", f.rel, c, m.index, "JSON profile pairs GS1 SST 4 with 203 dpi (8 dpmm) printer (0 integer dot candidates).");
      }
      // B02 in JSON config
      for (const m of c.matchAll(/"moduleDots"\s*:\s*(\d+\.\d+)/g)) {
        pushMatch(findings, "B02", f.rel, c, m.index, `JSON profile configures fractional moduleDots=${m[1]}.`);
      }
    }
  }

  // Build summary by severity & control ID
  const bySeverity = { P0: 0, P1: 0, P2: 0 };
  const byControl = Object.fromEntries(AUDIT_CONTROLS.map((ctrl) => [ctrl.id, 0]));
  for (const item of findings) {
    bySeverity[item.severity] = (bySeverity[item.severity] ?? 0) + 1;
    byControl[item.controlId] = (byControl[item.controlId] ?? 0) + 1;
  }

  return {
    controlsTotal: AUDIT_CONTROLS.length,
    findingsCount: findings.length,
    bySeverity,
    byControl,
    findings,
  };
}

export function auditProject(projectRoot, options = {}) {
  const scan = scanWorkspaceFiles(projectRoot, options);
  const report = auditFiles(scan.files);
  return {
    root: scan.root,
    scannedFiles: scan.files.length,
    scannedBytes: scan.totalBytes,
    skippedCount: scan.skipped.length,
    skippedByReason: scan.skippedByReason,
    unicodeFindings: scan.unicodeFindings,
    ...report,
  };
}
