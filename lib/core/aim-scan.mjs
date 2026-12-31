/**
 * AIM Symbology Identifier scan-input inspection (opt-in, v0.9.0).
 *
 * The AIM table itself lives in gs1.mjs (AIM_IDENTIFIERS). This module adds
 * the cross-check the table alone cannot make: the identifier a scanner
 * transmitted versus the payload that followed it, and versus what the MES
 * expected. The classic accident is a plain Code 128 label read as if it
 * were GS1-128 (or the reverse), which silently changes how the payload
 * must be parsed. Inspection never rewrites the payload; it reports.
 */

import { parseAimIdentifier, parseGs1ElementString } from "./gs1.mjs";

const AIM_PREFIX_RE = /^\]([A-Za-z])([0-9A-Za-z])/;

/**
 * Inspects one framed scanner input.
 *
 * options.expectedSymbology: e.g. "GS1_128", "CODE128", "GS1_DATAMATRIX".
 * options.expectedGs1: true/false when the station requires GS1 grammar.
 * Returns warnings as stable codes; ok is true only with zero warnings.
 */
export function inspectAimScanInput(raw, { expectedSymbology = null, expectedGs1 = null } = {}) {
  if (typeof raw !== "string") {
    return { ok: false, present: false, prefix: null, symbology: null, gs1: null, payload: null, warnings: ["AIM_NON_STRING_INPUT"] };
  }
  const warnings = [];
  const m = AIM_PREFIX_RE.exec(raw);
  if (!m) {
    // No identifier transmitted: GS1-ness is unproven, never assumed.
    if (expectedGs1 === true) warnings.push("AIM_MISSING_GS1_UNPROVEN");
    if (expectedSymbology) warnings.push("AIM_MISSING_EXPECTED_SYMBOLOGY");
    return { ok: warnings.length === 0, present: false, prefix: null, symbology: null, gs1: null, payload: raw, warnings };
  }
  const prefix = raw.slice(0, 3);
  const payload = raw.slice(3);
  const meta = parseAimIdentifier(prefix);
  if (!meta) {
    warnings.push("AIM_UNKNOWN_IDENTIFIER");
    return { ok: false, present: true, prefix, symbology: null, gs1: null, payload, warnings };
  }
  if (expectedSymbology && meta.symbology !== expectedSymbology) {
    warnings.push("AIM_SYMBOLOGY_MISMATCH");
  }
  if (expectedGs1 !== null && meta.gs1 !== expectedGs1) {
    warnings.push("AIM_GS1_EXPECTATION_MISMATCH");
  }
  if (meta.gs1) {
    // A GS1 identifier followed by a payload that does not parse under the
    // supported GS1 subset is a mismatch worth surfacing, not swallowing.
    try {
      parseGs1ElementString(payload);
    } catch {
      warnings.push("AIM_GS1_PAYLOAD_UNPARSEABLE");
    }
  } else if (payload.includes("\x1d")) {
    // 0x1D separators under a non-GS1 identifier: either the label is GS1
    // with the wrong identifier configured, or data is being corrupted.
    warnings.push("AIM_NON_GS1_WITH_GS_SEPARATOR");
  }
  return {
    ok: warnings.length === 0,
    present: true,
    prefix,
    symbology: meta.symbology,
    label: meta.label,
    gs1: meta.gs1,
    payload,
    warnings,
  };
}

/**
 * Formats a verifier grade in the conventional grade/aperture/wavelength
 * notation (e.g. "2.5/06/660"), with lighting angle appended for DPM
 * records when present. Unknown components stay "?" — never invented.
 * The notation describes a caller-supplied record; it is not an
 * ISO/IEC 15426 conformance claim, and says so in the returned object.
 */
export function formatVerifierGradeNotation(record) {
  if (!record || typeof record !== "object") throw new Error("INVALID_VERIFIER_RECORD");
  const grade = typeof record.overallGrade === "number" && Number.isFinite(record.overallGrade)
    ? record.overallGrade.toFixed(1)
    : "?";
  const aperture = typeof record.apertureMil === "number" && Number.isFinite(record.apertureMil) && record.apertureMil > 0
    ? String(Math.round(record.apertureMil)).padStart(2, "0")
    : "?";
  const wavelength = typeof record.wavelengthNm === "number" && Number.isFinite(record.wavelengthNm) && record.wavelengthNm > 0
    ? String(Math.round(record.wavelengthNm))
    : "?";
  let notation = `${grade}/${aperture}/${wavelength}`;
  if (record.lightingAngle === 90 || record.lightingAngle === 45) {
    notation += `/${record.lightingAngle}`;
  }
  return {
    notation,
    standard: record.standard ?? null,
    iso15426Tested: false,
    disclaimer: "Grade notation formats a caller-supplied verifier record. BQA does not test verifiers to ISO/IEC 15426-1/-2 and this is not a certification grade.",
  };
}
