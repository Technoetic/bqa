/**
 * Lossless MES Barcode Scanner Input Layer:
 * 1) ScannerInputController:
 *    - Web Serial API (USB CDC Virtual COM) framed strictly on CR/LF (\r / \n),
 *      NEVER splitting on 0x1D (GS1 Group Separator), preserving raw HEX & leading zeros,
 *      with optional TRIGGER / NO_READ event separation for true FPRR denominator tracking.
 *    - USB HID Keyboard Wedge state machine with Korean IME / composition / blur diagnostics
 *      and inter-keystroke burst speed classifier (distinguishing scanner burst vs manual typing).
 * 2) KS X 5002 Korean 2-Beolsik Hardware Scancode ASCII Restoration (`installAsciiScanGuard`):
 *    - Recovers exact English ASCII characters from `KeyboardEvent.code` (`KeyA`–`KeyZ`) + `Shift`/`CapsLock`
 *      when Windows/OS IME is stuck in Korean mode during HID barcode scanning.
 *    - Accounts for compound vowels (ㅘ~ㅢ), compound finals (ㄳ~ㅄ), dokkaebibul splits,
 *      Enter-during-composition exact-count flush, and strips pasted/virtual Korean Hangul.
 */

export const HAN_RE = /[\u1100-\u11ff\u3130-\u318f\uac00-\ud7a3]/;
export const HAN_G_RE = /[\u1100-\u11ff\u3130-\u318f\uac00-\ud7a3]+/g;

const COMPOUND_JUNG = new Set([9, 10, 11, 14, 15, 16, 19]); // ㅘ ㅙ ㅚ ㅝ ㅞ ㅟ ㅢ
const COMPOUND_JONG = new Set([3, 5, 6, 9, 10, 11, 12, 13, 14, 15, 18]); // ㄳ ㄵ ㄶ ㄺ ㄻ ㄼ ㄽ ㄾ ㄿ ㅀ ㅄ
const COMPOUND_JAMO = new Set([
  0x3133, 0x3135, 0x3136, 0x313a, 0x313b, 0x313c, 0x313d, 0x313e, 0x313f, 0x3140, 0x3144,
  0x3158, 0x3159, 0x315a, 0x315d, 0x315e, 0x315f, 0x3162,
]);

export function toHexUtf8(str) {
  return [...new TextEncoder().encode(str)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** Counts exact KS X 5002 2-beolsik hardware keystrokes represented by a Hangul string */
export function hangulKeyCount(str) {
  let n = 0;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    if (c >= 0xac00 && c <= 0xd7a3) {
      const off = c - 0xac00;
      const jung = Math.floor((off % 588) / 28);
      const jong = off % 28;
      n += 1 + (COMPOUND_JUNG.has(jung) ? 2 : 1) + (jong === 0 ? 0 : (COMPOUND_JONG.has(jong) ? 2 : 1));
    } else if (c >= 0x3130 && c <= 0x318f) {
      n += COMPOUND_JAMO.has(c) ? 2 : 1;
    } else if (c >= 0x1100 && c <= 0x11ff) {
      n += 1;
    }
  }
  return n;
}

/** Maps KeyboardEvent.code (KeyA..KeyZ) + Shift/CapsLock state to exact ASCII letter */
export function codeToAsciiAlpha(evt) {
  if (!evt || evt.ctrlKey || evt.altKey || evt.metaKey) return "";
  const m = /^Key([A-Z])$/.exec(evt.code || "");
  if (!m) return "";
  const caps = typeof evt.getModifierState === "function" ? !!evt.getModifierState("CapsLock") : !!evt.capsLock;
  const upper = Boolean(evt.shiftKey) !== caps;
  return upper ? m[1] : m[1].toLowerCase();
}

export function isImeAlphaEvent(evt) {
  if (!evt || evt.ctrlKey || evt.altKey || evt.metaKey) return false;
  return Boolean(evt.isComposing || evt.key === "Process" || evt.keyCode === 229) && /^Key[A-Z]$/.test(evt.code || "");
}

/**
 * Unified Serial (USB CDC) + HID Keyboard Scanner Input State Machine.
 */
export class ScannerInputController {
  constructor({
    onFrame = () => {},
    onDiagnostic = () => {},
    onTrigger = () => {},
    onNoRead = () => {},
    maxFrameBytes = 4096,
    scannerBurstMaxMs = 45,
    triggerToken = "\x02TRIGGER",
    noReadToken = "NO_READ",
  } = {}) {
    this.state = "ARMED";
    this.buffer = "";
    this.hidTimestamps = [];
    this.onFrame = onFrame;
    this.onDiagnostic = onDiagnostic;
    this.onTrigger = onTrigger;
    this.onNoRead = onNoRead;
    this.maxFrameBytes = maxFrameBytes;
    this.scannerBurstMaxMs = scannerBurstMaxMs;
    this.triggerToken = triggerToken;
    this.noReadToken = noReadToken;
    this.reset();
  }

  reset() {
    this.state = "ARMED";
    this.buffer = "";
    this.rawByteBuffer = [];
    this.discardHid = false;
    this.discardSerial = false;
    this.hidTimestamps = [];
  }

  /**
   * Feeds a raw string or Uint8Array chunk from Web Serial / USB CDC.
   * Terminates frames ONLY on CR (\r) or LF (\n) — NEVER splits on 0x1D (GS)!
   * Preserves exact raw wire bytes for Uint8Array chunks (no UTF-8 double-encoding on >=0x80).
   */
  feedSerialChunk(chunk) {
    const bytes = chunk instanceof Uint8Array
      ? chunk
      : new TextEncoder().encode(String(chunk ?? ""));
    if ((this.state === "ARMED" || this.state === "REJECTED") && bytes.length > 0) {
      this.state = "RECEIVING";
    }
    for (let i = 0; i < bytes.length; i++) {
      const b = bytes[i];
      if (this.discardSerial) {
        if (b === 0x0d || b === 0x0a) {
          this.discardSerial = false;
          this.state = "ARMED";
        }
        continue;
      }
      if (b === 0x0d || b === 0x0a) {
        if (this.rawByteBuffer.length > 0) {
          const frameBytes = Uint8Array.from(this.rawByteBuffer);
          this.rawByteBuffer = [];
          let raw;
          try {
            raw = new TextDecoder("utf-8", { fatal:true, ignoreBOM:true }).decode(frameBytes);
          } catch {
            this.state = "ARMED";
            this.onDiagnostic({ code:"INVALID_SERIAL_UTF8", byteLength:frameBytes.length });
            continue;
          }
          const hex = [...frameBytes].map((x) => x.toString(16).padStart(2, "0")).join("");
          this.state = "FRAME_COMPLETE";
          if (this.triggerToken && raw === this.triggerToken) {
            this.onTrigger({ source: "serial", at: Date.now() });
          } else if (this.noReadToken && raw === this.noReadToken) {
            this.onNoRead({ source: "serial", at: Date.now() });
            this.onDiagnostic({ code: "OPTICAL_NO_READ", source: "serial" });
          } else {
            this.onFrame({
              source: "serial",
              raw,
              hex,
              containsGs: frameBytes.includes(0x1d),
            });
          }
          this.state = "ARMED";
        }
      } else {
        if (this.rawByteBuffer.length >= this.maxFrameBytes) {
          this.onDiagnostic({ code: "FRAMING_BUFFER_OVERFLOW", maxFrameBytes: this.maxFrameBytes });
          this.rawByteBuffer = [];
          this.discardSerial = true;
          this.state = "REJECTED";
          continue;
        }
        this.rawByteBuffer.push(b);
        this.state = "RECEIVING";
      }
    }
  }

  /**
   * Feeds a HID keyboard event (or synthetic event in tests).
   * Detects Korean IME interference (and optionally recovers via scancode),
   * focus loss (`blur`), and classifies scanner burst vs manual typing.
   */
  handleHidEvent(evt, { recoverScancode = false } = {}) {
    if (!evt) return;
    const end = evt.type === "keydown" && isHidEnter(evt);
    const reject = (code) => {
      const partialLength = this.buffer.length;
      this.buffer = "";
      this.hidTimestamps = [];
      this.discardHid = true;
      this.state = "REJECTED";
      this.onDiagnostic({code, partialLength});
    };
    // Once a scan has lost bytes, its suffix cannot be a new item code.
    if (this.discardHid) {
      if (end) { this.discardHid = false; this.state = "ARMED"; }
      return;
    }
    if (evt.type === "blur" && this.buffer.length) return reject("HID_FOCUS_LOST");
    if (evt.type === "compositionstart" && !recoverScancode) return reject("HID_KOREAN_IME_INTERFERENCE");
    if (evt.type !== "keydown") return;
    if (end) {
      if (!this.buffer) return;
      const raw = this.buffer;
      const ts = this.hidTimestamps;
      this.buffer = "";
      this.hidTimestamps = [];
      this.state = "ARMED";
      let avgKeyGapMs = null;
      if (ts.length >= 2) {
        let sum = 0;
        for (let i = 1; i < ts.length; i++) sum += Math.max(0, ts[i] - ts[i-1]);
        avgKeyGapMs = Number((sum / (ts.length - 1)).toFixed(2));
      }
      this.onFrame({source:"hid", raw, hex:toHexUtf8(raw), containsGs:raw.includes("\x1d"),
        avgKeyGapMs, likelyScannerBurst: avgKeyGapMs !== null && ts.length >= 4 && avgKeyGapMs <= this.scannerBurstMaxMs});
      return;
    }
    let ch;
    if (isHidGroupSeparator(evt)) {
      evt.preventDefault?.();
      ch = "\x1d";
    } else if (recoverScancode && isImeAlphaEvent(evt)) {
      ch = codeToAsciiAlpha(evt);
      this.onDiagnostic({code:"HID_KOREAN_IME_RECOVERED", recovered:ch});
    } else if (evt.key === "Process" || HAN_RE.test(evt.key || "")) {
      return reject("HID_KOREAN_IME_INTERFERENCE");
    } else if (evt.key?.length === 1) {
      if (evt.ctrlKey || evt.altKey || evt.metaKey || !/^[\x20-\x7e]$/.test(evt.key))
        return reject("HID_UNSUPPORTED_KEY");
      ch = evt.key;
    } else return;
    if (this.buffer.length >= this.maxFrameBytes) return reject("FRAMING_BUFFER_OVERFLOW");
    this.state = "RECEIVING";
    this.buffer += ch;
    this.hidTimestamps.push(evt.timeStamp ?? Date.now());
  }
}

function isHidEnter(e) {
  return e.key === "Enter" || e.code === "Enter" || e.code === "NumpadEnter";
}

function isHidGroupSeparator(e) {
  return e.key === "\x1d" ||
    Boolean(e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey && (e.code === "BracketRight" || e.key === "]"));
}

function replaceSpan(str, target, repl, hintStart, sel) {
  if (!target) return null;
  let idx = -1;
  if (typeof hintStart === "number" && hintStart >= 0 && str.slice(hintStart, hintStart + target.length) === target) {
    idx = hintStart;
  } else if (typeof sel === "number" && sel >= target.length && str.slice(sel - target.length, sel) === target) {
    idx = sel - target.length;
  } else {
    idx = str.lastIndexOf(target);
  }
  if (idx < 0) return null;
  const next = str.slice(0, idx) + repl + str.slice(idx + target.length);
  const endOfTarget = idx + target.length;
  const caret = typeof sel === "number" && sel > endOfTarget ? sel + (repl.length - target.length) : idx + repl.length;
  return { value: next, caret };
}

/**
 * Installs a DOM hardware-scancode ASCII restoration guard on an HTMLInputElement.
 * Recovers English barcode scans typed while OS IME is in Korean 2-beolsik mode,
 * strips pasted/virtual Hangul, and emits structured diagnostics.
 * Returns a cleanup() function that removes all listeners.
 */
export function installAsciiScanGuard(el, {
  onSubmit = () => {},
  onDiagnostic = () => {},
  clearOnSubmit = false,
  selectOnFocus = false,
  maxFrameBytes = 4096,
} = {}) {
  let discardUntilEnter = false;
  let lastSubmitted = "";
  let composing = false;
  let compStart = 0;
  let lastCompData = "";
  let flushing = false;
  let inFlushBlur = false;
  let sawCompEnd = false;
  let flushTimer = null;
  let suppressFocusSelect = false;
  const imeQueue = [];

  const setCaret = (pos) => {
    if (typeof el.setSelectionRange !== "function") return;
    try { el.setSelectionRange(pos, pos); } catch { /* noop */ }
  };
  const resetIme = () => {
    composing = false;
    compStart = 0;
    lastCompData = "";
    imeQueue.length = 0;
  };
  const clearFlush = () => {
    flushing = false;
    sawCompEnd = false;
    if (flushTimer) { clearTimeout(flushTimer); flushTimer = null; }
  };
  const stripHangulValue = (emitDiag) => {
    const v = el.value || "";
    if (!HAN_RE.test(v)) return false;
    const sel = typeof el.selectionStart === "number" ? el.selectionStart : v.length;
    const before = v.slice(0, sel).replace(HAN_G_RE, "");
    el.value = v.replace(HAN_G_RE, "");
    setCaret(before.length);
    if (emitDiag) {
      discardUntilEnter = true;
      onDiagnostic({ code: "HID_KOREAN_IME_STRIPPED" });
    }
    return true;
  };
  const flushOsIme = (active) => {
    if (!active) return;
    flushing = true;
    sawCompEnd = false;
    if (flushTimer) clearTimeout(flushTimer);
    flushTimer = setTimeout(() => { flushing = false; sawCompEnd = false; flushTimer = null; }, 120);
    if (typeof el.blur === "function" && typeof el.focus === "function") {
      inFlushBlur = true;
      suppressFocusSelect = true;
      try { el.blur(); el.focus(); } finally { inFlushBlur = false; suppressFocusSelect = false; }
    }
    resetIme();
    if (sawCompEnd) clearFlush();
  };

  const onFocus = () => {
    if (selectOnFocus && !suppressFocusSelect && typeof el.select === "function") el.select();
  };
  const onBlur = () => {
    if (inFlushBlur) return;
    if (composing || imeQueue.length || (el.value && el.value !== lastSubmitted)) {
      discardUntilEnter = true;
      const partialImeKeys = imeQueue.length;
      el.value = "";
      resetIme();
      onDiagnostic({ code: "HID_FOCUS_LOST", partialImeKeys });
    }
  };
  const onCompStart = () => {
    if (flushing) return;
    composing = true;
    compStart = typeof el.selectionStart === "number" ? el.selectionStart : (el.value || "").length;
    lastCompData = "";
  };
  const onCompUpdate = (e) => {
    if (flushing) return;
    composing = true;
    lastCompData = e.data || "";
  };
  const onCompEnd = (e) => {
    const data = e.data || lastCompData || "";
    if (flushing) {
      sawCompEnd = true;
      stripHangulValue(false);
      clearFlush();
      return;
    }
    composing = false;
    lastCompData = "";
    if (!data || !HAN_RE.test(data)) {
      imeQueue.length = 0;
      return;
    }
    const need = hangulKeyCount(data);
    if (need > 0 && imeQueue.length >= need) {
      const repl = imeQueue.splice(0, need).join("");
      const sel = typeof el.selectionStart === "number" ? el.selectionStart : (el.value || "").length;
      const rep = replaceSpan(el.value || "", data, repl, compStart, sel);
      if (rep) {
        el.value = rep.value;
        setCaret(rep.caret);
        onDiagnostic({ code: "HID_KOREAN_IME_RECOVERED", recovered: repl });
        return;
      }
    }
    imeQueue.length = 0;
    stripHangulValue(true);
  };
  const submit = (value, recoveredIme) => {
    if (!value || value.length > maxFrameBytes || /[^\x20-\x7e\x1d]/.test(value)) {
      el.value = "";
      onDiagnostic({code: value.length > maxFrameBytes ? "FRAMING_BUFFER_OVERFLOW" : "HID_INVALID_FRAME"});
      return;
    }
    lastSubmitted = value;
    if (clearOnSubmit) el.value = "";
    onSubmit(value, { recoveredIme });
  };
  const onKeyDown = (e) => {
    const isEnter = isHidEnter(e);
    if (discardUntilEnter) {
      e.preventDefault();
      el.value = "";
      if (isEnter) {
        discardUntilEnter = false;
        resetIme();
        onDiagnostic({code:"HID_FRAME_DISCARDED"});
      }
      return;
    }
    if (isHidGroupSeparator(e)) {
      e.preventDefault();
      const start = el.selectionStart ?? el.value.length;
      const end = el.selectionEnd ?? start;
      el.value = el.value.slice(0,start) + "\x1d" + el.value.slice(end);
      setCaret(start+1);
      if (typeof el.dispatchEvent === "function") el.dispatchEvent(new Event("input", {bubbles:true}));
      return;
    }
    if (isImeAlphaEvent(e)) {
      const ch = codeToAsciiAlpha(e);
      if (ch) imeQueue.push(ch);
      return;
    }
    if (isEnter) {
      e.preventDefault();
      const activeComp = composing || e.isComposing || e.key === "Process" || e.keyCode === 229;
      if (activeComp) {
        const curVal = el.value || "";
        const target = lastCompData && HAN_RE.test(lastCompData) ? lastCompData : (curVal.match(HAN_G_RE)?.[0] || "");
        const need = hangulKeyCount(target);
        if (target && need > 0 && imeQueue.length === need) {
          const repl = imeQueue.splice(0, need).join("");
          const sel = typeof el.selectionStart === "number" ? el.selectionStart : curVal.length;
          const rep = replaceSpan(curVal, target, repl, compStart, sel);
          if (rep) {
            el.value = rep.value;
            setCaret(rep.caret);
            flushOsIme(true);
            submit(el.value, true);
            return;
          }
        }
        flushOsIme(true);
        el.value = "";
        onDiagnostic({ code: "HID_KOREAN_IME_MISMATCH_CLEARED" });
        return;
      }
      if (stripHangulValue(true)) {
        discardUntilEnter = false;
        el.value = "";
        return;
      }
      submit(el.value || "", false);
    }
  };
  const onInput = () => {
    lastSubmitted = "";
    if (discardUntilEnter) { el.value = ""; return; }
    if (composing) return;
    stripHangulValue(true);
  };

  el.addEventListener("focus", onFocus);
  el.addEventListener("blur", onBlur);
  el.addEventListener("compositionstart", onCompStart);
  el.addEventListener("compositionupdate", onCompUpdate);
  el.addEventListener("compositionend", onCompEnd);
  el.addEventListener("keydown", onKeyDown);
  el.addEventListener("input", onInput);

  return function cleanup() {
    clearFlush();
    resetIme();
    el.removeEventListener("focus", onFocus);
    el.removeEventListener("blur", onBlur);
    el.removeEventListener("compositionstart", onCompStart);
    el.removeEventListener("compositionupdate", onCompUpdate);
    el.removeEventListener("compositionend", onCompEnd);
    el.removeEventListener("keydown", onKeyDown);
    el.removeEventListener("input", onInput);
  };
}
