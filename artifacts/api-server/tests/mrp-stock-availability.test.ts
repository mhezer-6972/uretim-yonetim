import assert from "node:assert/strict";
import { test } from "node:test";
import { availableStockByCard } from "../src/lib/mrp-stock-availability.ts";

test("available stock follows the movement ledger and excludes quarantine and consignment", () => {
  const balances = availableStockByCard(
    [
      { stockCardId: "material-a", movementType: "receipt", warehouseId: "main", targetWarehouseId: null, quantity: 100 },
      { stockCardId: "material-a", movementType: "issue", warehouseId: "main", targetWarehouseId: null, quantity: 35 },
      { stockCardId: "material-a", movementType: "transfer", warehouseId: "main", targetWarehouseId: "quarantine", quantity: 20 },
      { stockCardId: "material-a", movementType: "transfer", warehouseId: "quarantine", targetWarehouseId: "main", quantity: 4 },
      { stockCardId: "material-a", movementType: "count_adjustment", warehouseId: "main", targetWarehouseId: null, quantity: -2 },
      { stockCardId: "material-a", movementType: "receipt", warehouseId: "consignment", targetWarehouseId: null, quantity: 50 },
      { stockCardId: "material-a", movementType: "receipt", warehouseId: "quarantine", targetWarehouseId: null, quantity: 12 },
    ],
    new Set(["main"]),
  );

  assert.equal(balances.get("material-a"), 47);
});

test("a transfer from quarantine into a usable warehouse adds available stock only at destination", () => {
  const balances = availableStockByCard(
    [{
      stockCardId: "material-b",
      movementType: "transfer",
      warehouseId: "quarantine",
      targetWarehouseId: "main",
      quantity: 8,
    }],
    new Set(["main"]),
  );

  assert.equal(balances.get("material-b"), 8);
});
