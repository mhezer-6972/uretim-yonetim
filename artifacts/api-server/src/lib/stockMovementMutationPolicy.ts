export type StockMovementMutationPolicyInput = {
  stockCardId: string;
  movementType: "receipt" | "issue" | "transfer" | "count_adjustment";
  warehouseId: string;
  targetWarehouseId: string | null;
  locationId: string | null;
  targetLocationId: string | null;
  quantity: number;
  stockCountId: string | null;
  shipmentId: string | null;
  receiptSource: "purchase_invoice" | "production" | "manual" | "count_surplus" | null;
  sourceReference: string | null;
};

export function movementDeltaAtLocation(
  movement: StockMovementMutationPolicyInput,
  stockCardId: string,
  warehouseId: string,
  locationId: string | null,
): number {
  if (movement.stockCardId !== stockCardId) return 0;
  if (movement.movementType === "receipt") {
    return movement.warehouseId === warehouseId && movement.locationId === locationId
      ? movement.quantity
      : 0;
  }
  if (movement.movementType === "issue") {
    return movement.warehouseId === warehouseId && movement.locationId === locationId
      ? -movement.quantity
      : 0;
  }
  if (movement.movementType === "transfer") {
    if (movement.warehouseId === warehouseId && movement.locationId === locationId) {
      return -movement.quantity;
    }
    if (movement.targetWarehouseId === warehouseId && movement.targetLocationId === locationId) {
      return movement.quantity;
    }
  }
  return movement.warehouseId === warehouseId && movement.locationId === locationId
    ? movement.quantity
    : 0;
}

export function movementEditBlockReason(
  movement: StockMovementMutationPolicyInput,
): string | null {
  if (movement.movementType === "count_adjustment" || movement.stockCountId) {
    return "Sayım hareketleri doğrudan değiştirilemez; ilgili sayım kaydını düzeltin.";
  }
  if (movement.shipmentId) {
    return "Sevkiyata bağlı stok hareketi doğrudan değiştirilemez; Sevkiyat ekranından düzeltin.";
  }
  if (
    movement.receiptSource === "production" ||
    movement.receiptSource === "count_surplus" ||
    movement.sourceReference?.startsWith("work-order-stock:")
  ) {
    return "Üretim veya sayım kaynağına bağlı stok hareketi doğrudan değiştirilemez; kaynak kaydı düzeltin.";
  }
  return null;
}
