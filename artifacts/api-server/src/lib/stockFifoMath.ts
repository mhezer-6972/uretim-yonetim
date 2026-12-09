export type FifoLayerInput = {
  id: string;
  remainingQuantity: number;
  unitCost: number;
};

export type FifoAllocation = {
  layerId: string;
  quantity: number;
  unitCost: number;
  totalCost: number;
  remainingQuantity: number;
};

export type FifoAllocationPlan = {
  allocations: FifoAllocation[];
  unitCost: number;
  totalCost: number;
  shortfall: number;
};

function round4(value: number): number {
  return Math.round((value + Number.EPSILON) * 10_000) / 10_000;
}

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/** Computes the current average FIFO unit cost using remaining layers. */
export function calculateAverageFifoUnitCost(
  layers: readonly Pick<FifoLayerInput, "remainingQuantity" | "unitCost">[],
  balanceQuantity: number,
  openingEstimate?: { unitCost: number },
): number | null {
  const quantity = round4(balanceQuantity);
  if (!Number.isFinite(quantity) || quantity <= 0) return null;

  const layerValue = layers.reduce((total, layer) => {
    if (!Number.isFinite(layer.remainingQuantity) || !Number.isFinite(layer.unitCost)) return total;
    const remainingQuantity = Math.max(0, layer.remainingQuantity);
    return total + remainingQuantity * layer.unitCost;
  }, 0);
  const estimatedValue = openingEstimate && Number.isFinite(openingEstimate.unitCost)
    ? quantity * openingEstimate.unitCost
    : 0;
  return round4(roundMoney(layerValue + estimatedValue) / quantity);
}

/** Build an oldest-layer-first plan without mutating the supplied layers. */
export function planStockFifoAllocations(
  layers: readonly FifoLayerInput[],
  requestedQuantity: number,
): FifoAllocationPlan {
  const requested = round4(requestedQuantity);
  if (!Number.isFinite(requested) || requested <= 0) {
    throw new Error("FIFO çıkış miktarı sıfırdan büyük olmalıdır.");
  }

  let remaining = requested;
  let totalCost = 0;
  const allocations: FifoAllocation[] = [];
  for (const layer of layers) {
    if (remaining <= 0) break;
    if (layer.remainingQuantity <= 0) continue;
    const quantity = round4(Math.min(remaining, layer.remainingQuantity));
    if (quantity <= 0) continue;
    const allocationCost = round4(quantity * layer.unitCost);
    allocations.push({
      layerId: layer.id,
      quantity,
      unitCost: layer.unitCost,
      totalCost: allocationCost,
      remainingQuantity: round4(layer.remainingQuantity - quantity),
    });
    totalCost += allocationCost;
    remaining = round4(remaining - quantity);
  }
  totalCost = round4(totalCost);
  const shortfall = round4(remaining);
  return {
    allocations,
    totalCost,
    unitCost: shortfall === 0 ? round4(totalCost / requested) : 0,
    shortfall,
  };
}