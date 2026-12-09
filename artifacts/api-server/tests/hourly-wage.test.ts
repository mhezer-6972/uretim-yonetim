import assert from "node:assert/strict";
import test from "node:test";
import {
  calculateOperationLaborCost,
  hourlyWageRates,
  operationHourlyRate,
} from "../src/lib/hourly-wage.ts";

test("calculates the required monthly gross wage examples", () => {
  assert.deepEqual(hourlyWageRates(65_000), {
    normalHourlyRate: 288.89,
    extraTimeHourlyRate: 361.11,
    overtimeHourlyRate: 433.33,
  });
  assert.deepEqual(hourlyWageRates(33_030), {
    normalHourlyRate: 146.8,
    extraTimeHourlyRate: 183.5,
    overtimeHourlyRate: 220.2,
  });
});

test("calculates operation labor cost with the operation's selected multiplier", () => {
  assert.equal(operationHourlyRate(65_000, "normal"), 65_000 / 225);
  assert.equal(calculateOperationLaborCost(65_000, 60, "normal"), 288.89);
  assert.equal(calculateOperationLaborCost(65_000, 30, "extra_time"), 180.56);
  assert.equal(calculateOperationLaborCost(65_000, 15, "overtime"), 108.33);
  assert.equal(calculateOperationLaborCost(65_000, 0, "normal"), 0);
});
