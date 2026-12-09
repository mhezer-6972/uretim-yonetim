import assert from "node:assert/strict";
import test from "node:test";
import {
  hasExistingSyntheticTestData,
  mrpRecipeRows,
  stockRecipeRows,
  syntheticOperations,
  syntheticStockCards,
  syntheticTestStations,
} from "../src/lib/synthetic-test-data";

function padded(index: number): string {
  return String(index).padStart(4, "0");
}

test("production test import is blocked when any synthetic root record already exists", () => {
  assert.equal(
    hasExistingSyntheticTestData({ stockCards: 0, stockRecipes: 0, mrpRecipes: 0 }),
    false,
  );
  assert.equal(
    hasExistingSyntheticTestData({ stockCards: 1, stockRecipes: 0, mrpRecipes: 0 }),
    true,
  );
  assert.equal(
    hasExistingSyntheticTestData({ stockCards: 0, stockRecipes: 1, mrpRecipes: 0 }),
    true,
  );
  assert.equal(
    hasExistingSyntheticTestData({ stockCards: 0, stockRecipes: 0, mrpRecipes: 1 }),
    true,
  );
});

function testIds() {
  const cards = syntheticStockCards();
  const cardIds = new Map(cards.map((card) => [card.code, `id:${card.code}`]));
  const operationIds = new Map(
    syntheticOperations.map((operation) => [operation.code, `id:${operation.code}`]),
  );
  const stockRecipeIds = new Map([
    ...Array.from({ length: 100 }, (_, index) => [
      `TST-REC-YRM-${padded(index + 1)}`,
      `id:stock-yrm-${index + 1}`,
    ]),
    ...Array.from({ length: 1000 }, (_, index) => [
      `TST-REC-MAM-${padded(index + 1)}`,
      `id:stock-mam-${index + 1}`,
    ]),
  ]);
  const mrpRecipeIds = new Map([
    ...Array.from({ length: 100 }, (_, index) => [
      `TST-YRM-${padded(index + 1)}`,
      `id:mrp-yrm-${index + 1}`,
    ]),
    ...Array.from({ length: 1000 }, (_, index) => [
      `TST-MAM-${padded(index + 1)}`,
      `id:mrp-mam-${index + 1}`,
    ]),
  ]);
  const stationIds = new Map(
    syntheticTestStations.map((station) => [station.code, `id:${station.code}`]),
  );
  return {
    cards,
    cardIds,
    operationIds,
    stockRecipeIds,
    mrpRecipeIds,
    stationIds,
  };
}

test("synthetic test catalog contains 1,000 finished goods, 100 semi-finished goods, and 100 raw materials", () => {
  const cards = syntheticStockCards();
  assert.equal(cards.length, 1200);
  assert.equal(cards.filter((card) => card.productKind === "finished").length, 1000);
  assert.equal(cards.filter((card) => card.productKind === "semi_finished").length, 100);
  assert.equal(cards.filter((card) => card.productKind === "raw_material").length, 100);
  assert.equal(new Set(cards.map((card) => card.code)).size, 1200);
});

test("stock recipes have complete material, subassembly, operation, and station references", () => {
  const data = testIds();
  const result = stockRecipeRows(
    "owner",
    data.cardIds,
    data.stockRecipeIds,
    data.operationIds,
  );
  assert.equal(result.components.length, 2200);
  assert.equal(result.operations.length, 3200);
  assert.ok(
    result.components.every(
      (component) =>
        component.kind === "subassembly"
          ? typeof component.childRecipeId === "string"
          : typeof component.stockCardId === "string",
    ),
  );
  assert.ok(
    result.operations.every(
      (operation) =>
        typeof operation.operationDefinitionId === "string" &&
        typeof operation.station === "string",
    ),
  );
});

test("MRP recipes include all semi-finished and finished goods with valid station links", () => {
  const data = testIds();
  const result = mrpRecipeRows(
    data.mrpRecipeIds,
    data.cardIds,
    data.stationIds,
  );
  assert.equal(data.mrpRecipeIds.size, 1100);
  assert.equal(result.components.length, 2200);
  assert.equal(result.operations.length, 3200);
  assert.ok(
    result.components.every(
      (component) =>
        typeof component.materialName === "string" ||
        typeof component.subassemblyRecipeId === "string",
    ),
  );
  assert.ok(
    result.operations.every((operation) => typeof operation.stationId === "string"),
  );
});
