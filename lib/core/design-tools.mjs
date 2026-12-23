/**
 * Agent- and operator-facing configuration inspection, JSON Schema emission,
 * and atomic RFC 6902 JSON Patch engine (v0.4.0, isomorphic pure JS, zero node:* imports).
 *
 * Conceptually informed by bsafdi/axionMultiPhysics (BSD-3-Clause) `explain`
 * ([written]/[default] provenance), `schema` (machine-readable contract), and
 * atomic `patch` CLI workflows. Clean-room JavaScript implementation.
 */

import {
  BQA_ENGINE_VERSION,
  PRINTER_PROFILES,
  LABEL_SPECS,
  SST_PRESETS,
  getPrinterProfile,
  getLabelSpec,
  getSstPreset,
  mmToDotsCeil,
  validIntegerDotCandidates,
} from "./profiles.mjs";
import { defaultPresetFor } from "./approve.mjs";
import {
  BqaError,
  FAULT_HOOKS,
  FINDING_KINDS,
  makeFinding,
} from "./diagnostics.mjs";

export const SUPPORTED_SYMBOLOGIES = Object.freeze([
  "CODE128",
  "GS1_128",
  "CODE39",
  "ITF14",
  "EAN13",
  "QR",
  "DATAMATRIX",
  "GS1_DATAMATRIX",
]);

export const EXPERIMENTAL_CAPABILITIES = Object.freeze({
  artwork: Object.freeze({
    status: "experimental",
    scope: "Opt-in 660nm pre-print contrast/geometry heuristic (not ISO/IEC 15426-1/-2 verifier certification).",
  }),
  breakdown: Object.freeze({
    status: "experimental",
    scope: "Opt-in 90% synthetic read-rate breakdown sweep (synthetic model only; not physical print calibration).",
  }),
  contracts: Object.freeze({
    status: "experimental",
    scope: "Opt-in offline freshness gate, multi-generation ladder, and telemetry aggregation contract.",
  }),
  benchQuick: Object.freeze({
    status: "smoke-only",
    scope: "Reduced-sample `--quick` benchmark runs always stamp status SMOKE and never PASS.",
  }),
});

const _dtLinearSet = new Set(["CODE128", "GS1_128", "CODE39", "ITF14", "EAN13"]);
const _dtForbiddenPointerTokens = new Set(["__proto__", "constructor", "prototype"]);

function _dtHasWritten(obj, key) {
  return obj != null && Object.prototype.hasOwnProperty.call(obj, key) && obj[key] !== undefined && obj[key] !== null;
}

function _dtEntry(value, written) {
  return { value, source: written ? "written" : "default" };
}

function _dtDeepClone(value) {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(_dtDeepClone);
  const out = {};
  for (const key of Object.keys(value)) {
    if (_dtForbiddenPointerTokens.has(key)) continue;
    out[key] = _dtDeepClone(value[key]);
  }
  return out;
}

function _dtDeepEqual(a, b) {
  if (Object.is(a, b)) return true;
  if (typeof a !== typeof b || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!_dtDeepEqual(a[i], b[i])) return false;
    }
    return true;
  }
  if (typeof a === "object") {
    const ka = Object.keys(a);
    const kb = Object.keys(b);
    if (ka.length !== kb.length) return false;
    for (const k of ka) {
      if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
      if (!_dtDeepEqual(a[k], b[k])) return false;
    }
    return true;
  }
  return false;
}

function _dtSortKeysDeep(value) {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(_dtSortKeysDeep);
  const out = {};
  for (const k of Object.keys(value).sort()) {
    out[k] = _dtSortKeysDeep(value[k]);
  }
  return out;
}

/**
 * Deterministic sorted-key JSON stringifier for canonical patch & baseline output.
 */
export function canonicalJsonStringify(value, indent = 2) {
  return `${JSON.stringify(_dtSortKeysDeep(value), null, indent)}\n`;
}

/**
 * Resolves a label approval request without encoding or emitting side effects,
 * tagging every resolved parameter with `source: "written" | "default"` and
 * listing exact integer dot candidates and effective physical dimensions.
 */
export function explainLabelRequest(rawRequest = {}) {
  if (!rawRequest || typeof rawRequest !== "object" || Array.isArray(rawRequest)) {
    throw new BqaError("input.invalid_option", "explainLabelRequest requires a JSON object.", {
      where: "/",
      hint: "Pass a label request object with symbology, printerProfileId, labelSpecId, etc.",
    });
  }

  const symWritten = _dtHasWritten(rawRequest, "symbology");
  const symbology = symWritten ? String(rawRequest.symbology) : "CODE128";
  if (!SUPPORTED_SYMBOLOGIES.includes(symbology)) {
    throw new BqaError("input.invalid_option", `Unsupported symbology: ${symbology}`, {
      where: "/symbology",
      hint: `Choose one of: ${SUPPORTED_SYMBOLOGIES.join(", ")}.`,
      details: { symbology, supported: SUPPORTED_SYMBOLOGIES },
    });
  }

  const printerWritten = _dtHasWritten(rawRequest, "printerProfileId");
  const printerProfileId = printerWritten ? String(rawRequest.printerProfileId) : "toshiba-bfv4-gs-203";
  let printer;
  try {
    printer = getPrinterProfile(printerProfileId);
  } catch {
    throw new BqaError("profile.unknown_preset", `Unknown printer profile: ${printerProfileId}`, {
      where: "/printerProfileId",
      hint: `Choose one of: ${Object.keys(PRINTER_PROFILES).join(", ")}.`,
      details: { printerProfileId },
    });
  }

  const labelIdWritten = _dtHasWritten(rawRequest, "labelSpecId");
  const labelSpecId = labelIdWritten ? String(rawRequest.labelSpecId) : "70x30";
  const customLabelWritten = _dtHasWritten(rawRequest, "labelSpec");
  let baseLabel;
  try {
    baseLabel = getLabelSpec(labelSpecId);
  } catch {
    throw new BqaError("profile.unknown_preset", `Unknown label spec: ${labelSpecId}`, {
      where: "/labelSpecId",
      hint: `Choose one of: ${Object.keys(LABEL_SPECS).join(", ")}.`,
      details: { labelSpecId },
    });
  }

  const customLabel = customLabelWritten ? rawRequest.labelSpec : null;
  if (customLabel !== null && (typeof customLabel !== "object" || Array.isArray(customLabel))) {
    throw new BqaError("geometry.invalid_symbol_grid", "labelSpec must be an object with widthMm, heightMm, marginMm.", {
      where: "/labelSpec",
    });
  }
  const widthWritten = customLabelWritten && _dtHasWritten(customLabel, "widthMm");
  const heightWritten = customLabelWritten && _dtHasWritten(customLabel, "heightMm");
  const marginWritten = customLabelWritten && _dtHasWritten(customLabel, "marginMm");
  const effectiveLabel = {
    widthMm: widthWritten ? Number(customLabel.widthMm) : baseLabel.widthMm,
    heightMm: heightWritten ? Number(customLabel.heightMm) : baseLabel.heightMm,
    marginMm: marginWritten ? Number(customLabel.marginMm) : baseLabel.marginMm,
  };

  const sstWritten = _dtHasWritten(rawRequest, "sstPresetId");
  const sstPresetId = sstWritten ? String(rawRequest.sstPresetId) : defaultPresetFor(symbology);
  let sst;
  try {
    sst = getSstPreset(sstPresetId);
  } catch {
    throw new BqaError("profile.unknown_preset", `Unknown SST preset: ${sstPresetId}`, {
      where: "/sstPresetId",
      hint: `Choose one of: ${Object.keys(SST_PRESETS).join(", ")}.`,
      details: { sstPresetId },
    });
  }

  const dotCandidates = validIntegerDotCandidates(printer.dotsPerMm, sst.minXmm, sst.maxXmm);
  const targetCand = dotCandidates.find((c) => c.xMm >= (sst.targetXmm ?? sst.minXmm) - 1e-9) ?? dotCandidates[0] ?? null;

  const moduleDotsWritten = _dtHasWritten(rawRequest, "moduleDots");
  const moduleDotsValue = moduleDotsWritten
    ? Number(rawRequest.moduleDots)
    : (targetCand ? targetCand.moduleDots : null);

  const isLinear = _dtLinearSet.has(symbology);
  const barHeightWritten = _dtHasWritten(rawRequest, "barHeightMm");
  const barHeightValue = isLinear
    ? (barHeightWritten ? Number(rawRequest.barHeightMm) : Math.max(sst.minBarHmm || 12.7, 12.7))
    : 0;

  const bwrWritten = _dtHasWritten(rawRequest, "bwrDots");
  const bwrValue = bwrWritten ? Number(rawRequest.bwrDots) : 0;

  const qrEccWritten = _dtHasWritten(rawRequest, "qrEcc");
  const qrEccValue = qrEccWritten ? String(rawRequest.qrEcc) : "M";

  const mod43Written = _dtHasWritten(rawRequest, "code39Mod43");
  const mod43Value = mod43Written ? Boolean(rawRequest.code39Mod43) : true;

  const requireGs1Written = _dtHasWritten(rawRequest, "requireGs1");
  const requireGs1Value = requireGs1Written
    ? Boolean(rawRequest.requireGs1)
    : (symbology === "GS1_128" || symbology === "GS1_DATAMATRIX");

  const requiredAisWritten = _dtHasWritten(rawRequest, "requiredAis") && Array.isArray(rawRequest.requiredAis) && rawRequest.requiredAis.length > 0;
  const requiredAisValue = Array.isArray(rawRequest.requiredAis) ? rawRequest.requiredAis.map(String) : [];

  const payloadFormatWritten = _dtHasWritten(rawRequest, "payloadFormat");
  const payloadFormatValue = payloadFormatWritten ? String(rawRequest.payloadFormat) : "auto";

  const runDegradationsWritten = _dtHasWritten(rawRequest, "runDegradations");
  const runDegradationsValue = runDegradationsWritten ? Boolean(rawRequest.runDegradations) : false;

  const maxNoReadsWritten = _dtHasWritten(rawRequest, "maxNoReads");
  const maxNoReadsValue = maxNoReadsWritten ? Number(rawRequest.maxNoReads) : null;

  const payloadWritten = _dtHasWritten(rawRequest, "payload");
  const payloadValue = payloadWritten ? String(rawRequest.payload) : null;

  const findings = [];
  if (!sst.symbologies.includes(symbology)) {
    findings.push(makeFinding({
      kind: "warning",
      code: "profile.unknown_preset",
      message: `SST preset ${sst.id} lists symbologies [${sst.symbologies.join(", ")}], not ${symbology}.`,
      where: "/sstPresetId",
      hint: `Use ${defaultPresetFor(symbology)} or pick a matching SST preset.`,
    }));
  }
  if (dotCandidates.length === 0) {
    findings.push(makeFinding({
      kind: "warning",
      code: "geometry.x_outside_profile",
      message: `Printer ${printer.id} (${printer.dotsPerMm} dpmm) has 0 integer dot candidates for ${sst.id} (${sst.minXmm}-${sst.maxXmm} mm).`,
      where: "/moduleDots",
      hint: "Route this job to a 300 dpi (11.8 or 12.0 dpmm) printer profile.",
    }));
  }
  if (moduleDotsValue !== null && !Number.isInteger(moduleDotsValue)) {
    findings.push(makeFinding({
      kind: "warning",
      code: "geometry.non_integer_dots",
      message: `Requested moduleDots=${moduleDotsValue} is non-integer and will be rejected by Gate 2.`,
      where: "/moduleDots",
    }));
  }
  if (effectiveLabel.widthMm > printer.maxPrintWidthMm + 1e-9) {
    findings.push(makeFinding({
      kind: "warning",
      code: "geometry.does_not_fit",
      message: `Label width ${effectiveLabel.widthMm} mm exceeds printer max width ${printer.maxPrintWidthMm} mm.`,
      where: "/labelSpec/widthMm",
    }));
  }

  const usableWidthMm = Number((effectiveLabel.widthMm - 2 * effectiveLabel.marginMm).toFixed(4));
  const usableHeightMm = Number((effectiveLabel.heightMm - 2 * effectiveLabel.marginMm).toFixed(4));
  const effectiveXmm = Number.isFinite(moduleDotsValue) && moduleDotsValue > 0
    ? Number((moduleDotsValue / printer.dotsPerMm).toFixed(4))
    : null;

  return {
    version: BQA_ENGINE_VERSION,
    fields: {
      payload: _dtEntry(payloadValue, payloadWritten),
      symbology: _dtEntry(symbology, symWritten),
      printerProfileId: _dtEntry(printerProfileId, printerWritten),
      labelSpecId: _dtEntry(labelSpecId, labelIdWritten),
      "labelSpec.widthMm": _dtEntry(effectiveLabel.widthMm, widthWritten),
      "labelSpec.heightMm": _dtEntry(effectiveLabel.heightMm, heightWritten),
      "labelSpec.marginMm": _dtEntry(effectiveLabel.marginMm, marginWritten),
      sstPresetId: _dtEntry(sstPresetId, sstWritten),
      moduleDots: _dtEntry(moduleDotsValue, moduleDotsWritten),
      barHeightMm: _dtEntry(barHeightValue, barHeightWritten),
      bwrDots: _dtEntry(bwrValue, bwrWritten),
      qrEcc: _dtEntry(qrEccValue, qrEccWritten),
      code39Mod43: _dtEntry(mod43Value, mod43Written),
      requireGs1: _dtEntry(requireGs1Value, requireGs1Written),
      requiredAis: _dtEntry(requiredAisValue, requiredAisWritten),
      payloadFormat: _dtEntry(payloadFormatValue, payloadFormatWritten),
      runDegradations: _dtEntry(runDegradationsValue, runDegradationsWritten),
      maxNoReads: _dtEntry(maxNoReadsValue, maxNoReadsWritten),
    },
    derived: {
      dotsPerMm: printer.dotsPerMm,
      printerNativeLanguage: printer.nativeLanguage,
      usableWidthMm,
      usableHeightMm,
      effectiveXmm,
      barHeightDots: isLinear && Number.isFinite(barHeightValue) ? mmToDotsCeil(barHeightValue, printer.dotsPerMm) : 0,
      quietModules: sst.quietModules,
      sstRangeMm: [sst.minXmm, sst.maxXmm],
      dotCandidates,
    },
    maturity: {
      approvalPipeline: "stable",
      optInCapabilities: EXPERIMENTAL_CAPABILITIES,
    },
    findings,
  };
}

/**
 * Formats an `explainLabelRequest` output into concise operator-readable lines
 * tagging every parameter as `[written]` or `[default]`.
 */
export function renderExplainText(explained) {
  const lines = [`BarcodeQA Explain (v${explained.version})`];
  for (const [key, entry] of Object.entries(explained.fields)) {
    const tag = entry.source === "written" ? "[written]" : "[default]";
    const val = typeof entry.value === "object" ? JSON.stringify(entry.value) : String(entry.value);
    lines.push(`  ${tag.padEnd(10)} ${key.padEnd(20)} = ${val}`);
  }
  const d = explained.derived;
  lines.push(`Derived:`);
  lines.push(`  dotsPerMm=${d.dotsPerMm}, usable=${d.usableWidthMm}x${d.usableHeightMm} mm, X=${d.effectiveXmm ?? "none"} mm, candidates=[${d.dotCandidates.map((c) => `${c.moduleDots}dot/${c.xMm}mm`).join(", ")}]`);
  if (explained.findings.length > 0) {
    lines.push(`Findings (${explained.findings.length}):`);
    for (const f of explained.findings) {
      lines.push(`  [${f.kind}:${f.code}] ${f.where} — ${f.message}`);
    }
  }
  return `${lines.join("\n")}\n`;
}

/**
 * Emits a Draft 2020-12 JSON Schema for BQA inputs and contracts.
 * Targets: "all" | "approval" | "verifier" | "decode" | "benchmark" | "patch".
 */
export function buildBqaJsonSchema(target = "all") {
  const validTargets = new Set(["all", "approval", "verifier", "decode", "benchmark", "patch"]);
  if (!validTargets.has(target)) {
    throw new BqaError("input.invalid_option", `Unknown schema target: ${target}`, {
      where: "/target",
      hint: `Choose one of: ${[...validTargets].join(", ")}.`,
    });
  }

  const printerIds = Object.keys(PRINTER_PROFILES);
  const labelIds = Object.keys(LABEL_SPECS);
  const sstIds = Object.keys(SST_PRESETS);
  const faultNames = Object.keys(FAULT_HOOKS);

  const defs = {
    approvalRequest: {
      type: "object",
      additionalProperties: false,
      required: ["payload"],
      properties: {
        payload: { type: "string", minLength: 1, maxLength: 4096 },
        symbology: { type: "string", enum: [...SUPPORTED_SYMBOLOGIES], default: "CODE128" },
        printerProfileId: { type: "string", enum: printerIds, default: "toshiba-bfv4-gs-203" },
        labelSpecId: { type: "string", enum: labelIds, default: "70x30" },
        labelSpec: {
          type: "object",
          additionalProperties: false,
          required: ["widthMm", "heightMm"],
          properties: {
            widthMm: { type: "number", exclusiveMinimum: 0, maximum: 500 },
            heightMm: { type: "number", exclusiveMinimum: 0, maximum: 500 },
            marginMm: { type: "number", minimum: 0, maximum: 100, default: 2 },
          },
        },
        sstPresetId: { type: ["string", "null"], enum: [...sstIds, null], default: null },
        moduleDots: { type: ["integer", "null"], minimum: 1, maximum: 64, default: null },
        barHeightMm: { type: ["number", "null"], exclusiveMinimum: 0, maximum: 200, default: null },
        bwrDots: { type: "integer", minimum: 0, maximum: 8, default: 0 },
        qrEcc: { type: "string", enum: ["L", "M", "Q", "H"], default: "M" },
        code39Mod43: { type: "boolean", default: true },
        hriText: { type: ["string", "null"], default: null },
        requiredAis: { type: "array", items: { type: "string", pattern: "^[0-9]{2,4}$" }, default: [] },
        requireGs1: { type: "boolean", default: false },
        requireSymbology: { type: "boolean", default: false },
        renderSvg: { type: "boolean", default: true },
        renderPng: { type: "boolean", default: false },
        runDegradations: { type: "boolean", default: false },
        maxNoReads: { type: ["integer", "null"], minimum: 0, maximum: 13, default: null },
        payloadFormat: { type: "string", enum: ["auto", "digital-link"], default: "auto" },
      },
    },
    verifierRecord: {
      type: "object",
      additionalProperties: true,
      required: ["lotId", "isoStandard", "overallGrade", "apertureMm", "wavelengthNm", "calibratedAt"],
      properties: {
        lotId: { type: "string", minLength: 1 },
        isoStandard: { type: "string", enum: ["ISO/IEC 15416", "ISO/IEC 15415", "ISO/IEC 29158"] },
        overallGrade: { type: "number", minimum: 0, maximum: 4 },
        apertureMm: { type: "number", exclusiveMinimum: 0 },
        wavelengthNm: { type: "number", minimum: 600, maximum: 700 },
        calibratedAt: { type: "string", format: "date-time" },
        instrumentModel: { type: "string" },
        operatorId: { type: "string" },
      },
    },
    decodeRequest: {
      type: "object",
      additionalProperties: false,
      required: ["width", "height", "grayBase64"],
      properties: {
        width: { type: "integer", minimum: 1, maximum: 8192 },
        height: { type: "integer", minimum: 1, maximum: 8192 },
        grayBase64: { type: "string", minLength: 1 },
        invertLuminance: { type: "boolean", default: false },
        code39Mod43: { type: "boolean", default: false },
        recover: { type: "boolean", default: true },
        aimLine: { type: "boolean", default: false },
        budgetMs: { type: "number", minimum: 1, maximum: 5000, default: 80 },
        minAgreement: { type: "integer", minimum: 1, maximum: 10, default: 2 },
        phaseSweep: { type: "boolean", default: false },
        binarizationVote: { type: "boolean", default: false },
        recordAttempts: { type: "boolean", default: false },
        faultHook: {
          type: ["string", "null"],
          enum: [...faultNames, null],
          default: null,
          "x-status": "test-only",
        },
      },
    },
    benchmarkCase: {
      type: "object",
      "x-status": "experimental",
      additionalProperties: false,
      required: ["id", "title", "evidenceColumn", "runner", "inputs", "acceptance"],
      properties: {
        id: { type: "string", pattern: "^[a-z0-9_.-]+$" },
        title: { type: "string", minLength: 1 },
        description: { type: "string" },
        evidenceColumn: {
          type: "string",
          enum: ["self_consistency", "synthetic_stress", "cross_code", "field_instrument"],
        },
        runner: {
          type: "string",
          enum: ["roundtrip_matrix", "stress_13axis", "breakdown_sweep", "digital_link_offline", "gs1_cross_oracle"],
        },
        inputs: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["path", "sha256"],
            properties: {
              path: { type: "string", minLength: 1 },
              sha256: { type: "string", pattern: "^[0-9a-f]{64}$" },
            },
          },
        },
        params: { type: "object" },
        acceptance: { type: "object" },
      },
    },
    jsonPatchDocument: {
      type: "array",
      items: {
        type: "object",
        required: ["op", "path"],
        properties: {
          op: { type: "string", enum: ["add", "remove", "replace", "move", "copy", "test"] },
          path: { type: "string" },
          from: { type: "string" },
          value: {},
        },
      },
    },
    finding: {
      type: "object",
      required: ["kind", "code", "message"],
      properties: {
        kind: { type: "string", enum: [...FINDING_KINDS] },
        code: { type: "string" },
        message: { type: "string" },
        where: { type: ["string", "null"] },
        hint: { type: ["string", "null"] },
        details: { type: ["object", "null"] },
      },
    },
    experimentalCapabilities: {
      type: "object",
      "x-status": "experimental",
      description: "Opt-in diagnostic/heuristic features that do not substitute for ISO/IEC 15426-1/-2 verification.",
      properties: {
        artwork: { type: "object", "x-status": "experimental" },
        breakdown: { type: "object", "x-status": "experimental" },
        contracts: { type: "object", "x-status": "experimental" },
      },
    },
  };

  const targetMap = {
    approval: "approvalRequest",
    verifier: "verifierRecord",
    decode: "decodeRequest",
    benchmark: "benchmarkCase",
    patch: "jsonPatchDocument",
  };

  if (target === "all") {
    return {
      $schema: "https://json-schema.org/draft/2020-12/schema",
      $id: `https://technoetic.github.io/bqa/schemas/v${BQA_ENGINE_VERSION}/all.json`,
      title: `BarcodeQA v${BQA_ENGINE_VERSION} Contract Schemas`,
      description: "Machine-readable contracts for BarcodeQA pre-print approval, decode, verifier records, benchmarks, and RFC 6902 patches.",
      $defs: defs,
    };
  }

  const defName = targetMap[target];
  return {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    $id: `https://technoetic.github.io/bqa/schemas/v${BQA_ENGINE_VERSION}/${target}.json`,
    title: `BarcodeQA v${BQA_ENGINE_VERSION} — ${defName}`,
    ...defs[defName],
  };
}

// --- Atomic RFC 6902 JSON Patch + RFC 6901 JSON Pointer ---

function _dtParsePointer(pointer, opIndex, fieldName) {
  if (typeof pointer !== "string") {
    throw new BqaError("patch.operation_failed", `Operation ${opIndex} field '${fieldName}' must be a string JSON Pointer.`, {
      where: `/${opIndex}/${fieldName}`,
    });
  }
  if (pointer === "") return [];
  if (!pointer.startsWith("/")) {
    throw new BqaError("patch.operation_failed", `Invalid RFC 6901 JSON Pointer '${pointer}' (must start with '/' or be empty).`, {
      where: `/${opIndex}/${fieldName}`,
    });
  }
  const tokens = pointer.slice(1).split("/").map((raw) => {
    if (/~(?![01])/.test(raw)) {
      throw new BqaError("patch.operation_failed", `Invalid escape sequence in JSON Pointer '${pointer}'.`, {
        where: `/${opIndex}/${fieldName}`,
      });
    }
    const decoded = raw.replace(/~1/g, "/").replace(/~0/g, "~");
    if (_dtForbiddenPointerTokens.has(decoded)) {
      throw new BqaError("patch.operation_failed", `Forbidden prototype key '${decoded}' in JSON Pointer.`, {
        where: `/${opIndex}/${fieldName}`,
      });
    }
    return decoded;
  });
  return tokens;
}

function _dtParseArrayIndex(token, length, allowAppend, opIndex, pointer) {
  if (allowAppend && token === "-") return length;
  if (!/^(0|[1-9][0-9]*)$/.test(token)) {
    throw new BqaError("patch.operation_failed", `Invalid array index '${token}' at '${pointer}'.`, {
      where: `/${opIndex}/path`,
    });
  }
  const idx = Number(token);
  const max = allowAppend ? length : length - 1;
  if (idx < 0 || idx > max) {
    throw new BqaError("patch.operation_failed", `Array index ${idx} out of bounds (length ${length}) at '${pointer}'.`, {
      where: `/${opIndex}/path`,
    });
  }
  return idx;
}

function _dtResolveParent(root, tokens, opIndex, pointer) {
  let cur = root;
  for (let i = 0; i < tokens.length - 1; i++) {
    const tok = tokens[i];
    if (Array.isArray(cur)) {
      const idx = _dtParseArrayIndex(tok, cur.length, false, opIndex, pointer);
      cur = cur[idx];
    } else if (cur && typeof cur === "object" && Object.prototype.hasOwnProperty.call(cur, tok)) {
      cur = cur[tok];
    } else {
      throw new BqaError("patch.operation_failed", `Missing parent container segment '${tok}' for pointer '${pointer}'.`, {
        where: `/${opIndex}/path`,
      });
    }
  }
  if (cur === null || typeof cur !== "object") {
    throw new BqaError("patch.operation_failed", `Parent target is not an object or array at '${pointer}'.`, {
      where: `/${opIndex}/path`,
    });
  }
  return { parent: cur, key: tokens[tokens.length - 1] };
}

function _dtGetValue(root, tokens, opIndex, pointer) {
  let cur = root;
  for (const tok of tokens) {
    if (Array.isArray(cur)) {
      const idx = _dtParseArrayIndex(tok, cur.length, false, opIndex, pointer);
      cur = cur[idx];
    } else if (cur && typeof cur === "object" && Object.prototype.hasOwnProperty.call(cur, tok)) {
      cur = cur[tok];
    } else {
      throw new BqaError("patch.operation_failed", `Pointer '${pointer}' does not exist.`, {
        where: `/${opIndex}`,
      });
    }
  }
  return cur;
}

function _dtApplySingleOp(root, op, opIndex) {
  if (!op || typeof op !== "object" || Array.isArray(op)) {
    throw new BqaError("patch.operation_failed", `Patch entry at index ${opIndex} must be an object.`, {
      where: `/${opIndex}`,
    });
  }
  const kind = op.op;
  const pathTokens = _dtParsePointer(op.path, opIndex, "path");

  if (kind === "add") {
    if (!Object.prototype.hasOwnProperty.call(op, "value")) {
      throw new BqaError("patch.operation_failed", `add operation at index ${opIndex} requires 'value'.`, {
        where: `/${opIndex}/value`,
      });
    }
    const val = _dtDeepClone(op.value);
    if (pathTokens.length === 0) return val;
    const { parent, key } = _dtResolveParent(root, pathTokens, opIndex, op.path);
    if (Array.isArray(parent)) {
      const idx = _dtParseArrayIndex(key, parent.length, true, opIndex, op.path);
      parent.splice(idx, 0, val);
    } else {
      parent[key] = val;
    }
    return root;
  }

  if (kind === "remove") {
    if (pathTokens.length === 0) {
      throw new BqaError("patch.operation_failed", "Cannot remove the root document.", {
        where: `/${opIndex}/path`,
      });
    }
    const { parent, key } = _dtResolveParent(root, pathTokens, opIndex, op.path);
    if (Array.isArray(parent)) {
      const idx = _dtParseArrayIndex(key, parent.length, false, opIndex, op.path);
      parent.splice(idx, 1);
    } else if (Object.prototype.hasOwnProperty.call(parent, key)) {
      delete parent[key];
    } else {
      throw new BqaError("patch.operation_failed", `Cannot remove non-existent key '${key}' at '${op.path}'.`, {
        where: `/${opIndex}/path`,
      });
    }
    return root;
  }

  if (kind === "replace") {
    if (!Object.prototype.hasOwnProperty.call(op, "value")) {
      throw new BqaError("patch.operation_failed", `replace operation at index ${opIndex} requires 'value'.`, {
        where: `/${opIndex}/value`,
      });
    }
    const val = _dtDeepClone(op.value);
    if (pathTokens.length === 0) return val;
    const { parent, key } = _dtResolveParent(root, pathTokens, opIndex, op.path);
    if (Array.isArray(parent)) {
      const idx = _dtParseArrayIndex(key, parent.length, false, opIndex, op.path);
      parent[idx] = val;
    } else if (Object.prototype.hasOwnProperty.call(parent, key)) {
      parent[key] = val;
    } else {
      throw new BqaError("patch.operation_failed", `Cannot replace non-existent key '${key}' at '${op.path}'.`, {
        where: `/${opIndex}/path`,
      });
    }
    return root;
  }

  if (kind === "move") {
    const fromTokens = _dtParsePointer(op.from, opIndex, "from");
    // RFC 6902 §4.4: `from` must not be a proper prefix of `path`.
    if (fromTokens.length < pathTokens.length && fromTokens.every((t, i) => t === pathTokens[i])) {
      throw new BqaError("patch.operation_failed", `Cannot move '${op.from}' into its own descendant '${op.path}'.`, {
        where: `/${opIndex}/path`,
      });
    }
    const val = _dtDeepClone(_dtGetValue(root, fromTokens, opIndex, op.from));
    if (op.from === op.path) return root;
    const afterRemove = _dtApplySingleOp(root, { op: "remove", path: op.from }, opIndex);
    return _dtApplySingleOp(afterRemove, { op: "add", path: op.path, value: val }, opIndex);
  }

  if (kind === "copy") {
    const fromTokens = _dtParsePointer(op.from, opIndex, "from");
    const val = _dtDeepClone(_dtGetValue(root, fromTokens, opIndex, op.from));
    return _dtApplySingleOp(root, { op: "add", path: op.path, value: val }, opIndex);
  }

  if (kind === "test") {
    if (!Object.prototype.hasOwnProperty.call(op, "value")) {
      throw new BqaError("patch.operation_failed", `test operation at index ${opIndex} requires 'value'.`, {
        where: `/${opIndex}/value`,
      });
    }
    const actual = _dtGetValue(root, pathTokens, opIndex, op.path);
    if (!_dtDeepEqual(actual, op.value)) {
      throw new BqaError("patch.operation_failed", `RFC 6902 test assertion failed at '${op.path}'.`, {
        where: `/${opIndex}/path`,
        details: { expected: op.value, actual },
      });
    }
    return root;
  }

  throw new BqaError("patch.operation_failed", `Unsupported RFC 6902 op '${String(kind)}'.`, {
    where: `/${opIndex}/op`,
    hint: "Supported ops are: add, remove, replace, move, copy, test.",
  });
}

/**
 * Applies an RFC 6902 JSON Patch document atomically to a deep clone of `doc`.
 * Never mutates the original `doc`. If any operation fails, or if `validator(patched)`
 * returns `{ ok: false, message, where, hint }` or throws, no patched output is committed.
 */
export function applyAtomicJsonPatch(doc, ops, { validator = null, canonical = true } = {}) {
  if (!Array.isArray(ops)) {
    throw new BqaError("patch.operation_failed", "RFC 6902 patch document must be a JSON array of operations.", {
      where: "/",
    });
  }
  let working = _dtDeepClone(doc);
  for (let i = 0; i < ops.length; i++) {
    working = _dtApplySingleOp(working, ops[i], i);
  }
  if (typeof validator === "function") {
    const check = validator(working);
    if (check && check.ok === false) {
      throw new BqaError(
        check.code || "patch.operation_failed",
        check.message || "Patched document failed post-patch validation.",
        {
          where: check.where ?? "/",
          hint: check.hint ?? "Fix the patch operations so the resulting document satisfies BQA constraints.",
          details: check.details ?? null,
        },
      );
    }
  }
  return {
    ok: true,
    appliedOps: ops.length,
    document: canonical ? _dtSortKeysDeep(working) : working,
    canonicalJson: canonicalJsonStringify(working),
  };
}
