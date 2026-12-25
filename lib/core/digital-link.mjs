/**
 * Opt-in GS1 Digital Link URI parser (v0.3.0):
 * - Offline-first, deterministic: no resolver/network call is ever made.
 * - Supports the standard path form (`/01/<gtin>/10/<lot>?17=<date>`) and the
 *   compressed query-only form (`?01=<gtin>&10=<lot>&17=<date>`).
 * - Reuses parseGs1ElementString() for Mod-10 check digits, YYMMDD dates,
 *   required AIs, duplicate AI rejection and the GS1 character set.
 * - AI processing is order-independent: the canonical element string sorts AIs
 *   numerically and inserts 0x1D after every variable-length AI that is not last.
 * - Failures return explicit DL_* error codes.
 */

import {
  computeGs1Mod10,
  isGs1VariableLengthAi,
  parseGs1ElementString,
  verifyGs1Mod10,
} from "./gs1.mjs";
import { resolveDeterministicNow } from "./diagnostics.mjs";

const PRIMARY_KEYS = new Set(["00", "01", "253", "255", "401", "402", "414", "415", "417"]);

function fail(code, extra = {}) {
  return { ok: false, code, resolverCalled: false, offlineFirst: true, ...extra };
}

function decodeComponent(raw) {
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}

function parseQuery(query) {
  const pairs = [];
  if (!query) return { ok: true, pairs };
  for (const part of query.split("&")) {
    if (part === "") continue;
    const eq = part.indexOf("=");
    if (eq <= 0) return { ok: false, code: "DL_INVALID_QUERY" };
    const ai = decodeComponent(part.slice(0, eq));
    const value = decodeComponent(part.slice(eq + 1));
    if (ai === null || value === null) return { ok: false, code: "DL_INVALID_ENCODING" };
    if (!/^\d{2,4}$/.test(ai)) return { ok: false, code: "DL_INVALID_AI_KEY" };
    pairs.push({ ai, value });
  }
  return { ok: true, pairs };
}

function sortPairs(pairs) {
  return [...pairs].sort((a, b) => Number(a.ai) - Number(b.ai) || a.ai.localeCompare(b.ai));
}

function buildElementString(pairs) {
  const sorted = sortPairs(pairs);
  let out = "";
  for (let i = 0; i < sorted.length; i++) {
    const { ai, value } = sorted[i];
    out += ai + value;
    if (i < sorted.length - 1 && isGs1VariableLengthAi(ai)) out += "\x1d";
  }
  return { elementString: out, sorted };
}

function encodeValue(value) {
  // Encode characters that are not unreserved in a URI path/query segment.
  return encodeURIComponent(value).replace(/%2D/gi, "-").replace(/%2E/gi, ".").replace(/%5F/gi, "_").replace(/%7E/gi, "~");
}

/**
 * Parses a GS1 Digital Link URI locally.
 *
 * @param {string} input
 * @param {object} [options]
 * @param {"auto"|boolean} [options.compressed="auto"]
 * @param {boolean} [options.requireHttps=false]
 * @returns {object} { ok, format, fields, byAi, canonicalElementString, gtin, lotId,
 *   serialNo, itemCode, orderNo, primaryKey, resolverCalled:false, offlineFirst:true } or { ok:false, code }
 */
export function parseGs1DigitalLink(input, { compressed = "auto", requireHttps = false } = {}) {
  if (typeof input !== "string" || input.trim().length === 0) return fail("DL_INVALID_URI");
  if (!["auto", true, false].includes(compressed)) return fail("DL_INVALID_COMPRESSED_OPTION");
  const text = input.trim();
  let url;
  try {
    url = new URL(text);
  } catch {
    return fail("DL_INVALID_URI");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return fail("DL_INVALID_SCHEME");
  if (requireHttps && url.protocol !== "https:") return fail("DL_HTTPS_REQUIRED");
  if (url.username || url.password) return fail("DL_CREDENTIALS_NOT_ALLOWED");
  if (url.hash) return fail("DL_FRAGMENT_NOT_ALLOWED");

  const rawPath = url.pathname.replace(/^\/+|\/+$/g, "");
  const pathSegments = rawPath === "" ? [] : rawPath.split("/");
  if (pathSegments.length % 2 !== 0) return fail("DL_INVALID_PATH");
  const pathPairs = [];
  for (let i = 0; i < pathSegments.length; i += 2) {
    const ai = decodeComponent(pathSegments[i]);
    const value = decodeComponent(pathSegments[i + 1]);
    if (ai === null || value === null) return fail("DL_INVALID_ENCODING");
    if (!/^\d{2,4}$/.test(ai)) return fail("DL_INVALID_AI_KEY");
    pathPairs.push({ ai, value });
  }
  const queryResult = parseQuery(url.search.startsWith("?") ? url.search.slice(1) : url.search);
  if (!queryResult.ok) return fail(queryResult.code);

  let format;
  if (pathPairs.length === 0) {
    if (queryResult.pairs.length === 0) return fail("DL_EMPTY");
    format = "digital-link-compressed";
  } else {
    format = "digital-link";
  }
  if (compressed === true && format !== "digital-link-compressed") return fail("DL_NOT_COMPRESSED");
  if (compressed === false && format === "digital-link-compressed") return fail("DL_COMPRESSED_NOT_ALLOWED");

  const all = [...pathPairs, ...queryResult.pairs];
  if (all.length === 0) return fail("DL_EMPTY");
  const seen = new Set();
  for (const { ai } of all) {
    if (seen.has(ai)) return fail(`DL_DUPLICATE_AI:${ai}`);
    seen.add(ai);
  }
  const primary = all.find((pair) => PRIMARY_KEYS.has(pair.ai));
  if (!primary) return fail("DL_PRIMARY_KEY_REQUIRED");
  const primaryAi = primary.ai;

  const { elementString, sorted } = buildElementString(all);
  let parsed;
  try {
    parsed = parseGs1ElementString(elementString);
  } catch (err) {
    const code = err instanceof Error ? err.message.replace(/^GS1_/, "DL_") : "DL_PARSE_ERROR";
    return fail(code, { canonicalElementString: elementString });
  }
  const byAi = parsed.byAi;
  return {
    ok: true,
    format,
    fields: parsed.fields,
    byAi,
    canonicalElementString: elementString,
    gtin: byAi["01"] ?? null,
    lotId: byAi["10"] ?? null,
    serialNo: byAi["21"] ?? null,
    itemCode: byAi["240"] ?? byAi["241"] ?? byAi["01"] ?? null,
    orderNo: byAi["400"] ?? null,
    primaryKey: primaryAi,
    resolverCalled: false,
    offlineFirst: true,
  };
}

/**
 * Builds a deterministic GS1 Digital Link URI from an element string or an
 * object carrying `byAi`/`fields`/`canonicalElementString`. AIs are sorted
 * numerically with the primary key first, matching parseGs1DigitalLink().
 */
export function buildGs1DigitalLink(input, { origin = "https://example.com", compressed = false } = {}) {
  let byAi;
  if (typeof input === "string") {
    if (/^https?:\/\//i.test(input)) {
      const parsed = parseGs1DigitalLink(input);
      if (!parsed.ok) throw new Error(parsed.code);
      byAi = parsed.byAi;
    } else {
      const parsed = parseGs1ElementString(input);
      byAi = parsed.byAi;
    }
  } else if (input && typeof input === "object") {
    if (input.byAi && typeof input.byAi === "object") byAi = input.byAi;
    else if (typeof input.canonicalElementString === "string") byAi = parseGs1ElementString(input.canonicalElementString).byAi;
  }
  if (!byAi) throw new Error("DL_INVALID_BUILD_INPUT");
  const pairs = Object.entries(byAi).map(([ai, value]) => ({ ai, value: String(value) }));
  if (!pairs.length) throw new Error("DL_EMPTY");
  const sorted = sortPairs(pairs);
  let primaryIdx = sorted.findIndex((p) => PRIMARY_KEYS.has(p.ai));
  if (primaryIdx < 0) throw new Error("DL_PRIMARY_KEY_REQUIRED");
  if (primaryIdx > 0) {
    const [primary] = sorted.splice(primaryIdx, 1);
    sorted.unshift(primary);
  }
  const base = origin.replace(/\/+$/, "");
  if (compressed) {
    const query = sorted.map(({ ai, value }) => `${ai}=${encodeValue(value)}`).join("&");
    return `${base}?${query}`;
  }
  const [primary, ...rest] = sorted;
  const path = [`${primary.ai}/${encodeValue(primary.value)}`, ...rest.map(({ ai, value }) => `${ai}/${encodeValue(value)}`)];
  return `${base}/${path.join("/")}`;
}

function _epcEncodeSegment(value) {
  return encodeURIComponent(String(value))
    .replace(/%2D/gi, "-")
    .replace(/%2E/gi, ".")
    .replace(/%5F/gi, "_")
    .replace(/%21/gi, "!")
    .replace(/%27/gi, "'")
    .replace(/%28/gi, "(")
    .replace(/%29/gi, ")")
    .replace(/%2A/gi, "*");
}

function _epcDecodeSegment(value) {
  try {
    return decodeURIComponent(String(value));
  } catch {
    return null;
  }
}

function _epcExtractByAi(input) {
  if (typeof input === "string") {
    const text = input.trim();
    if (!text) return { ok: false, code: "DL_EMPTY" };
    if (/^https?:\/\//i.test(text)) {
      const parsed = parseGs1DigitalLink(text);
      if (!parsed.ok) return { ok: false, code: parsed.code };
      return { ok: true, byAi: parsed.byAi, canonicalElementString: parsed.canonicalElementString };
    }
    try {
      const parsed = parseGs1ElementString(text);
      const pairs = Object.entries(parsed.byAi).map(([ai, value]) => ({ ai, value: String(value) }));
      return { ok: true, byAi: parsed.byAi, canonicalElementString: buildElementString(pairs).elementString };
    } catch (err) {
      return { ok: false, code: err instanceof Error ? err.message : "GS1_PARSE_ERROR" };
    }
  }
  if (input && typeof input === "object") {
    if (input.byAi && typeof input.byAi === "object") {
      const pairs = Object.entries(input.byAi).map(([ai, value]) => ({ ai, value: String(value) }));
      const canonicalElementString = buildElementString(pairs).elementString;
      try {
        const verified = parseGs1ElementString(canonicalElementString);
        return { ok: true, byAi: verified.byAi, canonicalElementString };
      } catch (err) {
        return { ok: false, code: err instanceof Error ? err.message : "GS1_PARSE_ERROR" };
      }
    }
    if (typeof input.canonicalElementString === "string") {
      return _epcExtractByAi(input.canonicalElementString);
    }
  }
  return { ok: false, code: "DL_INVALID_BUILD_INPUT" };
}

/**
 * Offline GS1 Tag Data Standard (TDS 2.3) translator from a GS1 Digital Link URI
 * or GS1 element string to a pure-identity or class-level EPC URN:
 * - AI (01) + (21) -> `urn:epc:id:sgtin:<gcp>.<ind+itemRef>.<serial>` (instance)
 * - AI (01) + (10) -> `urn:epc:class:lgtin:<gcp>.<ind+itemRef>.<lot>` (class)
 * - AI (01) only   -> `urn:epc:idpat:sgtin:<gcp>.<ind+itemRef>.*` (class pattern)
 * - AI (00)        -> `urn:epc:id:sscc:<gcp>.<ext+serialRef>` (instance)
 * - AI (414)       -> `urn:epc:id:sgln:<gcp>.<locRef>.<ext>` (instance)
 */
export function digitalLinkToEpcUrn(input, {
  companyPrefixLength = 7,
  origin = "https://id.gs1.org",
  sglnExtension = "0",
} = {}) {
  if (!Number.isInteger(companyPrefixLength) || companyPrefixLength < 6 || companyPrefixLength > 12) {
    return fail("EPC_INVALID_GCP_LENGTH", { companyPrefixLength });
  }
  const extracted = _epcExtractByAi(input);
  if (!extracted.ok) return fail(extracted.code);
  const { byAi, canonicalElementString } = extracted;

  if (byAi["01"]) {
    const gtin14 = String(byAi["01"]);
    if (gtin14.length !== 14 || !verifyGs1Mod10(gtin14)) return fail("GS1_CHECK_DIGIT_ERROR:01");
    const indicator = gtin14[0];
    const companyPrefix = gtin14.slice(1, 1 + companyPrefixLength);
    const itemRef = indicator + gtin14.slice(1 + companyPrefixLength, 13);
    const digitalLink = buildGs1DigitalLink({ byAi }, { origin });
    const lotClassUrn = byAi["10"] ? `urn:epc:class:lgtin:${companyPrefix}.${itemRef}.${_epcEncodeSegment(byAi["10"])}` : null;

    if (byAi["21"]) {
      const urn = `urn:epc:id:sgtin:${companyPrefix}.${itemRef}.${_epcEncodeSegment(byAi["21"])}`;
      return {
        ok: true,
        scheme: "sgtin",
        level: "instance",
        urn,
        epcClassUrn: lotClassUrn,
        companyPrefixLength,
        companyPrefix,
        itemRef,
        serial: byAi["21"],
        lot: byAi["10"] ?? null,
        canonicalElementString,
        digitalLink,
        byAi: { ...byAi },
        resolverCalled: false,
        offlineFirst: true,
      };
    }
    if (byAi["10"]) {
      return {
        ok: true,
        scheme: "lgtin",
        level: "class",
        urn: lotClassUrn,
        epcClassUrn: lotClassUrn,
        companyPrefixLength,
        companyPrefix,
        itemRef,
        lot: byAi["10"],
        canonicalElementString,
        digitalLink,
        byAi: { ...byAi },
        resolverCalled: false,
        offlineFirst: true,
      };
    }
    const patternUrn = `urn:epc:idpat:sgtin:${companyPrefix}.${itemRef}.*`;
    return {
      ok: true,
      scheme: "sgtin_class",
      level: "class",
      urn: patternUrn,
      epcClassUrn: patternUrn,
      companyPrefixLength,
      companyPrefix,
      itemRef,
      canonicalElementString,
      digitalLink,
      byAi: { ...byAi },
      resolverCalled: false,
      offlineFirst: true,
    };
  }

  if (byAi["00"]) {
    const sscc18 = String(byAi["00"]);
    if (sscc18.length !== 18 || !verifyGs1Mod10(sscc18)) return fail("GS1_CHECK_DIGIT_ERROR:00");
    const ext = sscc18[0];
    const companyPrefix = sscc18.slice(1, 1 + companyPrefixLength);
    const serialRef = ext + sscc18.slice(1 + companyPrefixLength, 17);
    const urn = `urn:epc:id:sscc:${companyPrefix}.${serialRef}`;
    return {
      ok: true,
      scheme: "sscc",
      level: "instance",
      urn,
      epcClassUrn: null,
      companyPrefixLength,
      companyPrefix,
      serialRef,
      canonicalElementString,
      digitalLink: buildGs1DigitalLink({ byAi }, { origin }),
      byAi: { ...byAi },
      resolverCalled: false,
      offlineFirst: true,
    };
  }

  if (byAi["414"]) {
    const gln13 = String(byAi["414"]);
    if (gln13.length !== 13 || !verifyGs1Mod10(gln13)) return fail("GS1_GLN_ERROR:414");
    const companyPrefix = gln13.slice(0, companyPrefixLength);
    const locationRef = gln13.slice(companyPrefixLength, 12);
    const ext = String(sglnExtension ?? "0");
    const urn = `urn:epc:id:sgln:${companyPrefix}.${locationRef}.${_epcEncodeSegment(ext)}`;
    return {
      ok: true,
      scheme: "sgln",
      level: "instance",
      urn,
      epcClassUrn: null,
      companyPrefixLength,
      companyPrefix,
      locationRef,
      extension: ext,
      canonicalElementString,
      digitalLink: buildGs1DigitalLink({ byAi }, { origin }),
      byAi: { ...byAi },
      resolverCalled: false,
      offlineFirst: true,
    };
  }

  return fail("EPC_UNSUPPORTED_SCHEME");
}

/**
 * Offline GS1 Tag Data Standard (TDS 2.3) reverse translator from a pure-identity
 * or class-level EPC URN (`sgtin`, `lgtin`, `sscc`, `sgln`) to a canonical GS1
 * Digital Link URI and GS1 element string with recomputed Mod-10 check digits.
 */
export function epcUrnToDigitalLink(urn, { origin = "https://id.gs1.org", compressed = false } = {}) {
  if (typeof urn !== "string" || !urn.trim()) return fail("EPC_INVALID_URN");
  const trimmed = urn.trim();

  const mSgtin = /^urn:epc:id:sgtin:(\d{6,12})\.(\d{1,7})\.(.+)$/.exec(trimmed);
  if (mSgtin) {
    const [, gcp, itemRef, rawSerial] = mSgtin;
    if (gcp.length + itemRef.length !== 13) return fail("EPC_INVALID_URN", { reason: "sgtin_length_mismatch" });
    const serial = _epcDecodeSegment(rawSerial);
    if (!serial || serial.length > 20) return fail("EPC_INVALID_URN", { reason: "invalid_serial" });
    const body13 = itemRef[0] + gcp + itemRef.slice(1);
    const gtin14 = body13 + computeGs1Mod10(body13);
    const byAi = { "01": gtin14, "21": serial };
    const canonicalElementString = buildElementString([{ ai: "01", value: gtin14 }, { ai: "21", value: serial }]).elementString;
    try {
      parseGs1ElementString(canonicalElementString);
    } catch (err) {
      return fail(err instanceof Error ? err.message : "EPC_INVALID_URN");
    }
    return {
      ok: true,
      scheme: "sgtin",
      level: "instance",
      urn: trimmed,
      companyPrefixLength: gcp.length,
      companyPrefix: gcp,
      byAi,
      canonicalElementString,
      digitalLink: buildGs1DigitalLink({ byAi }, { origin, compressed }),
      resolverCalled: false,
      offlineFirst: true,
    };
  }

  const mLgtin = /^urn:epc:class:lgtin:(\d{6,12})\.(\d{1,7})\.(.+)$/.exec(trimmed);
  if (mLgtin) {
    const [, gcp, itemRef, rawLot] = mLgtin;
    if (gcp.length + itemRef.length !== 13) return fail("EPC_INVALID_URN", { reason: "lgtin_length_mismatch" });
    const lot = _epcDecodeSegment(rawLot);
    if (!lot || lot.length > 20) return fail("EPC_INVALID_URN", { reason: "invalid_lot" });
    const body13 = itemRef[0] + gcp + itemRef.slice(1);
    const gtin14 = body13 + computeGs1Mod10(body13);
    const byAi = { "01": gtin14, "10": lot };
    const canonicalElementString = buildElementString([{ ai: "01", value: gtin14 }, { ai: "10", value: lot }]).elementString;
    try {
      parseGs1ElementString(canonicalElementString);
    } catch (err) {
      return fail(err instanceof Error ? err.message : "EPC_INVALID_URN");
    }
    return {
      ok: true,
      scheme: "lgtin",
      level: "class",
      urn: trimmed,
      companyPrefixLength: gcp.length,
      companyPrefix: gcp,
      byAi,
      canonicalElementString,
      digitalLink: buildGs1DigitalLink({ byAi }, { origin, compressed }),
      resolverCalled: false,
      offlineFirst: true,
    };
  }

  const mSscc = /^urn:epc:id:sscc:(\d{6,12})\.(\d{5,11})$/.exec(trimmed);
  if (mSscc) {
    const [, gcp, serialRef] = mSscc;
    if (gcp.length + serialRef.length !== 17) return fail("EPC_INVALID_URN", { reason: "sscc_length_mismatch" });
    const body17 = serialRef[0] + gcp + serialRef.slice(1);
    const sscc18 = body17 + computeGs1Mod10(body17);
    const byAi = { "00": sscc18 };
    const canonicalElementString = `00${sscc18}`;
    return {
      ok: true,
      scheme: "sscc",
      level: "instance",
      urn: trimmed,
      companyPrefixLength: gcp.length,
      companyPrefix: gcp,
      byAi,
      canonicalElementString,
      digitalLink: buildGs1DigitalLink({ byAi }, { origin, compressed }),
      resolverCalled: false,
      offlineFirst: true,
    };
  }

  const mSgln = /^urn:epc:id:sgln:(\d{6,12})\.(\d{0,6})\.(.+)$/.exec(trimmed);
  if (mSgln) {
    const [, gcp, locRef, rawExt] = mSgln;
    if (gcp.length + locRef.length !== 12) return fail("EPC_INVALID_URN", { reason: "sgln_length_mismatch" });
    const extension = _epcDecodeSegment(rawExt);
    if (!extension || extension.length > 20) return fail("EPC_INVALID_URN", { reason: "invalid_extension" });
    const body12 = gcp + locRef;
    const gln13 = body12 + computeGs1Mod10(body12);
    const byAi = { "414": gln13 };
    const canonicalElementString = `414${gln13}`;
    return {
      ok: true,
      scheme: "sgln",
      level: "instance",
      urn: trimmed,
      companyPrefixLength: gcp.length,
      companyPrefix: gcp,
      extension,
      byAi,
      canonicalElementString,
      digitalLink: buildGs1DigitalLink({ byAi }, { origin, compressed }),
      resolverCalled: false,
      offlineFirst: true,
    };
  }

  return fail("EPC_INVALID_URN");
}

const _epcValidActions = new Set(["ADD", "OBSERVE", "DELETE"]);

/**
 * Emits a standards-aligned GS1 EPCIS 2.0.1 / CBV 2.0.0 JSON-LD `ObjectEvent`
 * bridging BarcodeQA label approval or scan events into downstream supply-chain
 * traceability systems. Honors `SOURCE_DATE_EPOCH` when `eventTime` is omitted.
 */
export function buildEpcisObjectEvent({
  approval = null,
  payload = null,
  epcList = null,
  quantityList = null,
  companyPrefixLength = 7,
  origin = "https://id.gs1.org",
  bizStep = "commissioning",
  disposition = "active",
  action = "ADD",
  eventTime = null,
  eventTimeZoneOffset = "+00:00",
  readPoint = null,
  bizLocation = null,
  includeDigitalLink = true,
} = {}) {
  if (!_epcValidActions.has(action)) {
    return fail("EPC_INVALID_EVENT", { reason: "invalid_action", allowed: [..._epcValidActions] });
  }
  if (!/^(?:[+-](?:0\d|1[0-4]):[0-5]\d|Z)$/.test(String(eventTimeZoneOffset))) {
    return fail("EPC_INVALID_EVENT", { reason: "invalid_timezone_offset" });
  }

  const ts = resolveDeterministicNow(eventTime);
  let resolvedEpcList = Array.isArray(epcList) ? epcList.map(String) : [];
  let resolvedQuantityList = Array.isArray(quantityList) ? quantityList.map((q) => ({ ...q })) : [];
  let translated = null;

  if (resolvedEpcList.length === 0 && resolvedQuantityList.length === 0) {
    const sourcePayload = payload ?? approval?.artifact?.payload ?? null;
    if (!sourcePayload) {
      return fail("EPC_INVALID_EVENT", { reason: "missing_epc_or_payload" });
    }
    translated = digitalLinkToEpcUrn(sourcePayload, { companyPrefixLength, origin });
    if (!translated.ok) return fail(translated.code);
    const idValue = includeDigitalLink ? translated.digitalLink : translated.urn;
    if (translated.level === "instance") {
      resolvedEpcList = [idValue];
    } else {
      resolvedQuantityList = [{ epcClass: idValue }];
    }
  }

  const event = {
    "@context": [
      "https://ref.gs1.org/standards/epcis/2.0.0/epcis-context.jsonld",
      { bqa: "https://technoetic.github.io/bqa/ns/v1#" },
    ],
    type: "ObjectEvent",
    action,
    eventTime: ts.iso,
    eventTimeZoneOffset,
    epcList: resolvedEpcList,
    ...(resolvedQuantityList.length > 0 ? { quantityList: resolvedQuantityList } : {}),
    bizStep,
    disposition,
    ...(readPoint ? { readPoint: { id: String(readPoint) } } : {}),
    ...(bizLocation ? { bizLocation: { id: String(bizLocation) } } : {}),
    ...(translated ? { "bqa:epcUrn": translated.urn, "bqa:epcScheme": translated.scheme } : {}),
    ...(approval?.artifact ? {
      "bqa:approval": {
        symbology: approval.artifact.symbology ?? null,
        sha256: approval.artifact.sha256 ?? null,
        moduleDots: approval.artifact.moduleDots ?? null,
        printerProfileId: approval.artifact.printerProfileId ?? null,
        labelSpecId: approval.artifact.labelSpecId ?? null,
      },
    } : {}),
  };

  return {
    ok: true,
    epcisVersion: "2.0.1",
    cbvVersion: "2.0.0",
    timestampSource: ts.source,
    event,
    translated,
    resolverCalled: false,
    offlineFirst: true,
  };
}
