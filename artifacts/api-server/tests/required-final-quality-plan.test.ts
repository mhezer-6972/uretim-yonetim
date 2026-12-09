import assert from "node:assert/strict";
import test from "node:test";
import { selectRequiredFinalQualityPlan } from "../src/lib/requiredFinalQualityPlan";

const globalPlan = {
  id: "global",
  stage: "final",
  stockCardId: null,
  isActive: true,
};

test("a product-specific final plan takes precedence over a global plan", () => {
  const specificPlan = {
    id: "product",
    stage: "final",
    stockCardId: "card-1",
    isActive: true,
  };

  assert.deepEqual(
    selectRequiredFinalQualityPlan([globalPlan, specificPlan], "card-1"),
    { kind: "selected", plan: specificPlan },
  );
});

test("a global final plan applies when no product-specific plan exists", () => {
  assert.deepEqual(
    selectRequiredFinalQualityPlan([globalPlan], "card-1"),
    { kind: "selected", plan: globalPlan },
  );
});

test("multiple active plans at the selected scope are rejected as ambiguous", () => {
  assert.deepEqual(
    selectRequiredFinalQualityPlan([
      globalPlan,
      { ...globalPlan, id: "global-2" },
    ], "card-1"),
    { kind: "ambiguous" },
  );
});

test("inactive and non-final plans do not require a final gate", () => {
  assert.deepEqual(
    selectRequiredFinalQualityPlan([
      { ...globalPlan, isActive: false },
      { ...globalPlan, id: "process", stage: "process" },
    ], "card-1"),
    { kind: "none" },
  );
});
