import assert from "node:assert/strict";
import test from "node:test";
import {
  movementDeltaAtLocation,
  movementEditBlockReason,
  type StockMovementMutationPolicyInput,
} from "../src/lib/stockMovementMutationPolicy";

const movement: StockMovementMutationPolicyInput = {
  stockCardId: "card-a",
  movementType: "receipt",
  warehouseId: "warehouse-a",
  targetWarehouseId: null,
  locationId: "shelf-a",
  targetLocationId: null,
  quantity: 10,
  stockCountId: null,
  shipmentId: null,
  receiptSource: "manual",
  sourceReference: null,
};

test("independent manual movements can be directly corrected", () => {
  assert.equal(movementEditBlockReason(movement), null);
});

test("count, shipment, production, and work-order movements stay tied to their source", () => {
  const blocked: StockMovementMutationPolicyInput[] = [
    { ...movement, movementType: "count_adjustment" },
    { ...movement, stockCountId: "count-a" },
    { ...movement, shipmentId: "shipment-a" },
    { ...movement, receiptSource: "production" },
    { ...movement, receiptSource: "count_surplus" },
    { ...movement, sourceReference: "work-order-stock:wo-a" },
  ];

  for (const item of blocked) {
    assert.ok(movementEditBlockReason(item), `expected ${JSON.stringify(item)} to be locked`);
  }
});

test("movement balance effects are scoped to the matching card and warehouse location", () => {
  assert.equal(movementDeltaAtLocation(movement, "card-a", "warehouse-a", "shelf-a"), 10);
  assert.equal(movementDeltaAtLocation(movement, "card-a", "warehouse-a", null), 0);
  assert.equal(movementDeltaAtLocation(movement, "card-b", "warehouse-a", "shelf-a"), 0);

  assert.equal(
    movementDeltaAtLocation({ ...movement, movementType: "issue" }, "card-a", "warehouse-a", "shelf-a"),
    -10,
  );
  assert.equal(
    movementDeltaAtLocation({
      ...movement,
      movementType: "transfer",
      targetWarehouseId: "warehouse-b",
      targetLocationId: "shelf-b",
    }, "card-a", "warehouse-a", "shelf-a"),
    -10,
  );
  assert.equal(
    movementDeltaAtLocation({
      ...movement,
      movementType: "transfer",
      targetWarehouseId: "warehouse-b",
      targetLocationId: "shelf-b",
    }, "card-a", "warehouse-b", "shelf-b"),
    10,
  );
});
