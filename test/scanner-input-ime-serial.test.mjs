import test from "node:test";
import assert from "node:assert/strict";
import {
  ScannerInputController,
  hangulKeyCount,
  codeToAsciiAlpha,
  installAsciiScanGuard,
} from "../lib/core/index.mjs";

function makeMockInput() {
  const listeners = new Map();
  return {
    value: "",
    selectionStart: 0,
    blurCount: 0,
    focusCount: 0,
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = listeners.get(type) || [];
      listeners.set(type, arr.filter((f) => f !== fn));
    },
    emit(type, evt = {}) {
      const full = { type, preventDefault() {}, ...evt };
      for (const fn of (listeners.get(type) || []).slice()) fn(full);
    },
    setSelectionRange(a) { this.selectionStart = a; },
    blur() { this.blurCount++; this.emit("blur"); },
    focus() { this.focusCount++; this.emit("focus"); },
  };
}

test("ScannerInputController never flushes Web Serial on 0x1D, tracks TRIGGER/NO_READ, and recovers after HID REJECTED", () => {
  const frames = [];
  const diags = [];
  let triggers = 0;
  let noReads = 0;
  const ctrl = new ScannerInputController({
    onFrame: (f) => frames.push(f),
    onDiagnostic: (d) => diags.push(d),
    onTrigger: () => triggers++,
    onNoRead: () => noReads++,
  });

  ctrl.feedSerialChunk("\x02TRIGGER\r\n");
  ctrl.feedSerialChunk("010950600013435210LOT01\x1d");
  assert.equal(frames.length, 0, "0x1D must NOT prematurely flush GS1 frame");
  ctrl.feedSerialChunk("17271231\r\n");
  assert.equal(triggers, 1);
  assert.equal(frames.length, 1);
  assert.equal(frames[0].raw, "010950600013435210LOT01\x1d17271231");
  assert.equal(frames[0].containsGs, true);

  ctrl.feedSerialChunk("NO_READ\n");
  assert.equal(noReads, 1);

  ctrl.handleHidEvent({ type: "keydown", key: "ㅁ" });
  assert.equal(ctrl.state, "REJECTED");
  ctrl.feedSerialChunk("RECOVERY\r");
  assert.equal(frames.length, 2);
  assert.equal(frames[1].hex, "5245434f56455259");
  assert.equal(ctrl.state, "ARMED");
});

test("ScannerInputController classifies HID scanner burst vs manual typing and detects blur focus loss", () => {
  const frames = [];
  const diags = [];
  const ctrl = new ScannerInputController({ onFrame: (f) => frames.push(f), onDiagnostic: (d) => diags.push(d) });
  // Rapid 10 ms/char burst -> likelyScannerBurst = true
  let t = 1000;
  for (const ch of "LOT12345") {
    ctrl.handleHidEvent({ type: "keydown", key: ch, timeStamp: t });
    t += 10;
  }
  ctrl.handleHidEvent({ type: "keydown", key: "Enter", timeStamp: t });
  assert.equal(frames[0].likelyScannerBurst, true);

  // Mid-scan blur
  ctrl.handleHidEvent({ type: "keydown", key: "A", timeStamp: 2000 });
  ctrl.handleHidEvent({ type: "blur" });
  assert.equal(diags[0].code, "HID_FOCUS_LOST");
});

test("KS X 5002 hangulKeyCount and installAsciiScanGuard recover Korean IME scans & strip pasted Hangul", () => {
  // Simple syllable: 가 (ㄱ+ㅏ = 2), compound jung: 과 (ㄱ+ㅗ+ㅏ = 3), compound jong: 닭 (ㄷ+ㅏ+ㄹ+ㄱ = 4)
  assert.equal(hangulKeyCount("가"), 2);
  assert.equal(hangulKeyCount("과"), 3);
  assert.equal(hangulKeyCount("닭"), 4);
  assert.equal(hangulKeyCount("ㄳ"), 2);
  assert.equal(codeToAsciiAlpha({ code: "KeyM", shiftKey: true }), "M");
  assert.equal(codeToAsciiAlpha({ code: "KeyM", shiftKey: false, capsLock: true }), "M");

  const el = makeMockInput();
  const submitted = [];
  const diags = [];
  const detach = installAsciiScanGuard(el, {
    clearOnSubmit: true,
    onSubmit: (v, meta) => submitted.push({ v, meta }),
    onDiagnostic: (d) => diags.push(d),
  });

  // Simulate Korean IME scan for "MSH06": 'ㅡ'(M) + '노'(SH) + '06'
  el.emit("compositionstart");
  el.emit("keydown", { isComposing: true, key: "Process", keyCode: 229, code: "KeyM", shiftKey: true });
  el.value = "ㅡ"; el.selectionStart = 1;
  el.emit("compositionupdate", { data: "ㅡ" });
  el.emit("compositionend", { data: "ㅡ" });
  assert.equal(el.value, "M");

  el.emit("compositionstart");
  el.emit("keydown", { isComposing: true, key: "Process", keyCode: 229, code: "KeyS", shiftKey: true });
  el.emit("keydown", { isComposing: true, key: "Process", keyCode: 229, code: "KeyH", shiftKey: true });
  el.value = "M노"; el.selectionStart = 2;
  el.emit("compositionupdate", { data: "노" });
  el.emit("compositionend", { data: "노" });
  assert.equal(el.value, "MSH");

  el.value = "MSH06"; el.selectionStart = 5;
  el.emit("keydown", { key: "Enter", code: "Enter" });
  assert.equal(submitted[0].v, "MSH06");
  assert.equal(el.value, "");

  // Enter during active composition with exact key count recovers cleanly
  el.emit("compositionstart");
  el.emit("keydown", { isComposing: true, key: "Process", keyCode: 229, code: "KeyW", shiftKey: true });
  el.value = "ㅉ"; el.selectionStart = 1;
  el.emit("compositionupdate", { data: "ㅉ" });
  el.emit("keydown", { isComposing: true, key: "Process", keyCode: 229, code: "Enter" });
  assert.equal(submitted[1].v, "W");
  assert.equal(submitted[1].meta.recoveredIme, true);

  // Pasted / virtual Hangul is stripped immediately
  el.value = "LOT한글99"; el.selectionStart = 7;
  el.emit("input");
  assert.equal(el.value, "LOT99");
  assert.ok(diags.some((d) => d.code === "HID_KOREAN_IME_STRIPPED"));

  detach();
});
