export type StockCountLineDraft = {
  stockCardId: string;
  countedQuantity: string;
  surplusUnitCost: string;
  traceAllocations: Array<{ identifier: string; quantity: string }>;
};

export const createEmptyStockCountLine = (): StockCountLineDraft => ({
  stockCardId: "",
  countedQuantity: "",
  surplusUnitCost: "",
  traceAllocations: [],
});

export function ensureNextStockCountLine(
  lines: StockCountLineDraft[],
  activeIndex: number,
): StockCountLineDraft[] {
  const hasAnotherEmptyLine = lines.some((line, index) =>
    index !== activeIndex && !line.stockCardId && line.countedQuantity === "",
  );

  return hasAnotherEmptyLine ? lines : [...lines, createEmptyStockCountLine()];
}
