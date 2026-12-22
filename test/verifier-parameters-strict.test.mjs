import test from "node:test";
import assert from "node:assert/strict";
import {
  validateIsoVerifierRecord,
  validateVerifierParameters,
} from "../lib/core/index.mjs";

test("strict ISO 29158 DPM parameter schema accepts summary metadata and flags composite linkage", () => {
  const rec = {
    labelId: "DPM-1",
    standard: "ISO/IEC 29158:2025",
    overallGrade: 3.49,
    verifierModel: "ISO-15426-2-CALIBRATED",
    parameters: {
      wavelengthNm: 660,
      lightingAngle: 90,
      apertureMil: 10,
      cellShapeVariance: 0.02,
      reflectanceHistogram: { bins: 16, min: 12, max: 244, mean: 131.5 },
      dotConnectionUsed: false,
      linkedCode: "123456",
    },
    composite: { linkageFlag: true, linkedCodePresent: false },
  };
  const checked = validateVerifierParameters(rec, { strict: true });
  assert.equal(checked.ok, true);
  assert.equal(checked.standard, "ISO/IEC 29158:2025");
  const out = validateIsoVerifierRecord(rec, { strict: true });
  assert.equal(out.overallGrade, 3.4); // always round down preserved
  assert.equal(out.letterGrade, "B");
  assert.deepEqual(out.composite, { linkageFlag: true, linkedCodePresent: false });
  assert.ok(out.warnings.includes("COMPOSITE_LINKAGE_WITHOUT_LINKED_CODE"));
  assert.equal(out.strictParameterSchema, "ISO/IEC 29158:2025");
});

test("strict parameter schema rejects bad ranges, raw histogram arrays and non-summary keys", () => {
  const base = {
    standard: "ISO/IEC 29158:2025", overallGrade: 3.5, verifierModel: "CALIBRATED",
    parameters: { wavelengthNm: 660, lightingAngle: 90, apertureMil: 10 },
  };
  assert.throws(
    () => validateIsoVerifierRecord({ ...base, parameters: { ...base.parameters, lightingAngle: 30 } }, { strict: true }),
    /VERIFIER_PARAMETER_SCHEMA_ERROR:VERIFIER_PARAMETER_ENUM_ERROR:lightingAngle/,
  );
  assert.throws(
    () => validateIsoVerifierRecord({ ...base, parameters: { ...base.parameters, wavelengthNm: -1 } }, { strict: true }),
    /VERIFIER_PARAMETER_SCHEMA_ERROR:VERIFIER_PARAMETER_RANGE_ERROR:wavelengthNm/,
  );
  assert.throws(
    () => validateIsoVerifierRecord({ ...base, parameters: { ...base.parameters, dotConnectionUsed: "yes" } }, { strict: true }),
    /VERIFIER_PARAMETER_SCHEMA_ERROR:VERIFIER_PARAMETER_TYPE_ERROR:dotConnectionUsed/,
  );
  const rawArray = validateVerifierParameters({ ...base, parameters: { ...base.parameters, reflectanceHistogram: [1, 2, 3] } }, { strict: true });
  assert.equal(rawArray.ok, false);
  assert.equal(rawArray.errors[0].code, "RAW_IMAGE_DATA_FORBIDDEN");
  const rawValues = validateVerifierParameters({
    ...base, parameters: { ...base.parameters, reflectanceHistogram: { bins: 8, min: 0, max: 255, mean: 100, values: [1, 2] } },
  }, { strict: true });
  assert.equal(rawValues.ok, false);
  assert.equal(rawValues.errors[0].code, "RAW_IMAGE_DATA_FORBIDDEN");
  const inconsistent = validateVerifierParameters({
    ...base, parameters: { ...base.parameters, reflectanceHistogram: { bins: 8, min: 200, max: 100, mean: 150 } },
  }, { strict: true });
  assert.equal(inconsistent.ok, false);
});

test("15415/15416 parameter schemas validate numeric ranges and keep default records unchanged", () => {
  const r15415 = validateVerifierParameters({
    standard: "ISO/IEC 15415:2024",
    parameters: { printGrowth: -0.05, modulationReflectanceMargin: 12.5, threshold: 50, reflectance: 90, symbolContrast: 80 },
  }, { strict: true });
  assert.equal(r15415.ok, true);
  const badGrowth = validateVerifierParameters({
    standard: "ISO/IEC 15415:2024", parameters: { printGrowth: 2.5 },
  }, { strict: true });
  assert.equal(badGrowth.ok, false);
  assert.equal(badGrowth.errors[0].field, "printGrowth");
  assert.equal(validateVerifierParameters({ standard: "ISO/IEC 15416:2025", parameters: { threshold: 50, reflectance: 80 } }, { strict: true }).ok, true);

  // Default (non-strict) behavior is unchanged: free-form parameters pass and no warnings are added.
  const legacy = validateIsoVerifierRecord({
    standard: "ISO/IEC 15415:2024", overallGrade: 3.4, verifierModel: "TEST-MODEL",
    parameters: { arbitrary: "kept" },
  });
  assert.deepEqual(legacy.parameters, { arbitrary: "kept" });
  assert.deepEqual(legacy.warnings, []);
  assert.equal(legacy.composite, undefined);

  // Invalid composite metadata is rejected; valid linkage with linked code has no warning.
  assert.throws(
    () => validateIsoVerifierRecord({ standard: "ISO/IEC 15415:2024", overallGrade: 3.4, verifierModel: "M", composite: { linkageFlag: "yes", linkedCodePresent: false } }),
    /INVALID_COMPOSITE_METADATA/,
  );
  const linked = validateIsoVerifierRecord({
    standard: "ISO/IEC 15415:2024", overallGrade: 3.4, verifierModel: "M",
    composite: { linkageFlag: true, linkedCodePresent: true },
  });
  assert.deepEqual(linked.warnings, []);

  // Existing guards remain.
  assert.throws(() => validateIsoVerifierRecord({ standard: "ISO/IEC 15416:2025", overallGrade: 4.0, isSyntheticDecode: true }), /SYNTHETIC_DECODE_CANNOT_CLAIM_ISO_GRADE/);
  assert.throws(() => validateIsoVerifierRecord({ standard: "ISO/IEC 15416:2025", overallGrade: 4.0, verifierModel: "X", predicted: true }), /PREDICTED_GRADE_CANNOT_BE_VERIFIER_RECORD/);
});
