const WORK_ORDER_STOCK_RECEIPT_PREFIX = "work-order-stock:";

export function workOrderStockReceiptReference(workOrderId: string): string {
  return `${WORK_ORDER_STOCK_RECEIPT_PREFIX}${workOrderId}`;
}

export function isWorkOrderStockReceiptReference(
  sourceReference: string | null,
): boolean {
  return sourceReference?.startsWith(WORK_ORDER_STOCK_RECEIPT_PREFIX) ?? false;
}