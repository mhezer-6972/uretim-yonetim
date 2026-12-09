import assert from "node:assert/strict";
import test from "node:test";
import { ensureNextStockCountLine } from "../src/lib/stock-count-lines";

const completedLine = { stockCardId: "card-1", countedQuantity: "12", surplusUnitCost: "" };

test("adds a blank count line after Enter from a completed line", () => {
  const lines = [completedLine];
  const next = ensureNextStockCountLine(lines, 0);

  assert.equal(next.length, 2);
  assert.deepEqual(next[1], {
    stockCardId: "",
    countedQuantity: "",
    surplusUnitCost: "",
    traceAllocations: [],
  });
});

test("reuses an existing blank line instead of adding another", () => {
  const lines = [
    completedLine,
    { stockCardId: "", countedQuantity: "", surplusUnitCost: "" },
  ];

  assert.equal(ensureNextStockCountLine(lines, 0), lines);
});
