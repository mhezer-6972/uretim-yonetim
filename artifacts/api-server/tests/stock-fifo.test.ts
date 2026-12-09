import assert from "node:assert/strict";
import test from "node:test";
import { calculateAverageFifoUnitCost, planStockFifoAllocations } from "../src/lib/stockFifoMath";

test("count surplus can use the weighted current FIFO unit cost", () => {
  assert.equal(calculateAverageFifoUnitCost([
    { remainingQuantity: 2, unitCost: 10 },
    { remainingQuantity: 3, unitCost: 20 },
  ], 5), 16);
});

test("count surplus uses the estimated opening value until opening layers exist", () => {
  assert.equal(calculateAverageFifoUnitCost([], 100, { unitCost: 7.5 }), 7.5);
});

test("count surplus matches the stock balance's two-decimal value before averaging", () => {
  assert.equal(calculateAverageFifoUnitCost([
    { remainingQuantity: 1, unitCost: 1.005 },
  ], 1), 1.01);
});

test("count surplus has no automatic average when the warehouse has no balance", () => {
  assert.equal(calculateAverageFifoUnitCost([], 0, { unitCost: 7.5 }), null);
});

test("FIFO consumes the oldest layer first and weights the movement cost", () => {
  const plan = planStockFifoAllocations([
    { id: "old", remainingQuantity: 2, unitCost: 10 },
    { id: "new", remainingQuantity: 3, unitCost: 20 },
  ], 4);

  assert.deepEqual(plan.allocations.map(({ layerId, quantity, remainingQuantity }) => ({
    layerId,
    quantity,
    remainingQuantity,
  })), [
    { layerId: "old", quantity: 2, remainingQuantity: 0 },
    { layerId: "new", quantity: 2, remainingQuantity: 1 },
  ]);
  assert.equal(plan.totalCost, 60);
  assert.equal(plan.unitCost, 15);
  assert.equal(plan.shortfall, 0);
});

test("FIFO reports a shortage without claiming a complete issue plan", () => {
  const plan = planStockFifoAllocations([
    { id: "opening", remainingQuantity: 1.25, unitCost: 7.5 },
  ], 2);

  assert.equal(plan.shortfall, 0.75);
  assert.equal(plan.unitCost, 0);
  assert.equal(plan.allocations[0]?.quantity, 1.25);
});

test("FIFO retains zero-cost layers and rounds fractional quantities to stock precision", () => {
  const plan = planStockFifoAllocations([
    { id: "free", remainingQuantity: 0.3333, unitCost: 0 },
    { id: "paid", remainingQuantity: 1, unitCost: 3.4567 },
  ], 0.5);

  assert.equal(plan.allocations[0]?.quantity, 0.3333);
  assert.equal(plan.allocations[1]?.quantity, 0.1667);
  assert.equal(plan.totalCost, 0.5762);
  assert.equal(plan.unitCost, 1.1524);
  assert.equal(plan.shortfall, 0);
});