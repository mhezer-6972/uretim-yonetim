export type StockCardBarcodeCandidate = {
  id: string;
  code: string;
  barcode: string | null;
};

export function planInternalStockCardBarcodes<T extends StockCardBarcodeCandidate>(
  cards: readonly T[],
): { eligible: T[]; skippedCount: number } {
  const eligible: T[] = [];
  let skippedCount = 0;

  for (const card of cards) {
    if (card.barcode?.trim()) continue;

    const supported = card.code.trim().length > 0 && /^[\x20-\x7e]+$/.test(card.code);
    if (!supported) {
      skippedCount += 1;
      continue;
    }
    eligible.push(card);
  }

  return { eligible, skippedCount };
}
