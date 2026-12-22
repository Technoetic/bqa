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
  isGs1VariableLengthAi,
  parseGs1ElementString,
} from "./gs1.mjs";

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
