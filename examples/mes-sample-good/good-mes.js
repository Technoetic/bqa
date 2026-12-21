// Clean synthetic Web MES implementation using mes-barcode-bqa (must pass all 21 controls with 0 findings)
import { installMesBarcodePlugin } from "../../lib/browser/mes-plugin.mjs";

export function initCleanMes(containerEl, snInput, videoEl) {
  const bqa = installMesBarcodePlugin({
    printerProfileId: "toshiba-bfv4-gs-203",
    labelSpecId: "70x30",
    sstPresetId: "mes-internal-1d",
  });

  const detachInput = bqa.attachScanInput(snInput, {
    clearOnSubmit: true,
    onScan: async ({ raw, parsed }) => {
      if (!parsed.ok) return;
      const attemptId = crypto.randomUUID();
      const res = await fetch("/api/trace/mappings", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Idempotency-Key": attemptId },
        body: JSON.stringify({ raw, parsed, operationGeneration: 1 }),
      });
      if (res.ok) notifyCommitted();
    },
  });

  const cascade = bqa.createCameraCascade({
    budgetMs: 85,
    onConfirmed: ({ parsed }) => console.info("Confirmed:", parsed.kind),
  });

  async function printSafeLabel(serialNo) {
    const approval = await bqa.renderApprovedSvg(containerEl, serialNo, { moduleDots: 3 });
    if (!approval.approved) return approval;
    const tpcl = bqa.buildTpcl({
      pitchMm: 33,
      printWidthMm: 70,
      printHeightMm: 30,
      narrowDots: approval.artifact.moduleDots,
      heightTenthMm: 130,
      data: serialNo,
      includeHeadCheck: true,
    });
    return { approval, tpcl };
  }

  return { bqa, detachInput, cascade, printSafeLabel, videoEl };
}

function notifyCommitted() {}
