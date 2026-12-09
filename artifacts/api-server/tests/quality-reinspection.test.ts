import assert from "node:assert/strict";
import test from "node:test";
import { getQualityReinspectionDisposition } from "../src/lib/qualityReinspection";

test("a fully passing reinspection releases the full hold", () => {
  assert.deepEqual(getQualityReinspectionDisposition(8, 0), {
    releasedQuantity: 8,
    remainingHeldQuantity: 0,
    fullyReleased: true,
  });
});

test("a partial reinspection releases accepted quantity and keeps rejected quantity held", () => {
  assert.deepEqual(getQualityReinspectionDisposition(5, 3), {
    releasedQuantity: 5,
    remainingHeldQuantity: 3,
    fullyReleased: false,
  });
});

test("a fully rejected reinspection leaves the entire quantity held", () => {
  assert.deepEqual(getQualityReinspectionDisposition(0, 8), {
    releasedQuantity: 0,
    remainingHeldQuantity: 8,
    fullyReleased: false,
  });
});
