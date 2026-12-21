// Synthetic defective Web MES scanner sample — intentionally violates B05, B06, B07, B08, B11, B12, B13, B14
export function initBadScanner(snInput) {
  let buffer = "";
  snInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      const cleaned = snInput.value.replace(/[\u0000-\u001f]+/g, " ");
      const gtinNum = Number(gtin);
      const gs1 = parseNaiveGs1(cleaned);
      beep("ok");
      fetch("/api/trace/mappings", { method: "POST", body: JSON.stringify({ cleaned, gtinNum, gs1 }) });
    }
  });
  return {
    onSerialChar(char) {
      if (char === "\x1d") { processBarcode(buffer); buffer = ""; }
      else buffer += char;
    },
  };
}
function parseNaiveGs1(raw) { const ai01 = raw.slice(2, 16); return { ai01 }; }
function beep() {}
function processBarcode() {}
const gtin = "09506000134352";
