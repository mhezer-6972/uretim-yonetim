const scannerSeparatorPattern = /[*‐‑‒–—−]/u;

export function normalizeStockCardSearchValue(value: string): string {
  return value
    .trim()
    .normalize("NFKC")
    .replace(/[*‐‑‒–—−]/gu, "-")
    .toUpperCase();
}

export function hasStockCardScannerSubstitution(value: string): boolean {
  const trimmed = value.trim();
  return scannerSeparatorPattern.test(trimmed) || trimmed.normalize("NFKC") !== trimmed;
}
