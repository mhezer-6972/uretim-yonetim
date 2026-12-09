import assert from "node:assert/strict";
import test from "node:test";
import { calculatePurchaseUnitCost } from "../src/lib/purchase-line-cost";

test("calculates purchase unit cost from a net invoice line total", () => {
  assert.equal(calculatePurchaseUnitCost(1170, 10), 117);
});

test("rounds calculated unit cost to the four decimal places stored by FIFO", () => {
  assert.equal(calculatePurchaseUnitCost(1, 3), 0.3333);
});

test("allows a zero-cost receipt and rejects invalid totals or quantities", () => {
  assert.equal(calculatePurchaseUnitCost(0, 3), 0);
  assert.equal(calculatePurchaseUnitCost(-1, 3), null);
  assert.equal(calculatePurchaseUnitCost(10, 0), null);
  assert.equal(calculatePurchaseUnitCost(10, Number.NaN), null);
  assert.equal(calculatePurchaseUnitCost(1_000_000_000, 0.01), null);
});
