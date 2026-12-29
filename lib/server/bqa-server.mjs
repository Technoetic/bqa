/**
 * Loopback-Only Local Barcode Quality Assurance (BQA) HTTP Service (§13.2 REST Contract).
 *
 * Security boundaries:
 * - Strictly binds ONLY to loopback hosts (127.0.0.1 / ::1 / localhost)
 * - Requires non-empty Bearer token verified via crypto.timingSafeEqual
 * - Caps JSON at 256 KiB (5,400,000 bytes for /decode), with no-store and opt-in CORS
 *
 * Endpoints:
 * - GET  /bqa/v1/health
 * - GET  /bqa/v1/ready
 * - GET  /bqa/v1/profiles
 * - POST /bqa/v1/preview
 * - POST /bqa/v1/validate
 * - POST /bqa/v1/approve
 * - POST /bqa/v1/diagnose
 * - POST /bqa/v1/decode
 * - POST /bqa/v1/scan-attempts
 * - GET  /bqa/v1/kpi
 * - POST /bqa/v1/verify-results
 */

import http from "node:http";
import crypto from "node:crypto";
import {
  BQA_ENGINE_VERSION,
  PRINTER_PROFILES,
  LABEL_SPECS,
  SST_PRESETS,
  validateAndApproveLabel,
  buildApprovedPrinterJob,
  prepareOfflineReader,
  runVisionCascade,
  parseMesBarcodePayload,
  IdempotentScanStore,
  recordScanAttempt,
  BarcodeTelemetryTracker,
  overlayLabelDiagnostics,
  parseStrictJson,
  formatErrorPayload,
  createBqaError,
  readActiveFault,
  buildProvenanceEnvelope,
} from "../core/index.mjs";

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "::1", "localhost"]);
const MAX_BODY_BYTES = 256 * 1024;
const MAX_DECODE_PIXELS = 4_000_000;
const MAX_DECODE_DIM = 4096;
const MAX_DECODE_BUDGET_MS = 5000;

function tokenEquals(expected, received) {
  if (typeof expected !== "string" || typeof received !== "string" || expected.length === 0) return false;
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(received, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function readJsonBody(req, maxBytes = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let settled = false;
    const chunks = [];
    const fail = (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    };
    req.on("data", (chunk) => {
      if (settled) return;
      size += chunk.length;
      if (size > maxBytes) {
        chunks.length = 0;
        req.pause();
        fail(Object.assign(new Error("BODY_TOO_LARGE"), { status: 413, closeConnection: true }));
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (settled) return;
      let raw;
      try {
        raw = new TextDecoder("utf-8", {fatal:true}).decode(Buffer.concat(chunks)).trim();
      } catch {
        return fail(clientError("INVALID_JSON_UTF8"));
      }
      if (!raw) {
        settled = true;
        return resolve({});
      }
      try {
        const parsed = parseStrictJson(raw, { maxDepth: 64, requireObject: true });
        settled = true;
        resolve(parsed);
      } catch (err) {
        fail(Object.assign(err, { status: 400 }));
      }
    });
    req.on("error", (err) => fail(err));
  });
}

function clientError(code) {
  return Object.assign(new Error(code), {status:400});
}

function strictBase64(value) {
  if (typeof value !== "string" || !value || value.length % 4 !== 0) throw clientError("INVALID_BASE64");
  const bytes = Buffer.from(value, "base64");
  if (bytes.toString("base64") !== value) throw clientError("INVALID_BASE64");
  return bytes;
}

function approvalText(body) {
  if (body.payload !== undefined && typeof body.payload !== "string") throw clientError("INVALID_PAYLOAD_TYPE");
  if (body.payloadBytesBase64 === undefined) return body.payload ?? "";
  const bytes = strictBase64(body.payloadBytesBase64);
  let text;
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw clientError("INVALID_PAYLOAD_UTF8");
  }
  if (body.payload !== undefined && text !== body.payload) throw clientError("CONFLICTING_PAYLOADS");
  return text;
}

export function createBqaServer({
  host = "127.0.0.1",
  port = 0,
  token,
  allowedOrigins = [],
  autoWarmup = true,
} = {}) {
  if (!LOOPBACK_HOSTS.has(host)) {
    throw new Error(`NON_LOOPBACK_HOST_FORBIDDEN:${host}`);
  }
  if (typeof token !== "string" || token.length < 16) {
    throw new Error("BQA_SERVER_TOKEN_TOO_SHORT");
  }

  const originSet = new Set(allowedOrigins);
  const store = new IdempotentScanStore();
  const telemetry = new BarcodeTelemetryTracker();
  let readiness = {
    ready: false,
    gate: "pending",
    wasmReady: false,
    lastError: null,
    warmupMs: null,
  };

  async function warmup() {
    const t0 = performance.now();
    try {
      const activeFault = readActiveFault();
      if (activeFault === "wasm_unavailable") {
        readiness = {
          ready: false,
          gate: "failed",
          wasmReady: false,
          lastError: "OFFLINE_READER_UNAVAILABLE (BQA_TEST_FAULT=wasm_unavailable)",
          warmupMs: Number((performance.now() - t0).toFixed(2)),
        };
        return { ...readiness };
      }
      await prepareOfflineReader();
      readiness = {
        ready: true,
        gate: "passed",
        wasmReady: true,
        lastError: null,
        warmupMs: Number((performance.now() - t0).toFixed(2)),
      };
      return { ...readiness };
    } catch (err) {
      readiness = {
        ready: false,
        gate: "failed",
        wasmReady: false,
        lastError: err instanceof Error ? err.message : String(err),
        warmupMs: Number((performance.now() - t0).toFixed(2)),
      };
      return { ...readiness };
    }
  }

  const urlHost = host.includes(":") ? `[${host}]` : host;
  const sendJson = (req, res, status, payload, { closeConnection = false } = {}) => {
    if (res.writableEnded) return;
    const origin = req.headers.origin;
    const headers = {
      "Content-Type": "application/json; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    };
    if (closeConnection) headers["Connection"] = "close";
    if (origin && originSet.has(origin)) {
      headers["Access-Control-Allow-Origin"] = origin;
      headers["Vary"] = "Origin";
    }
    res.writeHead(status, headers);
    res.end(JSON.stringify(payload), () => {
      if (closeConnection) res.socket?.end();
    });
  };

  const server = http.createServer(async (req, res) => {
    let url;
    try {
      url = new URL(req.url || "/", `http://${urlHost}`);
    } catch {
      return sendJson(req, res, 400, { ok: false, error: "INVALID_URL" });
    }
    const pathname = url.pathname;

    if (req.method === "OPTIONS") {
      const origin = req.headers.origin;
      const headers = { "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Authorization, Content-Type" };
      if (origin && originSet.has(origin)) headers["Access-Control-Allow-Origin"] = origin;
      res.writeHead(204, headers);
      res.end();
      return;
    }

    if (req.method === "GET" && pathname === "/bqa/v1/health") {
      return sendJson(req, res, 200, { ok: true, version: BQA_ENGINE_VERSION, host });
    }

    if (req.method === "GET" && pathname === "/bqa/v1/ready") {
      const provenance = buildProvenanceEnvelope({
        dataset: "bqa.server.ready",
        source: readiness.ready ? "cached_gate" : "computed",
        cached: readiness.ready,
        computedMs: readiness.warmupMs,
        version: BQA_ENGINE_VERSION,
      });
      if (readiness.ready) {
        return sendJson(req, res, 200, {
          ok: true,
          ready: true,
          gate: readiness.gate,
          wasmReady: readiness.wasmReady,
          engine: BQA_ENGINE_VERSION,
          provenance,
        });
      }
      const errPayload = formatErrorPayload(createBqaError("server.not_ready", {
        message: "SERVER_NOT_READY",
        where: "/bqa/v1/ready",
        details: { gate: readiness.gate, lastError: readiness.lastError },
      }));
      return sendJson(req, res, 503, {
        ...errPayload,
        ready: false,
        gate: readiness.gate,
        wasmReady: false,
        engine: BQA_ENGINE_VERSION,
        provenance,
      });
    }

    // All non-health/non-ready endpoints require valid Bearer token
    const authHeader = String(req.headers.authorization || "");
    const bearer = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
    if (!tokenEquals(token, bearer)) {
      return sendJson(req, res, 401, { ok: false, error: "UNAUTHORIZED" });
    }

    try {
      if (req.method === "GET" && pathname === "/bqa/v1/profiles") {
        return sendJson(req, res, 200, {
          ok: true,
          printers: Object.values(PRINTER_PROFILES),
          labels: Object.values(LABEL_SPECS),
          sstPresets: Object.values(SST_PRESETS),
        });
      }

      if (req.method === "GET" && pathname === "/bqa/v1/kpi") {
        return sendJson(req, res, 200, { ok: true, ...telemetry.computeKpis(), verifyRecordsCount: store.verifyRecords.length });
      }

      if (req.method === "POST" && pathname === "/bqa/v1/diagnose") {
        const body = await readJsonBody(req);
        const {
          includeStress = true,
          includeArtwork = true,
          telemetry: reqTelemetry = null,
          historyRecords = null,
          auditSummary = null,
          observation = null,
          periodicSamples = null,
          fleetStrata = null,
          recurrenceEvents = null,
          calibrationPairs = null,
          calibrationStratum = null,
          verificationEvidence = null,
          ensembleSamples = null,
          cooccurrenceSpec = null,
          ...labelReq
        } = body;
        const t0 = performance.now();
        const diag = await overlayLabelDiagnostics(labelReq, {
          includeStress: Boolean(includeStress),
          includeArtwork: Boolean(includeArtwork),
          telemetry: reqTelemetry,
          historyRecords,
          auditSummary,
          observation,
          periodicSamples,
          fleetStrata,
          recurrenceEvents,
          calibrationPairs,
          calibrationStratum,
          verificationEvidence,
          ensembleSamples,
          cooccurrenceSpec,
        });
        const elapsed = performance.now() - t0;
        const provenance = buildProvenanceEnvelope({
          dataset: "bqa.diagnose.overlay",
          source: "computed",
          cached: false,
          inputs: [labelReq.symbology ?? "CODE128", labelReq.printerProfileId ?? "toshiba-bfv4-gs-203"],
          computedMs: elapsed,
          servedMs: elapsed,
          version: BQA_ENGINE_VERSION,
        });
        return sendJson(req, res, 200, { ok: true, ...diag, provenance });
      }

      if (req.method === "POST" && (pathname === "/bqa/v1/preview" || pathname === "/bqa/v1/validate" || pathname === "/bqa/v1/approve")) {
        const body = await readJsonBody(req);
        const payload = approvalText(body);
        for (const key of ["renderPng", "code39Mod43", "emitTpcl", "emitZpl", "forceDotmap", "runDegradations", "requireGs1", "requireSymbology"]) {
          if (body[key] !== undefined && typeof body[key] !== "boolean") throw clientError("INVALID_OPTION:" + key);
        }
        if (body.hriText != null && typeof body.hriText !== "string") throw clientError("INVALID_HRI");
        if (body.copies !== undefined && (!Number.isInteger(body.copies) || body.copies < 1 || body.copies > 9999))
          throw clientError("INVALID_COPIES");
        const result = await validateAndApproveLabel({
          payload,
          symbology: body.symbology ?? "CODE128",
          printerProfileId: body.printerProfileId ?? "toshiba-bfv4-gs-203",
          labelSpecId: body.labelSpecId ?? "70x30",
          labelSpec: body.labelSpec ?? null,
          sstPresetId: body.sstPresetId ?? null,
          moduleDots: body.moduleDots ?? null,
          barHeightMm: body.barHeightMm ?? null,
          bwrDots: body.bwrDots ?? 0,
          qrEcc: body.qrEcc ?? "M",
          code39Mod43: body.code39Mod43 ?? true,
          requireGs1: body.requireGs1 ?? false,
          requireSymbology: body.requireSymbology ?? false,
          requiredAis: body.requiredAis ?? [],
          hriText: body.hriText ?? null,
          renderSvg: pathname !== "/bqa/v1/validate",
          renderPng: Boolean(body.renderPng),
          runDegradations: pathname === "/bqa/v1/approve" && body.runDegradations !== false,
          maxNoReads: body.maxNoReads ?? null,
        });

        let printJob = {};

        if (result.approved && result.artifact && pathname === "/bqa/v1/approve") {
          printJob = buildApprovedPrinterJob(result, {
            copies: body.copies, pitchMm: body.pitchMm, emitTpcl:body.emitTpcl,
            emitZpl:body.emitZpl, forceDotmap:body.forceDotmap,
          });
          if (body.labelId !== undefined) {
            store.addLabel({
              labelId: body.labelId,
              payloadHex: result.artifact.expectedRawHex,
              symbology: result.artifact.symbology,
              code39Mod43: result.artifact.code39Mod43,
              requireSymbology: result.artifact.requireSymbology,
              reissueGeneration: body.labelGeneration ?? 1,
              active: true,
              sha256: result.artifact.sha256,
            });
          }
        }

        const sanitizedArtifact = result.artifact ? { ...result.artifact, bitmap: undefined } : undefined;
        return sendJson(req, res, result.approved ? 200 : 422, {
          ...result,
          artifact: sanitizedArtifact,
          ...printJob,
        });
      }

      if (req.method === "POST" && pathname === "/bqa/v1/decode") {
        // Up to 4 MP of one-byte luminance, Base64-encoded. Keep the
        // smaller size cap on non-image endpoints.
        const body = await readJsonBody(req, 5_400_000);
        if (
          typeof body.grayBase64 !== "string" ||
          body.grayBase64.length === 0 ||
          !Number.isInteger(body.width) ||
          !Number.isInteger(body.height) ||
          body.width <= 0 ||
          body.height <= 0 ||
          (body.formats != null && (!Array.isArray(body.formats) || !body.formats.length || body.formats.length > 16 || body.formats.some(v=>typeof v !== "string"))) ||
          (body.budgetMs != null && (!Number.isFinite(body.budgetMs) || body.budgetMs <= 0)) ||
          ["invertLuminance","requireGs1","code39Mod43","recordAttempts","deconvolve1D","radonOrientation","flattenIllumination","maskGlare","evidenceBlocks"].some(k => body[k] != null && typeof body[k] !== "boolean")
        ) {
          return sendJson(req, res, 400, formatErrorPayload("INVALID_DECODE_INPUT"));
        }
        // Pre-execution compute budget guard: fail fast with exact limit & suggested adjustment.
        if (body.width > MAX_DECODE_DIM || body.height > MAX_DECODE_DIM || body.width * body.height > MAX_DECODE_PIXELS) {
          return sendJson(req, res, 400, formatErrorPayload(createBqaError("server.compute_budget_exceeded", {
            message: "COMPUTE_BUDGET_EXCEEDED",
            where: "/width",
            hint: `Reduce frame size to <= ${MAX_DECODE_DIM}x${MAX_DECODE_DIM} and <= ${MAX_DECODE_PIXELS} pixels before decoding.`,
            details: {
              width: body.width,
              height: body.height,
              pixels: body.width * body.height,
              maxDimension: MAX_DECODE_DIM,
              maxPixels: MAX_DECODE_PIXELS,
            },
          })));
        }
        if (body.budgetMs != null && body.budgetMs > MAX_DECODE_BUDGET_MS) {
          return sendJson(req, res, 400, formatErrorPayload(createBqaError("server.compute_budget_exceeded", {
            message: "COMPUTE_BUDGET_EXCEEDED",
            where: "/budgetMs",
            hint: `Keep budgetMs <= ${MAX_DECODE_BUDGET_MS} ms (recommended <= 500 ms for interactive scans).`,
            details: {
              requestedBudgetMs: body.budgetMs,
              maxBudgetMs: MAX_DECODE_BUDGET_MS,
              suggestedBudgetMs: 500,
            },
          })));
        }
        const gray = strictBase64(body.grayBase64);
        if (gray.length !== body.width * body.height) {
          return sendJson(req, res, 400, formatErrorPayload("GRAY_LENGTH_MISMATCH"));
        }
        // Link a scan to an active, approved generation if supplied. Expected
        // bytes never influence symbol detection or image correction.
        let reference = null;
        if (body.labelId !== undefined || body.labelGeneration !== undefined) {
          if (typeof body.labelId !== "string" || !Number.isSafeInteger(body.labelGeneration) ||
              body.labelGeneration < 1) throw clientError("INVALID_LABEL_REFERENCE");
          reference = store.labels.get(body.labelId);
          if (!reference?.active || reference.reissueGeneration !== body.labelGeneration)
            return sendJson(req,res,409,{ok:false,error:"LABEL_MISMATCH_OR_VOID"});
          if (reference.code39Mod43 != null && body.code39Mod43 != null && body.code39Mod43 !== reference.code39Mod43)
            throw clientError("MOD43_POLICY_CONFLICT");
        }
        const t0 = performance.now();
        const decoded = await runVisionCascade({
          gray,
          width: body.width,
          height: body.height,
          invertLuminance: Boolean(body.invertLuminance),
          code39Mod43: reference?.code39Mod43 ?? body.code39Mod43 ?? false,
          formats: body.formats ?? null,
          budgetMs: Math.min(500, Math.max(10, Number(body.budgetMs ?? 120))),
          deconvolve1D: Boolean(body.deconvolve1D),
          radonOrientation: Boolean(body.radonOrientation),
          flattenIllumination: Boolean(body.flattenIllumination),
          maskGlare: Boolean(body.maskGlare),
          evidenceBlocks: Boolean(body.evidenceBlocks),
          recordAttempts: Boolean(body.recordAttempts),
        });
        const computeElapsed = performance.now() - t0;
        const provenance = buildProvenanceEnvelope({
          dataset: "bqa.vision.decode",
          source: "computed",
          cached: false,
          inputs: [`${body.width}x${body.height}`],
          computedMs: computeElapsed,
          servedMs: computeElapsed,
          version: BQA_ENGINE_VERSION,
        });
        const rawPayloadHex = decoded.bytes ? Buffer.from(decoded.bytes).toString("hex") : undefined;
        if (reference && (reference !== store.labels.get(body.labelId) || !reference.active))
          return sendJson(req,res,409,{ok:false,error:"LABEL_MISMATCH_OR_VOID"});
        if (reference && decoded.ok && (decoded.kind !== reference.symbology || rawPayloadHex !== reference.payloadHex))
          return sendJson(req,res,409,{ok:false,error:"LABEL_MISMATCH",decoded:true});
        const parsed = decoded.ok ? parseMesBarcodePayload(decoded.text, {
          source: "camera", requiredAis:body.requiredAis ?? [],
          requireGs1: body.requireGs1 || decoded.kind?.startsWith("GS1_"),
        }) : null;
        return sendJson(req, res, 200, {
          ...decoded, bytes: undefined, rawPayloadHex, parsed,
          verified: Boolean(reference && decoded.ok && parsed?.ok),
          provenance,
          ...(parsed && !parsed.ok ? {ok:false,code:parsed.code,decoded:true} : {}),
        });
      }

      if (req.method === "POST" && pathname === "/bqa/v1/scan-attempts") {
        const body = await readJsonBody(req);
        const receipt = recordScanAttempt(store, telemetry, body);
        return sendJson(req, res, receipt.ok ? 200 : 409, receipt);
      }

      if (req.method === "POST" && pathname === "/bqa/v1/verify-results") {
        const body = await readJsonBody(req);
        try {
          const saved = store.recordVerifierResult(body);
          return sendJson(req, res, 201, { ok: true, record: saved });
        } catch (err) {
          return sendJson(req, res, 400, formatErrorPayload(err));
        }
      }

      return sendJson(req, res, 404, formatErrorPayload("NOT_FOUND"));
    } catch (err) {
      const isClientErr = Number.isInteger(err?.status) && err.status >= 400 && err.status < 500;
      const invalidSpec = /^(UNKNOWN_(SST_PRESET|LABEL_SPEC|PRINTER_PROFILE)|PRINTER_INVALID_|INVALID_BITMAP|INVALID_DIAGNOSE_|DUPLICATE_JSON_KEY|JSON_DEPTH_EXCEEDED)/.test(err.message);
      const status = isClientErr ? err.status : invalidSpec ? 400 : 500;
      const payload = status < 500 ? formatErrorPayload(err) : { ok: false, error: "INTERNAL_ERROR" };
      return sendJson(req, res, status, payload, { closeConnection: Boolean(err?.closeConnection) });
    }
  });

  server.requestTimeout = 15_000;
  server.headersTimeout = 10_000;

  return {
    server,
    store,
    telemetry,
    warmup,
    getReadiness: () => ({ ...readiness }),
    listen: async () => {
      if (autoWarmup) {
        await warmup();
      }
      return new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, host, () => {
          const addr = server.address();
          resolve({ host, port: typeof addr === "object" ? addr.port : port });
        });
      });
    },
    close: () => new Promise((resolve) => {
      server.closeAllConnections?.();
      server.close(() => resolve());
    }),
  };
}
