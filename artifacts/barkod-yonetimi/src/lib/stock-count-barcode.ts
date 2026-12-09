type ScannableStockCard = { barcode: string | null; code?: string | null };

export function normalizeScannerValue(value: string): string {
  return value.trim().normalize("NFKC").replace(/[*‐‑‒–—−]/g, "-").toUpperCase();
}

export function matchStockCardByBarcode<T extends ScannableStockCard>(
  cards: readonly T[],
  scannedValue: string,
): T | null {
  const scanned = scannedValue.trim();
  if (!scanned) return null;
  const exact = cards.find((card) => card.barcode?.trim() === scanned);
  if (exact) return exact;
  const normalized = normalizeScannerValue(scanned);
  const saved = cards.filter((card) => card.barcode?.trim() && normalizeScannerValue(card.barcode) === normalized);
  if (saved.length === 1) return saved[0];
  if (saved.length > 1) return null;
  const stockCodes = cards.filter((card) => !card.barcode?.trim() && card.code?.trim() && normalizeScannerValue(card.code) === normalized);
  return stockCodes.length === 1 ? stockCodes[0] : null;
}
