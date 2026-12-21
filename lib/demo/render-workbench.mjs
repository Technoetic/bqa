/**
 * Self-contained Offline Interactive HTML Workbench Generator (`barcode-bqa demo --out ...`).
 * Embeds the zero-dependency browser bundle so users can test:
 * 1) Pre-Print BQA Gate (integer dot alignment, 1.5-dot block, SST 4 @ 8 dpmm block, SVG & TPCL/ZPL)
 * 2) 12-Degradation Visual Canvas Stress Lab (T-distance vs Naive vs 15-Line Angular Fan)
 * 3) Scanner Input Lab (Web Serial 0x1D framing, Korean IME Hardware Scancode Recovery, GS1 Table 7-6)
 * 4) 8-KPI Dashboard & Clopper–Pearson 95% LCL Sample Size Calculator
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildBundleSources } from "../browser/build-bundle.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..", "..");

export function renderWorkbenchHtml() {
  const iifePath = path.join(ROOT, "dist", "mes-barcode-bqa.global.js");
  const bundleCode = fs.existsSync(iifePath)
    ? fs.readFileSync(iifePath, "utf8")
    : buildBundleSources().iifeBody;

  // Prevent accidental </script> or HTML comment breakout inside embedded JS
  const safeBundle = bundleCode.replace(/<\/script/gi, "<\\/script").replace(/<!--/g, "<\\!--");

  return `<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>MES Barcode BQA — Offline Interactive Workbench</title>
<style>
  :root { --bg:#0d1117; --card:#161b22; --line:#30363d; --ink:#e6edf3; --muted:#8b949e; --accent:#2f81f7; --ok:#3fb950; --warn:#d29922; --ng:#f85149; }
  * { box-sizing:border-box; }
  body { margin:0; font:14px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI","Malgun Gothic",sans-serif; background:var(--bg); color:var(--ink); }
  header { padding:18px 24px; border-bottom:1px solid var(--line); display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:12px; background:#0b0f14; }
  header h1 { margin:0; font-size:18px; letter-spacing:-0.2px; }
  header small { color:var(--muted); display:block; font-size:12px; }
  .pill { font-size:12px; padding:3px 9px; border-radius:999px; border:1px solid var(--line); color:var(--ok); background:rgba(63,185,80,.1); }
  nav { display:flex; gap:6px; padding:12px 24px 0; border-bottom:1px solid var(--line); flex-wrap:wrap; }
  nav button { background:none; border:1px solid transparent; border-bottom:none; color:var(--muted); padding:9px 14px; cursor:pointer; border-radius:6px 6px 0 0; font-weight:600; }
  nav button.on { background:var(--card); color:var(--ink); border-color:var(--line); }
  main { max-width:1160px; margin:0 auto; padding:20px 24px 48px; }
  section.tab { display:none; }
  section.tab.on { display:block; }
  .grid2 { display:grid; grid-template-columns:repeat(auto-fit,minmax(340px,1fr)); gap:16px; }
  .card { background:var(--card); border:1px solid var(--line); border-radius:10px; padding:16px; }
  .card h2 { margin:0 0 10px; font-size:15px; }
  label { display:block; font-size:12px; color:var(--muted); margin:10px 0 4px; }
  input, select, textarea { width:100%; background:#0d1117; color:var(--ink); border:1px solid var(--line); border-radius:6px; padding:8px 10px; font:13px/1.4 Consolas,monospace; }
  .row { display:flex; gap:8px; flex-wrap:wrap; margin-top:12px; }
  .btn { background:var(--accent); color:#fff; border:none; border-radius:6px; padding:8px 14px; font-weight:600; cursor:pointer; }
  .btn.sec { background:#21262d; border:1px solid var(--line); color:var(--ink); }
  .btn.ng { background:rgba(248,81,73,.18); border:1px solid var(--ng); color:#ff9492; }
  .preview { background:#fff; color:#111; border-radius:8px; padding:14px; display:flex; align-items:center; justify-content:center; min-height:110px; overflow:auto; }
  pre { background:#0b0f14; border:1px solid var(--line); border-radius:8px; padding:10px 12px; overflow:auto; font:12px/1.45 Consolas,monospace; max-height:260px; white-space:pre-wrap; word-break:break-all; }
  table { width:100%; border-collapse:collapse; font-size:12.5px; margin-top:10px; }
  th, td { border-bottom:1px solid var(--line); padding:7px 8px; text-align:left; }
  th { color:var(--muted); font-weight:600; }
  .ok { color:var(--ok); font-weight:700; }
  .ng-t { color:var(--ng); font-weight:700; }
  .warn-t { color:var(--warn); font-weight:700; }
  canvas.stress { image-rendering:pixelated; background:#fff; border-radius:4px; max-width:100%; height:44px; }
</style>
</head>
<body>
<header>
  <div>
    <h1>MES Barcode BQA — Offline Interactive Workbench</h1>
    <small>Zero-dependency browser bundle · ISO/IEC 15416:2025 / 15415:2024 / 15417 / GS1 R26.0 · TOSHIBA B-FV4 TPCL · 3-Tier T-Distance Cascade</small>
  </div>
  <span class="pill" id="verBadge">v0.1.0 · Offline Ready</span>
</header>

<nav>
  <button type="button" class="on" data-tab="bqa">1. Pre-Print BQA &amp; TPCL</button>
  <button type="button" data-tab="deg">2. 12-Degradation &amp; Vision Lab</button>
  <button type="button" data-tab="inp">3. IME Guard &amp; Web Serial / GS1</button>
  <button type="button" data-tab="kpi">4. Clopper–Pearson &amp; 8-KPI</button>
</nav>

<main>
  <section id="tab-bqa" class="tab on">
    <div class="grid2">
      <div class="card">
        <h2>Pre-Print BQA Gate Input</h2>
        <label>Payload (Code 128 / GS1-128 — use \\x1d for FNC1 GS)</label>
        <input id="bqaPayload" value="LOT202612210001">
        <label>Symbology</label>
        <select id="bqaSym">
          <option value="CODE128">CODE128 (DP optimal Set A/B/C)</option>
          <option value="GS1_128">GS1_128 (Table 7-6 + FNC1)</option>
          <option value="CODE39">CODE39 (Mod-43)</option>
          <option value="ITF14">ITF14 (14-digit GTIN)</option>
          <option value="EAN13">EAN13 (POS 80% guard)</option>
          <option value="QR">QR Code (ISO/IEC 18004:2024)</option>
          <option value="DATAMATRIX">Data Matrix ECC200 (ISO/IEC 16022:2024)</option>
          <option value="GS1_DATAMATRIX">GS1 DataMatrix ECC200</option>
        </select>
        <label>Printer Profile (Physical dots/mm)</label>
        <select id="bqaPrinter">
          <option value="toshiba-bfv4-gs-203">TOSHIBA B-FV4 GS — 203 dpi (8.0 dpmm, 108 mm)</option>
          <option value="toshiba-bfv4-ts-300">TOSHIBA B-FV4 TS — 300 dpi (11.8 dpmm, 105.7 mm)</option>
          <option value="gs1-ref-300-12dpmm">GS1 Ref 300 dpi (12.0 dpmm)</option>
          <option value="industrial-600-24dpmm">Industrial 600 dpi (24.0 dpmm)</option>
        </select>
        <label>Label &amp; SST Preset</label>
        <div class="row" style="margin-top:0">
          <select id="bqaLabel" style="flex:1">
            <option value="70x30">70×30 mm (usable 66×26)</option>
            <option value="70x40">70×40 mm (usable 66×36)</option>
            <option value="70x50">70×50 mm (usable 66×46)</option>
            <option value="A6">A6 105×148 mm</option>
          </select>
          <select id="bqaSst" style="flex:1">
            <option value="mes-internal-1d">MES Internal 1D</option>
            <option value="mes-internal-2d-qr">MES Internal 2D (QR)</option>
            <option value="mes-internal-2d-dm">MES Internal 2D (Data Matrix)</option>
            <option value="gs1-sst1-pos-ean13">GS1 SST 1 (POS EAN-13)</option>
            <option value="gs1-sst4-2d-mro">GS1 SST 4 (0.380–0.495 mm)</option>
            <option value="gs1-sst5-logistics-128">GS1 SST 5 (Logistics 128)</option>
          </select>
        </div>
        <label>Module Dots (leave blank for auto, or try 1.5 to verify P0 block)</label>
        <input id="bqaDots" placeholder="auto (e.g. 3) or test 1.5">
        <div class="row">
          <button type="button" class="btn" id="btnApprove">Run 6-Gate Approval</button>
          <button type="button" class="btn ng" id="btnTest15">Test 1.5-dot Block</button>
          <button type="button" class="btn sec" id="btnTestSst4">Test SST 4 @ 8 dpmm</button>
        </div>
      </div>

      <div class="card">
        <h2>Approved Pixel-Exact SVG &amp; Native TPCL / ZPL</h2>
        <div id="bqaStatus" style="margin-bottom:8px;font-weight:700"></div>
        <div class="preview" id="bqaSvgBox"><span style="color:#666">Click Run 6-Gate Approval</span></div>
        <label>Approval Report &amp; Native TPCL</label>
        <pre id="bqaOut"></pre>
      </div>
    </div>
  </section>

  <section id="tab-deg" class="tab">
    <div class="card">
      <h2>12-Degradation Stress Lab — T-Distance vs Naive vs 15-Line Angular Fan Cascade</h2>
      <div class="row" style="margin-top:0">
        <input id="degPayload" value="MES20261221" style="max-width:260px">
        <button type="button" class="btn" id="btnRunDeg">Run All 13 Stress Scenarios</button>
      </div>
      <div id="degSummary" style="margin-top:10px;font-weight:600"></div>
      <table>
        <thead><tr><th>Scenario</th><th>Preview</th><th>Naive 1D</th><th>T-Distance</th><th>3-Tier Cascade (15-Line Fan)</th></tr></thead>
        <tbody id="degBody"></tbody>
      </table>
    </div>
  </section>

  <section id="tab-inp" class="tab">
    <div class="grid2">
      <div class="card">
        <h2>HID Korean IME Hardware Scancode Guard</h2>
        <label>Try typing or pasting Hangul here (IME scancodes auto-recover on hardware keyboard; pasted Hangul stripped)</label>
        <input id="imeInput" placeholder="Scan or type barcode + Enter">
        <pre id="imeLog">Ready — type or paste Hangul and press Enter.</pre>
      </div>
      <div class="card">
        <h2>Web Serial 0x1D Framing &amp; GS1 Table 7-6 Parser</h2>
        <label>Simulated Web Serial Chunks (\\x1d = GS, \\r\\n = CR/LF frame end)</label>
        <input id="gs1Input" value="]C1010950600013435210LOT009\\x1d1727123121SN00042\\r\\n">
        <div class="row">
          <button type="button" class="btn" id="btnParseGs1">Feed Serial Stream &amp; Parse</button>
          <button type="button" class="btn sec" id="btnTestWo">Test Batch vs Serial W/O</button>
        </div>
        <pre id="gs1Out"></pre>
      </div>
    </div>
  </section>

  <section id="tab-kpi" class="tab">
    <div class="card">
      <h2>Clopper–Pearson One-Sided 95% LCL Exact Binomial Sample Sizes</h2>
      <table>
        <thead><tr><th>Target FPRR</th><th>Allowed Failure (1-p)</th><th>c = 0 failures</th><th>c = 1 failure</th><th>c = 2 failures</th></tr></thead>
        <tbody id="lclBody"></tbody>
      </table>
      <h2 style="margin-top:18px">Live Custom LCL Calculator</h2>
      <div class="row">
        <input id="lclTrials" type="number" value="2995" style="max-width:160px" title="Independent first triggers">
        <input id="lclFails" type="number" value="0" style="max-width:120px" title="Observed failures">
        <button type="button" class="btn" id="btnCalcLcl">Compute 95% LCL</button>
      </div>
      <pre id="lclOut"></pre>
    </div>
  </section>
</main>

<script>${safeBundle}</script>
<script>
(function(){
  const B = window.MesBarcodeBqa;
  document.getElementById("verBadge").textContent = "v" + B.BQA_ENGINE_VERSION + " · Offline Ready";
  document.querySelectorAll("nav button").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("nav button").forEach((b) => b.classList.toggle("on", b === btn));
      document.querySelectorAll("section.tab").forEach((s) => s.classList.toggle("on", s.id === "tab-" + btn.dataset.tab));
    });
  });

  function makeBadge(cls, text) {
    const sp = document.createElement("span");
    sp.className = cls;
    sp.textContent = text;
    return sp;
  }

  function isNativeTpclSafe(data) {
    for (let i = 0; i < data.length; i++) {
      const c = data.charCodeAt(i);
      if (c === 0x1d) continue;
      if (c < 0x20 || c >= 0x7f || c === 62) return false;
    }
    return true;
  }

  async function runApprove(overrideDots, overrideSst) {
    const raw = document.getElementById("bqaPayload").value.replace(/\\\\x1d/g, "\\x1d");
    const sym = document.getElementById("bqaSym").value;
    const printer = document.getElementById("bqaPrinter").value;
    const label = document.getElementById("bqaLabel").value;
    const sst = overrideSst || document.getElementById("bqaSst").value;
    const dotsRaw = overrideDots !== undefined ? overrideDots : document.getElementById("bqaDots").value.trim();
    const moduleDots = dotsRaw ? Number(dotsRaw) : null;
    const is2d = sym === "QR" || sym === "DATAMATRIX" || sym === "GS1_DATAMATRIX";
    const effSst = overrideSst || (is2d && sst === "mes-internal-1d" ? (sym === "QR" ? "mes-internal-2d-qr" : "mes-internal-2d-dm") : sst);
    const res = await B.validateAndApproveLabel({ payload: raw, symbology: sym, printerProfileId: printer, labelSpecId: label, sstPresetId: effSst, moduleDots, renderSvg: true, renderPng: true });
    const st = document.getElementById("bqaStatus");
    const box = document.getElementById("bqaSvgBox");
    if (res.approved) {
      st.replaceChildren(
        makeBadge("ok", "APPROVED"),
        document.createTextNode(" — " + res.artifact.symbology + " X=" + res.artifact.xMm + " mm (" + res.artifact.moduleDots + " dots), " + res.artifact.widthMm + "×" + res.artifact.heightMm + " mm, SHA-256 " + res.artifact.sha256.slice(0, 16) + "..."),
      );
      const parsedSvg = new DOMParser().parseFromString(res.artifact.svg, "image/svg+xml").documentElement;
      box.replaceChildren(document.importNode(parsedSvg, true));
      const lbl = B.getLabelSpec(label);
      const isC128 = sym === "CODE128" || sym === "GS1_128";
      let tpcl = "";
      let tpclFormat = "NATIVE";
      try {
        if ((isC128 || is2d) && isNativeTpclSafe(raw)) {
          tpcl = is2d
            ? B.buildTpcl2dLabel({ symbology: sym, pitchMm: lbl.heightMm + 3, printWidthMm: lbl.widthMm, printHeightMm: lbl.heightMm, cellDots: res.artifact.moduleDots, data: raw })
            : B.buildTpclLabel({ pitchMm: lbl.heightMm + 3, printWidthMm: lbl.widthMm, printHeightMm: lbl.heightMm, narrowDots: res.artifact.moduleDots, heightTenthMm: 130, data: raw });
        } else {
          const gfx = B.buildTpclGraphicDotmap({ bitmap: res.artifact.bitmap, widthDots: res.artifact.widthDots, heightDots: res.artifact.heightDots, pitchMm: lbl.heightMm + 3, printWidthMm: lbl.widthMm, printHeightMm: lbl.heightMm });
          tpcl = gfx.packet;
          tpclFormat = "SG_DOTMAP";
        }
      } catch (e) {
        tpcl = "[TPCL_ERROR: " + e.message + "]";
        tpclFormat = "ERROR";
      }
      document.getElementById("bqaOut").textContent = JSON.stringify({ approved: true, symbology: res.artifact.symbology, profileVersion: res.profileVersion, decoders: res.decoderVersions, xMm: res.artifact.xMm, sha256: res.artifact.sha256, pngBytesApprox: res.artifact.pngDataUrl ? res.artifact.pngDataUrl.length : 0, tpclFormat, tpclEscaped: JSON.stringify(tpcl) }, null, 2);
    } else {
      st.replaceChildren(makeBadge("ng-t", "BLOCKED"), document.createTextNode(" — " + res.reasonCodes.join(", ")));
      box.replaceChildren(makeBadge("ng-t", "Blocked by BQA Pre-Print Gate"));
      document.getElementById("bqaOut").textContent = JSON.stringify(res, null, 2);
    }
  }
  document.getElementById("btnApprove").addEventListener("click", () => runApprove());
  document.getElementById("btnTest15").addEventListener("click", () => { document.getElementById("bqaDots").value = "1.5"; runApprove("1.5"); });
  document.getElementById("btnTestSst4").addEventListener("click", () => { document.getElementById("bqaPrinter").value = "toshiba-bfv4-gs-203"; document.getElementById("bqaSst").value = "gs1-sst4-2d-mro"; document.getElementById("bqaDots").value = ""; runApprove("", "gs1-sst4-2d-mro"); });
  runApprove();

  // Tab 2: 12-Degradation Lab
  async function runDeg() {
    const payload = document.getElementById("degPayload").value.trim() || "MES20261221";
    const res = await B.validateAndApproveLabel({ payload, symbology: "CODE128", printerProfileId: "toshiba-bfv4-gs-203", labelSpecId: "70x30", sstPresetId: "mes-internal-1d", moduleDots: 3, renderSvg: false });
    if (!res.approved) { document.getElementById("degSummary").textContent = "Approval failed: " + res.reasonCodes.join(", "); return; }
    const { bitmap, widthDots: w, heightDots: h } = res.artifact;
    const suite = B.buildDegradationSuite(bitmap, w, h);
    const tb = document.getElementById("degBody");
    tb.replaceChildren();
    let nOk = 0, tOk = 0, cOk = 0, mis = 0;
    for (const item of suite) {
      const rN = B.decodeCode128Naive(item.image, w, h);
      const rT = B.decodeCode128TDistance(item.image, w, h, { strictQuietZone: true });
      const rC = await B.runVisionCascade({ gray: item.image, width: w, height: h, invertLuminance: false, minAgreement: 1 });
      const makeOutcomeCell = (r, suffix = "") => {
        const td = document.createElement("td");
        if (!r || !r.text) {
          td.appendChild(makeBadge("warn-t", "NO_READ"));
        } else if (r.text === payload) {
          td.appendChild(makeBadge("ok", "OK"));
        } else {
          mis++;
          td.appendChild(makeBadge("ng-t", "MISREAD"));
        }
        if (suffix) td.appendChild(document.createTextNode(suffix));
        return td;
      };
      if (rN?.text === payload) nOk++;
      if (rT?.text === payload) tOk++;
      if (rC?.ok && rC.text === payload) cOk++;
      const tr = document.createElement("tr");
      const tdName = document.createElement("td");
      tdName.textContent = item.label;
      const tdPrev = document.createElement("td");
      const cv = document.createElement("canvas");
      cv.className = "stress"; cv.width = w; cv.height = h;
      const ctx = cv.getContext("2d");
      const id = ctx.createImageData(w, h);
      for (let i = 0; i < item.image.length; i++) {
        const lum = 255 - item.image[i];
        id.data[i * 4] = lum; id.data[i * 4 + 1] = lum; id.data[i * 4 + 2] = lum; id.data[i * 4 + 3] = 255;
      }
      ctx.putImageData(id, 0, 0);
      tdPrev.appendChild(cv);
      tr.append(tdName, tdPrev, makeOutcomeCell(rN), makeOutcomeCell(rT), makeOutcomeCell(rC, rC?.ok ? " (T" + rC.tier + ")" : ""));
      tb.appendChild(tr);
    }
    document.getElementById("degSummary").textContent = "Naive: " + nOk + "/" + suite.length + " · T-Distance: " + tOk + "/" + suite.length + " · 3-Tier Cascade (15-Line Fan): " + cOk + "/" + suite.length + " · Misreads: " + mis;
  }
  document.getElementById("btnRunDeg").addEventListener("click", runDeg);

  // Tab 3: IME & Web Serial / GS1
  const imeLog = document.getElementById("imeLog");
  const appendIme = (msg) => { imeLog.textContent = msg + "\\n" + imeLog.textContent; };
  B.attachScanInput(document.getElementById("imeInput"), {
    clearOnSubmit: true,
    onDiagnostic: (d) => appendIme("[DIAG] " + JSON.stringify(d)),
    onScan: (ev) => appendIme("[SCAN] " + JSON.stringify(ev)),
  });

  document.getElementById("btnParseGs1").addEventListener("click", () => {
    const raw = document.getElementById("gs1Input").value.replace(/\\\\x1d/g, "\\x1d").replace(/\\\\r/g, "\\r").replace(/\\\\n/g, "\\n");
    const frames = [];
    const ctrl = new B.ScannerInputController({ onFrame: (f) => frames.push(f) });
    // Feed in 2 split chunks across 0x1D to verify NO premature flush!
    const mid = Math.max(1, raw.indexOf("\\x1d") + 1);
    ctrl.feedSerialChunk(raw.slice(0, mid));
    const afterFirstChunk = frames.length;
    ctrl.feedSerialChunk(raw.slice(mid));
    const parsed = frames.map((f) => ({ frame: f, parsed: B.parseMesBarcodePayload(f.raw) }));
    document.getElementById("gs1Out").textContent = JSON.stringify({ framesAfter0x1dChunk: afterFirstChunk, results: parsed }, null, 2);
  });
  document.getElementById("btnTestWo").addEventListener("click", () => {
    document.getElementById("gs1Out").textContent = JSON.stringify({
      batchWoBlocked: B.parseMesBarcodePayload("W1-261221-0001"),
      serialWoAccepted: B.parseMesBarcodePayload("W1-261221-0001-1"),
      componentLabel: B.parseMesBarcodePayload("LOT20261221A_00123456_SN9901"),
    }, null, 2);
  });

  // Tab 4: Clopper-Pearson Table
  const lclBody = document.getElementById("lclBody");
  for (const rate of [0.99, 0.999, 0.9999, 0.99999]) {
    const tr = document.createElement("tr");
    const cells = [
      (rate * 100).toFixed(rate >= 0.9999 ? (rate >= 0.99999 ? 3 : 2) : 1) + "%",
      ((1 - rate) * 100).toFixed(3) + "%",
      B.clopperPearsonMinSamples(rate, 0).toLocaleString(),
      B.clopperPearsonMinSamples(rate, 1).toLocaleString(),
      B.clopperPearsonMinSamples(rate, 2).toLocaleString(),
    ];
    cells.forEach((txt, idx) => {
      const td = document.createElement("td");
      if (idx === 0) {
        const b = document.createElement("b");
        b.textContent = txt;
        td.appendChild(b);
      } else {
        td.textContent = txt;
      }
      tr.appendChild(td);
    });
    lclBody.appendChild(tr);
  }
  function calcLcl() {
    const n = Number(document.getElementById("lclTrials").value);
    const f = Number(document.getElementById("lclFails").value);
    const lcl = B.clopperPearsonLowerBound(n, f, 0.05);
    document.getElementById("lclOut").textContent = JSON.stringify({ trials: n, failures: f, observedRate: Number(((n - f) / n).toFixed(6)), oneSided95Lcl: lcl }, null, 2);
  }
  document.getElementById("btnCalcLcl").addEventListener("click", calcLcl);
  calcLcl();
})();
</script>
</body>
</html>
`;
}
