// Synthetic metadata for offline tests; no physical measurements are claimed.
export function fixturePhysicalEvidence(i, extra = {}) {
  return { recordId: `fixture-record-${i}`, labelId: `fixture-label-${i}`, runId: `fixture-run-${i}`,
    verifierDeviceId: 'fixture-device-1', verifierModel: 'Fixture verifier model',
    recordedAt: '2026-01-01T00:00:00Z', calibrationValidUntil: '2026-02-01',
    standard: 'ISO/IEC 15416:2025', ...extra };
}
export function fixtureMeasuredPairs(records) {
  return records.map((rec,i)=>rec.measuredByVerifier === true ? {...fixturePhysicalEvidence(i), ...rec} : rec);
}
