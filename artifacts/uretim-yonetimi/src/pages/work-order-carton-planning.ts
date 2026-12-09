export function cartonPlanCount(
  quantity: number,
  unitsPerCarton: number,
): number | null {
  if (
    !Number.isSafeInteger(quantity) || quantity < 1 ||
    !Number.isSafeInteger(unitsPerCarton) || unitsPerCarton < 1
  ) {
    return null;
  }
  return Math.ceil(quantity / unitsPerCarton);
}

export function cartonFillInputError(
  unitsPerCarton: number,
  maxUnitsPerCarton: number | null,
): string | null {
  if (!Number.isSafeInteger(unitsPerCarton) || unitsPerCarton < 1) {
    return 'Koli başına miktar 1 veya daha büyük bir tam sayı olmalı.';
  }
  if (
    maxUnitsPerCarton !== null &&
    (!Number.isSafeInteger(maxUnitsPerCarton) || maxUnitsPerCarton < 1)
  ) {
    return 'Geçerli bir koli kapasitesi gerekli.';
  }
  if (maxUnitsPerCarton !== null && unitsPerCarton > maxUnitsPerCarton) {
    return `Koli başına miktar stok kartı kapasitesi olan ${maxUnitsPerCarton.toLocaleString('tr-TR')} adedi aşamaz.`;
  }
  return null;
}

export function cartonPlanInputError(
  quantity: number,
  remaining: number,
  unitsPerCarton: number,
  maxUnitsPerCarton: number | null,
): string | null {
  if (!Number.isSafeInteger(quantity) || quantity < 1) {
    return 'Paketlenecek miktar 1 veya daha büyük bir tam sayı olmalı.';
  }
  if (quantity > remaining) {
    return `Paketlenecek miktar kalan ${remaining.toLocaleString('tr-TR')} adedi aşamaz.`;
  }
  return cartonFillInputError(unitsPerCarton, maxUnitsPerCarton);
}