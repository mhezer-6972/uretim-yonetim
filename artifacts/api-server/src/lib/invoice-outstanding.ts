/** Charges are already in this ledger: its signed remainder is the debt, not paid-to-date. */
export function invoiceOutstanding(deltas: readonly number[]): number {
  const remaining = Math.round(deltas.reduce((sum, delta) => sum + delta, 0) * 10000) / 10000;
  return remaining === 0 ? 0 : remaining;
}
