/**
 * SARIF 2.1.0 rendering of the 21-control MES audit (opt-in, v0.9.0).
 * Default audit output is unchanged; this module only runs when a caller
 * asks for SARIF. GitHub code scanning accepts SARIF 2.1.0.
 *
 * Baseline matching and external suppressions are declaration-level: an
 * unchanged, absent or suppressed result is still reported, never silently
 * dropped. A suppression requires a justification and a future expiry so
 * it cannot become a permanent blind spot; an expired suppression stops
 * suppressing and is flagged on the result instead.
 *
 * Pattern follows agent-cli-kit's SARIF module, with one deliberate
 * difference: baseline results are read from every run in the baseline
 * log, not only runs[0].
 */

import { createHash } from "node:crypto";
import { AUDIT_CONTROLS } from "./controls.mjs";

export const SARIF_VERSION = "2.1.0";
export const SARIF_SCHEMA = "https://json.schemastore.org/sarif-2.1.0.json";
export const SARIF_FINGERPRINT_KEY = "bqa/v1";

const LEVEL_BY_SEVERITY = { P0: "error", P1: "warning", P2: "note" };

/**
 * Fingerprint binds control + relative file + normalized message +
 * occurrence among identical keys. It excludes the line number so moving
 * code does not resurrect a baselined finding, and excludes the source
 * snippet so no label payload can enter a baseline file.
 */
export function auditFindingFingerprint(finding, occurrence = 0) {
  const message = String(finding.message || "").replace(/\s+/g, " ").trim();
  return createHash("sha256")
    .update(`${finding.controlId}\0${finding.file}\0${message}\0${occurrence}`)
    .digest("hex");
}

function fingerprinted(findings) {
  const seen = new Map();
  return findings.map((finding) => {
    const key = `${finding.controlId}\0${finding.file}\0${finding.message}`;
    const occurrence = seen.get(key) || 0;
    seen.set(key, occurrence + 1);
    return { finding, fingerprint: auditFindingFingerprint(finding, occurrence) };
  });
}

function baselineEntries(baseline) {
  if (!baseline) return new Map();
  if (!Array.isArray(baseline.runs)) {
    throw new RangeError("baseline must be a SARIF log with a runs array");
  }
  const map = new Map();
  for (const run of baseline.runs) {
    const results = run?.results;
    if (!Array.isArray(results)) {
      throw new RangeError("every baseline run must carry a results array");
    }
    for (const result of results) {
      const fp = result?.partialFingerprints?.[SARIF_FINGERPRINT_KEY];
      if (typeof fp === "string" && !map.has(fp)) map.set(fp, result);
    }
  }
  return map;
}

function suppressionIndex(suppressions, now) {
  const map = new Map();
  if (suppressions === undefined || suppressions === null) return map;
  if (!Array.isArray(suppressions)) throw new RangeError("suppressions must be an array");
  for (const entry of suppressions) {
    if (!entry || typeof entry !== "object") throw new RangeError("each suppression must be an object");
    const { fingerprint, justification, expiresAt } = entry;
    if (typeof fingerprint !== "string" || !/^[0-9a-f]{64}$/.test(fingerprint)) {
      throw new RangeError("suppression fingerprint must be a sha256 hex digest");
    }
    if (typeof justification !== "string" || !justification.trim()) {
      throw new RangeError("suppression justification is required");
    }
    const expiry = Date.parse(expiresAt);
    if (!Number.isFinite(expiry)) throw new RangeError("suppression expiresAt must be an ISO date/time");
    map.set(fingerprint, { justification: justification.trim(), expiresAt, expired: expiry <= now });
  }
  return map;
}

export function buildAuditSarifReport(report, { baseline = null, suppressions = null, now = Date.now(), version = "0.0.0" } = {}) {
  if (!report || !Array.isArray(report.findings)) throw new RangeError("report.findings must be an array");
  const base = baselineEntries(baseline);
  const suppressed = suppressionIndex(suppressions, now);
  const current = fingerprinted(report.findings);
  const currentFps = new Set(current.map((c) => c.fingerprint));

  const results = current.map(({ finding, fingerprint }) => {
    const result = {
      ruleId: finding.controlId,
      level: LEVEL_BY_SEVERITY[finding.severity] || "warning",
      message: { text: `${finding.title}. ${finding.message}` },
      locations: [{
        physicalLocation: {
          artifactLocation: { uri: finding.file },
          region: { startLine: Math.max(1, finding.line || 1) },
        },
      }],
      partialFingerprints: { [SARIF_FINGERPRINT_KEY]: fingerprint },
      properties: { category: finding.category, severity: finding.severity, remediation: finding.remediation },
    };
    if (baseline) result.baselineState = base.has(fingerprint) ? "unchanged" : "new";
    const sup = suppressed.get(fingerprint);
    if (sup && !sup.expired) {
      result.suppressions = [{
        kind: "external",
        justification: sup.justification,
        properties: { expiresAt: sup.expiresAt },
      }];
    } else if (sup?.expired) {
      result.properties.suppressionExpired = sup.expiresAt;
    }
    return result;
  });

  // Findings present in the baseline but gone now are reported as absent,
  // so a baseline cannot quietly shrink without a visible record.
  if (baseline) {
    for (const [fp, old] of base) {
      if (currentFps.has(fp)) continue;
      results.push({
        ruleId: old.ruleId,
        level: old.level || "warning",
        message: old.message || { text: "Baseline finding no longer observed." },
        locations: old.locations || [],
        partialFingerprints: { [SARIF_FINGERPRINT_KEY]: fp },
        baselineState: "absent",
      });
    }
  }

  return {
    $schema: SARIF_SCHEMA,
    version: SARIF_VERSION,
    runs: [{
      tool: {
        driver: {
          name: "mes-barcode-bqa",
          version,
          informationUri: "https://github.com/Technoetic/bqa",
          rules: AUDIT_CONTROLS.map((c) => ({
            id: c.id,
            name: c.id,
            shortDescription: { text: c.title },
            fullDescription: { text: c.title },
            help: { text: c.remediation },
            defaultConfiguration: { level: LEVEL_BY_SEVERITY[c.severity] || "warning" },
            properties: { category: c.category, severity: c.severity, tags: ["mes", "barcode", c.category] },
          })),
        },
      },
      results,
      properties: {
        controlsTotal: report.controlsTotal,
        findingsCount: report.findingsCount,
        bySeverity: report.bySeverity,
        scannedFiles: report.scannedFiles ?? null,
        skippedCount: report.skippedCount ?? null,
        scopeDisclaimer: "Static audit of source code. A clean SARIF run is not runtime verification and not an ISO/IEC 15426 verifier grade.",
      },
    }],
  };
}
