/**
 * Loopback-Only Local Barcode Quality Assurance (BQA) HTTP Service (§13.2 REST Contract).
 *
 * Security boundaries:
 * - Strictly binds ONLY to loopback hosts (127.0.0.1 / ::1 / localhost)
 * - Requires non-empty Bearer token verified via crypto.timingSafeEqual
 * - Enforces 256 KiB JSON payload cap, nosniff/no-store headers, and explicit opt-in CORS allowlist
 *
 * Endpoints:
 * - GET  /bqa/v1/health
 * - GET  /bqa/v1/profiles
 * - POST /bqa/v1/preview
 * - POST /bqa/v1/validate
 * - POST /bqa/v1/approve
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
  buildTpclLabel,
  buildTpcl2dLabel,
  buildTpclGraphicDotmap,
  buildZplCode128Label,
  buildZpl2dLabel,
  runDegradationStressSuite,
  runVisionCascade,
  parseMesBarcodePayload,
  IdempotentScanStore,
  BarcodeTelemetryTracker,
} from "../core/index.mjs";

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "::1", "localhost"]);
const MAX_BODY_BYTES = 256 * 1024;

function tokenEquals(expected, received) {
  if (typeof expected !== "string" || typeof received !== "string" || expected.length === 0) return false;
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(received, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function readJsonBody(req) {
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
      if (size > MAX_BODY_BYTES) {
        chunks.length = 0;
        req.pause();
        fail(Object.assign(new Error("BODY_TOO_LARGE"), { status: 413, closeConnection: true }));
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (settled) return;
      const raw = Buffer.concat(chunks).toString("utf8").trim();
      if (!raw) {
        settled = true;
        return resolve({});
      }
      try {
        const parsed = JSON.parse(raw);
        if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
          return fail(Object.assign(new Error("INVALID_JSON_OBJECT"), { status: 400 }));
        }
        settled = true;
        resolve(parsed);
      } catch {
        fail(Object.assign(new Error("INVALID_JSON"), { status: 400 }));
      }
    });
    req.on("error", (err) => fail(err));
  });
}

function isNativeAsciiPrinterSafe(data) {
  for (let i = 0; i < data.length; i++) {
    const code = data.charCodeAt(i);
    if (code === 0x1d) continue;
    if (code < 0x20 || code >= 0x7f) return false;
  }
  return true;
}

export function createBqaServer({
  host = "127.0.0.1",
  port = 0,
  token,
  allowedOrigins = [],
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

    // All non-health endpoints require valid Bearer token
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

      if (req.method === "POST" && (pathname === "/bqa/v1/preview" || pathname === "/bqa/v1/validate" || pathname === "/bqa/v1/approve")) {
        const body = await readJsonBody(req);
        const payload = body.payloadBytesBase64
          ? Buffer.from(body.payloadBytesBase64, "base64").toString("latin1")
          : String(body.payload ?? "");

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
          renderSvg: pathname !== "/bqa/v1/validate",
          renderPng: Boolean(body.renderPng),
        });

        let stressProfile = null;
        let tpcl = null;
        let tpclFormat = null;
        let zpl = null;
        let zplSkippedReason = null;

        if (result.approved && result.artifact && pathname === "/bqa/v1/approve") {
          const sym = result.artifact.symbology;
          const is1dC128 = sym === "CODE128" || sym === "GS1_128";
          const is2d = sym === "QR" || sym === "DATAMATRIX" || sym === "GS1_DATAMATRIX";
          if (body.runDegradations !== false && is1dC128) {
            stressProfile = runDegradationStressSuite(
              result.artifact.bitmap,
              result.artifact.widthDots,
              result.artifact.heightDots,
              payload,
            );
          }
          const lbl = body.labelSpec ?? LABEL_SPECS[body.labelSpecId ?? "70x30"];
          if (body.emitTpcl !== false && lbl) {
            const tpclNativeSafe = (is1dC128 || is2d) && isNativeAsciiPrinterSafe(payload) && !payload.includes(">");
            if (tpclNativeSafe) {
              tpcl = is2d
                ? buildTpcl2dLabel({
                    symbology: sym,
                    pitchMm: lbl.heightMm + 3,
                    printWidthMm: lbl.widthMm,
                    printHeightMm: lbl.heightMm,
                    cellDots: result.artifact.moduleDots,
                    data: payload,
                    copies: body.copies ?? 1,
                  })
                : buildTpclLabel({
                    pitchMm: lbl.heightMm + 3,
                    printWidthMm: lbl.widthMm,
                    printHeightMm: lbl.heightMm,
                    narrowDots: result.artifact.moduleDots,
                    heightTenthMm: Math.round((body.barHeightMm ?? 13) * 10),
                    data: payload,
                    copies: body.copies ?? 1,
                  });
              tpclFormat = "NATIVE";
            } else {
              const gfx = buildTpclGraphicDotmap({
                bitmap: result.artifact.bitmap,
                widthDots: result.artifact.widthDots,
                heightDots: result.artifact.heightDots,
                pitchMm: lbl.heightMm + 3,
                printWidthMm: lbl.widthMm,
                printHeightMm: lbl.heightMm,
                copies: body.copies ?? 1,
              });
              tpcl = gfx.packet;
              tpclFormat = "SG_DOTMAP";
            }
          }
          if (body.emitZpl) {
            const zplNativeSafe = (is1dC128 || is2d) && isNativeAsciiPrinterSafe(payload);
            if (zplNativeSafe) {
              zpl = is2d
                ? buildZpl2dLabel({
                    symbology: sym,
                    moduleDots: result.artifact.moduleDots,
                    data: payload,
                    gs1: sym === "GS1_DATAMATRIX",
                    copies: body.copies ?? 1,
                  })
                : buildZplCode128Label({
                    moduleDots: result.artifact.moduleDots,
                    barHeightDots: result.artifact.barHeightDots,
                    data: payload,
                    gs1: sym === "GS1_128",
                    copies: body.copies ?? 1,
                  });
            } else {
              zplSkippedReason = `NATIVE_ZPL_UNSUPPORTED_FOR_${sym}_OR_NON_ASCII`;
            }
          }
          if (body.labelId) {
            store.addLabel({
              labelId: String(body.labelId),
              payloadHex: result.artifact.expectedRawHex,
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
          ...(stressProfile ? { stressProfile } : {}),
          ...(tpcl ? { tpcl, tpclFormat } : {}),
          ...(zpl ? { zpl } : {}),
          ...(zplSkippedReason ? { zplSkippedReason } : {}),
        });
      }

      if (req.method === "POST" && pathname === "/bqa/v1/decode") {
        const body = await readJsonBody(req);
        if (
          typeof body.grayBase64 !== "string" ||
          body.grayBase64.length === 0 ||
          !Number.isInteger(body.width) ||
          !Number.isInteger(body.height) ||
          body.width <= 0 ||
          body.height <= 0 ||
          body.width > 4096 ||
          body.height > 4096
        ) {
          return sendJson(req, res, 400, { ok: false, error: "INVALID_DECODE_INPUT" });
        }
        const gray = new Uint8Array(Buffer.from(body.grayBase64, "base64"));
        if (gray.length !== body.width * body.height) {
          return sendJson(req, res, 400, { ok: false, error: "GRAY_LENGTH_MISMATCH" });
        }
        const decoded = await runVisionCascade({
          gray,
          width: body.width,
          height: body.height,
          invertLuminance: Boolean(body.invertLuminance),
          budgetMs: Math.min(500, Math.max(10, Number(body.budgetMs ?? 120))),
        });
        const parsed = decoded.ok ? parseMesBarcodePayload(decoded.text) : null;
        return sendJson(req, res, 200, { ...decoded, bytes: undefined, parsed });
      }

      if (req.method === "POST" && pathname === "/bqa/v1/scan-attempts") {
        const body = await readJsonBody(req);
        if (body.outcome === "NO_READ") {
          telemetry.recordFirstAttempt({ outcome: "NO_READ", failureLayer: body.failureLayer ?? "OPTICAL_NO_READ", stratumKey: body.stratumKey ?? null });
          return sendJson(req, res, 200, { ok: true, recorded: "NO_READ" });
        }
        try {
          const commit = store.registerScan(body);
          telemetry.recordFirstAttempt({
            outcome: "PASS",
            e2eCommitted: true,
            rescanNeeded: Boolean(body.rescanNeeded),
            latencyMs: typeof body.latencyMs === "number" ? body.latencyMs : null,
            failureLayer: commit.duplicate ? "DUPLICATE_SCAN" : null,
            stratumKey: body.stratumKey ?? null,
          });
          return sendJson(req, res, 200, { ok: true, ...commit });
        } catch (err) {
          telemetry.recordLayerEvent("API_COMMIT_FAIL");
          return sendJson(req, res, 409, { ok: false, error: err.message });
        }
      }

      if (req.method === "POST" && pathname === "/bqa/v1/verify-results") {
        const body = await readJsonBody(req);
        try {
          const saved = store.recordVerifierResult(body);
          return sendJson(req, res, 201, { ok: true, record: saved });
        } catch (err) {
          return sendJson(req, res, 400, { ok: false, error: err.message });
        }
      }

      return sendJson(req, res, 404, { ok: false, error: "NOT_FOUND" });
    } catch (err) {
      const isClientErr = Number.isInteger(err?.status) && err.status >= 400 && err.status < 500;
      const status = isClientErr ? err.status : 500;
      const errorCode = isClientErr && err.message ? err.message : "INTERNAL_ERROR";
      return sendJson(req, res, status, { ok: false, error: errorCode }, { closeConnection: Boolean(err?.closeConnection) });
    }
  });

  server.requestTimeout = 15_000;
  server.headersTimeout = 10_000;

  return {
    server,
    store,
    telemetry,
    listen: () => new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, host, () => {
        const addr = server.address();
        resolve({ host, port: typeof addr === "object" ? addr.port : port });
      });
    }),
    close: () => new Promise((resolve) => {
      server.closeAllConnections?.();
      server.close(() => resolve());
    }),
  };
}
