// Synthetic defective Web MES camera sample — intentionally violates B09, B10
export async function scanWithLegacyZxing(videoEl) {
  const reader = new ZXing.MultiFormatReader();
  const det = new BarcodeDetector({ formats: ["code_128", "qr_code"] });
  const hits = await det.detect(videoEl);
  return { reader, hits };
}
