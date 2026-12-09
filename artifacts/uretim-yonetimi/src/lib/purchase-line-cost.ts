const MAX_STOCK_UNIT_COST = 9_999_999_999.9999;

/**
 * Convert a net supplier-invoice line total into the four-decimal unit cost
 * used by stock movements and FIFO cost layers.
 */
export function calculatePurchaseUnitCost(lineTotal: number, quantity: number): number | null {
  if (!Number.isFinite(lineTotal) || lineTotal < 0 || !Number.isFinite(quantity) || quantity <= 0) {
    return null;
  }

  const unitCost = Math.round((lineTotal / quantity) * 10_000) / 10_000;
  if (!Number.isFinite(unitCost) || unitCost > MAX_STOCK_UNIT_COST) return null;
  return unitCost;
}
