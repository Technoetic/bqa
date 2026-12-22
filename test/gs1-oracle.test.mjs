import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parseGs1ElementString } from "../lib/core/gs1.mjs";

const fixture = JSON.parse(readFileSync(new URL("./fixtures/gs1-oracle/cases.json", import.meta.url), "utf8"));
function parse(scan, options) {
  try {
    const { fields } = parseGs1ElementString(scan, options);
    return { ai: fields.map(({ ai, value }) => "(" + ai + ")" + value).join("") };
  } catch (error) {
    if (!(error instanceof Error) || !error.message.startsWith("GS1_")) throw error;
    return { code: error.message };
  }
}

function classify(bqa, profile, fewerChecks, official) {
  if (profile?.code?.startsWith("GS1_MISSING_AI:") && bqa.ai && bqa.ai === official.ai) return "bqa-business-profile";
  if (bqa.ai && bqa.ai === fewerChecks.ai && !official.ai) return "gs1-requisite-ai";
  if (bqa.code?.startsWith("GS1_UNKNOWN_AI:") && official.ai && official.ai === fewerChecks.ai) return "unsupported-bqa-ai";
  if (["GS1_INVALID_SEPARATOR", "GS1_DUPLICATE_AI:01"].includes(bqa.code) && official.ai && official.ai === fewerChecks.ai)
    return "bqa-stricter-input";
  if ((bqa.ai && bqa.ai === official.ai && bqa.ai === fewerChecks.ai) ||
      (bqa.code && official.code === "reject" && fewerChecks.code === "reject")) return "match";
  return "unclassified";
}

test("replay pinned GS1 oracle fixture without native dependencies", () => {
  assert.equal(fixture.schemaVersion, 1);
  assert.match(fixture.oracle.commit, /^[0-9a-f]{40}$/);
  assert.match(fixture.oracle.dictionaryCommit, /^[0-9a-f]{40}$/);
  assert.match(fixture.oracle.dictionarySha256, /^[0-9a-f]{64}$/);
  const seen = new Set(), totals = {};
  for (const { id, scan, requiredAis, classification, expected } of fixture.cases) {
    assert.ok(!seen.has(id), "Duplicate case: " + id);
    seen.add(id);
    const actual = parse(scan);
    const profile = requiredAis === undefined ? undefined : parse(scan, { requiredAis });
    assert.deepEqual(actual, expected.bqaDefault, id + " / BQA");
    assert.deepEqual(profile, expected.bqaProfile, id + " / BQA profile");
    assert.equal(classify(actual, profile, expected.withoutRequisites, expected.strict), classification, id);
    totals[classification] = (totals[classification] || 0) + 1;
  }
  assert.deepEqual(totals, {
    "match": 23, "bqa-business-profile": 2, "gs1-requisite-ai": 2,
    "bqa-stricter-input": 2, "unsupported-bqa-ai": 1,
  });
});
