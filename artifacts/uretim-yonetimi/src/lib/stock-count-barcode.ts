type ScannableStockCard = { barcode: string | null; code?: string | null };

export function normalizeScannerValue(value: string): string {
  return value
    .trim()
    .normalize("NFKC")
    .replace(/[*‐‑‒–—−]/g, "-")
    .toUpperCase();
}

function appendedMatch<T extends ScannableStockCard>(
  card: T,
  inputValue: string,
  value: string,
): { card: T; quantityValue: string; scannedValue: string } {
  return {
    card,
    quantityValue: inputValue.slice(0, -value.length),
    scannedValue: value,
  };
}

export function matchStockCardByBarcode<T extends ScannableStockCard>(
  cards: readonly T[],
  scannedValue: string,
): T | null {
  const scanned = scannedValue.trim();
  if (!scanned) return null;
  const savedBarcodeMatch = cards.find((card) => card.barcode?.trim() === scanned);
  if (savedBarcodeMatch) return savedBarcodeMatch;

  const normalizedScanned = normalizeScannerValue(scanned);
  const normalizedBarcodeMatches = cards.filter((card) =>
    card.barcode?.trim() &&
    normalizeScannerValue(card.barcode) === normalizedScanned
  );
  if (normalizedBarcodeMatches.length === 1) return normalizedBarcodeMatches[0];
  if (normalizedBarcodeMatches.length > 1) return null;

  const normalizedCodeMatches = cards.filter((card) =>
    !card.barcode?.trim() &&
    card.code?.trim() &&
    normalizeScannerValue(card.code) === normalizedScanned
  );
  return normalizedCodeMatches.length === 1 ? normalizedCodeMatches[0] : null;
}

export function matchAppendedStockCardBarcode<T extends ScannableStockCard>(
  cards: readonly T[],
  inputValue: string,
): { card: T; quantityValue: string; scannedValue: string } | null {
  const exactSavedMatches = cards.filter((card) => {
    const savedBarcode = card.barcode?.trim();
    return Boolean(savedBarcode && savedBarcode.length >= 6 && inputValue.endsWith(savedBarcode));
  });
  if (exactSavedMatches.length === 1) {
    const card = exactSavedMatches[0];
    return appendedMatch(card, inputValue, card.barcode!.trim());
  }
  if (exactSavedMatches.length > 1) return null;

  const normalizedInput = normalizeScannerValue(inputValue);
  const normalizedSavedMatches = cards.filter((card) => {
    const savedBarcode = card.barcode?.trim();
    return Boolean(
      savedBarcode &&
      savedBarcode.length >= 6 &&
      inputValue.length > savedBarcode.length &&
      normalizedInput.endsWith(normalizeScannerValue(savedBarcode))
    );
  });
  if (normalizedSavedMatches.length === 1) {
    const card = normalizedSavedMatches[0];
    return appendedMatch(card, inputValue, card.barcode!.trim());
  }
  if (normalizedSavedMatches.length > 1) return null;

  for (const card of cards) {
    if (card.barcode?.trim()) continue;
    const code = card.code?.trim();
    if (!code || code.length < 6 || inputValue.length <= code.length) continue;
    if (normalizedInput.endsWith(normalizeScannerValue(code))) {
      const matches = cards.filter((candidate) =>
        !candidate.barcode?.trim() &&
        candidate.code?.trim() &&
        normalizedInput.endsWith(normalizeScannerValue(candidate.code))
      );
      if (matches.length !== 1) return null;
      return appendedMatch(card, inputValue, code);
    }
  }
  return null;
}
