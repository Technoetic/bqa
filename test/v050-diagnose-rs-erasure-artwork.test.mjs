import test from "node:test";
import assert from "node:assert/strict";
import {
  rsComputeSyndromes,
  computeUecGrade,
  rsDecodeWithErasures,
  selectModulationErasures,
  gradePrintGrowthIso15415,
  analyzeArtwork,
  qualifyExportedArtwork,
  degDeadDotOrientation,
  assessThermalOrientationRisk,
  spotlightUntrustedData,
  buildReplayCommands,
  diagnoseScanDiscrepancy,
  overlayLabelDiagnostics,
  validateAndApproveLabel,
  toGray255,
  runVisionCascade,
  BarcodeTelemetryTracker,
} from "../lib/core/index.mjs";

// Pure GF(256) RS encoder test helper supporting both QR (0x11d, fcr=0) and Data Matrix (0x12d, fcr=1)
function encodeRsBlock(data, ecCount, { poly = 0x11d, fcr = 0 } = {}) {
  const exp = new Uint8Array(512);
  const log = new Uint8Array(256);
  let x = 1;
  for (let i = 0; i < 255; i++) {
    exp[i] = x;
    log[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= poly;
  }
  for (let i = 255; i < 512; i++) exp[i] = exp[i - 255];
  const mul = (a, b) => (a === 0 || b === 0 ? 0 : exp[log[a] + log[b]]);

  // Generator polynomial g(x) = prod_{i=0..ecCount-1} (x - alpha^{fcr + i}), highest degree first
  let gen = new Uint8Array([1]);
  for (let i = 0; i < ecCount; i++) {
    const root = exp[(fcr + i) % 255];
    const next = new Uint8Array(gen.length + 1);
    for (let j = 0; j < gen.length; j++) {
      next[j] ^= gen[j];
      next[j + 1] ^= mul(gen[j], root);
    }
    gen = next;
  }

  const out = new Uint8Array(data.length + ecCount);
  out.set(data);
  for (let i = 0; i < data.length; i++) {
    const coef = out[i];
    if (coef === 0) continue;
    for (let j = 1; j < gen.length; j++) {
      out[i + j] ^= mul(gen[j], coef);
    }
  }
  out.set(data);
  return out;
}

test("RS error-and-erasure decoder proves 2x erasure recovery, mixed 2e+s recovery, UEC grading, and fail-closed rejection for QR and Data Matrix", () => {
  const configs = [
    { name: "QR (0x11d, fcr=0)", poly: 0x11d, fcr: 0, k: 16, ecCount: 10 },
    { name: "DataMatrix ECC200 (0x12d, fcr=1)", poly: 0x12d, fcr: 1, k: 12, ecCount: 12 },
  ];

  for (const cfg of configs) {
    const data = Uint8Array.from({ length: cfg.k }, (_, i) => ((i * 37 + 19) & 0xff));
    const clean = encodeRsBlock(data, cfg.ecCount, { poly: cfg.poly, fcr: cfg.fcr });

    // Clean codeword -> zero syndromes, UEC 100%, grade A (4.0)
    const syn0 = rsComputeSyndromes(clean, cfg.ecCount, { poly: cfg.poly, fcr: cfg.fcr });
    assert.ok(syn0.every((v) => v === 0), `${cfg.name} clean syndromes must be 0`);
    const dec0 = rsDecodeWithErasures(clean, cfg.ecCount, [], { poly: cfg.poly, fcr: cfg.fcr });
    assert.equal(dec0.ok, true);
    assert.equal(dec0.uec, 1);
    assert.equal(dec0.letterGrade, "A");
    assert.equal(dec0.grade, 4.0);

    // Pure unknown errors at max capacity t = ecCount / 2
    const t = cfg.ecCount / 2;
    const errOnly = clean.slice();
    for (let i = 0; i < t; i++) errOnly[i * 2] ^= (0x5a + i);
    const decErr = rsDecodeWithErasures(errOnly, cfg.ecCount, [], { poly: cfg.poly, fcr: cfg.fcr });
    assert.equal(decErr.ok, true, `${cfg.name} should correct t=${t} unknown errors`);
    assert.deepEqual(decErr.corrected, clean);
    assert.equal(decErr.errorsCorrected, t);
    assert.equal(decErr.erasuresCorrected, 0);
    assert.equal(decErr.uec, 0);
    assert.equal(decErr.letterGrade, "F");

    // 2x capacity: s = ecCount known erasures!
    const erasureOnly = clean.slice();
    const erasurePos = [];
    for (let i = 0; i < cfg.ecCount; i++) {
      const pos = i * 2;
      erasurePos.push(pos);
      erasureOnly[pos] ^= (0xa5 ^ i);
    }
    const decEra = rsDecodeWithErasures(erasureOnly, cfg.ecCount, erasurePos, { poly: cfg.poly, fcr: cfg.fcr });
    assert.equal(decEra.ok, true, `${cfg.name} should recover s=${cfg.ecCount} erasures (2x error-only capacity)`);
    assert.deepEqual(decEra.corrected, clean);
    assert.equal(decEra.errorsCorrected, 0);
    assert.equal(decEra.erasuresCorrected, cfg.ecCount);

    // Mixed: e = 2 unknown errors + s = ecCount - 4 known erasures (2e + s === ecCount)
    const mixed = clean.slice();
    const mixedErasures = [];
    for (let i = 0; i < cfg.ecCount - 4; i++) {
      mixedErasures.push(i);
      mixed[i] ^= 0x33;
    }
    mixed[cfg.k] ^= 0x77;
    mixed[cfg.k + 2] ^= 0x88;
    const decMixed = rsDecodeWithErasures(mixed, cfg.ecCount, mixedErasures, { poly: cfg.poly, fcr: cfg.fcr });
    assert.equal(decMixed.ok, true, `${cfg.name} should correct mixed 2e+s=ecCount`);
    assert.deepEqual(decMixed.corrected, clean);
    assert.equal(decMixed.errorsCorrected, 2);
    assert.equal(decMixed.erasuresCorrected, cfg.ecCount - 4);

    // Fail-closed when errors exceed capacity (t + 2 unknown errors, 0 erasures)
    const tooMany = clean.slice();
    for (let i = 0; i < t + 2; i++) tooMany[i] ^= (0x11 + i);
    const decFail = rsDecodeWithErasures(tooMany, cfg.ecCount, [], { poly: cfg.poly, fcr: cfg.fcr });
    assert.equal(decFail.ok, false, `${cfg.name} must fail closed on uncorrectable block`);
  }

  // UEC grade thresholds and selectModulationErasures
  assert.equal(computeUecGrade(0, 0, 10).letterGrade, "A");
  assert.equal(computeUecGrade(2, 0, 10).letterGrade, "B"); // UEC = 0.60
  assert.equal(computeUecGrade(3, 0, 10).letterGrade, "C"); // UEC = 0.40
  assert.equal(computeUecGrade(3, 1, 10).letterGrade, "D"); // UEC = 0.30
  assert.deepEqual(selectModulationErasures([0.8, 0.05, 0.4, 0.12, 0.02, 0.19], { maxErasures: 3, minModulation: 0.2 }), [4, 1, 3]);
});

test("ISO/IEC 15415:2024 opt-in artwork metrics, print growth grader, and 3-stage multi-scale qualification work without breaking defaults", async () => {
  assert.equal(gradePrintGrowthIso15415(0), 4.0);
  assert.ok(gradePrintGrowthIso15415(20) >= 3.0 && gradePrintGrowthIso15415(20) <= 4.0);
  assert.ok(gradePrintGrowthIso15415(-31) >= 2.0 && gradePrintGrowthIso15415(-31) <= 3.0);
  assert.ok(gradePrintGrowthIso15415(37) >= 1.0 && gradePrintGrowthIso15415(37) <= 2.0);
  assert.equal(gradePrintGrowthIso15415(75), 0.0);

  const dm = await validateAndApproveLabel({
    payload: "ISO2024-DM-TEST",
    symbology: "DATAMATRIX",
    labelSpecId: "70x50",
    printerProfileId: "toshiba-bfv4-ts-300",
    moduleDots: 4,
    renderSvg: false,
  });
  assert.equal(dm.approved, true);
  const a = dm.artifact;
  const gray = toGray255(a.bitmap);

  // Default analyzeArtwork omits iso2024
  const baseArt = analyzeArtwork({ pixels: gray, width: a.widthDots, height: a.heightDots, dotsPerMm: a.dotsPerMm, symbology: a.symbology, moduleDots: a.moduleDots });
  assert.equal("iso2024" in baseArt, false);

  // Opt-in iso2024Metrics emits PG / ANU / GNU / MOD-RM stamped predicted: true, isCertification: false
  const isoArt = analyzeArtwork({
    pixels: gray, width: a.widthDots, height: a.heightDots, dotsPerMm: a.dotsPerMm,
    symbology: a.symbology, moduleDots: a.moduleDots, iso2024Metrics: true,
  });
  assert.ok(isoArt.iso2024);
  assert.equal(isoArt.iso2024.predicted, true);
  assert.equal(isoArt.iso2024.isCertification, false);
  assert.ok(Number.isFinite(isoArt.iso2024.axialNonuniformityPct));
  assert.ok(Number.isFinite(isoArt.iso2024.gridNonuniformityPct));
  assert.ok(Number.isFinite(isoArt.iso2024.modulationReflectanceMarginPct));
  assert.ok(isoArt.iso2024.printGrowthGrade >= 0 && isoArt.iso2024.printGrowthGrade <= 4.0);

  // 3-stage multi-scale qualification (original + 50% downscale + 3x3 blur)
  const qual = await qualifyExportedArtwork({
    gray,
    width: a.widthDots,
    height: a.heightDots,
    expectedPayload: "ISO2024-DM-TEST",
    symbology: "DATAMATRIX",
    decodeFn: (frame) => runVisionCascade({ ...frame, budgetMs: 300 }),
  });
  assert.equal(qual.qualified, true);
  assert.equal(qual.misreads, 0);
  assert.equal(qual.checks.original.ok, true);
  assert.equal(qual.checks.halfScale.ok, true);
  assert.equal(qual.checks.lightBlur.ok, true);
  assert.equal(qual.isCertification, false);
});

test("degDeadDotOrientation and assessThermalOrientationRisk model picket-fence vs ladder thermal head failure physics", () => {
  const w = 10, h = 6;
  const full = new Uint8Array(w * h).fill(255);

  const pf = degDeadDotOrientation(full, w, h, { orientation: "picket_fence", deadOffsetPx: 4 });
  for (let y = 0; y < h; y++) assert.equal(pf[y * w + 4], 0);
  assert.equal(pf[0 * w + 3], 255);

  const lad = degDeadDotOrientation(full, w, h, { orientation: "ladder", deadOffsetPx: 2 });
  for (let x = 0; x < w; x++) assert.equal(lad[2 * w + x], 0);
  assert.equal(lad[1 * w + 0], 255);

  const riskHigh = assessThermalOrientationRisk({ symbology: "CODE128", moduleDots: 3, orientation: "picket_fence" });
  assert.equal(riskHigh.riskLevel, "high");
  assert.equal(riskHigh.code, "PICKET_FENCE_DEAD_DOT_RISK");

  const riskLow = assessThermalOrientationRisk({ symbology: "CODE128", moduleDots: 3, orientation: "ladder" });
  assert.equal(riskLow.riskLevel, "low");
  assert.equal(riskLow.oneDotBarWidthImpactPct, 0);

  const risk2d = assessThermalOrientationRisk({ symbology: "DATAMATRIX", moduleDots: 3, orientation: "picket_fence" });
  assert.equal(risk2d.riskLevel, "low");

  assert.throws(() => assessThermalOrientationRisk({ orientation: "diagonal" }), /INVALID_PRINT_ORIENTATION/);
});

test("spotlightUntrustedData, buildReplayCommands, diagnoseScanDiscrepancy, and overlayLabelDiagnostics enforce honesty and >=2-axis convergence", async () => {
  // Spotlighting flags hidden Unicode and control characters
  const spot = spotlightUntrustedData("payload", "010950600013435210LOT1\x1d21SN\u200B1");
  assert.equal(spot.kind, "untrusted_data");
  assert.equal(spot.hasControlChars, true);
  assert.equal(spot.hasHiddenUnicode, true);

  // 3-way replay never embeds live tokens
  const replay = buildReplayCommands("approve", { payload: "MES20261221", symbology: "CODE128", moduleDots: 3 });
  assert.ok(replay.cli.includes("--payload MES20261221"));
  assert.ok(replay.curl.includes("$BQA_SERVER_TOKEN"));
  assert.equal(replay.mcp.method, "tools/call");
  assert.equal(replay.mcp.params.name, "bqa_approve");

  // Ordinary-explanation elimination catches 203dpi SST4 + Korean IME + multi-barcode
  const explained = diagnoseScanDiscrepancy({
    symbology: "GS1_DATAMATRIX",
    printerProfileId: "toshiba-bfv4-gs-203",
    sstPresetId: "gs1-sst4-2d-mro",
    payload: "한글간섭",
    imeCorrupted: true,
    outcome: "NO_READ",
  });
  assert.ok(explained.nExplained >= 2);
  assert.equal(explained.nUnexplained, 0);
  assert.ok(explained.explainedBy.some((e) => e.code === "NO_INTEGER_DOT_CANDIDATE_FOR_PRINTER_AND_SST"));
  assert.ok(explained.explainedBy.some((e) => e.code === "HID_KOREAN_IME"));

  // Unexplained discrepancy stays explicitly marked unexplained with needsConfirmation
  const mystery = diagnoseScanDiscrepancy({
    symbology: "CODE128",
    printerProfileId: "toshiba-bfv4-ts-300",
    sstPresetId: "mes-internal-1d",
    moduleDots: 4,
    orientation: "ladder",
    payload: "MES20261221",
    outcome: "NO_READ",
  });
  assert.equal(mystery.nExplained, 0);
  assert.equal(mystery.nUnexplained, 1);
  assert.ok(mystery.needsConfirmation.length >= 1);

  // Multi-axis overlay keeps score spaces separate and emits convergence lead ONLY when >=2 axes agree
  const tracker = new BarcodeTelemetryTracker();
  for (let i = 0; i < 20; i++) {
    tracker.recordFirstAttempt({ stratumKey: "L1|P1", outcome: "PASS" });
    tracker.recordFirstAttempt({ stratumKey: "L1|P2", outcome: i < 8 ? "PASS" : "NO_READ" });
  }
  const overlay = await overlayLabelDiagnostics(
    {
      payload: "MES20261221",
      symbology: "CODE128",
      printerProfileId: "toshiba-bfv4-gs-203",
      labelSpecId: "70x30",
      moduleDots: 3,
    },
    {
      includeStress: true,
      includeArtwork: true,
      telemetry: tracker,
      historyRecords: [
        { printerProfileId: "toshiba-bfv4-gs-203", symbology: "CODE128", moduleDots: 3, outcome: "PASS" },
        { printerProfileId: "toshiba-bfv4-gs-203", symbology: "CODE128", moduleDots: 3, outcome: "MISREAD" },
      ],
      observation: { outcome: "NO_READ", predictedGrade: 4.0, isoGrade: 1.5 },
    },
  );
  assert.equal(overlay.separateScoreSpaces, true);
  assert.equal(overlay.isCertification, false);
  assert.equal(overlay.panels.length, 6);
  const spaces = new Set(overlay.panels.map((p) => p.scoreSpace));
  assert.equal(spaces.size, 6, "All 6 panels must maintain distinct scoreSpace identifiers");
  // Both print_readiness (unreliable) and telemetry_disagreement (Holm-significant drop) flagged read_rate_degradation -> >=2-axis convergence lead!
  assert.ok(overlay.leads.some((l) => l.factor === "read_rate_degradation" && l.nAxes >= 2));
  assert.ok(overlay.leads.every((l) => l.nAxes >= 2 && l.isConfirmedRootCause === false));
  assert.ok(overlay.caveats.length >= 3);
  assert.ok(overlay.discrepancy);
});
