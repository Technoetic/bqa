// Synthetic defective Web MES sample — intentionally violates B01, B02, B03, B04, B16, B17, B18, B19, B21
const dotMm = 25.4 / 203; // B19: nominal DPI instead of physical 8.0 dpmm
const preferCode39 = "CODE39"; // B21: unchecked Code 39 preferred over Code 128 DP
export function renderBadLabel(el, value) {
  el.innerHTML = `<div class="lbl"><svg class="bc" data-value="${value}"></svg></div>`;
  const svg = el.querySelector("svg.bc");
  window.JsBarcode(svg, value, { format: "CODE128", displayValue: false, height: 70, margin: 0, width: 1.5 });
  const barWidthReduction = 1; // unsafe 1px BWR on 203 dpi
  const eanCfg = { format: "EAN13", dotsPerMm: 8, moduleDots: 2 };
  window.print();
  return { barWidthReduction, eanCfg, dotMm, preferCode39 };
}

export function fakeMatrix(id) {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = (h ^ id.charCodeAt(i)) * 16777619;
  return `<div class="fake-qr" data-h="${h}"></div>`;
}
