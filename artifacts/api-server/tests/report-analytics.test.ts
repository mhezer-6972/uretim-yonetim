import assert from "node:assert/strict";
import test from "node:test";
import {
  buildDirectExpenseReport,
  buildInventoryPurchaseReport,
  buildMonthlyFinanceMovements,
  buildOpenInvoiceAging,
  buildPurchasingReport,
  buildSalesReport,
} from "../src/lib/report-analytics";

const card = {
  id: "card-a",
  code: "SKU-A",
  name: "Ürün A",
  purchasePrice: 12,
};

test("sales report groups issued invoices by month and ranks billed products", () => {
  const report = buildSalesReport(
    [
      { id: "invoice-1", status: "issued", invoiceDate: "2026-03-12", totalAmount: 120 },
      { id: "invoice-2", status: "paid", invoiceDate: "2026-03-21", totalAmount: 240 },
      { id: "invoice-3", status: "draft", invoiceDate: "2026-04-02", totalAmount: 999 },
      { id: "invoice-4", status: "cancelled", invoiceDate: "2026-02-02", totalAmount: 888 },
    ],
    [
      {
        invoiceId: "invoice-1",
        stockCardId: "card-a",
        stockCode: "OLD-A",
        productName: "Old name",
        quantity: 2,
        totalAmount: 120,
      },
      {
        invoiceId: "invoice-2",
        stockCardId: "card-a",
        stockCode: "OLD-A",
        productName: "Old name",
        quantity: 4,
        totalAmount: 240,
      },
      {
        invoiceId: "invoice-3",
        stockCardId: "card-a",
        stockCode: "SKU-A",
        productName: "Ürün A",
        quantity: 100,
        totalAmount: 999,
      },
    ],
    [card],
  );

  assert.deepEqual(report.monthlyTotals, [
    { month: "2026-03", invoiceCount: 2, invoicedAmount: 360 },
  ]);
  assert.deepEqual(report.topProducts, [
    {
      stockCardId: "card-a",
      stockCode: "SKU-A",
      productName: "Ürün A",
      quantity: 6,
      invoicedAmount: 360,
      invoiceCount: 2,
    },
  ]);
});

test("finance report groups actual payment movements by month and account type", () => {
  assert.deepEqual(
    buildMonthlyFinanceMovements([
      { movementDate: "2026-01-08", transactionType: "payment", accountType: "customer", amount: 100 },
      { movementDate: "2026-01-19", transactionType: "payment", accountType: "supplier", amount: 30 },
      { movementDate: "2026-02-02", transactionType: "payment", accountType: "subcontractor", amount: 20 },
      { movementDate: "2026-02-05", transactionType: "charge", accountType: "customer", amount: 500 },
      { movementDate: "2026-02-09", transactionType: "payment", accountType: "other", amount: 70 },
    ]),
    [
      { month: "2026-01", customerCollections: 100, supplierPayments: 30 },
      { month: "2026-02", customerCollections: 0, supplierPayments: 20 },
    ],
  );
});

test("open invoice aging uses signed ledger remainder and ignores closed or non-invoice balances", () => {
  const aging = buildOpenInvoiceAging([
    { status: "issued", dueDate: "2026-10-26", accountType: "customer", balance: 75 },
    { status: "issued", dueDate: "2026-10-01", accountType: "customer", balance: 50 },
    { status: "issued", dueDate: "2026-08-20", accountType: "supplier", balance: -90 },
    { status: "issued", dueDate: "2026-09-10", accountType: "subcontractor", balance: -10 },
    { status: "issued", dueDate: "2026-10-01", accountType: "customer", balance: -20 },
    { status: "paid", dueDate: "2026-10-01", accountType: "customer", balance: 800 },
    { status: "issued", dueDate: "2026-10-01", accountType: "customer", balance: 0 },
  ], "2026-10-26");

  assert.deepEqual(aging.receivables, [
    { bucket: "not_due", invoiceCount: 1, amount: 75 },
    { bucket: "overdue_1_30", invoiceCount: 1, amount: 50 },
    { bucket: "overdue_31_60", invoiceCount: 0, amount: 0 },
    { bucket: "overdue_61_plus", invoiceCount: 0, amount: 0 },
  ]);
  assert.deepEqual(aging.payables, [
    { bucket: "not_due", invoiceCount: 0, amount: 0 },
    { bucket: "overdue_1_30", invoiceCount: 0, amount: 0 },
    { bucket: "overdue_31_60", invoiceCount: 1, amount: 10 },
    { bucket: "overdue_61_plus", invoiceCount: 1, amount: 90 },
  ]);
});

test("purchasing report includes only purchase-receipt movements and flags missing costs", () => {
  const report = buildPurchasingReport(
    [
      {
        stockCardId: "card-a",
        movementType: "receipt",
        receiptSource: "purchase_invoice",
        movementDate: "2026-04-01",
        createdAt: new Date("2026-04-01T12:00:00.000Z"),
        quantity: 5,
        unitCost: 10,
        totalCost: null,
      },
      {
        stockCardId: "card-a",
        movementType: "receipt",
        receiptSource: "purchase_invoice",
        movementDate: "2026-04-03",
        createdAt: new Date("2026-04-03T12:00:00.000Z"),
        quantity: 2,
        unitCost: null,
        totalCost: null,
      },
      {
        stockCardId: "card-a",
        movementType: "receipt",
        receiptSource: "production",
        movementDate: "2026-04-04",
        createdAt: new Date("2026-04-04T12:00:00.000Z"),
        quantity: 50,
        unitCost: 4,
        totalCost: 200,
      },
    ],
    [card],
  );

  assert.equal(report.purchaseMovementCount, 2);
  assert.equal(report.receiptQuantity, 7);
  assert.equal(report.recordedCost, 50);
  assert.equal(report.uncostedMovementCount, 1);
  assert.deepEqual(report.latestPurchaseMovements[0], {
    stockCardId: "card-a",
    stockCode: "SKU-A",
    productName: "Ürün A",
    movementDate: "2026-04-03",
    quantity: 2,
    unitCost: null,
    currentPurchasePrice: 12,
  });
});

test("purchase cost reports separate direct expenses from stocked receipts and exclude damaged expense quantity", () => {
  const rows = [
    {
      receiptNumber: "GRN-1",
      purchaseOrderNumber: "PO-1",
      receivedDate: "2026-04-10",
      supplierName: "Tedarikçi A",
      itemType: "expense" as const,
      description: "Kırtasiye",
      unit: "paket",
      receivedQuantity: 10,
      damagedQuantity: 2,
      unitCost: 25,
      vatRate: 20,
      currency: "TRY",
      departmentName: "İdari İşler",
      responsibilityCenterCode: "IDR",
      responsibilityCenterName: "İdari Merkez",
    },
    {
      receiptNumber: "GRN-2",
      purchaseOrderNumber: "PO-2",
      receivedDate: "2026-04-11",
      supplierName: "Tedarikçi B",
      itemType: "expense" as const,
      description: "Yedek parça",
      unit: "adet",
      receivedQuantity: 2,
      damagedQuantity: 0,
      unitCost: 4,
      vatRate: 0,
      currency: "USD",
      departmentName: "Bakım",
      responsibilityCenterCode: "BAK",
      responsibilityCenterName: "Bakım Merkezi",
    },
    {
      receiptNumber: "GRN-3",
      purchaseOrderNumber: "PO-3",
      receivedDate: "2026-04-12",
      supplierName: "Tedarikçi C",
      itemType: "stock" as const,
      description: null,
      stockCode: "SKU-1",
      stockName: "Hammadde",
      unit: "kg",
      receivedQuantity: 5,
      damagedQuantity: 1,
      unitCost: 12,
      vatRate: 20,
      currency: "TRY",
      departmentName: "Üretim",
      responsibilityCenterCode: "URE",
      responsibilityCenterName: "Üretim Merkezi",
    },
  ];

  const expenses = buildDirectExpenseReport(rows);
  assert.equal(expenses.directExpenseLineCount, 2);
  assert.equal(expenses.directExpenseByCenter.length, 2);
  const stationery = expenses.directExpenseLines.find((line) => line.description === "Kırtasiye");
  assert.equal(stationery?.quantity, 8);
  assert.equal(stationery?.damagedQuantity, 2);
  assert.equal(stationery?.netAmount, 200);
  assert.equal(stationery?.vatAmount, 40);
  assert.equal(stationery?.grossAmount, 240);

  const stocked = buildInventoryPurchaseReport(rows);
  assert.equal(stocked.inventoryPurchaseByCenter.length, 1);
  assert.equal(stocked.inventoryPurchaseLines[0]?.recordedCost, 60);
  assert.equal(stocked.inventoryPurchaseLines[0]?.stockCode, "SKU-1");
});