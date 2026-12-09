import { and, count, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  CreateAccountingCashAccountBody,
  CreateAccountingChartAccountBody,
  CreateAccountingElectronicDocumentBody,
  CreateAccountingReferenceCatalogBody,
  CreateAccountingResponsibilityCenterBody,
  CreateAccountingPostingRuleBody,
  CreateAccountingVoucherBody,
  DeleteAccountingCashAccountParams,
  DeleteAccountingReferenceCatalogParams,
  DeleteAccountingResponsibilityCenterParams,
  GetShipmentsResponse,
  GetAccountingWorkspaceResponse,
  PostAccountingVoucherParams,
  UpdateAccountingCashAccountBody,
  UpdateAccountingCashAccountParams,
  UpdateAccountingChartAccountBody,
  UpdateAccountingChartAccountParams,
  UpdateAccountingPostingRuleParams,
  UpdateAccountingReferenceCatalogBody,
  UpdateAccountingReferenceCatalogParams,
  UpdateAccountingResponsibilityCenterBody,
  UpdateAccountingResponsibilityCenterParams,
} from "@workspace/api-zod";
import {
  accountingCashAccountsTable,
  accountingChartAccountsTable,
  accountingElectronicDocumentsTable,
  accountingPostingEventsTable,
  accountingPostingRuleLinesTable,
  accountingPostingRulesTable,
  accountingReferenceCatalogsTable,
  accountingResponsibilityCentersTable,
  accountingVoucherLinesTable,
  accountingVouchersTable,
  branchesTable,
  businessPartnersTable,
  db,
  employeesTable,
  exchangeRateHistoryTable,
  goodsReceiptsTable,
  invoicesTable,
  purchaseOrdersTable,
  shipmentsTable,
  shipmentItemsTable,
  stockCardsTable,
  stockCountsTable,
  warehousesTable,
  workOrdersTable,
  getDatabaseEnvironment,
} from "@workspace/db";
import { requireUser } from "../lib/requireUser";
import { getAccountingBranchId, requireAccountingBranchForCreate } from "../lib/accounting-branch-scope";
import { retryUnmappedInvoiceAccounting } from "../lib/accounting-auto-post";
import { isGuardedLiveSalesRule } from "../lib/accounting-live-rule-guard";
import { isStandardSalesInvoiceRule } from "../lib/accounting-rule-validation";
import { getShipmentBilling } from "../lib/invoice-shipments";

const router: IRouter = Router();

function isUniqueViolation(error: unknown): boolean {
  const visited = new Set<object>();
  let current: unknown = error;

  while (typeof current === "object" && current !== null && !visited.has(current)) {
    visited.add(current);
    const candidate = current as {
      code?: unknown;
      cause?: unknown;
      driverError?: unknown;
      originalError?: unknown;
    };
    if (candidate.code === "23505") return true;
    current = candidate.cause ?? candidate.driverError ?? candidate.originalError;
  }

  return false;
}

function isForeignKeyViolation(error: unknown): boolean {
  const visited = new Set<object>();
  let current: unknown = error;

  while (typeof current === "object" && current !== null && !visited.has(current)) {
    visited.add(current);
    const candidate = current as {
      code?: unknown;
      cause?: unknown;
      driverError?: unknown;
      originalError?: unknown;
    };
    if (candidate.code === "23503") return true;
    current = candidate.cause ?? candidate.driverError ?? candidate.originalError;
  }

  return false;
}

type AccountingReferenceCatalogCategory =
  | "manufacturer"
  | "stock_reyon"
  | "stock_sector"
  | "business_partner_group";

async function validateReferenceCatalogParent(
  ownerId: string,
  category: AccountingReferenceCatalogCategory,
  parentId: string | null,
  currentId?: string,
): Promise<string | null> {
  if (category !== "business_partner_group") {
    if (parentId) return "Yalnızca cari grupları başka bir grubun altına bağlanabilir.";
    if (currentId) {
      const [child] = await db.select({ id: accountingReferenceCatalogsTable.id })
        .from(accountingReferenceCatalogsTable).where(and(
          eq(accountingReferenceCatalogsTable.ownerId, ownerId),
          eq(accountingReferenceCatalogsTable.parentId, currentId),
        )).limit(1);
      if (child) {
        return "Alt grupları bulunan bir ana grubun kategorisi değiştirilemez.";
      }
    }
    return null;
  }
  if (!parentId) return null;
  if (parentId === currentId) {
    return "Bir kayıt kendisini üst grup olarak seçemez.";
  }

  const groups = await db.select({
    id: accountingReferenceCatalogsTable.id,
    parentId: accountingReferenceCatalogsTable.parentId,
  }).from(accountingReferenceCatalogsTable).where(and(
    eq(accountingReferenceCatalogsTable.ownerId, ownerId),
    eq(accountingReferenceCatalogsTable.category, "business_partner_group"),
  ));
  const groupsById = new Map(groups.map((group) => [group.id, group]));
  if (!groupsById.has(parentId)) {
    return "Üst grup aynı şirkete ait bir ana cari grup olmalıdır.";
  }
  const visited = new Set<string>();
  let cursor: string | null = parentId;
  while (cursor) {
    if (cursor === currentId) {
      return "Bir kayıt kendi alt gruplarından birini üst grup olarak seçemez.";
    }
    if (visited.has(cursor)) {
      return "Mevcut grup ağacında döngü bulunduğundan bu bağlantı kaydedilemiyor.";
    }
    visited.add(cursor);
    const ancestor = groupsById.get(cursor);
    if (!ancestor) {
      return "Üst grup aynı şirkete ait bir cari grup olmalıdır.";
    }
    cursor = ancestor.parentId;
  }
  return null;
}

function dateString(value: Date | string): string {
  return value instanceof Date ? value.toISOString().slice(0, 10) : value.slice(0, 10);
}

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function serializeVoucher(voucher: typeof accountingVouchersTable.$inferSelect, lineCount: number) {
  return {
    id: voucher.id,
    branchId: voucher.branchId,
    voucherNumber: voucher.voucherNumber,
    voucherType: voucher.voucherType,
    status: voucher.status,
    voucherDate: dateString(voucher.voucherDate),
    description: voucher.description,
    currencyCode: voucher.currencyCode,
    sourceType: voucher.sourceType,
    sourceId: voucher.sourceId,
    debitTotal: Number(voucher.debitTotal),
    creditTotal: Number(voucher.creditTotal),
    postedAt: voucher.postedAt?.toISOString() ?? null,
    lineCount,
    createdAt: voucher.createdAt.toISOString(),
  };
}

async function hasOwnedRows(
  table: typeof accountingChartAccountsTable,
  ownerId: string,
  ids: string[],
): Promise<boolean>;
async function hasOwnedRows(
  table: typeof accountingResponsibilityCentersTable,
  ownerId: string,
  ids: string[],
): Promise<boolean>;
async function hasOwnedRows(
  table: typeof businessPartnersTable,
  ownerId: string,
  ids: string[],
): Promise<boolean>;
async function hasOwnedRows(
  table: typeof stockCardsTable,
  ownerId: string,
  ids: string[],
): Promise<boolean>;
async function hasOwnedRows(
  table: typeof accountingChartAccountsTable | typeof accountingResponsibilityCentersTable | typeof businessPartnersTable | typeof stockCardsTable,
  ownerId: string,
  ids: string[],
): Promise<boolean> {
  if (ids.length === 0) return true;
  const uniqueIds = [...new Set(ids)];
  const rows = await db
    .select({ id: table.id })
    .from(table)
    .where(and(eq(table.ownerId, ownerId), inArray(table.id, uniqueIds)));
  return rows.length === uniqueIds.length;
}

router.get("/accounting/workspace", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const branchId = getAccountingBranchId(res);

  const optionalSourceTables = await db.execute(sql`
    SELECT
      to_regclass('purchase_orders') IS NOT NULL AS purchase_orders,
      to_regclass('goods_receipts') IS NOT NULL AS goods_receipts
  `);
  const availableSources = optionalSourceTables.rows[0] as {
    purchase_orders: boolean;
    goods_receipts: boolean;
  } | undefined;

  const [
    chartAccounts,
    centerRows,
    cashRows,
    ruleRows,
    ruleLineRows,
    voucherRows,
    eventRows,
    documentRows,
    referenceCatalogs,
    partnerCount,
    stockCount,
    warehouseCount,
    purchaseOrderCount,
    receiptCount,
    invoiceCount,
    shipmentCount,
    workOrderCount,
    stockCountCount,
    branchCount,
    employeeCount,
    exchangeRateCount,
  ] = await Promise.all([
    db.select().from(accountingChartAccountsTable)
      .where(eq(accountingChartAccountsTable.ownerId, userId))
      .orderBy(accountingChartAccountsTable.code),
    db.select({
      center: accountingResponsibilityCentersTable,
      branchName: branchesTable.name,
    }).from(accountingResponsibilityCentersTable)
      .leftJoin(branchesTable, and(
        eq(branchesTable.id, accountingResponsibilityCentersTable.branchId),
        eq(branchesTable.ownerId, userId),
      ))
      .where(and(
        eq(accountingResponsibilityCentersTable.ownerId, userId),
        ...(branchId ? [or(
          eq(accountingResponsibilityCentersTable.branchId, branchId),
          isNull(accountingResponsibilityCentersTable.branchId),
        )!] : []),
      ))
      .orderBy(accountingResponsibilityCentersTable.code),
    db.select({
      account: accountingCashAccountsTable,
      chartAccountCode: accountingChartAccountsTable.code,
    }).from(accountingCashAccountsTable)
      .leftJoin(accountingChartAccountsTable, and(
        eq(accountingChartAccountsTable.id, accountingCashAccountsTable.chartAccountId),
        eq(accountingChartAccountsTable.ownerId, userId),
      ))
      .where(eq(accountingCashAccountsTable.ownerId, userId))
      .orderBy(accountingCashAccountsTable.code),
    db.select().from(accountingPostingRulesTable)
      .where(eq(accountingPostingRulesTable.ownerId, userId))
      .orderBy(accountingPostingRulesTable.eventType),
    db.select({
      line: accountingPostingRuleLinesTable,
      chartAccountCode: accountingChartAccountsTable.code,
      chartAccountName: accountingChartAccountsTable.name,
    }).from(accountingPostingRuleLinesTable)
      .innerJoin(accountingChartAccountsTable, and(
        eq(accountingChartAccountsTable.id, accountingPostingRuleLinesTable.chartAccountId),
        eq(accountingChartAccountsTable.ownerId, userId),
      ))
      .where(eq(accountingPostingRuleLinesTable.ownerId, userId))
      .orderBy(accountingPostingRuleLinesTable.lineNumber),
    db.select().from(accountingVouchersTable)
      .where(and(
        eq(accountingVouchersTable.ownerId, userId),
        ...(branchId ? [eq(accountingVouchersTable.branchId, branchId)] : []),
      ))
      .orderBy(desc(accountingVouchersTable.createdAt))
      .limit(100),
    db.select().from(accountingPostingEventsTable)
      .where(and(
        eq(accountingPostingEventsTable.ownerId, userId),
        ...(branchId ? [eq(accountingPostingEventsTable.branchId, branchId)] : []),
      ))
      .orderBy(desc(accountingPostingEventsTable.createdAt))
      .limit(100),
    db.select().from(accountingElectronicDocumentsTable)
      .where(and(
        eq(accountingElectronicDocumentsTable.ownerId, userId),
        ...(branchId ? [eq(accountingElectronicDocumentsTable.branchId, branchId)] : []),
      ))
      .orderBy(desc(accountingElectronicDocumentsTable.createdAt))
      .limit(100),
    db.select().from(accountingReferenceCatalogsTable)
      .where(eq(accountingReferenceCatalogsTable.ownerId, userId))
      .orderBy(accountingReferenceCatalogsTable.category, accountingReferenceCatalogsTable.code),
    db.select({ value: count() }).from(businessPartnersTable).where(eq(businessPartnersTable.ownerId, userId)),
    db.select({ value: count() }).from(stockCardsTable).where(eq(stockCardsTable.ownerId, userId)),
    db.select({ value: count() }).from(warehousesTable).where(eq(warehousesTable.ownerId, userId)),
    availableSources?.purchase_orders
      ? db.select({ value: count() }).from(purchaseOrdersTable).where(eq(purchaseOrdersTable.ownerId, userId))
      : Promise.resolve([{ value: 0 }]),
    availableSources?.goods_receipts
      ? db.select({ value: count() }).from(goodsReceiptsTable).where(eq(goodsReceiptsTable.ownerId, userId))
      : Promise.resolve([{ value: 0 }]),
    db.select({ value: count() }).from(invoicesTable).where(and(
      eq(invoicesTable.ownerId, userId),
      ...(branchId ? [eq(invoicesTable.branchId, branchId)] : []),
    )),
    branchId
      ? db.select({ value: count() }).from(shipmentsTable)
        .innerJoin(warehousesTable, eq(warehousesTable.id, shipmentsTable.warehouseId))
        .where(and(
          eq(shipmentsTable.ownerId, userId),
          eq(warehousesTable.branchId, branchId),
        ))
      : db.select({ value: count() }).from(shipmentsTable).where(eq(shipmentsTable.ownerId, userId)),
    db.select({ value: count() }).from(workOrdersTable).where(eq(workOrdersTable.ownerId, userId)),
    db.select({ value: count() }).from(stockCountsTable).where(eq(stockCountsTable.ownerId, userId)),
    db.select({ value: count() }).from(branchesTable).where(eq(branchesTable.ownerId, userId)),
    db.select({ value: count() }).from(employeesTable).where(eq(employeesTable.ownerId, userId)),
    db.select({ value: count() }).from(exchangeRateHistoryTable),
  ]);

  const voucherIds = voucherRows.map((voucher) => voucher.id);
  const lineCounts = voucherIds.length
    ? await db.select({
      voucherId: accountingVoucherLinesTable.voucherId,
      lineCount: count(),
    }).from(accountingVoucherLinesTable)
      .where(and(
        eq(accountingVoucherLinesTable.ownerId, userId),
        inArray(accountingVoucherLinesTable.voucherId, voucherIds),
      ))
      .groupBy(accountingVoucherLinesTable.voucherId)
    : [];
  const countByVoucher = new Map(lineCounts.map((row) => [row.voucherId, Number(row.lineCount)]));
  const voucherLineRows = voucherIds.length
    ? await db.select({
      line: accountingVoucherLinesTable,
      chartAccountCode: accountingChartAccountsTable.code,
      chartAccountName: accountingChartAccountsTable.name,
    }).from(accountingVoucherLinesTable)
      .innerJoin(accountingChartAccountsTable, and(
        eq(accountingChartAccountsTable.id, accountingVoucherLinesTable.chartAccountId),
        eq(accountingChartAccountsTable.ownerId, userId),
      ))
      .where(and(
        eq(accountingVoucherLinesTable.ownerId, userId),
        inArray(accountingVoucherLinesTable.voucherId, voucherIds),
      ))
      .orderBy(accountingVoucherLinesTable.voucherId, accountingVoucherLinesTable.lineNumber)
    : [];
  const linesByRule = new Map<string, Array<Record<string, unknown>>>();
  for (const row of ruleLineRows) {
    const lines = linesByRule.get(row.line.ruleId) ?? [];
    lines.push({
      id: row.line.id,
      lineNumber: row.line.lineNumber,
      amountBasis: row.line.amountBasis,
      direction: row.line.direction,
      chartAccountId: row.line.chartAccountId,
      chartAccountCode: row.chartAccountCode,
      chartAccountName: row.chartAccountName,
      description: row.line.description,
    });
    linesByRule.set(row.line.ruleId, lines);
  }
  const payload = {
    generatedAt: new Date().toISOString(),
    activeEnvironment: getDatabaseEnvironment(),
    summary: {
      accountCount: chartAccounts.length,
      activeAccountCount: chartAccounts.filter((row) => row.active).length,
      draftVoucherCount: voucherRows.filter((row) => row.status === "draft").length,
      postedVoucherCount: voucherRows.filter((row) => row.status === "posted").length,
      needsMappingCount: eventRows.filter((row) => row.status === "needs_mapping").length,
      pendingElectronicDocumentCount: documentRows.filter((row) => !["accepted", "rejected"].includes(row.status)).length,
    },
    sourceCounts: {
      customersAndSuppliers: Number(partnerCount[0]?.value ?? 0),
      stockCards: Number(stockCount[0]?.value ?? 0),
      warehouses: Number(warehouseCount[0]?.value ?? 0),
      purchaseOrders: Number(purchaseOrderCount[0]?.value ?? 0),
      goodsReceipts: Number(receiptCount[0]?.value ?? 0),
      invoices: Number(invoiceCount[0]?.value ?? 0),
      shipments: Number(shipmentCount[0]?.value ?? 0),
      workOrders: Number(workOrderCount[0]?.value ?? 0),
      stockCounts: Number(stockCountCount[0]?.value ?? 0),
      branches: Number(branchCount[0]?.value ?? 0),
      employees: Number(employeeCount[0]?.value ?? 0),
      exchangeRates: Number(exchangeRateCount[0]?.value ?? 0),
    },
    chartAccounts: chartAccounts.map((row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    })),
    responsibilityCenters: centerRows.map(({ center, branchName }) => ({
      ...center,
      branchName: branchName ?? null,
      createdAt: center.createdAt.toISOString(),
      updatedAt: center.updatedAt.toISOString(),
    })),
    cashAccounts: cashRows.map(({ account, chartAccountCode }) => ({
      ...account,
      chartAccountCode: chartAccountCode ?? null,
      createdAt: account.createdAt.toISOString(),
    })),
    postingRules: ruleRows.map((rule) => ({
      ...rule,
      lines: linesByRule.get(rule.id) ?? [],
      createdAt: rule.createdAt.toISOString(),
    })),
    vouchers: voucherRows.map((voucher) => serializeVoucher(voucher, countByVoucher.get(voucher.id) ?? 0)),
    voucherLines: voucherLineRows.map(({ line, chartAccountCode, chartAccountName }) => ({
      id: line.id,
      voucherId: line.voucherId,
      lineNumber: line.lineNumber,
      chartAccountId: line.chartAccountId,
      chartAccountCode,
      chartAccountName,
      responsibilityCenterId: line.responsibilityCenterId,
      businessPartnerId: line.businessPartnerId,
      stockCardId: line.stockCardId,
      description: line.description,
      debit: Number(line.debit),
      credit: Number(line.credit),
    })),
    postingEvents: eventRows.map((event) => ({
      ...event,
      createdAt: event.createdAt.toISOString(),
    })),
    electronicDocuments: documentRows.map((document) => ({
      ...document,
      lastAttemptAt: document.lastAttemptAt?.toISOString() ?? null,
      createdAt: document.createdAt.toISOString(),
    })),
    referenceCatalogs: referenceCatalogs.map((row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
    })),
  };
  res.json(GetAccountingWorkspaceResponse.parse(payload));
});

router.get("/accounting/sales-delivery-notes", async (req, res): Promise<void> => {
  const ownerId = requireUser(req, res);
  if (!ownerId) return;
  const branchId = getAccountingBranchId(res);

  const shipments = await db
    .select({ shipment: shipmentsTable })
    .from(shipmentsTable)
    .innerJoin(warehousesTable, eq(warehousesTable.id, shipmentsTable.warehouseId))
    .where(and(
      eq(shipmentsTable.ownerId, ownerId),
      ...(branchId ? [eq(warehousesTable.branchId, branchId)] : []),
    ))
    .orderBy(desc(shipmentsTable.createdAt))
    .limit(250);
  if (shipments.length === 0) {
    res.json(GetShipmentsResponse.parse([]));
    return;
  }

  const shipmentRows = shipments.map(({ shipment }) => shipment);
  const shipmentIds = shipmentRows.map((shipment) => shipment.id);
  const [items, billing] = await Promise.all([
    db
      .select()
      .from(shipmentItemsTable)
      .where(and(
        eq(shipmentItemsTable.ownerId, ownerId),
        inArray(shipmentItemsTable.shipmentId, shipmentIds),
      ))
      .orderBy(shipmentItemsTable.createdAt, shipmentItemsTable.id),
    getShipmentBilling(db, ownerId, shipmentIds),
  ]);
  const itemsByShipment = new Map<string, typeof items>();
  for (const item of items) {
    const group = itemsByShipment.get(item.shipmentId) ?? [];
    group.push(item);
    itemsByShipment.set(item.shipmentId, group);
  }

  const response = GetShipmentsResponse.parse(
    shipmentRows.map((shipment) => ({
      ...shipment,
      createdAt: shipment.createdAt.toISOString(),
      items: itemsByShipment.get(shipment.id) ?? [],
      ...billing.get(shipment.id),
    })),
  );
  res.json(response);
});

router.post("/accounting/chart-accounts", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const parsed = CreateAccountingChartAccountBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  if (parsed.data.parentId && !(await hasOwnedRows(accountingChartAccountsTable, userId, [parsed.data.parentId]))) {
    res.status(400).json({ error: "Üst hesap aynı şirkete ait olmalıdır." });
    return;
  }
  try {
    const [created] = await db.insert(accountingChartAccountsTable).values({
      ownerId: userId,
      ...parsed.data,
      code: parsed.data.code.trim(),
      name: parsed.data.name.trim(),
    }).returning();
    res.status(201).json(created);
  } catch (error) {
    if (isUniqueViolation(error)) {
      res.status(409).json({ error: "Bu hesap kodu zaten kullanılıyor." });
      return;
    }
    throw error;
  }
});

router.patch("/accounting/chart-accounts/:id", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const params = UpdateAccountingChartAccountParams.safeParse(req.params);
  const parsed = UpdateAccountingChartAccountBody.safeParse(req.body);
  if (!params.success || !parsed.success) {
    res.status(400).json({ error: params.error?.message ?? parsed.error?.message });
    return;
  }
  const [existing] = await db.select().from(accountingChartAccountsTable).where(and(
    eq(accountingChartAccountsTable.id, params.data.id),
    eq(accountingChartAccountsTable.ownerId, userId),
  )).limit(1);
  if (!existing) {
    res.status(404).json({ error: "Muhasebe hesabı bulunamadı." });
    return;
  }
  if (parsed.data.parentId && (
    parsed.data.parentId === existing.id ||
    !(await hasOwnedRows(accountingChartAccountsTable, userId, [parsed.data.parentId]))
  )) {
    res.status(400).json({ error: "Üst hesap geçersiz veya aynı şirkete ait değil." });
    return;
  }
  try {
    const [updated] = await db.update(accountingChartAccountsTable)
      .set({
        ...parsed.data,
        code: parsed.data.code?.trim() ?? existing.code,
        name: parsed.data.name?.trim() ?? existing.name,
        updatedAt: new Date(),
      })
      .where(and(
        eq(accountingChartAccountsTable.id, existing.id),
        eq(accountingChartAccountsTable.ownerId, userId),
      ))
      .returning();
    res.json(updated);
  } catch (error) {
    if (isUniqueViolation(error)) {
      res.status(409).json({ error: "Bu hesap kodu zaten kullanılıyor." });
      return;
    }
    throw error;
  }
});

router.post("/accounting/responsibility-centers", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const parsed = CreateAccountingResponsibilityCenterBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  if (parsed.data.branchId) {
    const [branch] = await db.select({ id: branchesTable.id }).from(branchesTable).where(and(
      eq(branchesTable.id, parsed.data.branchId),
      eq(branchesTable.ownerId, userId),
    )).limit(1);
    if (!branch) {
      res.status(400).json({ error: "Şube aynı şirkete ait olmalıdır." });
      return;
    }
  }
  try {
    const [created] = await db.insert(accountingResponsibilityCentersTable).values({
      ownerId: userId,
      ...parsed.data,
      code: parsed.data.code.trim(),
      name: parsed.data.name.trim(),
    }).returning();
    const [branch] = created.branchId
      ? await db.select({ name: branchesTable.name }).from(branchesTable).where(eq(branchesTable.id, created.branchId)).limit(1)
      : [];
    res.status(201).json({ ...created, branchName: branch?.name ?? null });
  } catch (error) {
    if (isUniqueViolation(error)) {
      res.status(409).json({ error: "Bu sorumluluk merkezi kodu zaten kullanılıyor." });
      return;
    }
    throw error;
  }
});

router.patch("/accounting/responsibility-centers/:id", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const params = UpdateAccountingResponsibilityCenterParams.safeParse(req.params);
  const parsed = UpdateAccountingResponsibilityCenterBody.safeParse(req.body);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  if (parsed.data.branchId) {
    const [branch] = await db.select({ id: branchesTable.id }).from(branchesTable).where(and(
      eq(branchesTable.id, parsed.data.branchId),
      eq(branchesTable.ownerId, userId),
    )).limit(1);
    if (!branch) {
      res.status(400).json({ error: "Şube aynı şirkete ait olmalıdır." });
      return;
    }
  }

  try {
    const [updated] = await db.update(accountingResponsibilityCentersTable).set({
      ...(parsed.data.code !== undefined ? { code: parsed.data.code.trim() } : {}),
      ...(parsed.data.name !== undefined ? { name: parsed.data.name.trim() } : {}),
      ...(parsed.data.branchId !== undefined ? { branchId: parsed.data.branchId } : {}),
      ...(parsed.data.active !== undefined ? { active: parsed.data.active } : {}),
      updatedAt: new Date(),
    }).where(and(
      eq(accountingResponsibilityCentersTable.id, params.data.id),
      eq(accountingResponsibilityCentersTable.ownerId, userId),
    )).returning();
    if (!updated) {
      res.status(404).json({ error: "Sorumluluk merkezi bulunamadı." });
      return;
    }
    const [branch] = updated.branchId
      ? await db.select({ name: branchesTable.name }).from(branchesTable).where(and(
        eq(branchesTable.id, updated.branchId),
        eq(branchesTable.ownerId, userId),
      )).limit(1)
      : [];
    res.json({ ...updated, branchName: branch?.name ?? null });
  } catch (error) {
    if (isUniqueViolation(error)) {
      res.status(409).json({ error: "Bu sorumluluk merkezi kodu zaten kullanılıyor." });
      return;
    }
    throw error;
  }
});

router.delete("/accounting/responsibility-centers/:id", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const params = DeleteAccountingResponsibilityCenterParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  try {
    const [deleted] = await db.delete(accountingResponsibilityCentersTable).where(and(
      eq(accountingResponsibilityCentersTable.id, params.data.id),
      eq(accountingResponsibilityCentersTable.ownerId, userId),
    )).returning({ id: accountingResponsibilityCentersTable.id });
    if (!deleted) {
      res.status(404).json({ error: "Sorumluluk merkezi bulunamadı." });
      return;
    }
    res.sendStatus(204);
  } catch (error) {
    if (isForeignKeyViolation(error)) {
      res.status(409).json({ error: "Bu merkez mevcut kayıtlar tarafından kullanılıyor. Geçmiş kayıtları korumak için silinemez; düzenleyerek pasifleştirebilirsiniz." });
      return;
    }
    throw error;
  }
});

router.post("/accounting/cash-accounts", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const parsed = CreateAccountingCashAccountBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  if (parsed.data.chartAccountId && !(await hasOwnedRows(accountingChartAccountsTable, userId, [parsed.data.chartAccountId]))) {
    res.status(400).json({ error: "Bağlı muhasebe hesabı aynı şirkete ait olmalıdır." });
    return;
  }
  try {
    const [created] = await db.insert(accountingCashAccountsTable).values({
      ownerId: userId,
      ...parsed.data,
      code: parsed.data.code.trim(),
      name: parsed.data.name.trim(),
      currencyCode: parsed.data.currencyCode.toUpperCase(),
    }).returning();
    const [chartAccount] = created.chartAccountId
      ? await db.select({ code: accountingChartAccountsTable.code }).from(accountingChartAccountsTable)
        .where(eq(accountingChartAccountsTable.id, created.chartAccountId)).limit(1)
      : [];
    res.status(201).json({ ...created, chartAccountCode: chartAccount?.code ?? null });
  } catch (error) {
    if (isUniqueViolation(error)) {
      res.status(409).json({ error: "Bu banka/kasa kodu zaten kullanılıyor." });
      return;
    }
    throw error;
  }
});

router.patch("/accounting/cash-accounts/:id", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const params = UpdateAccountingCashAccountParams.safeParse(req.params);
  const parsed = UpdateAccountingCashAccountBody.safeParse(req.body);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  if (parsed.data.chartAccountId && !(await hasOwnedRows(accountingChartAccountsTable, userId, [parsed.data.chartAccountId]))) {
    res.status(400).json({ error: "Bağlı muhasebe hesabı aynı şirkete ait olmalıdır." });
    return;
  }
  try {
    const [updated] = await db.update(accountingCashAccountsTable).set({
      ...(parsed.data.accountType !== undefined ? { accountType: parsed.data.accountType } : {}),
      ...(parsed.data.code !== undefined ? { code: parsed.data.code.trim() } : {}),
      ...(parsed.data.name !== undefined ? { name: parsed.data.name.trim() } : {}),
      ...(parsed.data.bankName !== undefined ? { bankName: parsed.data.bankName?.trim() || null } : {}),
      ...(parsed.data.iban !== undefined ? { iban: parsed.data.iban?.trim() || null } : {}),
      ...(parsed.data.currencyCode !== undefined ? { currencyCode: parsed.data.currencyCode.trim().toUpperCase() } : {}),
      ...(parsed.data.chartAccountId !== undefined ? { chartAccountId: parsed.data.chartAccountId } : {}),
      ...(parsed.data.active !== undefined ? { active: parsed.data.active } : {}),
      updatedAt: new Date(),
    }).where(and(
      eq(accountingCashAccountsTable.id, params.data.id),
      eq(accountingCashAccountsTable.ownerId, userId),
    )).returning();
    if (!updated) {
      res.status(404).json({ error: "Banka veya kasa hesabı bulunamadı." });
      return;
    }
    const [chartAccount] = updated.chartAccountId
      ? await db.select({ code: accountingChartAccountsTable.code }).from(accountingChartAccountsTable).where(and(
        eq(accountingChartAccountsTable.id, updated.chartAccountId),
        eq(accountingChartAccountsTable.ownerId, userId),
      )).limit(1)
      : [];
    res.json({ ...updated, chartAccountCode: chartAccount?.code ?? null });
  } catch (error) {
    if (isUniqueViolation(error)) {
      res.status(409).json({ error: "Bu banka/kasa kodu zaten kullanılıyor." });
      return;
    }
    throw error;
  }
});

router.delete("/accounting/cash-accounts/:id", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const params = DeleteAccountingCashAccountParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  try {
    const [deleted] = await db.delete(accountingCashAccountsTable).where(and(
      eq(accountingCashAccountsTable.id, params.data.id),
      eq(accountingCashAccountsTable.ownerId, userId),
    )).returning({ id: accountingCashAccountsTable.id });
    if (!deleted) {
      res.status(404).json({ error: "Banka veya kasa hesabı bulunamadı." });
      return;
    }
    res.sendStatus(204);
  } catch (error) {
    if (isForeignKeyViolation(error)) {
      res.status(409).json({ error: "Bu hesap mevcut kayıtlar tarafından kullanılıyor ve silinemiyor." });
      return;
    }
    throw error;
  }
});

router.post("/accounting/posting-rules", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const environment = getDatabaseEnvironment();
  const parsed = CreateAccountingPostingRuleBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  if (environment === "live" && parsed.data.autoPost) {
    res.status(400).json({
      error: "Canlı ortamda yeni kural otomatik kesinleştirme ile kaydedilemez. Bu ortamda kural kaydı geçmiş faturaları işlemez.",
    });
    return;
  }
  const [existingRule] = await db.select({
    id: accountingPostingRulesTable.id,
  }).from(accountingPostingRulesTable).where(and(
    eq(accountingPostingRulesTable.ownerId, userId),
    eq(accountingPostingRulesTable.eventType, parsed.data.eventType),
  )).limit(1);
  if (existingRule) {
    res.status(409).json({
      error: "Bu olay türü için zaten bir muhasebe kuralı var. Aynı olay için ikinci bir kural eklenemez.",
    });
    return;
  }
  if (!isStandardSalesInvoiceRule(parsed.data.lines)) {
    res.status(400).json({ error: "Kural, fatura toplamı borç ve net satış ile KDV alacağı için üç farklı hesapla kurulmalıdır." });
    return;
  }
  const accountIds = parsed.data.lines.map((line) => line.chartAccountId);
  const activeAccounts = await db.select({
    id: accountingChartAccountsTable.id,
    code: accountingChartAccountsTable.code,
    name: accountingChartAccountsTable.name,
  }).from(accountingChartAccountsTable).where(and(
    eq(accountingChartAccountsTable.ownerId, userId),
    eq(accountingChartAccountsTable.active, true),
    inArray(accountingChartAccountsTable.id, [...new Set(accountIds)]),
  ));
  if (activeAccounts.length !== new Set(accountIds).size) {
    res.status(400).json({ error: "Kural satırlarında yalnız aynı şirkete ait aktif hesaplar kullanılabilir." });
    return;
  }
  if (environment === "live") {
    const accountCodeById = new Map(activeAccounts.map((account) => [account.id, account.code]));
    if (!isGuardedLiveSalesRule(
      parsed.data.eventType,
      parsed.data.autoPost,
      parsed.data.lines,
      accountCodeById,
    )) {
      res.status(400).json({
        error: "Canlıda şu an yalnızca 120 / 600 / 391 hesaplarını kullanan standart yurtiçi satış şablonu kaydedilebilir.",
      });
      return;
    }
  }
  try {
    const created = await db.transaction(async (tx) => {
      const [rule] = await tx.insert(accountingPostingRulesTable).values({
        ownerId: userId,
        eventType: parsed.data.eventType,
        name: parsed.data.name.trim(),
        autoPost: parsed.data.autoPost,
      }).returning();
      const insertedLines = await tx.insert(accountingPostingRuleLinesTable).values(
        parsed.data.lines.map((line, index) => ({
          ownerId: userId,
          ruleId: rule.id,
          lineNumber: index + 1,
          amountBasis: line.amountBasis,
          direction: line.direction,
          chartAccountId: line.chartAccountId,
          description: line.description.trim(),
        })),
      ).returning();
      return { rule, insertedLines };
    });
    const accountById = new Map(activeAccounts.map((account) => [account.id, account]));
    // Test creation may retry pending source events. Live rule creation is
    // deliberately configuration-only: it never posts or retries old invoices.
    if (environment === "test" && created.rule.eventType === "sales_invoice_issued") {
      await retryUnmappedInvoiceAccounting(userId);
    }
    res.status(201).json({
      ...created.rule,
      lines: created.insertedLines.map((line) => ({
        ...line,
        chartAccountCode: accountById.get(line.chartAccountId)!.code,
        chartAccountName: accountById.get(line.chartAccountId)!.name,
      })),
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      res.status(409).json({ error: "Bu olay türü için zaten bir muhasebe kuralı var." });
      return;
    }
    throw error;
  }
});

router.patch("/accounting/posting-rules/:id", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const params = UpdateAccountingPostingRuleParams.safeParse(req.params);
  const parsed = CreateAccountingPostingRuleBody.safeParse(req.body);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const [existingRule] = await db.select().from(accountingPostingRulesTable).where(and(
    eq(accountingPostingRulesTable.id, params.data.id),
    eq(accountingPostingRulesTable.ownerId, userId),
  )).limit(1);
  if (!existingRule) {
    res.status(404).json({ error: "Muhasebe kuralı bulunamadı." });
    return;
  }
  if (parsed.data.eventType !== existingRule.eventType) {
    res.status(400).json({ error: "Kuralın bağlı olduğu kaynak olay değiştirilemez." });
    return;
  }
  if (getDatabaseEnvironment() === "live" && parsed.data.autoPost) {
    res.status(400).json({ error: "Canlı ortamda otomatik kesinleştirme açılamaz." });
    return;
  }
  if (!isStandardSalesInvoiceRule(parsed.data.lines)) {
    res.status(400).json({ error: "Kural, fatura toplamı borç ve net satış ile KDV alacağı için üç farklı hesapla kurulmalıdır." });
    return;
  }
  const accountIds = parsed.data.lines.map((line) => line.chartAccountId);
  const activeAccounts = await db.select({
    id: accountingChartAccountsTable.id,
    code: accountingChartAccountsTable.code,
    name: accountingChartAccountsTable.name,
  }).from(accountingChartAccountsTable).where(and(
    eq(accountingChartAccountsTable.ownerId, userId),
    eq(accountingChartAccountsTable.active, true),
    inArray(accountingChartAccountsTable.id, [...new Set(accountIds)]),
  ));
  if (activeAccounts.length !== new Set(accountIds).size) {
    res.status(400).json({ error: "Kural satırlarında yalnız aynı şirkete ait aktif hesaplar kullanılabilir." });
    return;
  }
  if (getDatabaseEnvironment() === "live") {
    const accountCodeById = new Map(activeAccounts.map((account) => [account.id, account.code]));
    if (!isGuardedLiveSalesRule(parsed.data.eventType, parsed.data.autoPost, parsed.data.lines, accountCodeById)) {
      res.status(400).json({ error: "Canlıda yalnızca otomatik kesinleştirmesi kapalı, standart 120 / 600 / 391 satış eşleşmesi kullanılabilir." });
      return;
    }
  }

  const updated = await db.transaction(async (tx) => {
    const [lockedRule] = await tx.select().from(accountingPostingRulesTable).where(and(
      eq(accountingPostingRulesTable.id, params.data.id),
      eq(accountingPostingRulesTable.ownerId, userId),
    )).limit(1).for("update");
    if (!lockedRule) return null;
    const [rule] = await tx.update(accountingPostingRulesTable).set({
      name: parsed.data.name.trim(),
      autoPost: parsed.data.autoPost,
    }).where(and(
      eq(accountingPostingRulesTable.id, lockedRule.id),
      eq(accountingPostingRulesTable.ownerId, userId),
    )).returning();
    await tx.delete(accountingPostingRuleLinesTable).where(and(
      eq(accountingPostingRuleLinesTable.ruleId, rule.id),
      eq(accountingPostingRuleLinesTable.ownerId, userId),
    ));
    const lines = await tx.insert(accountingPostingRuleLinesTable).values(
      parsed.data.lines.map((line, index) => ({
        ownerId: userId,
        ruleId: rule.id,
        lineNumber: index + 1,
        amountBasis: line.amountBasis,
        direction: line.direction,
        chartAccountId: line.chartAccountId,
        description: line.description.trim(),
      })),
    ).returning();
    return { rule, lines };
  });
  if (!updated) {
    res.status(404).json({ error: "Muhasebe kuralı bulunamadı." });
    return;
  }
  const accountById = new Map(activeAccounts.map((account) => [account.id, account]));
  res.json({
    ...updated.rule,
    lines: updated.lines.map((line) => ({
      ...line,
      chartAccountCode: accountById.get(line.chartAccountId)!.code,
      chartAccountName: accountById.get(line.chartAccountId)!.name,
    })),
  });
});

// Live permits user-initiated setup and manual journal operations. Automatic
// posting is separately blocked there, and e-documents remain local drafts.
router.post("/accounting/vouchers", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const branchId = await requireAccountingBranchForCreate(userId, res);
  if (branchId === undefined) return;
  const parsed = CreateAccountingVoucherBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const lines = parsed.data.lines;
  const debitTotal = roundMoney(lines.reduce((sum, line) => sum + line.debit, 0));
  const creditTotal = roundMoney(lines.reduce((sum, line) => sum + line.credit, 0));
  if (debitTotal <= 0 || debitTotal !== creditTotal || lines.some((line) =>
    (line.debit > 0) === (line.credit > 0)
  )) {
    res.status(400).json({ error: "Fiş satırlarında yalnız bir borç/alacak yönü girilmeli ve toplamlar eşit olmalıdır." });
    return;
  }
  const chartIds = lines.map((line) => line.chartAccountId);
  const centerIds = lines.flatMap((line) => line.responsibilityCenterId ? [line.responsibilityCenterId] : []);
  const partnerIds = lines.flatMap((line) => line.businessPartnerId ? [line.businessPartnerId] : []);
  const stockIds = lines.flatMap((line) => line.stockCardId ? [line.stockCardId] : []);
  if (
    !(await hasOwnedRows(accountingChartAccountsTable, userId, chartIds)) ||
    !(await hasOwnedRows(accountingResponsibilityCentersTable, userId, centerIds)) ||
    !(await hasOwnedRows(businessPartnersTable, userId, partnerIds)) ||
    !(await hasOwnedRows(stockCardsTable, userId, stockIds))
  ) {
    res.status(400).json({ error: "Fiş satırları yalnız aynı şirkete ait hesap, cari, stok ve sorumluluk merkezi kayıtlarını kullanabilir." });
    return;
  }
  if (branchId && centerIds.length) {
    const scopedCenters = await db.select({ id: accountingResponsibilityCentersTable.id })
      .from(accountingResponsibilityCentersTable)
      .where(and(
        eq(accountingResponsibilityCentersTable.ownerId, userId),
        inArray(accountingResponsibilityCentersTable.id, [...new Set(centerIds)]),
        or(
          eq(accountingResponsibilityCentersTable.branchId, branchId),
          isNull(accountingResponsibilityCentersTable.branchId),
        )!,
      ));
    if (scopedCenters.length !== new Set(centerIds).size) {
      res.status(400).json({ error: "Fiş satırlarında seçili şubeye bağlı olmayan sorumluluk merkezi var." });
      return;
    }
  }
  const [activeAccounts] = await db.select({ total: count() }).from(accountingChartAccountsTable).where(and(
    eq(accountingChartAccountsTable.ownerId, userId),
    eq(accountingChartAccountsTable.active, true),
    inArray(accountingChartAccountsTable.id, [...new Set(chartIds)]),
  ));
  if (Number(activeAccounts?.total ?? 0) !== new Set(chartIds).size) {
    res.status(400).json({ error: "Fişte yalnız aktif muhasebe hesapları kullanılabilir." });
    return;
  }

  const voucher = await db.transaction(async (tx) => {
    const year = parsed.data.voucherDate.getUTCFullYear();
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`${userId}:accounting-voucher:${year}`}, 0))`);
    const prefix = `MUH-${year}-`;
    const [sequence] = await tx.select({ total: count() }).from(accountingVouchersTable).where(and(
      eq(accountingVouchersTable.ownerId, userId),
      sql`${accountingVouchersTable.voucherNumber} LIKE ${`${prefix}%`}`,
    ));
    const voucherNumber = `${prefix}${String(Number(sequence?.total ?? 0) + 1).padStart(6, "0")}`;
    const [created] = await tx.insert(accountingVouchersTable).values({
      ownerId: userId,
      branchId,
      voucherNumber,
      voucherType: "journal",
      status: "draft",
      voucherDate: dateString(parsed.data.voucherDate),
      description: parsed.data.description.trim(),
      currencyCode: parsed.data.currencyCode.toUpperCase(),
      debitTotal,
      creditTotal,
    }).returning();
    const insertedLines = await tx.insert(accountingVoucherLinesTable).values(
      lines.map((line, index) => ({
        ownerId: userId,
        voucherId: created.id,
        lineNumber: index + 1,
        chartAccountId: line.chartAccountId,
        responsibilityCenterId: line.responsibilityCenterId,
        businessPartnerId: line.businessPartnerId,
        stockCardId: line.stockCardId,
        description: line.description.trim(),
        debit: line.debit,
        credit: line.credit,
      })),
    ).returning({ id: accountingVoucherLinesTable.id });
    return { created, lineCount: insertedLines.length };
  });
  res.status(201).json(serializeVoucher(voucher.created, voucher.lineCount));
});

router.post("/accounting/vouchers/:id/post", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const branchId = getAccountingBranchId(res);
  const params = PostAccountingVoucherParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const result = await db.transaction(async (tx) => {
    const [voucher] = await tx.select().from(accountingVouchersTable).where(and(
      eq(accountingVouchersTable.id, params.data.id),
      eq(accountingVouchersTable.ownerId, userId),
      ...(branchId ? [eq(accountingVouchersTable.branchId, branchId)] : []),
    )).limit(1).for("update");
    if (!voucher) return { kind: "not-found" as const };
    if (voucher.status !== "draft") return { kind: "not-draft" as const };
    const lines = await tx.select().from(accountingVoucherLinesTable).where(and(
      eq(accountingVoucherLinesTable.ownerId, userId),
      eq(accountingVoucherLinesTable.voucherId, voucher.id),
    ));
    const debitTotal = roundMoney(lines.reduce((sum, line) => sum + Number(line.debit), 0));
    const creditTotal = roundMoney(lines.reduce((sum, line) => sum + Number(line.credit), 0));
    if (lines.length < 2 || debitTotal <= 0 || debitTotal !== creditTotal) return { kind: "unbalanced" as const };
    const ids = [...new Set(lines.map((line) => line.chartAccountId))];
    const active = await tx.select({ id: accountingChartAccountsTable.id }).from(accountingChartAccountsTable).where(and(
      eq(accountingChartAccountsTable.ownerId, userId),
      eq(accountingChartAccountsTable.active, true),
      inArray(accountingChartAccountsTable.id, ids),
    ));
    if (active.length !== ids.length) return { kind: "inactive-account" as const };
    const [updated] = await tx.update(accountingVouchersTable).set({
      status: "posted",
      debitTotal,
      creditTotal,
      postedAt: new Date(),
      updatedAt: new Date(),
    }).where(and(
      eq(accountingVouchersTable.id, voucher.id),
      eq(accountingVouchersTable.ownerId, userId),
      eq(accountingVouchersTable.status, "draft"),
    )).returning();
    return { kind: "posted" as const, voucher: updated, lineCount: lines.length };
  });
  if (result.kind === "not-found") {
    res.status(404).json({ error: "Muhasebe fişi bulunamadı." });
    return;
  }
  if (result.kind !== "posted") {
    const message = result.kind === "unbalanced"
      ? "Fiş satırları dengeli değil; kesinleştirilemez."
      : result.kind === "inactive-account"
        ? "Fişte pasif veya şirket kapsamı dışında hesap var."
        : "Yalnız taslak fiş kesinleştirilebilir.";
    res.status(409).json({ error: message });
    return;
  }
  res.json(serializeVoucher(result.voucher, result.lineCount));
});

router.post("/accounting/e-documents", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const selectedBranchId = getAccountingBranchId(res);
  const parsed = CreateAccountingElectronicDocumentBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const isInvoice = parsed.data.sourceType === "invoice";
  if ((isInvoice && parsed.data.documentType !== "e_invoice") ||
    (!isInvoice && parsed.data.documentType !== "e_dispatch")) {
    res.status(400).json({ error: "E-belge türü seçilen FVYS evrakıyla eşleşmiyor." });
    return;
  }
  let sourceBranchId: string | null = null;
  if (isInvoice) {
    const [source] = await db.select({
      id: invoicesTable.id,
      status: invoicesTable.status,
      branchId: invoicesTable.branchId,
    }).from(invoicesTable).where(and(
      eq(invoicesTable.id, parsed.data.sourceId),
      eq(invoicesTable.ownerId, userId),
    )).limit(1);
    if (!source || !["issued", "paid"].includes(source.status)) {
      res.status(400).json({ error: "E-Fatura taslağı yalnız düzenlenmiş FVYS faturası için hazırlanabilir." });
      return;
    }
    if (selectedBranchId && source.branchId !== selectedBranchId) {
      res.status(403).json({ error: "Fatura seçili şubeye ait değil. Şubesi atanmamış eski faturalar için Tüm şubeler görünümünü kullanın." });
      return;
    }
    sourceBranchId = source.branchId;
  } else {
    const [source] = await db.select({
      id: shipmentsTable.id,
      branchId: warehousesTable.branchId,
    }).from(shipmentsTable)
      .innerJoin(warehousesTable, eq(warehousesTable.id, shipmentsTable.warehouseId))
      .where(and(
      eq(shipmentsTable.id, parsed.data.sourceId),
      eq(shipmentsTable.ownerId, userId),
    )).limit(1);
    if (!source) {
      res.status(404).json({ error: "Sevkiyat kaydı bulunamadı." });
      return;
    }
    if (selectedBranchId && source.branchId !== selectedBranchId) {
      res.status(403).json({ error: "Sevkiyat seçili şubeye ait değil. Şubesi atanmamış eski kayıtlar için Tüm şubeler görünümünü kullanın." });
      return;
    }
    sourceBranchId = source.branchId;
  }
  try {
    const [created] = await db.insert(accountingElectronicDocumentsTable).values({
      ownerId: userId,
      branchId: sourceBranchId,
      sourceType: parsed.data.sourceType,
      sourceId: parsed.data.sourceId,
      documentType: parsed.data.documentType,
      direction: "outbound",
      status: "draft",
      provider: "unconfigured",
      responseSummary: "Yalnız yerel taslak oluşturuldu; GİB'e veya sağlayıcıya gönderilmedi.",
    }).returning();
    res.status(201).json({
      ...created,
      lastAttemptAt: null,
      createdAt: created.createdAt.toISOString(),
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      res.status(409).json({ error: "Bu kaynak evrak için aynı türde e-belge taslağı zaten var." });
      return;
    }
    throw error;
  }
});

router.post("/accounting/reference-catalogs", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const parsed = CreateAccountingReferenceCatalogBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const parentError = await validateReferenceCatalogParent(
    userId,
    parsed.data.category,
    parsed.data.parentId ?? null,
  );
  if (parentError) {
    res.status(400).json({ error: parentError });
    return;
  }
  try {
    const [created] = await db.insert(accountingReferenceCatalogsTable).values({
      ownerId: userId,
      ...parsed.data,
      code: parsed.data.code.trim(),
      name: parsed.data.name.trim(),
      description: parsed.data.description?.trim() || null,
      parentId: parsed.data.parentId ?? null,
      active: parsed.data.active ?? true,
    }).returning();
    res.status(201).json(created);
  } catch (error) {
    if (isUniqueViolation(error)) {
      res.status(409).json({ error: "Bu kategori içinde aynı kod zaten kullanılıyor." });
      return;
    }
    throw error;
  }
});

router.patch("/accounting/reference-catalogs/:id", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const params = UpdateAccountingReferenceCatalogParams.safeParse(req.params);
  const parsed = UpdateAccountingReferenceCatalogBody.safeParse(req.body);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const [existing] = await db.select({
    id: accountingReferenceCatalogsTable.id,
    category: accountingReferenceCatalogsTable.category,
    parentId: accountingReferenceCatalogsTable.parentId,
  }).from(accountingReferenceCatalogsTable).where(and(
    eq(accountingReferenceCatalogsTable.id, params.data.id),
    eq(accountingReferenceCatalogsTable.ownerId, userId),
  )).limit(1);
  if (!existing) {
    res.status(404).json({ error: "Referans katalog kaydı bulunamadı." });
    return;
  }
  const nextCategory = parsed.data.category ?? existing.category;
  const nextParentId = parsed.data.parentId !== undefined ? parsed.data.parentId : existing.parentId;
  const parentError = await validateReferenceCatalogParent(userId, nextCategory, nextParentId, existing.id);
  if (parentError) {
    res.status(400).json({ error: parentError });
    return;
  }
  try {
    const [updated] = await db.update(accountingReferenceCatalogsTable).set({
      ...(parsed.data.category !== undefined ? { category: parsed.data.category } : {}),
      ...(parsed.data.code !== undefined ? { code: parsed.data.code.trim() } : {}),
      ...(parsed.data.name !== undefined ? { name: parsed.data.name.trim() } : {}),
      ...(parsed.data.description !== undefined ? { description: parsed.data.description?.trim() || null } : {}),
      ...(parsed.data.parentId !== undefined ? { parentId: parsed.data.parentId } : {}),
      ...(parsed.data.active !== undefined ? { active: parsed.data.active } : {}),
      updatedAt: new Date(),
    }).where(and(
      eq(accountingReferenceCatalogsTable.id, params.data.id),
      eq(accountingReferenceCatalogsTable.ownerId, userId),
    )).returning();
    if (!updated) {
      res.status(404).json({ error: "Referans katalog kaydı bulunamadı." });
      return;
    }
    res.json({ ...updated, createdAt: updated.createdAt.toISOString() });
  } catch (error) {
    if (isUniqueViolation(error)) {
      res.status(409).json({ error: "Bu kategori içinde aynı kod zaten kullanılıyor." });
      return;
    }
    throw error;
  }
});

router.delete("/accounting/reference-catalogs/:id", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const params = DeleteAccountingReferenceCatalogParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  try {
    const [deleted] = await db.delete(accountingReferenceCatalogsTable).where(and(
      eq(accountingReferenceCatalogsTable.id, params.data.id),
      eq(accountingReferenceCatalogsTable.ownerId, userId),
    )).returning({ id: accountingReferenceCatalogsTable.id });
    if (!deleted) {
      res.status(404).json({ error: "Referans katalog kaydı bulunamadı." });
      return;
    }
    res.sendStatus(204);
  } catch (error) {
    if (isForeignKeyViolation(error)) {
      res.status(409).json({ error: "Bu referans kaydı mevcut kayıtlar tarafından kullanılıyor ve silinemiyor." });
      return;
    }
    throw error;
  }
});

export default router;
