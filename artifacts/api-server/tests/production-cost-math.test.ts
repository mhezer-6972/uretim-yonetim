import assert from "node:assert/strict";
import test from "node:test";
import {
  allocateOverheadByMinutes,
  calculateLoadedLaborCost,
} from "../src/lib/productionCostMath";

test("calculates loaded direct labor from the company wage assumption and actual minutes", () => {
  assert.deepEqual(calculateLoadedLaborCost({
    operationMinutes: 60,
    monthlyGrossWage: 65_000,
    employerSgkRate: 16.75,
    unemploymentRate: 2,
    benefitsRate: 5,
  }), {
    baseWage: 288.89,
    employerSgk: 48.39,
    unemployment: 5.78,
    benefits: 14.44,
    total: 357.5,
  });
});

test("allocates only the work center's share of the month overhead pool", () => {
  assert.equal(allocateOverheadByMinutes(12_000, 15, 60), 3_000);
  assert.equal(allocateOverheadByMinutes(-250, 15, 60), 0);
});

test("rejects invalid employer percentages and a zero-minute allocation denominator", () => {
  assert.throws(() => calculateLoadedLaborCost({
    operationMinutes: 30,
    monthlyGrossWage: 65_000,
    employerSgkRate: 101,
    unemploymentRate: 2,
    benefitsRate: 5,
  }), RangeError);
  assert.throws(() => allocateOverheadByMinutes(10, 1, 0), RangeError);
});
