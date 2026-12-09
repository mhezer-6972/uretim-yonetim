export type StockLedgerMovement = {
  stockCardId: string;
  movementType: "receipt" | "issue" | "transfer" | "count_adjustment";
  warehouseId: string;
  targetWarehouseId: string | null;
  quantity: number;
};

export function availableStockByCard(
  movements: StockLedgerMovement[],
  usableWarehouseIds: ReadonlySet<string>,
): Map<string, number> {
  const balances = new Map<string, number>();
  const add = (stockCardId: string, warehouseId: string, quantity: number) => {
    if (!usableWarehouseIds.has(warehouseId)) return;
    balances.set(stockCardId, (balances.get(stockCardId) ?? 0) + quantity);
  };

  for (const movement of movements) {
    if (movement.movementType === "receipt") {
      add(movement.stockCardId, movement.warehouseId, movement.quantity);
    } else if (movement.movementType === "issue") {
      add(movement.stockCardId, movement.warehouseId, -movement.quantity);
    } else if (movement.movementType === "transfer") {
      add(movement.stockCardId, movement.warehouseId, -movement.quantity);
      if (movement.targetWarehouseId) {
        add(movement.stockCardId, movement.targetWarehouseId, movement.quantity);
      }
    } else {
      add(movement.stockCardId, movement.warehouseId, movement.quantity);
    }
  }

  for (const [stockCardId, quantity] of balances) {
    balances.set(stockCardId, Math.round((quantity + Number.EPSILON) * 10_000) / 10_000);
  }
  return balances;
}
