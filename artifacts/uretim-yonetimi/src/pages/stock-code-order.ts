type StockCardCode = { id: string; code: string };

const stockCodeCollator = new Intl.Collator('tr', {
  numeric: true,
  sensitivity: 'base',
});

export function compareStockCardsByCode(left: StockCardCode, right: StockCardCode): number {
  return stockCodeCollator.compare(left.code, right.code) || left.id.localeCompare(right.id);
}
