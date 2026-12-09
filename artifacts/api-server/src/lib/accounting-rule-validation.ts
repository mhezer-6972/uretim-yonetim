type SalesInvoiceRuleLine = {
  amountBasis: string;
  direction: string;
  chartAccountId: string;
};

const REQUIRED_SALES_INVOICE_LINES = [
  { amountBasis: "invoice_gross", direction: "debit" },
  { amountBasis: "invoice_net", direction: "credit" },
  { amountBasis: "invoice_tax", direction: "credit" },
] as const;

export function isStandardSalesInvoiceRule(lines: SalesInvoiceRuleLine[]): boolean {
  if (lines.length !== REQUIRED_SALES_INVOICE_LINES.length) return false;
  if (new Set(lines.map((line) => line.chartAccountId)).size !== REQUIRED_SALES_INVOICE_LINES.length) return false;

  const actual = new Map(lines.map((line) => [line.amountBasis, line.direction]));
  return REQUIRED_SALES_INVOICE_LINES.every((line) => actual.get(line.amountBasis) === line.direction);
}
