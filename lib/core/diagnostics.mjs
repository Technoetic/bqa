/**
 * Structured diagnostics, single-source error code registry, strict RFC 8259 JSON
 * duplicate-key parser, non-refusal findings channel, and deterministic fault-injection
 * contract (v0.4.0, isomorphic pure JS, zero node:* imports).
 *
 * Conceptually informed by bsafdi/axionMultiPhysics (BSD-3-Clause) error payload,
 * error-code catalogue generation, non-refusal findings separation, strict JSON
 * duplicate-key rejection, and warning-stamped fault-injection test hooks.
 * Clean-room JavaScript implementation; no upstream code is copied.
 */

export const FINDING_KINDS = Object.freeze([
  "error",
  "unavailable",
  "deferred",
  "warning",
  "info",
]);

const _diagFindingKindSet = new Set(FINDING_KINDS);

export const FAULT_HOOKS = Object.freeze({
  wasm_unavailable: "Force Tier-3 embedded offline WASM reader to fail as unavailable.",
  tier3_timeout: "Force Tier-3 reader stage to return TIER3_TIMEOUT.",
  binarization_conflict: "Force Tier 2.5 binarization vote to return CONFLICTING_BINARIZATION_RESULTS.",
  ambiguous_multi_barcode: "Force vision cascade to reject frame as AMBIGUOUS_MULTI_BARCODE.",
  decode_error: "Force offline reader call to throw a deterministic OFFLINE_READER_ERROR.",
});

const _diagFaultHookSet = new Set(Object.keys(FAULT_HOOKS));

export const ERROR_CODE_AREAS = Object.freeze({
  compat: "Compatibility gate",
  digital_link: "GS1 Digital Link",
  fault: "Fault-injection hooks",
  geometry: "Symbol geometry & print fit",
  gs1: "GS1 syntax & AI rules",
  input: "Input & options",
  json: "JSON parsing",
  patch: "RFC 6902 patch",
  periodic: "Periodic & burst telemetry",
  printer: "Printer command emission",
  profile: "Printer, label & SST profiles",
  server: "Loopback HTTP service",
  verifier: "ISO verifier records",
  vision: "Vision cascade & offline reader",
});

const _diagRawCatalogue = [
  {
    code: "printer.export_mismatch",
    legacyCodes: ["INVALID_LABEL_SVG", "INVALID_LABEL_PNG", "SVG_EXPORT_MISMATCH", "PNG_EXPORT_MISMATCH",
      "EXPORT_SET_MISMATCH", "EXPORT_DOT_MISMATCH", "PRINTER_DOT_MISMATCH"],
    kinds: ["error"], paths: ["artifact"], whereDefault: "/artifact",
    hint: "Re-export the exact approved files and compare dots, margins, pitch and captions.",
    summary: "The final artifact is malformed, missing, unexpected or different from the digital approval.",
  },
  {
    code: "verifier.reference_mismatch",
    legacyCodes: ["SOURCE_REFERENCE_MISMATCH","DECODE_MISMATCH"],
    kinds: ["error"], paths: ["sourceReference"], whereDefault: "/sourceReference",
    hint: "Check label identity, exact encoded bytes including separators, and symbology against the order.",
    summary: "The expected order reference or a fresh decoding did not match.",
  },
  {
    code: "verifier.invalid_approval_history",
    legacyCodes: ["INVALID_APPROVAL_RECORD","APPROVAL_RECORD_CHANGED","INVALID_APPROVAL_LINK",
      "DUPLICATE_APPROVAL_ID","INVALID_IMPACT_INPUT","INVALID_IMPACT_NOTICE"],
    kinds: ["error"], paths: ["records"], whereDefault: "/records",
    hint: "Supply intact, unique, chronological approval records and exact versioned notices.",
    summary: "The provided archive, versioned notice or replacement link cannot be evaluated.",
  },
  {
    code: "compat.baseline_mismatch",
    legacyCodes: ["G0_BASELINE_MISMATCH"],
    kinds: ["error"],
    paths: ["compat"],
    whereDefault: "/compat",
    hint: "Fix the unintended behavioral change, or re-record the G0 baseline in an explicit reviewed commit.",
    summary: "Observed CLI output, exit status, or artifact digest differs from the committed G0 baseline.",
  },
  {
    code: "compat.mask_expansion_forbidden",
    legacyCodes: ["G0_MASK_EXPANSION"],
    kinds: ["error"],
    paths: ["compat"],
    whereDefault: "/masks",
    hint: "Remove nondeterminism or pass --allow-new-masks only for a reviewed timing/run-identity leaf.",
    summary: "Recording attempted to add a new masked key or mask a non-timing/non-identity leaf.",
  },
  {
    code: "compat.non_reproducible",
    legacyCodes: ["G0_NON_REPRODUCIBLE"],
    kinds: ["error"],
    paths: ["compat"],
    whereDefault: "/compat",
    hint: "Eliminate path-length or run-order dependence before recording a Tier B byte baseline.",
    summary: "Two runs of the same input in different output directories produced differing unmasked bytes.",
  },
  {
    code: "digital_link.invalid_uri",
    legacyCodes: ["DL_INVALID_URI", "DL_EMPTY", "DL_INVALID_SCHEME", "DL_HTTPS_REQUIRED", "DL_CREDENTIALS_NOT_ALLOWED", "DL_FRAGMENT_NOT_ALLOWED", "DL_INVALID_ENCODING"],
    kinds: ["error"],
    paths: ["cli", "api"],
    whereDefault: "/payload",
    hint: "Supply a valid GS1 Digital Link HTTP/HTTPS URI without userinfo credentials or fragments.",
    summary: "GS1 Digital Link URI failed scheme, structure, credential, or fragment validation.",
  },
  {
    code: "digital_link.syntax_error",
    legacyCodes: ["DL_DUPLICATE_AI", "DL_PRIMARY_KEY_REQUIRED", "DL_INVALID_AI_KEY", "DL_INVALID_PATH", "DL_INVALID_QUERY", "DL_COMPRESSED_NOT_ALLOWED", "DL_NOT_COMPRESSED", "DL_PARSE_ERROR", "DL_INVALID_BUILD_INPUT", "DL_INVALID_COMPRESSED_OPTION"],
    kinds: ["error"],
    paths: ["cli", "api"],
    whereDefault: "/payload",
    hint: "Check primary key AI (00/01/253/255/401/402/414/415/417), Mod-10 check digits, dates, and duplicate AIs.",
    summary: "GS1 Digital Link path or compressed query violated AI uniqueness, primary key, check digit, or value grammar.",
  },
  {
    code: "fault.hook_active",
    legacyCodes: ["FAULT_HOOK_ACTIVE"],
    kinds: ["warning"],
    paths: ["api", "cli"],
    whereDefault: "/faultHook",
    hint: "Unset BQA_TEST_FAULT outside deterministic fault-injection tests.",
    summary: "A deterministic test fault-injection hook is active and forced a synthetic failure path.",
  },
  {
    code: "fault.unknown_hook",
    legacyCodes: ["UNKNOWN_FAULT_HOOK"],
    kinds: ["error"],
    paths: ["api", "cli"],
    whereDefault: "/faultHook",
    hint: "Use one of the documented BQA_TEST_FAULT hook names or unset the variable.",
    summary: "An unrecognized deterministic fault-injection hook name was supplied.",
  },
  {
    code: "geometry.bar_height_too_small",
    legacyCodes: ["BAR_HEIGHT", "BAR_HEIGHT_TOO_SMALL"],
    kinds: ["error"],
    paths: ["approval", "cli", "rest"],
    whereDefault: "/barHeightMm",
    hint: "Increase barHeightMm / --bar-height to at least the active SST preset minimum bar height.",
    summary: "Linear barcode bar height falls below the configured minimum height.",
  },
  {
    code: "geometry.bitmap_budget_exceeded",
    legacyCodes: ["BITMAP_BUDGET_EXCEEDED"],
    kinds: ["error"],
    paths: ["approval", "cli", "rest"],
    whereDefault: "/labelSpec",
    hint: "Reduce label dimensions or moduleDots so the rendered 1-bit bitmap stays within 4,000,000 pixels.",
    summary: "Rendered 1-bit barcode bitmap exceeds the 4-megapixel safety budget.",
  },
  {
    code: "geometry.does_not_fit",
    legacyCodes: ["DOES_NOT_FIT"],
    kinds: ["error"],
    paths: ["approval", "cli", "rest"],
    whereDefault: "/moduleDots",
    hint: "Use `barcode-bqa plan` to select a smaller integer moduleDots, a wider labelSpecId, or a 2D symbology.",
    summary: "Symbol plus quiet zones, HRI, and label margins exceed the printable label dimensions.",
  },
  {
    code: "geometry.invalid_symbol_grid",
    legacyCodes: ["INVALID_SYMBOL_GRID", "INVALID_LABEL_SPEC", "INVALID_BITMAP"],
    kinds: ["error"],
    paths: ["approval", "api"],
    whereDefault: "/symbols",
    hint: "Provide positive integer moduleDots, valid 0/1 module bits, and finite label dimensions <= 500 mm.",
    summary: "Symbol grid or physical label dimensions are malformed or out of bounds.",
  },
  {
    code: "geometry.non_integer_dots",
    legacyCodes: ["NON_INTEGER_DOTS"],
    kinds: ["error"],
    paths: ["approval", "cli", "rest"],
    whereDefault: "/moduleDots",
    hint: "Choose a positive integer moduleDots (fractional dot pitches cause bar-width beat distortion).",
    summary: "Requested moduleDots is not a positive integer.",
  },
  {
    code: "geometry.quiet_zone_too_small",
    legacyCodes: ["QUIET_ZONE_TOO_SMALL"],
    kinds: ["error"],
    paths: ["approval", "api"],
    whereDefault: "/labelSpec/marginMm",
    hint: "Keep quiet zones >= 10X for linear codes (min 7X), >= 4X for QR, and >= 1X for Data Matrix.",
    summary: "Configured quiet zone violates minimum symbology margin requirements.",
  },
  {
    code: "geometry.unsafe_bwr_ratio",
    legacyCodes: ["UNSAFE_BWR_RATIO"],
    kinds: ["error"],
    paths: ["approval", "cli", "rest"],
    whereDefault: "/bwrDots",
    hint: "Keep integer bwrDots >= 0 and <= 20% of moduleDots, and apply software BWR only to 1D linear symbols.",
    summary: "Bar width reduction exceeds the safe 20% ratio or was requested for a 2D matrix symbol.",
  },
  {
    code: "geometry.x_outside_profile",
    legacyCodes: ["X_OUTSIDE_PROFILE", "NO_INTEGER_DOT_CANDIDATE"],
    kinds: ["error"],
    paths: ["approval", "cli", "rest"],
    whereDefault: "/moduleDots",
    hint: "Select an integer moduleDots whose physical X-dimension (k / dotsPerMm) lies inside the SST [minXmm, maxXmm] range, or switch to a 300 dpi printer profile.",
    summary: "Physical X-dimension falls outside the active SST preset range or no integer dot candidate exists.",
  },
  {
    code: "gs1.invalid_aim_prefix",
    legacyCodes: ["GS1_INVALID_AIM_PREFIX"],
    kinds: ["error"],
    paths: ["approval", "cli", "api"],
    whereDefault: "/payload",
    hint: "Use one of the supported GS1 AIM symbology identifiers (]C1, ]d2, ]Q3, ]e0) or omit non-GS1 prefixes.",
    summary: "Payload carries an unsupported or non-GS1 AIM symbology identifier.",
  },
  {
    code: "gs1.syntax_or_policy_error",
    legacyCodes: ["GS1_CHECK_DIGIT_ERROR", "GS1_MISSING_REQUIRED_AI", "GS1_INVALID_DATE", "GS1_DUPLICATE_AI", "GS1_TRAILING_SEPARATOR"],
    kinds: ["error"],
    paths: ["approval", "cli", "rest"],
    whereDefault: "/payload",
    hint: "Verify Mod-10 check digits, YYMMDD dates, ASCII 0x1D (GS) separators after variable-length AIs, and requiredAis.",
    summary: "GS1 element string violated AI syntax, check digit, separator, or MES required-AI rules.",
  },
  {
    code: "input.invalid_option",
    legacyCodes: ["INVALID_OPTION", "INVALID_PAYLOAD_TYPE", "INVALID_PAYLOAD_UTF8", "CONFLICTING_PAYLOADS", "INVALID_HRI", "INVALID_COPIES", "INVALID_BASE64", "INVALID_TRIALS", "INVALID_STRESS_POLICY", "INVALID_ALPHA", "INVALID_BASELINE_RATE", "INVALID_RCR_INPUT", "INVALID_ARTWORK_INPUT", "INVALID_CALIBRATION_RECORDS", "INVALID_EVIDENCE_RECORDS", "INVALID_COOCCURRENCE_EVENTS"],
    kinds: ["error"],
    paths: ["cli", "rest", "api"],
    whereDefault: "/",
    hint: "Check parameter types, UTF-8/Base64 encoding, and documented CLI/REST ranges.",
    summary: "Request option, payload encoding, or stress policy parameter is invalid.",
  },
  {
    code: "json.depth_exceeded",
    legacyCodes: ["JSON_DEPTH_EXCEEDED"],
    kinds: ["error"],
    paths: ["cli", "rest", "patch"],
    whereDefault: "/",
    hint: "Keep JSON documents nested to at most 64 levels.",
    summary: "JSON input exceeded the maximum permitted nesting depth.",
  },
  {
    code: "json.duplicate_key",
    legacyCodes: ["DUPLICATE_JSON_KEY"],
    kinds: ["error"],
    paths: ["cli", "rest", "patch"],
    whereDefault: "/",
    hint: "Remove duplicate object keys; standard JSON.parse would silently keep only the last value.",
    summary: "JSON object repeated a member name at the reported JSON Pointer.",
  },
  {
    code: "json.parse_error",
    legacyCodes: ["INVALID_JSON", "INVALID_JSON_OBJECT", "INVALID_JSON_UTF8"],
    kinds: ["error"],
    paths: ["cli", "rest", "patch"],
    whereDefault: "/",
    hint: "Supply valid UTF-8 RFC 8259 JSON representing a JSON object.",
    summary: "Input could not be decoded as valid UTF-8 JSON or was not a JSON object.",
  },
  {
    code: "patch.operation_failed",
    legacyCodes: ["PATCH_OPERATION_FAILED", "PATCH_INVALID_SPEC"],
    kinds: ["error"],
    paths: ["cli", "patch"],
    whereDefault: "/0",
    hint: "Check RFC 6902 operation syntax (add/remove/replace/move/copy/test), RFC 6901 pointer path, and target existence; no output was written.",
    summary: "An atomic RFC 6902 JSON Patch operation failed or its patched result failed validation.",
  },
  {
    code: "periodic.grid_limit_exceeded",
    legacyCodes: ["PERIODIC_GRID_LIMIT_EXCEEDED", "PERIODIC_SAMPLE_LIMIT_EXCEEDED", "BURST_SAMPLE_LIMIT_EXCEEDED"],
    kinds: ["error"],
    paths: ["cli", "api"],
    whereDefault: "/maxFrequencies",
    hint: "Keep periodic samples <= 20,000, frequency grid <= 16,384, and linear burst samples <= 200,000.",
    summary: "Periodic periodogram or linear burst segmentation exceeded deterministic compute bounds.",
  },
  {
    code: "periodic.invalid_input",
    legacyCodes: ["INVALID_PERIODIC_SAMPLES", "INVALID_PERIODIC_SAMPLE", "INVALID_BURST_SAMPLES", "UNSORTED_TIMESTAMPS", "INVALID_FLEET_STRATA", "INVALID_RECURRENCE_EVENTS", "INVALID_SPATIAL_VET_INPUT", "INVALID_DRIFT_SAMPLES"],
    kinds: ["error"],
    paths: ["cli", "api"],
    whereDefault: "/samples",
    hint: "Supply finite timestamps/values, monotonic time order (or sortByTime:true), and valid stratum/event records.",
    summary: "Periodic defect, burst segmentation, fleet heterogeneity, or recurrence independence received malformed input.",
  },
  {
    code: "printer.invalid_job",
    legacyCodes: ["PRINTER_INVALID_ARTIFACT", "PRINTER_INVALID_COPIES", "PRINTER_INVALID_PITCH"],
    kinds: ["error"],
    paths: ["cli", "rest", "api"],
    whereDefault: "/artifact",
    hint: "Pass an unmodified, in-memory issued approval artifact with valid integer copies (1..9999) and positive pitch.",
    summary: "Printer packet generation rejected a stale, forged, or misconfigured approval artifact.",
  },
  {
    code: "profile.unknown_preset",
    legacyCodes: ["UNKNOWN_PRINTER_PROFILE", "UNKNOWN_LABEL_SPEC", "UNKNOWN_SST_PRESET"],
    kinds: ["error"],
    paths: ["approval", "cli", "rest"],
    whereDefault: "/printerProfileId",
    hint: "Run `barcode-bqa profiles` to list valid printerProfileId, labelSpecId, and sstPresetId identifiers.",
    summary: "Requested printer profile, label specification, or SST preset identifier does not exist.",
  },
  {
    code: "digital_link.epc_invalid",
    legacyCodes: ["EPC_INVALID_URN", "EPC_INVALID_GCP_LENGTH", "EPC_UNSUPPORTED_SCHEME", "EPC_INVALID_EVENT"],
    kinds: ["error"],
    paths: ["cli", "api"],
    whereDefault: "/urn",
    hint: "Supply a valid GS1 TDS 2.3 EPC URN (sgtin, lgtin, sscc, sgln) or Digital Link / GS1 element string with companyPrefixLength in 6..12.",
    summary: "EPC URN translation or EPCIS 2.0.1 ObjectEvent construction failed scheme, company-prefix, or check-digit validation.",
  },
  {
    code: "server.auth_or_transport",
    legacyCodes: ["UNAUTHORIZED", "BODY_TOO_LARGE", "NON_LOOPBACK_HOST_FORBIDDEN", "BQA_SERVER_TOKEN_TOO_SHORT", "NOT_FOUND", "INVALID_URL"],
    kinds: ["error"],
    paths: ["rest"],
    whereDefault: "/",
    hint: "Bind only to loopback (127.0.0.1/::1/localhost), supply a >= 16-char Bearer token, and stay within body size caps.",
    summary: "Loopback HTTP service rejected the host binding, authentication header, route, or request body size.",
  },
  {
    code: "server.compute_budget_exceeded",
    legacyCodes: ["COMPUTE_BUDGET_EXCEEDED"],
    kinds: ["error"],
    paths: ["rest"],
    whereDefault: "/budgetMs",
    hint: "Keep decode pixel area <= 4,000,000 px (max 4096x4096) and budgetMs within 10..5000 ms.",
    summary: "Pre-execution compute budget guard rejected an oversized decode request before executing WASM.",
  },
  {
    code: "server.not_ready",
    legacyCodes: ["SERVER_NOT_READY"],
    kinds: ["unavailable"],
    paths: ["rest"],
    whereDefault: "/bqa/v1/ready",
    hint: "Wait for offline WASM reader warm-up to pass or inspect the readiness gate error before sending traffic.",
    summary: "Loopback HTTP service is alive but has not passed its offline WASM reader readiness gate.",
  },
  {
    code: "verifier.invalid_record",
    legacyCodes: ["SYNTHETIC_DECODE_CANNOT_BE_ISO_GRADE", "PREDICTED_GRADE_CANNOT_BE_VERIFIER_RECORD", "RAW_IMAGE_DATA_FORBIDDEN", "COMPOSITE_LINKAGE_WITHOUT_LINKED_CODE"],
    kinds: ["error", "warning"],
    paths: ["verifier", "rest", "api"],
    whereDefault: "/overallGrade",
    hint: "Record only calibrated physical ISO/IEC 15415/15416/29158 verifier outputs with summary reflectance statistics (no raw pixel arrays or predicted grades).",
    summary: "ISO verifier record failed schema, calibration-separation, or composite-linkage checks.",
  },
  {
    code: "vision.ambiguous_multi_barcode",
    legacyCodes: ["AMBIGUOUS_MULTI_BARCODE", "AMBIGUOUS_PHASE_RESULT"],
    kinds: ["error"],
    paths: ["vision", "rest", "api"],
    whereDefault: "/gray",
    hint: "Isolate a single barcode inside the aim line or tighten ROI framing; ambiguous scenes are rejected fail-closed.",
    summary: "Multiple barcodes or conflicting phase decodes were observed in the same frame.",
  },
  {
    code: "vision.binarization_conflict",
    legacyCodes: ["CONFLICTING_BINARIZATION_RESULTS"],
    kinds: ["error"],
    paths: ["vision", "api"],
    whereDefault: "/binarizationVote",
    hint: "Improve illumination/contrast or inspect the printed label; fewer than 3 of 4 binarization masks agreed.",
    summary: "Tier 2.5 multi-stage binarization vote failed to achieve 3-of-4 consensus.",
  },
  {
    code: "vision.cascade_fallback_used",
    legacyCodes: ["CASCADE_FALLBACK_USED"],
    kinds: ["info"],
    paths: ["vision", "api"],
    whereDefault: "/cascadeStage",
    hint: "Inspect cascadeAttempts to see why earlier fast-path stages did not decode.",
    summary: "A fallback tier (Tier 2, Tier 2.5, or Tier 3) rescued decoding after earlier stages produced no read.",
  },
  {
    code: "vision.closed_set_rejected",
    legacyCodes: ["NOT_IN_CLOSED_SET", "INVALID_CLOSED_SET"],
    kinds: ["error"],
    paths: ["vision", "api"],
    whereDefault: "/closedSet",
    hint: "Supply valid 64-hex SHA-256 payload digests and verify the scanned label belongs to the authorized batch.",
    summary: "Decoded payload digest did not match the opt-in closed-set allowlist or closedSet input was malformed.",
  },
  {
    code: "vision.invalid_input",
    legacyCodes: ["INVALID_DECODE_INPUT", "GRAY_LENGTH_MISMATCH", "INVALID_OPTICAL_INPUT", "INVALID_BLUR_INPUT", "INVALID_HOMOGRAPHY_QUAD"],
    kinds: ["error"],
    paths: ["vision", "rest", "api"],
    whereDefault: "/grayBase64",
    hint: "Provide width*height matching Uint8Array luminance bytes within 1..4,000,000 pixels.",
    summary: "Vision decode or optical calculator received malformed image buffer dimensions or parameters.",
  },
  {
    code: "vision.stack_limit_exceeded",
    legacyCodes: ["LUCKY_STACK_FRAME_LIMIT_EXCEEDED", "DECONVOLVE_SIGNAL_LIMIT_EXCEEDED", "RCR_LIMIT_EXCEEDED"],
    kinds: ["error"],
    paths: ["vision", "api"],
    whereDefault: "/frames",
    hint: "Keep lucky-stacking burst size within 1..64 frames, 1D deconvolution scanlines within 16..16,384 samples, and RCR arrays <= 1,000,000 elements.",
    summary: "Multi-frame lucky stacking, 1D Richardson-Lucy deconvolution, or RCR outlier filtering exceeded deterministic compute limits.",
  },
  {
    code: "vision.no_read_or_timeout",
    legacyCodes: ["NO_READ", "TIER3_TIMEOUT", "OFFLINE_READER_ERROR", "STRESS_NO_READ_LIMIT", "RENDER_SUPERSEDED"],
    kinds: ["error", "unavailable"],
    paths: ["vision", "approval", "rest", "api"],
    whereDefault: "/budgetMs",
    hint: "Increase budgetMs, ensure the offline WASM reader is initialized, or improve contrast/dot pitch.",
    summary: "No valid barcode was decoded within the dispatch budget, or the offline reader was unavailable.",
  },
];

export const ERROR_CODE_CATALOGUE = Object.freeze(
  _diagRawCatalogue
    .slice()
    .sort((a, b) => a.code.localeCompare(b.code))
    .map((entry) => Object.freeze({
      ...entry,
      legacyCodes: Object.freeze(entry.legacyCodes.slice()),
      kinds: Object.freeze(entry.kinds.slice()),
      paths: Object.freeze(entry.paths.slice()),
    })),
);

const _diagByCanonical = new Map();
const _diagByLegacy = new Map();
for (const _entry of ERROR_CODE_CATALOGUE) {
  _diagByCanonical.set(_entry.code, _entry);
  for (const _legacy of _entry.legacyCodes) {
    _diagByLegacy.set(_legacy, _entry);
  }
}

/**
 * Look up a catalogue entry by canonical `area.problem` code or legacy uppercase code
 * (including `PREFIX:detail` forms such as `GS1_CHECK_DIGIT_ERROR:01` or `INVALID_OPTION:copies`).
 */
export function lookupErrorCode(codeOrMessage) {
  if (typeof codeOrMessage !== "string" || !codeOrMessage.trim()) return null;
  const trimmed = codeOrMessage.trim();
  if (_diagByCanonical.has(trimmed)) return _diagByCanonical.get(trimmed);
  if (_diagByLegacy.has(trimmed)) return _diagByLegacy.get(trimmed);
  const head = trimmed.split(":", 1)[0];
  if (_diagByCanonical.has(head)) return _diagByCanonical.get(head);
  if (_diagByLegacy.has(head)) return _diagByLegacy.get(head);
  return null;
}

export class BqaError extends Error {
  constructor(code, messageOrOptions = {}, maybeOptions = {}) {
    const opts = typeof messageOrOptions === "string"
      ? { ...(maybeOptions || {}), message: messageOrOptions }
      : (messageOrOptions || {});
    const { message = null, where = null, hint = null, details = null, status = null, legacyError = null } = opts;
    const entry = lookupErrorCode(code);
    const canonical = entry ? entry.code : (typeof code === "string" && code ? code : "input.invalid_option");
    const msg = message || legacyError || (entry ? entry.legacyCodes[0] : canonical);
    super(msg);
    this.name = "BqaError";
    this.code = canonical;
    this.where = where ?? entry?.whereDefault ?? null;
    this.hint = hint ?? entry?.hint ?? null;
    this.details = details ?? null;
    if (status !== null && status !== undefined) this.status = status;
  }
}

export function createBqaError(code, messageOrOptions = {}, maybeOptions = {}) {
  return new BqaError(code, messageOrOptions, maybeOptions);
}

function _diagSanitizeDetails(value, depth = 0) {
  if (depth > 64) return { valid: false };
  if (value === null || typeof value === "boolean" || typeof value === "string") return { valid: true };
  if (typeof value === "number") return { valid: Number.isFinite(value) };
  if (Array.isArray(value)) {
    for (const item of value) {
      if (!_diagSanitizeDetails(item, depth + 1).valid) return { valid: false };
    }
    return { valid: true };
  }
  if (typeof value === "object") {
    for (const v of Object.values(value)) {
      if (!_diagSanitizeDetails(v, depth + 1).valid) return { valid: false };
    }
    return { valid: true };
  }
  return { valid: false };
}

/**
 * Never-throwing structured error serializer matching `{ ok: false, error, code?, where?, hint?, details? }`.
 * Drops `details` if empty, non-object, contains NaN/Infinity, or exceeds 64 nesting levels.
 */
export function formatErrorPayload(err, { fallbackError = "INTERNAL_ERROR" } = {}) {
  let msg = fallbackError;
  try {
    if (typeof err === "string" && err) msg = err;
    else if (err && typeof err.message === "string" && err.message) msg = err.message;
    else if (err && err.name) msg = String(err.name);
  } catch {
    msg = fallbackError;
  }

  let rawCode = null;
  let rawWhere = null;
  let rawHint = null;
  let rawDetails = null;
  try {
    if (err && typeof err.code === "string" && err.code) rawCode = err.code;
    if (err && typeof err.where === "string" && err.where) rawWhere = err.where;
    if (err && typeof err.hint === "string" && err.hint) rawHint = err.hint;
    if (err && err.details && typeof err.details === "object" && !Array.isArray(err.details)) {
      rawDetails = err.details;
    }
  } catch {
    // Report the failure without raising a secondary error.
  }

  const entry = lookupErrorCode(rawCode) || lookupErrorCode(msg);
  const out = { ok: false, error: msg };
  const code = rawCode || entry?.code || null;
  const where = rawWhere || entry?.whereDefault || null;
  const hint = rawHint || entry?.hint || null;

  if (code) out.code = code;
  if (where) out.where = where;
  if (hint) out.hint = hint;
  if (rawDetails && Object.keys(rawDetails).length > 0 && _diagSanitizeDetails(rawDetails, 0).valid) {
    try {
      JSON.stringify(rawDetails);
      out.details = rawDetails;
    } catch {
      // Omit non-JSON-serializable details cleanly.
    }
  }
  return out;
}

/**
 * Create a structured finding with closed `kind` (`error|unavailable|deferred|warning|info`).
 */
export function makeFinding({ kind, code = null, message, where = null, hint = null, details = null }) {
  if (!_diagFindingKindSet.has(kind)) {
    throw createBqaError("input.invalid_option", {
      message: `INVALID_FINDING_KIND:${kind}`,
      where: "/kind",
      hint: `Use one of: ${FINDING_KINDS.join(", ")}.`,
    });
  }
  const entry = lookupErrorCode(code) || lookupErrorCode(message);
  const out = {
    kind,
    error: String(message ?? entry?.summary ?? ""),
  };
  const resolvedCode = code || entry?.code || null;
  const resolvedWhere = where || entry?.whereDefault || null;
  const resolvedHint = hint || entry?.hint || null;
  if (resolvedCode) out.code = resolvedCode;
  if (resolvedWhere) out.where = resolvedWhere;
  if (resolvedHint) out.hint = resolvedHint;
  if (details && typeof details === "object" && !Array.isArray(details) && Object.keys(details).length > 0 && _diagSanitizeDetails(details, 0).valid) {
    out.details = details;
  }
  return out;
}

/**
 * Partition findings by kind. Enforces the non-refusal invariant:
 * `ok` is false whenever `errors` is non-empty (or when `strict` is true and `unavailable` is non-empty).
 * `info` findings never leak into `warnings`.
 */
export function partitionFindings(findings = [], { strict = false } = {}) {
  const buckets = { errors: [], unavailable: [], deferred: [], warnings: [], info: [] };
  for (const f of findings) {
    if (!f || !_diagFindingKindSet.has(f.kind)) continue;
    if (f.kind === "error") buckets.errors.push(f);
    else if (f.kind === "unavailable") buckets.unavailable.push(f);
    else if (f.kind === "deferred") buckets.deferred.push(f);
    else if (f.kind === "warning") buckets.warnings.push(f);
    else if (f.kind === "info") buckets.info.push(f);
  }
  const ok = buckets.errors.length === 0 && (!strict || buckets.unavailable.length === 0);
  return { ok, ...buckets };
}

function _diagEscapePointerSegment(seg) {
  return String(seg).replace(/~/g, "~0").replace(/\//g, "~1");
}

/**
 * Strict RFC 8259 JSON parser that rejects duplicate object keys at every depth
 * (`json.duplicate_key` with RFC 6901 JSON Pointer in `where`) and enforces `maxDepth`.
 */
export function parseStrictJson(rawText, { maxDepth = 64, requireObject = false } = {}) {
  if (typeof rawText !== "string") {
    throw createBqaError("json.parse_error", { message: "INVALID_JSON", status: 400 });
  }
  const src = rawText;
  const len = src.length;
  let pos = 0;

  const skipWs = () => {
    while (pos < len) {
      const c = src.charCodeAt(pos);
      if (c === 32 || c === 9 || c === 10 || c === 13) pos++;
      else break;
    }
  };

  const failParse = (ptr, detail) => {
    throw createBqaError("json.parse_error", {
      message: "INVALID_JSON",
      where: ptr || "/",
      details: { offset: pos, reason: detail },
      status: 400,
    });
  };

  const parseString = (ptr) => {
    if (src.charCodeAt(pos) !== 34) failParse(ptr, "expected_quote");
    const start = pos;
    pos++;
    while (pos < len) {
      const c = src.charCodeAt(pos);
      if (c === 34) {
        pos++;
        try {
          return JSON.parse(src.slice(start, pos));
        } catch {
          failParse(ptr, "malformed_string");
        }
      }
      if (c === 92) {
        pos += 2;
        if (pos > len) failParse(ptr, "unterminated_escape");
        continue;
      }
      if (c < 0x20) failParse(ptr, "unescaped_control_char");
      pos++;
    }
    failParse(ptr, "unterminated_string");
  };

  const parsePrimitive = (ptr) => {
    const start = pos;
    const ch = src[pos];
    if (ch === "t" && src.startsWith("true", pos)) { pos += 4; return true; }
    if (ch === "f" && src.startsWith("false", pos)) { pos += 5; return false; }
    if (ch === "n" && src.startsWith("null", pos)) { pos += 4; return null; }
    // Number token
    while (pos < len) {
      const c = src.charCodeAt(pos);
      if ((c >= 48 && c <= 57) || c === 45 || c === 43 || c === 46 || c === 101 || c === 69) pos++;
      else break;
    }
    if (pos === start) failParse(ptr, "unexpected_token");
    const rawNum = src.slice(start, pos);
    if (!/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(rawNum)) {
      failParse(ptr, "invalid_number");
    }
    const num = Number(rawNum);
    if (!Number.isFinite(num)) failParse(ptr, "non_finite_number");
    return num;
  };

  const parseValue = (ptr, depth) => {
    skipWs();
    if (pos >= len) failParse(ptr, "unexpected_eof");
    const ch = src[pos];
    if (ch === "{") {
      if (depth + 1 > maxDepth) {
        throw createBqaError("json.depth_exceeded", {
          message: "JSON_DEPTH_EXCEEDED",
          where: ptr || "/",
          details: { maxDepth },
          status: 400,
        });
      }
      pos++;
      skipWs();
      const obj = {};
      const seen = new Set();
      if (pos < len && src[pos] === "}") {
        pos++;
        return obj;
      }
      while (true) {
        skipWs();
        if (pos >= len || src[pos] !== '"') failParse(ptr, "expected_object_key");
        const key = parseString(ptr);
        const childPtr = `${ptr}/${_diagEscapePointerSegment(key)}`;
        if (seen.has(key)) {
          throw createBqaError("json.duplicate_key", {
            message: "DUPLICATE_JSON_KEY",
            where: childPtr,
            details: { key },
            status: 400,
          });
        }
        seen.add(key);
        skipWs();
        if (pos >= len || src[pos] !== ":") failParse(childPtr, "expected_colon");
        pos++;
        const val = parseValue(childPtr, depth + 1);
        if (key === "__proto__") {
          Object.defineProperty(obj, key, { value: val, enumerable: true, configurable: true, writable: true });
        } else {
          obj[key] = val;
        }
        skipWs();
        if (pos >= len) failParse(ptr, "unterminated_object");
        if (src[pos] === "}") { pos++; return obj; }
        if (src[pos] !== ",") failParse(ptr, "expected_comma_or_brace");
        pos++;
      }
    }
    if (ch === "[") {
      if (depth + 1 > maxDepth) {
        throw createBqaError("json.depth_exceeded", {
          message: "JSON_DEPTH_EXCEEDED",
          where: ptr || "/",
          details: { maxDepth },
          status: 400,
        });
      }
      pos++;
      skipWs();
      const arr = [];
      if (pos < len && src[pos] === "]") {
        pos++;
        return arr;
      }
      let idx = 0;
      while (true) {
        const childPtr = `${ptr}/${idx}`;
        arr.push(parseValue(childPtr, depth + 1));
        idx++;
        skipWs();
        if (pos >= len) failParse(ptr, "unterminated_array");
        if (src[pos] === "]") { pos++; return arr; }
        if (src[pos] !== ",") failParse(ptr, "expected_comma_or_bracket");
        pos++;
      }
    }
    if (ch === '"') return parseString(ptr);
    return parsePrimitive(ptr);
  };

  const value = parseValue("", 0);
  skipWs();
  if (pos !== len) failParse("/", "trailing_tokens");
  if (requireObject && (value === null || typeof value !== "object" || Array.isArray(value))) {
    throw createBqaError("json.parse_error", {
      message: "INVALID_JSON_OBJECT",
      where: "/",
      hint: "Top-level JSON value must be a JSON object ({...}).",
      status: 400,
    });
  }
  return value;
}

/**
 * Validate a deterministic fault-injection hook specification (fail-closed on unknown names).
 */
export function validateFaultSpec(spec) {
  if (spec === null || spec === undefined || spec === "") return null;
  if (typeof spec !== "string") {
    throw createBqaError("fault.unknown_hook", {
      message: `UNKNOWN_FAULT_HOOK:${String(spec)}`,
      where: "/faultHook",
      details: { allowed: Object.keys(FAULT_HOOKS) },
    });
  }
  const trimmed = spec.trim();
  if (!trimmed) return null;
  if (!_diagFaultHookSet.has(trimmed)) {
    throw createBqaError("fault.unknown_hook", {
      message: `UNKNOWN_FAULT_HOOK:${trimmed}`,
      where: "/faultHook",
      details: { received: trimmed, allowed: Object.keys(FAULT_HOOKS) },
    });
  }
  return trimmed;
}

/**
 * Read active fault hook from explicit option override or `process.env.BQA_TEST_FAULT`.
 * Never silently ignores an unknown hook value.
 */
export function readActiveFault(override = null) {
  if (override !== null && override !== undefined) {
    return validateFaultSpec(override);
  }
  const envVal = typeof globalThis.process !== "undefined" && globalThis.process?.env
    ? globalThis.process.env.BQA_TEST_FAULT
    : undefined;
  return validateFaultSpec(envVal);
}

export function faultWarningMessage(hookName) {
  return `test hook BQA_TEST_FAULT='${hookName}' is active`;
}

/**
 * Deterministic timestamp resolver honoring the Reproducible Builds
 * `SOURCE_DATE_EPOCH` specification (non-negative integer Unix seconds)
 * whenever an explicit timestamp is not passed.
 */
export function resolveDeterministicNow(explicitNow = null) {
  if (explicitNow !== null && explicitNow !== undefined && explicitNow !== "") {
    let ms;
    if (typeof explicitNow === "number") {
      ms = explicitNow;
    } else if (explicitNow instanceof Date) {
      ms = explicitNow.getTime();
    } else if (typeof explicitNow === "string") {
      ms = Date.parse(explicitNow);
    } else {
      ms = NaN;
    }
    if (!Number.isFinite(ms)) {
      throw createBqaError("input.invalid_option", {
        message: "INVALID_TIMESTAMP",
        where: "/now",
        hint: "Supply a valid ISO-8601 timestamp string or finite epoch milliseconds.",
      });
    }
    return { ms, iso: new Date(ms).toISOString(), source: "explicit" };
  }

  const rawEnv = typeof globalThis.process !== "undefined" && globalThis.process?.env
    ? globalThis.process.env.SOURCE_DATE_EPOCH
    : undefined;
  if (rawEnv !== undefined && rawEnv !== null && String(rawEnv).trim() !== "") {
    const trimmed = String(rawEnv).trim();
    if (!/^\d+$/.test(trimmed)) {
      throw createBqaError("input.invalid_option", {
        message: "INVALID_SOURCE_DATE_EPOCH",
        where: "/SOURCE_DATE_EPOCH",
        hint: "Set SOURCE_DATE_EPOCH to a non-negative base-10 integer Unix timestamp in seconds.",
      });
    }
    const epochSeconds = Number(trimmed);
    const ms = epochSeconds * 1000;
    if (!Number.isSafeInteger(ms)) {
      throw createBqaError("input.invalid_option", {
        message: "INVALID_SOURCE_DATE_EPOCH",
        where: "/SOURCE_DATE_EPOCH",
        hint: "SOURCE_DATE_EPOCH value exceeds safe timestamp bounds.",
      });
    }
    return { ms, iso: new Date(ms).toISOString(), source: "SOURCE_DATE_EPOCH", epochSeconds };
  }

  const ms = Date.now();
  return { ms, iso: new Date(ms).toISOString(), source: "wall_clock" };
}

/**
 * Standardized provenance metadata envelope (conceptually informed by AstroQ
 * `provenance` responses) recording dataset identity, computation vs cache origin,
 * `SOURCE_DATE_EPOCH`-aware timestamp, inputs, and separated compute/serve timings.
 */
export function buildProvenanceEnvelope({
  dataset = "bqa",
  source = "computed",
  cached = false,
  inputs = [],
  now = null,
  computedMs = null,
  servedMs = null,
  version = null,
} = {}) {
  const ts = resolveDeterministicNow(now);
  return {
    dataset: String(dataset || "bqa"),
    source: String(source || "computed"),
    cached: Boolean(cached),
    timestamp: ts.iso,
    timestampSource: ts.source,
    inputs: Array.isArray(inputs) ? inputs.slice() : [],
    ...(computedMs != null && Number.isFinite(Number(computedMs)) ? { computedMs: Number(Number(computedMs).toFixed(2)) } : {}),
    ...(servedMs != null && Number.isFinite(Number(servedMs)) ? { servedMs: Number(Number(servedMs).toFixed(2)) } : {}),
    ...(version ? { version: String(version) } : {}),
  };
}

/**
 * Deterministically render `docs/reference/error-codes.md` from `ERROR_CODE_CATALOGUE`.
 */
export function renderErrorCodesMarkdown() {
  const esc = (s) => String(s).replace(/\|/g, "\\|").replace(/\n/g, " ");
  const lines = [
    "# Error codes",
    "",
    "<!-- Generated by scripts/gen-error-codes.mjs from lib/core/diagnostics.mjs; do not edit by hand. -->",
    "",
    "Every structured error or finding across the BarcodeQA CLI, loopback REST service, and isomorphic core maps to a stable canonical code of the form `area.problem`, paired with a legacy uppercase `error` string, an RFC 6901 JSON Pointer (`where`), and an actionable `hint`.",
    "",
    "A finding carries one of five closed kinds:",
    "",
    "| kind | meaning |",
    "| --- | --- |",
    "| `error` | The input or contract is invalid and is refused. Never coexists with `ok: true`. |",
    "| `unavailable` | The request is valid, but a required runtime capability (such as the offline WASM reader) is unavailable. |",
    "| `deferred` | A check requires an external step (such as physical calibrated ISO verification on printed stock). |",
    "| `warning` | Valid execution with an operational or test-hook disclosure (e.g., active `BQA_TEST_FAULT`). |",
    "| `info` | Method provenance (e.g., which vision fallback tier rescued a decode); reported in `findings`, never in `warnings`. |",
    "",
    `Total catalogued codes: **${ERROR_CODE_CATALOGUE.length}**.`,
    "",
  ];

  const areas = [...new Set(ERROR_CODE_CATALOGUE.map((e) => e.code.split(".")[0]))]
    .sort((a, b) => (ERROR_CODE_AREAS[a] || a).toLowerCase().localeCompare((ERROR_CODE_AREAS[b] || b).toLowerCase()));

  for (const area of areas) {
    lines.push(`## ${ERROR_CODE_AREAS[area] || area} (\`${area}\`)`);
    lines.push("");
    lines.push("| code | kind | paths | legacy error(s) | summary |");
    lines.push("| --- | --- | --- | --- | --- |");
    for (const e of ERROR_CODE_CATALOGUE) {
      if (e.code.split(".")[0] !== area) continue;
      const legacy = e.legacyCodes.map((c) => `\`${c}\``).join(", ");
      lines.push(`| \`${e.code}\` | ${e.kinds.join(", ")} | ${e.paths.join(", ")} | ${legacy} | ${esc(e.summary)} |`);
    }
    lines.push("");
  }

  return lines.join("\n");
}
