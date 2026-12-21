import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { auditProject, AUDIT_CONTROLS } from "../lib/audit/controls.mjs";
import { detectHiddenUnicode } from "../lib/audit/workspace.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

test("Static auditor triggers all 21 controls (B01-B21) on examples/mes-sample-bad", () => {
  const report = auditProject(path.join(ROOT, "examples", "mes-sample-bad"));
  assert.equal(report.controlsTotal, 21);
  const missing = AUDIT_CONTROLS.map((c) => c.id).filter((id) => (report.byControl[id] || 0) < 1);
  assert.deepEqual(missing, [], `Controls not triggered: ${missing.join(", ")}`);
  assert.ok(report.bySeverity.P0 >= 10);
});

test("Static auditor reports 0 findings and 0 hidden Unicode controls on examples/mes-sample-good", () => {
  const report = auditProject(path.join(ROOT, "examples", "mes-sample-good"));
  assert.equal(report.findingsCount, 0, JSON.stringify(report.findings, null, 2));
  assert.equal(report.unicodeFindings.length, 0);
});

test("Workspace Unicode scanner detects bidirectional override, ALM, and zero-width characters", () => {
  const hits = detectHiddenUnicode("const safe = 'ok';\nconst bad = '\u202Eabc\u200B\u061C';", "test.js");
  assert.equal(hits.length, 1);
  assert.equal(hits[0].line, 2);
  assert.ok(hits[0].codePoints.includes("U+202E"));
  assert.ok(hits[0].codePoints.includes("U+200B"));
  assert.ok(hits[0].codePoints.includes("U+061C"));
});

test("Static auditor B13/B18 run in linear time on adversarial pathological input (ReDoS regression)", async () => {
  const { auditFiles } = await import("../lib/audit/controls.mjs");
  const evil = "<svg " + "a".repeat(60000) + "\nfetch(\"scan" + "x".repeat(60000);
  const t0 = performance.now();
  auditFiles([{ rel: "evil.js", ext: ".js", content: evil }]);
  assert.ok(performance.now() - t0 < 250, "Adversarial input must scan in <250 ms");
});
