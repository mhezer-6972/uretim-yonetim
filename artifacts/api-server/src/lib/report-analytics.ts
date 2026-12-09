import type { Invoice, InvoiceLine, StockCard, StockMovement } from "@workspace/db";

const reportableInvoiceStatuses = new Set(["issued", "paid"]);

type ReportInvoice = Pick<Invoice, "id" | "status" | "invoiceDate" | "totalAmount">;
type ReportInvoiceLine = Pick<
  InvoiceLine,
  "invoiceId" | "stockCardId" | "stockCode" | "productName" | "quantity" | "totalAmount"
>;
type ReportStockCard = Pick<StockCard, "id" | "code" | "name" | "purchasePrice">;
type ReportStockMovement = Pick<
  StockMovement,
  | "stockCardId"
  | "movementType"
  | "receiptSource"
  | "movementDate"
  | "createdAt"
  | "quantity"
  | "unitCost"
  | "totalCost"
>;

export type DirectExpenseReceiptRow = {
  receiptNumber: string;
  purchaseOrderNumber: string;
  receivedDate: string;
  supplierName: string;
  itemType: "stock" | "expense";
  description: string | null;
  stockCode?: string | null;
  stockName?: string | null;
  unit: string;
  receivedQuantity: number;
  damagedQuantity: number;
  unitCost: number;
  vatRate: number;
  currency: string;
  departmentName: string | null;
  responsibilityCenterCode: string | null;
  responsibilityCenterName: string | null;
};

export function buildDirectExpenseReport(rows: readonly DirectExpenseReceiptRow[]) {
  const lines = rows
    .filter((row) => row.itemType === "expense")
    .map((row) => {
      const quantity = Math.max(0, round(row.receivedQuantity - row.damagedQuantity, 4));
      const netAmount = round(quantity * row.unitCost);
      const vatAmount = round(netAmount * row.vatRate / 100);
      return {
        receiptNumber: row.receiptNumber,
        purchaseOrderNumber: row.purchaseOrderNumber,
        receivedDate: row.receivedDate,
        supplierName: row.supplierName,
        description: row.description?.trim() || "Gider kalemi",
        unit: row.unit,
        departmentName: row.departmentName,
        responsibilityCenterCode: row.responsibilityCenterCode,
        responsibilityCenterName: row.responsibilityCenterName,
        currency: row.currency,
        quantity,
        damagedQuantity: round(row.damagedQuantity, 4),
        unitCost: round(row.unitCost, 4),
        vatRate: row.vatRate,
        netAmount,
        vatAmount,
        grossAmount: round(netAmount + vatAmount),
      };
    })
    .sort((a, b) =>
      b.receivedDate.localeCompare(a.receivedDate) ||
      a.departmentName?.localeCompare(b.departmentName ?? "", "tr") || 0,
    );

  const grouped = new Map<string, {
    departmentName: string | null;
    responsibilityCenterCode: string | null;
    responsibilityCenterName: string | null;
    currency: string;
    lineCount: number;
    quantity: number;
    netAmount: number;
    vatAmount: number;
    grossAmount: number;
  }>();
  for (const line of lines) {
    const key = [
      line.departmentName ?? "",
      line.responsibilityCenterCode ?? "",
      line.responsibilityCenterName ?? "",
      line.currency,
    ].join("\u0000");
    const group = grouped.get(key) ?? {
      departmentName: line.departmentName,
      responsibilityCenterCode: line.responsibilityCenterCode,
      responsibilityCenterName: line.responsibilityCenterName,
      currency: line.currency,
      lineCount: 0,
      quantity: 0,
      netAmount: 0,
      vatAmount: 0,
      grossAmount: 0,
    };
    group.lineCount += 1;
    group.quantity += line.quantity;
    group.netAmount += line.netAmount;
    group.vatAmount += line.vatAmount;
    group.grossAmount += line.grossAmount;
    grouped.set(key, group);
  }

  return {
    directExpenseLineCount: lines.length,
    directExpenseByCenter: [...grouped.values()]
      .sort((a, b) =>
        (a.departmentName ?? "").localeCompare(b.departmentName ?? "", "tr") ||
        (a.responsibilityCenterCode ?? "").localeCompare(b.responsibilityCenterCode ?? "", "tr") ||
        a.currency.localeCompare(b.currency),
      )
      .map((group) => ({
        ...group,
        quantity: round(group.quantity, 4),
        netAmount: round(group.netAmount),
        vatAmount: round(group.vatAmount),
        grossAmount: round(group.grossAmount),
      })),
    directExpenseLines: lines.slice(0, 100),
  };
}

export function buildInventoryPurchaseReport(rows: readonly DirectExpenseReceiptRow[]) {
  const lines = rows
    .filter((row) => row.itemType === "stock")
    .map((row) => ({
      receiptNumber: row.receiptNumber,
      purchaseOrderNumber: row.purchaseOrderNumber,
      receivedDate: row.receivedDate,
      supplierName: row.supplierName,
      stockCode: row.stockCode ?? "",
      stockName: row.stockName ?? row.description ?? "Stok kalemi",
      departmentName: row.departmentName,
      responsibilityCenterCode: row.responsibilityCenterCode,
      responsibilityCenterName: row.responsibilityCenterName,
      currency: row.currency,
      quantity: round(row.receivedQuantity, 4),
      damagedQuantity: round(row.damagedQuantity, 4),
      unitCost: round(row.unitCost, 4),
      recordedCost: round(row.receivedQuantity * row.unitCost),
    }))
    .sort((a, b) => b.receivedDate.localeCompare(a.receivedDate));
  const grouped = new Map<string, {
    departmentName: string | null;
    responsibilityCenterCode: string | null;
    responsibilityCenterName: string | null;
    currency: string;
    lineCount: number;
    quantity: number;
    damagedQuantity: number;
    recordedCost: number;
  }>();
  for (const line of lines) {
    const key = [
      line.departmentName ?? "",
      line.responsibilityCenterCode ?? "",
      line.responsibilityCenterName ?? "",
      line.currency,
    ].join("\u0000");
    const group = grouped.get(key) ?? {
      departmentName: line.departmentName,
      responsibilityCenterCode: line.responsibilityCenterCode,
      responsibilityCenterName: line.responsibilityCenterName,
      currency: line.currency,
      lineCount: 0,
      quantity: 0,
      damagedQuantity: 0,
      recordedCost: 0,
    };
    group.lineCount += 1;
    group.quantity += line.quantity;
    group.damagedQuantity += line.damagedQuantity;
    group.recordedCost += line.recordedCost;
    grouped.set(key, group);
  }
  return {
    inventoryPurchaseByCenter: [...grouped.values()]
      .sort((a, b) =>
        (a.departmentName ?? "").localeCompare(b.departmentName ?? "", "tr") ||
        (a.responsibilityCenterCode ?? "").localeCompare(b.responsibilityCenterCode ?? "", "tr") ||
        a.currency.localeCompare(b.currency),
      )
      .map((group) => ({
        ...group,
        quantity: round(group.quantity, 4),
        damagedQuantity: round(group.damagedQuantity, 4),
        recordedCost: round(group.recordedCost),
      })),
    inventoryPurchaseLines: lines.slice(0, 100),
  };
}

export function buildSalesReport(
  invoices: readonly ReportInvoice[],
  invoiceLines: readonly ReportInvoiceLine[],
  stockCards: readonly ReportStockCard[],
) {
  const reportableInvoices = invoices.filter((invoice) =>
    reportableInvoiceStatuses.has(invoice.status),
  );
  const reportableInvoiceIds = new Set(reportableInvoices.map((invoice) => invoice.id));
  const monthly = new Map<string, { invoiceCount: number; invoicedAmount: number }>();

  for (const invoice of reportableInvoices) {
    const month = invoice.invoiceDate.slice(0, 7);
    const current = monthly.get(month) ?? { invoiceCount: 0, invoicedAmount: 0 };
    current.invoiceCount += 1;
    current.invoicedAmount += invoice.totalAmount;
    monthly.set(month, current);
  }

  const cardsById = new Map(stockCards.map((card) => [card.id, card]));
  const products = new Map<
    string,
    {
      stockCardId: string;
      stockCode: string;
      productName: string;
      quantity: number;
      invoicedAmount: number;
      invoices: Set<string>;
    }
  >();

  for (const line of invoiceLines) {
    if (!reportableInvoiceIds.has(line.invoiceId)) continue;
    const currentCard = cardsById.get(line.stockCardId);
    const current = products.get(line.stockCardId) ?? {
      stockCardId: line.stockCardId,
      stockCode: currentCard?.code ?? line.stockCode,
      productName: currentCard?.name ?? line.productName,
      quantity: 0,
      invoicedAmount: 0,
      invoices: new Set<string>(),
    };
    current.quantity += line.quantity;
    current.invoicedAmount += line.totalAmount;
    current.invoices.add(line.invoiceId);
    products.set(line.stockCardId, current);
  }

  const topProducts = [...products.values()]
    .sort((a, b) =>
      b.invoicedAmount - a.invoicedAmount ||
      b.quantity - a.quantity ||
      a.productName.localeCompare(b.productName, "tr"),
    )
    .slice(0, 10)
    .map(({ invoices: productInvoices, ...product }) => ({
      ...product,
      quantity: round(product.quantity, 4),
      invoicedAmount: round(product.invoicedAmount),
      invoiceCount: productInvoices.size,
    }));

  return {
    monthlyTotals: [...monthly.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, total]) => ({
        month,
        invoiceCount: total.invoiceCount,
        invoicedAmount: round(total.invoicedAmount),
      })),
    topProducts,
  };
}

export type FinanceMovementRow = {
  movementDate: string;
  transactionType: string;
  accountType: string;
  amount: number;
};

export function buildMonthlyFinanceMovements(rows: readonly FinanceMovementRow[]) {
  const monthly = new Map<string, { customerCollections: number; supplierPayments: number }>();
  for (const row of rows) {
    if (row.transactionType !== "payment") continue;
    const month = row.movementDate.slice(0, 7);
    const totals = monthly.get(month) ?? { customerCollections: 0, supplierPayments: 0 };
    if (row.accountType === "customer") {
      totals.customerCollections += row.amount;
    } else if (row.accountType === "supplier" || row.accountType === "subcontractor") {
      totals.supplierPayments += row.amount;
    } else {
      continue;
    }
    monthly.set(month, totals);
  }
  return [...monthly.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([month, totals]) => ({
      month,
      customerCollections: round(totals.customerCollections),
      supplierPayments: round(totals.supplierPayments),
    }));
}

const invoiceAgingBuckets = [
  "not_due",
  "overdue_1_30",
  "overdue_31_60",
  "overdue_61_plus",
] as const;

export type OpenInvoiceAgingRow = {
  status: string;
  dueDate: string;
  accountType: string;
  balance: number;
};

function utcDateValue(value: string): number {
  const [year, month, day] = value.split("-").map(Number);
  return Date.UTC(year!, month! - 1, day!);
}

export function buildOpenInvoiceAging(rows: readonly OpenInvoiceAgingRow[], asOfDate: string) {
  const makeTotals = () => {
    const totals = new Map<(typeof invoiceAgingBuckets)[number], { invoiceCount: number; amount: number }>();
    for (const bucket of invoiceAgingBuckets) totals.set(bucket, { invoiceCount: 0, amount: 0 });
    return totals;
  };
  const receivables = makeTotals();
  const payables = makeTotals();
  const asOfValue = utcDateValue(asOfDate);

  for (const row of rows) {
    if (row.status !== "issued") continue;
    const direction = row.accountType === "customer"
      ? "receivable"
      : row.accountType === "supplier" || row.accountType === "subcontractor"
        ? "payable"
        : null;
    if (!direction) continue;
    const amount = direction === "receivable"
      ? Math.max(0, row.balance)
      : Math.max(0, -row.balance);
    if (amount < 0.01) continue;

    const daysOverdue = Math.floor((asOfValue - utcDateValue(row.dueDate)) / 86_400_000);
    const bucket = daysOverdue <= 0
      ? "not_due"
      : daysOverdue <= 30
        ? "overdue_1_30"
        : daysOverdue <= 60
          ? "overdue_31_60"
          : "overdue_61_plus";
    const totals = (direction === "receivable" ? receivables : payables).get(bucket)!;
    totals.invoiceCount += 1;
    totals.amount += amount;
  }

  const serialize = (totals: ReturnType<typeof makeTotals>) =>
    invoiceAgingBuckets.map((bucket) => ({
      bucket,
      invoiceCount: totals.get(bucket)!.invoiceCount,
      amount: round(totals.get(bucket)!.amount),
    }));

  return { receivables: serialize(receivables), payables: serialize(payables) };
}

export function buildPurchasingReport(
  movements: readonly ReportStockMovement[],
  stockCards: readonly ReportStockCard[],
) {
  const cardsById = new Map(stockCards.map((card) => [card.id, card]));
  const purchaseReceipts = movements.filter((movement) =>
    movement.movementType === "receipt" &&
    movement.receiptSource === "purchase_invoice" &&
    cardsById.has(movement.stockCardId),
  );
  let receiptQuantity = 0;
  let recordedCost = 0;
  let uncostedMovementCount = 0;

  for (const movement of purchaseReceipts) {
    receiptQuantity += movement.quantity;
    if (movement.totalCost !== null) {
      recordedCost += movement.totalCost;
    } else if (movement.unitCost !== null) {
      recordedCost += movement.quantity * movement.unitCost;
    } else {
      uncostedMovementCount += 1;
    }
  }

  const latestPurchaseMovements = [...purchaseReceipts]
    .sort((a, b) =>
      b.movementDate.localeCompare(a.movementDate) ||
      b.createdAt.getTime() - a.createdAt.getTime(),
    )
    .slice(0, 10)
    .map((movement) => {
      const card = cardsById.get(movement.stockCardId)!;
      const unitCost = movement.unitCost ??
        (movement.totalCost !== null && movement.quantity !== 0
          ? movement.totalCost / movement.quantity
          : null);
      return {
        stockCardId: card.id,
        stockCode: card.code,
        productName: card.name,
        movementDate: movement.movementDate,
        quantity: movement.quantity,
        unitCost: unitCost === null ? null : round(unitCost, 4),
        currentPurchasePrice: card.purchasePrice,
      };
    });

  return {
    purchaseMovementCount: purchaseReceipts.length,
    receiptQuantity: round(receiptQuantity, 4),
    recordedCost: round(recordedCost),
    uncostedMovementCount,
    latestPurchaseMovements,
  };
}

function round(value: number, decimals = 2): number {
  const factor = 10 ** decimals;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}