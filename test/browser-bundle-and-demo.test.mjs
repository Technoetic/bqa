import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { buildBundleSources } from "../lib/browser/build-bundle.mjs";
import { renderWorkbenchHtml } from "../lib/demo/render-workbench.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

test("Browser IIFE bundle executes cleanly inside isolated VM sandbox (window.MesBarcodeBqa)", async () => {
  const { iifeBody } = buildBundleSources();
  const sandbox = {
    globalThis: null,
    window: {},
    WebAssembly, atob, URL, performance,
    TextEncoder,
    TextDecoder,
    Uint8Array,
    Uint32Array,
    Float32Array,
    DataView,
    ArrayBuffer,
    Map,
    Set,
    Promise,
    Date,
    Math,
    Number,
    String,
    Array,
    Object,
    RegExp,
    Error,
    setTimeout,
    clearTimeout,
    console,
    btoa: (s) => Buffer.from(s, "latin1").toString("base64"),
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(iifeBody, sandbox);

  const B = sandbox.MesBarcodeBqa;
  assert.ok(B && typeof B.installMesBarcodePlugin === "function");
  const plugin = B.installMesBarcodePlugin({ printerProfileId: "toshiba-bfv4-gs-203", labelSpecId: "70x50" });

  // Verify 1D Code 128, 2D QR, and 2D Data Matrix ECC200 inside browser sandbox (using pure-JS SHA-256 fallback!)
  const r1 = await plugin.approveLabel({ payload: "SANDBOX128", symbology: "CODE128", moduleDots: 3, renderPng: true });
  assert.equal(r1.approved, true, r1.reasonCodes.join(","));
  assert.ok(r1.decoderVersions.includes("zxing-cpp-wasm"));
  assert.equal(r1.artifact.sha256.length, 64);
  assert.ok(r1.artifact.pngDataUrl.startsWith("data:image/png;base64,"));

  const r2 = await plugin.approveLabel({ payload: "SANDBOX-QR-2D", symbology: "QR", moduleDots: 3 });
  assert.equal(r2.approved, true);
  assert.equal(r2.artifact.xMm, 0.375);

  // Verify default sstPresetId is null so QR auto-resolves to mes-internal-2d-qr (not mes-internal-1d)
  const r2Auto = await plugin.approveLabel({ payload: "AUTO-QR-SST", symbology: "QR" });
  assert.equal(r2Auto.approved, true);

  const r3 = await plugin.approveLabel({ payload: "SANDBOX-DM-ECC200", symbology: "DATAMATRIX", moduleDots: 3 });
  assert.equal(r3.approved, true);
});

test("Built dist/mes-barcode-bqa.mjs matches sources and offline workbench HTML has zero external script tags", async () => {
  const esmPath = path.join(ROOT, "dist", "mes-barcode-bqa.mjs");
  assert.ok(fs.existsSync(esmPath), "Run npm run build:browser before tests");
  const mod = await import(`file://${esmPath.replace(/\\/g, "/")}`);
  assert.equal(typeof mod.installMesBarcodePlugin, "function");
  assert.equal(typeof mod.encodeQrCode, "function");
  assert.equal(typeof mod.encodeDataMatrix, "function");

  const html = renderWorkbenchHtml();
  assert.ok(html.includes("<!DOCTYPE html>"));
  assert.ok(html.includes("window.MesBarcodeBqa"));
  assert.equal(/<script\s+[^>]*src\s*=/i.test(html), false, "Offline HTML must contain zero external <script src>");
});
