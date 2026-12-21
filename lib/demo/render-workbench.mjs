/**
 * Self-contained Offline Interactive HTML Workbench Generator (`barcode-bqa demo --out ...`).
 * Embeds the browser bundle, WASM and notices for offline use.
 * 1) Pre-Print BQA Gate (integer dot alignment, 1.5-dot block, SST 4 @ 8 dpmm block, SVG & TPCL/ZPL)
 * 2) 13 simulated defects and an offline photo comparison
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
<title>MES Barcode BQA · 오프라인 바코드 품질 검사</title>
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
  header h1 span { font-weight:400;color:#aac0d3;margin-left:.55em; }
  header small, label, p, th, nav button { color:#b3c2d2; }
  main { max-width:1220px; }
  .grid2 { grid-template-columns:repeat(auto-fit,minmax(min(100%,380px),1fr)); }
  .fields > div { flex:1;min-width:96px; }
  .card, select { min-width:0; }
  .btn, nav button { min-height:42px; font-size:14px; }
  .btn:not(.sec):not(.ng) { background:#185bc4; }
  .btn:disabled { opacity:.5;cursor:default; }
  :focus-visible { outline:3px solid #64d5f4; outline-offset:2px; }
  details, .score { margin-top:16px; }
  summary { cursor:pointer; color:#a4c6ff; }
  .score { color:#c8d9ec; font-weight:600; font-variant-numeric:tabular-nums; }
  nav button.on { border-top:2px solid #70dfca; }
  .tablebox, .card, .preview { overflow:auto; }
  .preview { margin-top:14px; min-height:175px; }
  .preview { justify-content:flex-start; }
  .preview svg { flex:none; margin:auto; }
  .preview:empty { justify-content:center; }
  .row.fields { margin-top:0; }
  .commission { font-size:16px;white-space:pre-wrap; }
  .callout { padding:15px 18px; border-left:3px solid #56c7b2; background:#15252b; border-radius:4px; color:#cdebe9; }
  #bqaScore { white-space:normal;line-height:1.8; }
  .tablebox td { font-variant-numeric:tabular-nums; }
  .row select { flex-basis:140px; }
  .preview:empty { background:#0b0f14; border:1px dashed #405065; }
  .preview:empty:after { content:"표시할 승인 라벨이 없습니다.";color:#a9b9c6; }
  .preview[data-bqa-state=pending]:after { content:"검사 중…"; }
  #bqaStatus { overflow-wrap:anywhere; }
  #matchPhoto { width:auto; }
  canvas.stress { height:auto;max-height:92px;object-fit:contain; }
  @media (max-width:640px) { main,header { padding:14px; } nav { padding:8px;gap:0; }
    nav button { padding:6px 8px; } .card { padding:12px; } header h1 span { display:block;margin:0; } }
  @media print { body { display:none; } }
</style>
</head>
<body>
<header>
  <div>
    <h1>MES Barcode BQA <span>바코드 품질 검사</span></h1>
    <small>승인된 디지털 원본과 현장 라벨을 대조합니다. 파일은 현재 브라우저에서만 처리됩니다.</small>
  </div>
  <span class="pill" id="verBadge">오프라인</span>
</header>
<nav aria-label="검사 도구">
  <button type="button" class="on" data-tab="bqa">01  인쇄 전 검사</button>
  <button type="button" data-tab="deg">02  손상 모의시험</button>
  <button type="button" data-tab="photo">03  라벨 사진 판독</button>
  <button type="button" data-tab="inp">04  스캐너 입력</button>
  <button type="button" data-tab="kpi">05  첫 판독률</button>
</nav>

<main>
  <section id="tab-bqa" class="tab on">
    <div class="grid2">
      <div class="card">
        <h2>라벨 설정</h2>
        <label for="bqaPayload">인쇄할 원문 · GS1 구분자는 \\x1d로 입력</label>
        <input id="bqaPayload" value="LOT202612210001" spellcheck="false" autocomplete="off">
        <label for="bqaSym">바코드 형식</label>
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
        <label for="bqaPrinter">프린터와 헤드 해상도</label>
        <select id="bqaPrinter">
          <option value="toshiba-bfv4-gs-203">TOSHIBA B-FV4 GS — 203 dpi (8.0 dpmm, 108 mm)</option>
          <option value="toshiba-bfv4-ts-300">TOSHIBA B-FV4 TS — 300 dpi (11.8 dpmm, 105.7 mm)</option>
          <option value="gs1-ref-300-12dpmm">GS1 Ref 300 dpi (12.0 dpmm)</option>
          <option value="industrial-600-24dpmm">Industrial 600 dpi (24.0 dpmm)</option>
        </select>
        <label for="bqaLabel">라벨 규격과 적용 기준</label>
        <div class="row" style="margin-top:0">
          <select id="bqaLabel" style="flex:1">
            <option value="70x30">70×30 mm (usable 66×26)</option>
            <option value="70x40">70×40 mm (usable 66×36)</option>
            <option value="70x50">70×50 mm (usable 66×46)</option>
            <option value="A6">A6 105×148 mm</option>
          </select>
          <select id="bqaSst" style="flex:1" aria-label="적용 기준">
            <option value="">형식에 맞게 선택</option>
            <option value="mes-internal-1d">MES Internal 1D</option>
            <option value="mes-internal-2d-qr">MES Internal 2D (QR)</option>
            <option value="mes-internal-2d-dm">MES Internal 2D (Data Matrix)</option>
            <option value="gs1-sst1-pos-ean13">GS1 SST 1 (POS EAN-13)</option>
            <option value="gs1-sst4-2d-mro">GS1 SST 4 (0.380–0.495 mm)</option>
            <option value="gs1-sst5-logistics-128">GS1 SST 5 (Logistics 128)</option>
          </select>
        </div>
        <div class="row fields">
          <div><label for="bqaDots">모듈당 도트</label>
            <input id="bqaDots" inputmode="decimal" placeholder="자동"></div>
          <div><label for="bqaEcc">QR 오류 정정</label>
            <select id="bqaEcc"><option>L</option><option selected>M</option><option>Q</option><option>H</option></select></div>
          <div><label for="bqaLimit">허용 미판독 수</label>
            <input id="bqaLimit" type="number" min="0" max="13" placeholder="제한 없음"></div>
        </div>
        <div class="row">
          <button type="button" class="btn" id="btnApprove">인쇄 전 검사</button>
          <button type="button" class="btn sec" id="btnPlan">도트별 비교</button>
          <button type="button" class="btn sec" id="btnSample">선택한 형식의 예제</button>
        </div>
        <div id="pitchPlan" class="tablebox" role="status"></div>
        <details><summary>차단 동작 시험</summary><div class="row">
          <button type="button" class="btn ng" id="btnTest15">1.5도트</button>
          <button type="button" class="btn sec" id="btnTestSst4">SST 4 · 8 dots/mm</button>
        </div></details>
      </div>
      <div class="card">
        <h2>승인 결과</h2>
        <div id="bqaStatus" role="status"></div>
        <div class="preview" id="bqaSvgBox"></div>
        <div id="bqaScore" class="score"></div>
        <div class="row">
          <button type="button" class="btn" id="btnUseImage" disabled>13개 결과 보기</button>
          <button type="button" class="btn sec" id="btnPng" disabled>1비트 PNG</button>
          <button type="button" class="btn sec" id="btnSvg" disabled>SVG</button>
        </div>
        <p>PNG는 바코드만 담습니다. 표시 문구가 있는 SVG는 문구의 높이까지 검사합니다. 손상 시험의 오독은 1건부터 발행을 차단합니다.</p>
        <details><summary>검사 기록과 TPCL · ZPL 명령 미리보기</summary><pre id="bqaOut"></pre></details>
      </div>
    </div>
    <p class="callout">이 도구는 실물 인쇄 품질 등급을 측정하지 않습니다. 현장 판독률은 실제 프린터와 스캐너로 별도 측정하세요.</p>
  </section>
  <section id="tab-deg" class="tab">
    <div class="card">
      <h2>13개 손상 조건별 실제 판독 결과</h2>
      <p>잉크 번짐, 프린터 헤드 결손, 빛 반사 등을 합성해 원문과 대조합니다. 아래에서 새로 실행하면 A6 · 203 dpi 조건을 사용합니다.</p>
      <div class="row">
        <select id="degSym" aria-label="시험 형식" style="max-width:260px"></select>
        <input id="degPayload" aria-label="시험 원문" value="MES20261221" style="max-width:220px">
        <input id="degDots" inputmode="numeric" aria-label="모듈당 도트" placeholder="자동" style="max-width:86px">
        <button type="button" class="btn" id="btnRunDeg">13개 조건 시험</button>
      </div>
      <div id="degSummary" role="status" class="score"></div>
      <div class="tablebox"><table>
        <thead><tr><th>손상 조건</th><th>시험 이미지</th><th>결과</th><th>판독기 · 보정 방식</th></tr></thead>
        <tbody id="degBody"></tbody>
      </table></div>
    </div>
  </section>
  <section id="tab-photo" class="tab">
    <div class="card">
      <h2>라벨 한 장 대조</h2>
      <p>바코드와 주변 여백이 모두 보이는 사진을 고르세요. PNG, JPEG, WebP 파일을 16 MiB까지 읽습니다. 사진은 서버로 전송하지 않습니다.</p>
      <label for="matchPhoto"><input type="checkbox" id="matchPhoto" checked> 인쇄 전 검사에서 승인한 형식과 원문 바이트까지 대조</label>
      <label for="photoFile">라벨 사진</label>
      <input type="file" id="photoFile" accept="image/jpeg,image/png,image/webp">
      <div class="row"><button type="button" class="btn sec" id="btnPhotoSample">승인된 PNG로 연습</button></div>
      <pre id="photoOut" role="status">사진을 선택하세요.</pre>
    </div>
  </section>

  <section id="tab-inp" class="tab">
    <div class="grid2">
      <div class="card">
        <h2>키보드 방식 스캐너 · 한글 입력 보호</h2>
        <label for="imeInput">스캔 후 Enter를 입력하세요. 중간에 입력이 끊기면 진단 결과가 표시됩니다.</label>
        <input id="imeInput" placeholder="바코드 입력 후 Enter" autocomplete="off">
        <pre id="imeLog">스캔 대기 중</pre>
      </div>
      <div class="card">
        <h2>시리얼 입력 모의시험 · GS1 구분자</h2>
        <label for="gs1Input">원시 데이터 · \\x1d는 GS, \\r\\n은 프레임의 끝</label>
        <input id="gs1Input" value="]C1010950600013435210LOT009\\x1d1727123121SN00042\\r\\n">
        <div class="row">
          <button type="button" class="btn" id="btnParseGs1">시리얼 데이터 해석</button>
          <button type="button" class="btn sec" id="btnTestWo">W/O 순번 비교</button>
        </div>
        <pre id="gs1Out"></pre>
      </div>
    </div>
  </section>

  <section id="tab-kpi" class="tab">
    <div class="card">
      <h2>첫 판독률의 단측 95% 신뢰하한 · Clopper–Pearson</h2>
      <p>동일 조건에서 독립적으로 관찰한 첫 시도만 집계하세요. 미판독과 오독은 실패에 포함합니다. 재시도와 네트워크 중복 요청은 제외합니다.</p>
      <div class="tablebox"><table>
        <thead><tr><th>목표 첫 판독률</th><th>허용 실패율</th><th>실패 0건</th><th>실패 1건</th><th>실패 2건</th></tr></thead>
        <tbody id="lclBody"></tbody>
      </table></div>
      <h2 style="margin-top:18px">실측값 계산 · 전체 첫 시도 수와 실패 수</h2>
      <div class="row">
        <div><label for="lclTrials">전체 첫 시도 수</label><input id="lclTrials" type="number" min="1" value="2995" style="max-width:160px"></div>
        <div><label for="lclFails">실패 수</label><input id="lclFails" type="number" min="0" value="0" style="max-width:120px"></div>
        <button type="button" class="btn" id="btnCalcLcl" style="align-self:end">신뢰하한 계산</button>
      </div>
      <pre class="commission" id="lclOut" role="status"></pre>
    </div>
  </section>
</main>

<script>${safeBundle}</script>
<script>
(function(){
  const B = window.MesBarcodeBqa;
  document.getElementById("verBadge").textContent = "v" + B.BQA_ENGINE_VERSION + " · 오프라인";
  document.querySelectorAll("nav button").forEach((btn) => {
    btn.setAttribute("aria-pressed",String(btn.classList.contains("on")));
    btn.setAttribute("aria-controls","tab-"+btn.dataset.tab);
    btn.addEventListener("click", () => {
      document.querySelectorAll("nav button").forEach((b) => {
        b.classList.toggle("on", b === btn);
        b.setAttribute("aria-pressed",String(b===btn));
      });
      document.querySelectorAll("section.tab").forEach((s) => s.classList.toggle("on", s.id === "tab-" + btn.dataset.tab));
    });
  });

  function makeBadge(cls, text) {
    const sp = document.createElement("span");
    sp.className = cls;
    sp.textContent = text;
    return sp;
  }

  const $ = id => document.getElementById(id);
  const samples = {
    CODE128:"LOT-007", GS1_128:"0109506000134352", CODE39:"AX-01",
    ITF14:"09506000134352", EAN13:"4006381333931", QR:"생산-01",
    DATAMATRIX:"DM-100", GS1_DATAMATRIX:"010950600013435210A\\x1d21B",
  };
  const payloadValue = id => $(id).value.replace(/\\\\x1d/ig, "\\x1d");
  const plugins = B.installMesBarcodePlugin();
  const box = $("bqaSvgBox");
  let current = null, seq = 0, photoSeq = 0;
  const enabled = value => {
    for (const id of ["btnPng","btnSvg","btnUseImage"]) $(id).disabled = !value;
  };
  function invalidate() {
    seq++;
    current = null;
    enabled(false);
    B.invalidatePrintTarget(box);
    $("bqaStatus").textContent = "조건 변경 · 다시 검사하세요.";
    $("bqaOut").textContent = "";
    $("bqaScore").textContent = "";
    $("pitchPlan").replaceChildren();
    $("photoOut").textContent = "";
    $("photoFile").value = "";
    photoSeq++;
  }
  function report(stress) {
    return "일치 " + stress.cascadePassed + " / " + stress.totalCases +
      "   ·   미판독 " + stress.noReads + "   ·   오독 " + stress.misreads;
  }
  function selectedOptions() {
    return {
      symbology:$("bqaSym").value, printerProfileId:$("bqaPrinter").value,
      labelSpecId:$("bqaLabel").value, sstPresetId:$("bqaSst").value || null,
      qrEcc:$("bqaEcc").value,
      maxNoReads:$("bqaLimit").value === "" ? null : Number($("bqaLimit").value),
    };
  }
  $("btnPlan").addEventListener("click",async()=>{
    invalidate();
    const run=seq;
    if (!$("bqaLimit").reportValidity()) return;
    $("bqaStatus").textContent="허용 도트별 손상 시험 중…";
    const plan=await B.recommendLabelPitch({...selectedOptions(),payload:payloadValue("bqaPayload")});
    if (run !== seq) return;
    const table=document.createElement("table");
    const header=table.createTHead().insertRow();
    for(const title of ["도트","X (mm)","일치","미판독","오독","판정"]) {
      const th=document.createElement("th");
      th.textContent=title;
      header.append(th);
    }
    const body=table.createTBody();
    for(const c of plan.candidates) {
      const tr=body.insertRow();
      const pick=c.moduleDots === plan.recommendedModuleDots;
      if(pick) tr.classList.add("ok");
      for(const value of [c.moduleDots,c.xMm,c.correct,c.noReads,c.misreads,pick?"추천":c.eligible?"사용 가능":"차단"]) {
        tr.insertCell().textContent=value ?? "—";
      }
      tr.title=c.reasonCodes.join(", ");
    }
    if (plan.recommendedModuleDots) {
      $("bqaDots").value=String(plan.recommendedModuleDots);
      runApprove();
    } else {
      $("bqaStatus").textContent="추천 가능한 설정 없음 · "+plan.reasonCodes.join(", ");
    }
    $("pitchPlan").append(table);
  });
  async function runApprove() {
    invalidate();
    const run = seq;
    if (!$("bqaLimit").reportValidity()) return;
    const status = $("bqaStatus");
    status.textContent = "원본과 13개 변형 검사 중…";
    try {
      const dots = $("bqaDots").value.trim();
      const result = await B.renderApprovedSvg(box, payloadValue("bqaPayload"), {
        ...selectedOptions(), moduleDots:dots ? Number(dots) : null,
        runDegradations:true,
      });
      if (run !== seq) return;
      if (result.stressProfile) $("bqaScore").textContent = report(result.stressProfile);
      if (!result.approved) {
        status.replaceChildren(makeBadge("ng-t","승인 차단")," · " + result.reasonCodes.join(", "));
        $("bqaOut").textContent = JSON.stringify(result,null,2);
        return;
      }
      const job = plugins.printJobForTarget(box,result,{emitZpl:true});
      const a = result.artifact;
      status.replaceChildren(makeBadge("ok","디지털 원본 승인"), " · " + a.symbology +
        " · " + a.moduleDots + " dots · X " + a.xMm + " mm · " + a.widthMm + " × " + a.heightMm + " mm");
      $("bqaOut").textContent = JSON.stringify({
        printer:a.printerProfileId, decoders:result.decoderVersions, sha256:a.sha256,
        tpclFormat:job.tpclFormat,zplFormat:job.zplFormat,tpclHri:job.tpclHri,zplHri:job.zplHri,
        tpclPreview:job.tpcl.slice(0,220),zplPreview:job.zpl.slice(0,220),
        stress:result.stressProfile,
      },null,2);
      current = result;
      enabled(true);
    } catch (e) {
      if (run === seq) {
        invalidate();
        status.textContent = "검사 중단 · " + e.message;
      }
    }
  }
  $("tab-bqa").querySelectorAll("input,select").forEach(el=>el.addEventListener("input",invalidate));
  $("btnApprove").addEventListener("click",runApprove);
  $("btnSample").addEventListener("click",()=>{
    $("bqaPayload").value = samples[$("bqaSym").value];
    $("bqaSst").value = $("bqaDots").value = $("bqaLimit").value = "";
    runApprove();
  });
  $("btnTest15").addEventListener("click",()=>{ $("bqaDots").value="1.5"; runApprove(); });
  $("btnTestSst4").addEventListener("click",()=>{
    $("bqaPrinter").value="toshiba-bfv4-gs-203";
    $("bqaSst").value="gs1-sst4-2d-mro";
    $("bqaSym").value="GS1_DATAMATRIX";
    $("bqaPayload").value=samples.GS1_DATAMATRIX;
    $("bqaDots").value="";
    runApprove();
  });
  function currentImage(type) {
    if (!B.isApprovedPrintTarget(box,current)) throw new Error("PRINT_TARGET_STALE");
    const a=current.artifact;
    if (type==="svg") return new Blob([a.svg],{type:"image/svg+xml"});
    const data=B.encode1BitPngDataUrl(a.bitmap,a.widthDots,a.heightDots,{dotsPerMm:a.dotsPerMm});
    return new Blob([Uint8Array.from(atob(data.split(",")[1]),c=>c.charCodeAt(0))],{type:"image/png"});
  }
  for (const type of ["png","svg"]) {
    $("btn"+(type==="png"?"Png":"Svg")).addEventListener("click",()=>{
      const url=URL.createObjectURL(currentImage(type));
      const link=document.createElement("a");
      link.href=url;
      link.download="label-"+current.artifact.sha256.slice(0,12)+"."+type;
      link.click();
      setTimeout(()=>URL.revokeObjectURL(url),1000);
    });
  }
  const activate = name => document.querySelector('button[data-tab="'+name+'"]').click();
  $("btnUseImage").addEventListener("click",()=>{
    if (!B.isApprovedPrintTarget(box,current)) return;
    $("degSym").value=current.artifact.symbology;
    $("degPayload").value=$("bqaPayload").value;
    $("degDots").value=String(current.artifact.moduleDots);
    activate("deg");
    showStress(current);
  });
  runApprove();

  let degSeq=0;
  $("degSym").replaceChildren(...Array.from($("bqaSym").options,opt=>opt.cloneNode(true)));
  const clearStress = () => {
    degSeq++;
    $("degBody").replaceChildren();
    $("degSummary").textContent="조건을 선택하고 검사를 실행하세요.";
  };
  $("degSym").addEventListener("change",()=>{ $("degPayload").value=samples[$("degSym").value]; clearStress(); });
  ["degPayload","degDots"].forEach(id=>$(id).addEventListener("input",clearStress));
  function showStress(result) {
    clearStress();
    const a=result.artifact;
    const suite=B.buildDegradationSuite(a.bitmap,a.widthDots,a.heightDots);
    $("degSummary").textContent=a.symbology+" · "+a.moduleDots+" dots · "+report(result.stressProfile);
    for(const [i,item] of suite.entries()) {
      const outcome=result.stressProfile.results[i];
      const tr=$("degBody").insertRow();
      tr.insertCell().textContent=item.label;
      const cv=document.createElement("canvas");
      cv.className="stress";
      cv.width=a.widthDots; cv.height=a.heightDots;
      const ctx=cv.getContext("2d");
      const img=ctx.createImageData(cv.width,cv.height);
      for (let p=0;p<item.image.length;p++) {
        const lum=255-item.image[p];
        img.data[4*p]=img.data[4*p+1]=img.data[4*p+2]=lum;
        img.data[4*p+3]=255;
      }
      ctx.putImageData(img,0,0);
      tr.insertCell().appendChild(cv);
      const cls={OK:"ok",NO_READ:"warn-t",MISREAD:"ng-t"}[outcome.verdict];
      const text={OK:"일치",NO_READ:"미판독",MISREAD:"오독"}[outcome.verdict];
      tr.insertCell().append(makeBadge(cls,text));
      tr.insertCell().textContent=(outcome.decoder || outcome.code || "—")+(outcome.recovery ? " · "+outcome.recovery : "");
    }
  }
  $("btnRunDeg").addEventListener("click",async()=>{
    clearStress();
    const run=degSeq;
    $("degSummary").textContent="13개 변형 검사 중…";
    const input=$("degDots").value.trim();
    const result=await B.validateAndApproveLabel({
      payload:payloadValue("degPayload"),symbology:$("degSym").value,labelSpecId:"A6",
      moduleDots:input ? Number(input) : null,renderSvg:false,runDegradations:true,
    });
    if (run !== degSeq) return;
    if (result.approved) showStress(result);
    else $("degSummary").textContent="검사 중단 · "+result.reasonCodes.join(", ");
  });

  async function checkPhoto(file) {
    const id=++photoSeq;
    $("photoOut").textContent="사진 판독 중…";
    try {
      const approval = $("matchPhoto").checked ? current : null;
      if ($("matchPhoto").checked && !B.isApprovedPrintTarget(box,approval)) {
        throw new Error("먼저 인쇄 검사에서 기준 라벨을 승인하세요.");
      }
      const hit=await B.readBarcodePhoto(file,{approval});
      if (photoSeq!==id) return;
      const msg=hit.ok ? (hit.verified?"승인 원문과 일치":"판독 완료 · 원문 미대조") :
        ({NO_READ:"미판독",LABEL_MISMATCH:"승인 원문과 불일치",AMBIGUOUS_MULTI_BARCODE:"바코드가 여러 개입니다."}[hit.code] || hit.code);
      $("photoOut").textContent=msg+(hit.ok?"\\n"+JSON.stringify({kind:hit.kind,text:hit.text,
        decoder:hit.decoder,recovery:hit.recovery||null},null,2):"");
    } catch(e) {
      if (photoSeq===id) $("photoOut").textContent="판독 중단 · "+e.message;
    }
  }
  $("photoFile").addEventListener("change",e=>{
    if(e.target.files[0]) checkPhoto(e.target.files[0]);
  });
  $("matchPhoto").addEventListener("change",()=>{
    photoSeq++;
    $("photoOut").textContent="";
    $("photoFile").value="";
  });
  $("btnPhotoSample").addEventListener("click",()=>{
    if (B.isApprovedPrintTarget(box,current)) checkPhoto(currentImage("png"));
    else $("photoOut").textContent="먼저 인쇄 검사에서 기준 라벨을 승인하세요.";
  });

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
    const parsed = frames.map((f) => ({ frame: f, parsed: B.parseMesBarcodePayload(f.raw,{source:"serial"}) }));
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
    if (!$("lclFails").value || !Number.isSafeInteger(n) || !Number.isSafeInteger(f) || n<1 || f<0 || f>n) {
      $("lclOut").textContent="첫 시도 수는 1 이상, 실패 수는 0부터 전체 시도 수 사이의 정수를 입력하세요.";
      return;
    }
    const lcl = B.clopperPearsonLowerBound(n, f, 0.05);
    $("lclOut").textContent = "첫 시도 " + n.toLocaleString() + "건 중 성공 " + (n-f).toLocaleString() + "건" +
      "\\n관측 첫 판독률  " + (100*(n-f)/n).toFixed(4) + "%  ·  단측 95% 신뢰하한  " + (100*lcl).toFixed(4) + "%";
  }
  document.getElementById("btnCalcLcl").addEventListener("click", calcLcl);
  for(const id of ["lclFails","lclTrials"]) $(id).addEventListener("input",calcLcl);
  calcLcl();
})();
</script>
</body>
</html>
`;
}
