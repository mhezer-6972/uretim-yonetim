import { and, eq } from "drizzle-orm";
import { Router, type IRouter } from "express";
import { GetReportsQueryParams, GetReportsResponse } from "@workspace/api-zod";
import {
  accountTransactionsTable,
  accountingResponsibilityCentersTable,
  businessPartnersTable,
  db,
  invoicesTable,
  invoiceLinesTable,
  goodsReceiptItemsTable,
  goodsReceiptsTable,
  ordersTable,
  purchaseOrderItemsTable,
  purchaseOrdersTable,
  purchasingDepartmentsTable,
  stockCardsTable,
  stockCostInitializationsTable,
  stockCostLayersTable,
  stockMovementsTable,
  workOrderCartonsTable,
  workOrdersTable,
} from "@workspace/db";
import { isSupplierCompatibleAccountType } from "../lib/account-codes";
import { requireUser } from "../lib/requireUser";
import { getAccountingBranchId } from "../lib/accounting-branch-scope";
import {
  buildDirectExpenseReport,
  buildInventoryPurchaseReport,
  buildMonthlyFinanceMovements,
  buildOpenInvoiceAging,
  buildPurchasingReport,
  buildSalesReport,
} from "../lib/report-analytics";

const router: IRouter = Router();
const orderStatuses = ["new", "planned", "in_progress", "ready", "shipped", "cancelled"] as const;

function dateOnly(value: Date | string): string {
  return value instanceof Date ? value.toISOString().slice(0, 10) : value.slice(0, 10);
}

function isValidDate(value: string | undefined): boolean {
  if (!value) return true;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function includedInRange(
  value: Date | string,
  from: string | undefined,
  to: string | undefined,
): boolean {
  const day = dateOnly(value);
  return (!from || day >= from) && (!to || day <= to);
}

function round(value: number, decimals = 2): number {
  const factor = 10 ** decimals;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

function balanceDelta(
  accountType: "customer" | "supplier" | "subcontractor",
  transactionType: "charge" | "payment" | "adjustment",
  amount: number,
): number {
  if (transactionType === "adjustment") return amount;
  const customerDirection = transactionType === "charge" ? 1 : -1;
  return accountType === "customer"
    ? customerDirection * amount
    : -customerDirection * amount;
}

router.get("/reports", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const branchId = getAccountingBranchId(res);
  const parsed = GetReportsQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const from = parsed.data.from ? dateOnly(parsed.data.from) : undefined;
  const to = parsed.data.to ? dateOnly(parsed.data.to) : undefined;
  if (!isValidDate(from) || !isValidDate(to)) {
    res.status(400).json({ error: "Rapor tarihleri geçerli bir takvim tarihi olmalıdır." });
    return;
  }
  if (from && to && from > to) {
    res.status(400).json({ error: "Başlangıç tarihi bitiş tarihinden sonra olamaz." });
    return;
  }

  const [
    allOrders,
    allWorkOrders,
    allCartons,
    allMovements,
    stockCards,
    costLayers,
    costInitializations,
    allInvoices,
    allInvoiceLines,
    accounts,
    allAccountTransactions,
  ] = await Promise.all([
    db.select().from(ordersTable).where(eq(ordersTable.ownerId, userId)),
    db.select().from(workOrdersTable).where(eq(workOrdersTable.ownerId, userId)),
    db.select().from(workOrderCartonsTable).where(eq(workOrderCartonsTable.ownerId, userId)),
    db.select().from(stockMovementsTable).where(eq(stockMovementsTable.ownerId, userId)),
    db.select().from(stockCardsTable).where(eq(stockCardsTable.ownerId, userId)),
    db.select().from(stockCostLayersTable).where(eq(stockCostLayersTable.ownerId, userId)),
    db.select().from(stockCostInitializationsTable).where(eq(stockCostInitializationsTable.ownerId, userId)),
    db.select().from(invoicesTable).where(and(
      eq(invoicesTable.ownerId, userId),
      ...(branchId ? [eq(invoicesTable.branchId, branchId)] : []),
    )),
    db.select().from(invoiceLinesTable).where(eq(invoiceLinesTable.ownerId, userId)),
    db.select().from(businessPartnersTable).where(eq(businessPartnersTable.ownerId, userId)),
    db.select().from(accountTransactionsTable).where(and(
      eq(accountTransactionsTable.ownerId, userId),
      ...(branchId ? [eq(accountTransactionsTable.branchId, branchId)] : []),
    )),
  ]);

  const directExpenseReceiptRows = await db.select({
    receiptNumber: goodsReceiptsTable.receiptNumber,
    purchaseOrderNumber: purchaseOrdersTable.orderNumber,
    receivedDate: goodsReceiptsTable.receivedDate,
    supplierName: businessPartnersTable.name,
    itemType: purchaseOrderItemsTable.itemType,
    description: purchaseOrderItemsTable.description,
    stockCode: stockCardsTable.code,
    stockName: stockCardsTable.name,
    unit: purchaseOrderItemsTable.unit,
    receivedQuantity: goodsReceiptItemsTable.receivedQuantity,
    damagedQuantity: goodsReceiptItemsTable.damagedQuantity,
    unitCost: purchaseOrderItemsTable.unitCost,
    vatRate: purchaseOrderItemsTable.vatRate,
    currency: purchaseOrdersTable.currency,
    departmentName: purchasingDepartmentsTable.name,
    responsibilityCenterCode: accountingResponsibilityCentersTable.code,
    responsibilityCenterName: accountingResponsibilityCentersTable.name,
  }).from(goodsReceiptItemsTable)
    .innerJoin(goodsReceiptsTable, and(
      eq(goodsReceiptsTable.id, goodsReceiptItemsTable.goodsReceiptId),
      eq(goodsReceiptsTable.ownerId, userId),
      eq(goodsReceiptsTable.status, "posted"),
    ))
    .innerJoin(purchaseOrdersTable, and(
      eq(purchaseOrdersTable.id, goodsReceiptsTable.purchaseOrderId),
      eq(purchaseOrdersTable.ownerId, userId),
    ))
    .innerJoin(purchaseOrderItemsTable, and(
      eq(purchaseOrderItemsTable.id, goodsReceiptItemsTable.purchaseOrderItemId),
      eq(purchaseOrderItemsTable.ownerId, userId),
    ))
    .innerJoin(businessPartnersTable, and(
      eq(businessPartnersTable.id, purchaseOrdersTable.supplierId),
      eq(businessPartnersTable.ownerId, userId),
    ))
    .leftJoin(stockCardsTable, and(
      eq(stockCardsTable.id, purchaseOrderItemsTable.stockCardId),
      eq(stockCardsTable.ownerId, userId),
    ))
    .leftJoin(purchasingDepartmentsTable, and(
      eq(purchasingDepartmentsTable.id, purchaseOrderItemsTable.departmentId),
      eq(purchasingDepartmentsTable.ownerId, userId),
    ))
    .leftJoin(accountingResponsibilityCentersTable, and(
      eq(accountingResponsibilityCentersTable.id, purchaseOrderItemsTable.responsibilityCenterId),
      eq(accountingResponsibilityCentersTable.ownerId, userId),
    ))
    .where(eq(goodsReceiptItemsTable.ownerId, userId));
  const rangedPurchaseCostRows = directExpenseReceiptRows
    .filter((row) => includedInRange(row.receivedDate, from, to))
    .map((row) => ({ ...row, receivedDate: dateOnly(row.receivedDate) }));
  const directExpenseReport = buildDirectExpenseReport(rangedPurchaseCostRows);
  const inventoryPurchaseReport = buildInventoryPurchaseReport(rangedPurchaseCostRows);

  const rangeOrders = allOrders.filter((item) => includedInRange(item.createdAt, from, to));
  const rangeWorkOrders = allWorkOrders.filter((item) => includedInRange(item.createdAt, from, to));
  const rangeCartons = allCartons.filter((item) =>
    !item.voidedAt &&
    includedInRange(item.createdAt, from, to),
  );
  const rangeMovements = allMovements.filter((item) =>
    includedInRange(item.movementDate, from, to),
  );
  const rangeInvoices = allInvoices.filter((item) =>
    includedInRange(item.invoiceDate, from, to),
  );
  const rangeInvoiceIds = new Set(rangeInvoices.map((item) => item.id));
  const rangeInvoiceLines = allInvoiceLines.filter((item) => rangeInvoiceIds.has(item.invoiceId));
  const rangeTransactions = allAccountTransactions.filter((item) =>
    includedInRange(item.movementDate, from, to),
  );

  const balancesByCard = new Map<string, number>();
  for (const movement of allMovements) {
    let change = 0;
    if (movement.movementType === "receipt") change = movement.quantity;
    if (movement.movementType === "issue") change = -movement.quantity;
    if (movement.movementType === "count_adjustment") change = movement.quantity;
    balancesByCard.set(
      movement.stockCardId,
      (balancesByCard.get(movement.stockCardId) ?? 0) + change,
    );
  }
  const cardById = new Map(stockCards.map((card) => [card.id, card]));
  const initializedPairs = new Set(
    costInitializations.map((item) => `${item.stockCardId}:${item.warehouseId}`),
  );
  const balanceByCardWarehouse = new Map<string, number>();
  for (const movement of allMovements) {
    const sourceKey = `${movement.stockCardId}:${movement.warehouseId}`;
    if (movement.movementType === "receipt" || movement.movementType === "count_adjustment") {
      balanceByCardWarehouse.set(
        sourceKey,
        (balanceByCardWarehouse.get(sourceKey) ?? 0) + movement.quantity,
      );
    } else if (movement.movementType === "issue") {
      balanceByCardWarehouse.set(
        sourceKey,
        (balanceByCardWarehouse.get(sourceKey) ?? 0) - movement.quantity,
      );
    } else if (movement.movementType === "transfer") {
      balanceByCardWarehouse.set(
        sourceKey,
        (balanceByCardWarehouse.get(sourceKey) ?? 0) - movement.quantity,
      );
      if (movement.targetWarehouseId) {
        const targetKey = `${movement.stockCardId}:${movement.targetWarehouseId}`;
        balanceByCardWarehouse.set(
          targetKey,
          (balanceByCardWarehouse.get(targetKey) ?? 0) + movement.quantity,
        );
      }
    }
  }
  const costByPair = new Map<string, { value: number; openingValue: number }>();
  for (const layer of costLayers) {
    const key = `${layer.stockCardId}:${layer.warehouseId}`;
    const current = costByPair.get(key) ?? { value: 0, openingValue: 0 };
    const remainingValue = layer.remainingQuantity * layer.unitCost;
    current.value += remainingValue;
    if (layer.layerType === "opening") current.openingValue += remainingValue;
    costByPair.set(key, current);
  }
  let uninitializedOpeningValue = 0;
  for (const [key, quantity] of balanceByCardWarehouse) {
    const [stockCardId, warehouseId] = key.split(":");
    if (quantity <= 0 || initializedPairs.has(key)) continue;
    uninitializedOpeningValue += quantity * (cardById.get(stockCardId!)?.purchasePrice ?? 0);
  }
  const openingLayerValue = [...costByPair.values()].reduce((sum, item) => sum + item.openingValue, 0);
  const estimatedValue = [...costByPair.values()].reduce((sum, item) => sum + item.value, 0) +
    uninitializedOpeningValue;
  const onHandQuantity = [...balancesByCard.values()].reduce((sum, value) => sum + value, 0);

  const accountTypeById = new Map(accounts.map((account) => [account.id, account.type]));
  const accountBalances = new Map<string, number>();
  for (const movement of allAccountTransactions) {
    const accountType = accountTypeById.get(movement.accountId);
    if (!accountType) continue;
    accountBalances.set(
      movement.accountId,
      (accountBalances.get(movement.accountId) ?? 0) +
        balanceDelta(accountType, movement.transactionType, movement.amount),
    );
  }
  const receivableBalance = accounts
    .filter((account) => account.type === "customer")
    .reduce((sum, account) => sum + (accountBalances.get(account.id) ?? 0), 0);
  const payableBalance = accounts
    .filter((account) => isSupplierCompatibleAccountType(account.type))
    .reduce((sum, account) => sum - (accountBalances.get(account.id) ?? 0), 0);

  const payableInvoiceIds = new Set(
    allInvoices
      .filter((invoice) => invoice.status !== "cancelled" && invoice.status !== "draft")
      .map((invoice) => invoice.id),
  );
  const paidAmount = rangeTransactions
    .filter((item) => item.invoiceId && payableInvoiceIds.has(item.invoiceId) && item.transactionType === "payment")
    .reduce((sum, item) => sum + item.amount, 0);
  const issuedInvoices = rangeInvoices.filter(
    (invoice) => invoice.status === "issued" || invoice.status === "paid",
  );
  const invoiceBalances = new Map<string, number>();
  for (const movement of allAccountTransactions) {
    if (!movement.invoiceId) continue;
    const accountType = accountTypeById.get(movement.accountId);
    if (!accountType) continue;
    invoiceBalances.set(
      movement.invoiceId,
      (invoiceBalances.get(movement.invoiceId) ?? 0) +
        balanceDelta(accountType, movement.transactionType, movement.amount),
    );
  }
  const outstandingAmount = rangeInvoices
    .filter((invoice) => invoice.status === "issued")
    .reduce((sum, invoice) =>
      sum + Math.max(0, invoiceBalances.get(invoice.id) ?? 0),
    0);
  const customerCollections = rangeTransactions
    .filter((item) =>
      item.transactionType === "payment" &&
      accountTypeById.get(item.accountId) === "customer",
    )
    .reduce((sum, item) => sum + item.amount, 0);
  const supplierPayments = rangeTransactions
    .filter((item) =>
      item.transactionType === "payment" &&
      isSupplierCompatibleAccountType(accountTypeById.get(item.accountId) ?? ""),
    )
    .reduce((sum, item) => sum + item.amount, 0);
  const monthlyMovements = buildMonthlyFinanceMovements(rangeTransactions.map((item) => ({
    movementDate: dateOnly(item.movementDate),
    transactionType: item.transactionType,
    accountType: accountTypeById.get(item.accountId) ?? "",
    amount: item.amount,
  })));
  const openInvoiceAging = buildOpenInvoiceAging(
    allInvoices.map((invoice) => ({
      status: invoice.status,
      dueDate: dateOnly(invoice.dueDate),
      accountType: accountTypeById.get(invoice.accountId) ?? "",
      balance: invoiceBalances.get(invoice.id) ?? 0,
    })),
    dateOnly(new Date()),
  );
  const accountBalanceRows = accounts
    .map((account) => {
      const ledgerBalance = accountBalances.get(account.id) ?? 0;
      return {
        accountId: account.id,
        accountName: account.name,
        accountType: account.type,
        balance: round(account.type === "customer" ? ledgerBalance : -ledgerBalance),
      };
    })
    .filter((account) => Math.abs(account.balance) >= 0.01)
    .sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance));
  const statuses = orderStatuses.map((status) => ({
    status,
    count: rangeOrders.filter((item) => item.status === status).length,
  }));

  res.json(GetReportsResponse.parse({
    from: from ?? null,
    to: to ?? null,
    orders: {
      total: rangeOrders.length,
      active: rangeOrders.filter((item) =>
        item.status !== "shipped" && item.status !== "cancelled",
      ).length,
      statuses,
    },
    production: {
      workOrderCount: rangeWorkOrders.length,
      completedWorkOrderCount: rangeWorkOrders.filter((item) => item.status === "completed").length,
      plannedQuantity: rangeWorkOrders.reduce((sum, item) => sum + item.quantity, 0),
      producedQuantity: rangeCartons.reduce((sum, item) => sum + item.quantity, 0),
    },
    stock: {
      movementCount: rangeMovements.length,
      receiptQuantity: rangeMovements
        .filter((item) => item.movementType === "receipt")
        .reduce((sum, item) => sum + item.quantity, 0),
      issueQuantity: rangeMovements
        .filter((item) => item.movementType === "issue")
        .reduce((sum, item) => sum + item.quantity, 0),
      transferQuantity: rangeMovements
        .filter((item) => item.movementType === "transfer")
        .reduce((sum, item) => sum + item.quantity, 0),
      adjustmentQuantity: rangeMovements
        .filter((item) => item.movementType === "count_adjustment")
        .reduce((sum, item) => sum + item.quantity, 0),
      onHandQuantity: round(onHandQuantity, 4),
      estimatedValue: round(estimatedValue),
      openingEstimatedValue: round(openingLayerValue + uninitializedOpeningValue),
    },
    finance: {
      invoiceCount: issuedInvoices.length,
      invoicedAmount: round(issuedInvoices.reduce((sum, invoice) => sum + invoice.totalAmount, 0)),
      paidAmount: round(paidAmount),
      outstandingAmount: round(outstandingAmount),
      receivableBalance: round(receivableBalance),
      payableBalance: round(payableBalance),
      customerCollections: round(customerCollections),
      supplierPayments: round(supplierPayments),
      monthlyMovements,
      openInvoiceAging,
    },
    sales: buildSalesReport(rangeInvoices, rangeInvoiceLines, stockCards),
    accountBalances: accountBalanceRows,
    purchasing: {
      ...buildPurchasingReport(rangeMovements, stockCards),
      ...directExpenseReport,
      ...inventoryPurchaseReport,
    },
    generatedAt: new Date().toISOString(),
  }));
});

export default router;