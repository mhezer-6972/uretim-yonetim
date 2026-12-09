export interface LiveSalesRuleLine {
  chartAccountId: string;
  direction: string;
  amountBasis: string;
}

const expectedLiveSalesMapping = new Map([
  ["120", "debit:invoice_gross"],
  ["600", "credit:invoice_net"],
  ["391", "credit:invoice_tax"],
]);

export function isGuardedLiveSalesRule(
  eventType: string,
  autoPost: boolean,
  lines: readonly LiveSalesRuleLine[],
  accountCodeById: ReadonlyMap<string, string>,
): boolean {
  if (eventType !== "sales_invoice_issued" || autoPost || lines.length !== expectedLiveSalesMapping.size) {
    return false;
  }

  const seenCodes = new Set<string>();
  for (const line of lines) {
    const code = accountCodeById.get(line.chartAccountId);
    if (!code || seenCodes.has(code) || expectedLiveSalesMapping.get(code) !== `${line.direction}:${line.amountBasis}`) {
      return false;
    }
    seenCodes.add(code);
  }

  return seenCodes.size === expectedLiveSalesMapping.size;
}
