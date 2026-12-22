import test from "node:test";
import assert from "node:assert/strict";
import {
  validateAndApproveLabel,
  binarizeMultiStage,
  runBinarizationVote,
  runPhaseSweep,
  runVisionCascade,
  readClosedSet,
  sha256Sync,
  toGray255,
  BINARIZATION_METHODS,
  CLOSED_SET_LIMITATION,
} from "../lib/core/index.mjs";

test("binarizeMultiStage returns 4 masks and the vote adopts a 4/4 majority at tier 2.5", async () => {
  const res = await validateAndApproveLabel({ payload: "BINVOTE01", symbology: "QR", moduleDots: 3, renderSvg: false });
  const w = res.artifact.widthDots, h = res.artifact.heightDots;
  const gray = toGray255(res.artifact.bitmap);
  const masks = binarizeMultiStage(gray, w, h);
  assert.deepEqual(Object.keys(masks).sort(), [...BINARIZATION_METHODS].sort());
  for (const method of BINARIZATION_METHODS) {
    assert.equal(masks[method].length, w * h);
    assert.ok(masks[method].some((v) => v === 255), method);
  }
  const voted = await runBinarizationVote({ gray, width: w, height: h });
  assert.equal(voted.ok, true);
  assert.equal(voted.text, "BINVOTE01");
  assert.equal(voted.tier, 2.5);
  assert.equal(voted.decoder, "bqa-binarization-vote-tier2.5");
  assert.equal(voted.binarizationVote.majority, 4);
  assert.equal(voted.binarizationVote.total, 4);
});

test("binarization vote rejects a non-majority (<3 of 4) result as CONFLICTING_BINARIZATION_RESULTS", async () => {
  const res = await validateAndApproveLabel({ payload: "BINVOTE01", symbology: "QR", moduleDots: 3, renderSvg: false });
  const w = res.artifact.widthDots, h = res.artifact.heightDots;
  const gray = toGray255(res.artifact.bitmap).map((v) => Math.round(v * 0.18) + 20);
  const voted = await runBinarizationVote({ gray, width: w, height: h });
  assert.equal(voted.ok, false);
  assert.equal(voted.code, "CONFLICTING_BINARIZATION_RESULTS");
  assert.ok(voted.binarizationVote.majority >= 1 && voted.binarizationVote.majority < 3);
  assert.equal(voted.binarizationVote.total, 4);
});

test("closed-set gate accepts registered payload digests and rejects others as NOT_IN_CLOSED_SET (not MISREAD)", async () => {
  const payload = "CLOSED-SET-1";
  const res = await validateAndApproveLabel({ payload, symbology: "QR", moduleDots: 3, renderSvg: false });
  const w = res.artifact.widthDots, h = res.artifact.heightDots;
  const gray = toGray255(res.artifact.bitmap);
  const digest = sha256Sync(new TextEncoder().encode(payload));

  const inside = await runVisionCascade({ gray, width: w, height: h, closedSet: [digest], budgetMs: 600 });
  assert.equal(inside.ok, true);
  assert.equal(inside.text, payload);
  assert.equal(inside.closedSet.enforced, true);
  assert.equal(inside.closedSet.matched, true);
  assert.equal(inside.closedSet.limitation, CLOSED_SET_LIMITATION);
  assert.match(inside.closedSet.limitation, /목록 밖 코드 거부만 수행/);

  const outside = await runVisionCascade({ gray, width: w, height: h, closedSet: ["0".repeat(64)], budgetMs: 600 });
  assert.equal(outside.ok, false);
  assert.equal(outside.code, "NOT_IN_CLOSED_SET");
  assert.equal(outside.ambiguous, false);
  assert.equal(outside.misread, false);
  assert.equal(outside.closedSet.matched, false);
  assert.equal(outside.closedSet.evaluated, true);
  // Benchmark-style verdict: ok=false without a wrong-value read is a miss, never a MISREAD.
  const verdict = !outside.ok ? "NO_READ" : (outside.text === payload ? "OK" : "MISREAD");
  assert.equal(verdict, "NO_READ");

  const wrapped = await readClosedSet({ gray, width: w, height: h, approvedDigests: [digest], budgetMs: 600 });
  assert.equal(wrapped.ok, true);
  assert.equal(wrapped.text, payload);

  const invalid = await runVisionCascade({ gray, width: w, height: h, closedSet: ["not-a-digest"], budgetMs: 600 });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.code, "INVALID_CLOSED_SET");
  const empty = await runVisionCascade({ gray, width: w, height: h, closedSet: [], budgetMs: 600 });
  assert.equal(empty.code, "INVALID_CLOSED_SET");
});

test("phase sweep adopts a single convergent phase and rejects divergent phases as AMBIGUOUS_PHASE_RESULT", async () => {
  const res = await validateAndApproveLabel({ payload: "PHASE01", moduleDots: 3, renderSvg: false });
  const w = res.artifact.widthDots, h = res.artifact.heightDots;
  const gray = toGray255(res.artifact.bitmap);

  const onlyHalf = await runPhaseSweep({
    gray, width: w, height: h,
    decode: (sample) => sample.phase === 0.5
      ? { ok: true, kind: "CODE128", text: "PHASE01", bytes: new TextEncoder().encode("PHASE01"), decoder: "test-decoder" }
      : null,
  });
  assert.equal(onlyHalf.ok, true);
  assert.equal(onlyHalf.decoder, "bqa-phase-sweep");
  assert.equal(onlyHalf.baseDecoder, "test-decoder");
  assert.equal(onlyHalf.matchedPhase, 0.5);
  assert.deepEqual(onlyHalf.matchedPhases, [0.5]);

  const conflict = await runPhaseSweep({
    gray, width: w, height: h,
    decode: (sample) => sample.phase === 0
      ? { ok: true, kind: "CODE128", text: "AAA", bytes: new Uint8Array([65]) }
      : null,
  });
  assert.equal(conflict.ok, true);
  const divergent = await runPhaseSweep({
    gray, width: w, height: h,
    decode: (sample) => sample.phase === 0
      ? { ok: true, kind: "CODE128", text: "AAA", bytes: new Uint8Array([65]) }
      : { ok: true, kind: "CODE128", text: "BBB", bytes: new Uint8Array([66]) },
  });
  assert.equal(divergent.ok, false);
  assert.equal(divergent.ambiguous, true);
  assert.equal(divergent.code, "AMBIGUOUS_PHASE_RESULT");
  assert.equal(await runPhaseSweep({ gray, width: w, height: h, decode: () => null }), null);
  await assert.rejects(() => runPhaseSweep({ gray, width: w, height: h }), /INVALID_PHASE_DECODER/);

  // Opt-in cascade flag does not alter the default clean-path result.
  const plain = await runVisionCascade({ gray, width: w, height: h, budgetMs: 600 });
  assert.equal(plain.ok, true);
  const swept = await runVisionCascade({ gray, width: w, height: h, phaseSweep: true, budgetMs: 600 });
  assert.equal(swept.ok, true);
  const voted = await runVisionCascade({ gray, width: w, height: h, binarizationVote: true, budgetMs: 600 });
  assert.equal(voted.ok, true);
});
