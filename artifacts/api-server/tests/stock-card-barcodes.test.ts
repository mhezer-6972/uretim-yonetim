import assert from "node:assert/strict";
import test from "node:test";
import { planInternalStockCardBarcodes } from "../src/lib/stock-card-barcodes";

test("only blank barcode fields with printable Code 128 stock codes are eligible", () => {
  const cards = [
    { id: "1", code: "TST-MAM-0001", barcode: null },
    { id: "2", code: "TST-MAM-0002", barcode: "EXISTING-2" },
    { id: "3", code: "TST-MAM-0003", barcode: "   " },
    { id: "4", code: "ÜRETİM-0004", barcode: null },
    { id: "5", code: "   ", barcode: null },
  ];

  const result = planInternalStockCardBarcodes(cards);

  assert.deepEqual(result.eligible.map(({ id, code }) => ({ id, code })), [
    { id: "1", code: "TST-MAM-0001" },
    { id: "3", code: "TST-MAM-0003" },
  ]);
  assert.equal(result.skippedCount, 2);
  assert.equal(cards[1]?.barcode, "EXISTING-2");
});
