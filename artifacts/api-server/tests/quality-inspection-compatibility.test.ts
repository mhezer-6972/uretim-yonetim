import assert from "node:assert/strict";
import test from "node:test";
import { withOptionalGoodsReceiptItemColumn } from "../src/lib/qualityInspectionCompatibility";

test("retries quality inspection reads without the optional receipt column", async () => {
  const calls: boolean[] = [];
  const result = await withOptionalGoodsReceiptItemColumn(async (useLegacySelection) => {
    calls.push(useLegacySelection);
    if (!useLegacySelection) {
      throw Object.assign(new Error("column does not exist"), { code: "42703" });
    }
    return [{ id: "inspection-1", goodsReceiptItemId: null }];
  });

  assert.deepEqual(calls, [false, true]);
  assert.deepEqual(result, [{ id: "inspection-1", goodsReceiptItemId: null }]);
});

test("does not mask unrelated database errors", async () => {
  const calls: boolean[] = [];
  const queryError = Object.assign(new Error("connection unavailable"), { code: "08006" });

  await assert.rejects(
    withOptionalGoodsReceiptItemColumn(async (useLegacySelection) => {
      calls.push(useLegacySelection);
      throw queryError;
    }),
    queryError,
  );

  assert.deepEqual(calls, [false]);
});
