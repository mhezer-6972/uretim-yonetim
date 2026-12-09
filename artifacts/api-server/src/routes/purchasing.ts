import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, ilike, inArray, isNull, or, sql } from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  CancelPurchaseOrderParams,
  CancelPurchaseOrderResponse,
  CompletePutawayTaskBody,
  CompletePutawayTaskParams,
  CompletePutawayTaskResponse,
  CreateGoodsReceiptBody,
  CreateGoodsReceiptResponse,
  CreatePurchasingDepartmentBody,
  CreatePurchasingDepartmentResponse,
  CreatePurchaseOrderBody,
  CreatePurchaseOrderResponse,
  GetGoodsReceiptsQueryParams,
  GetGoodsReceiptsResponse,
  GetPurchaseOrderParams,
  GetPurchaseOrderResponse,
  GetPurchaseOrdersQueryParams,
  GetPurchaseOrdersResponse,
  GetPurchasingDepartmentsResponse,
  GetPutawayTasksQueryParams,
  GetPutawayTasksResponse,
  GetStockTracesQueryParams,
  GetStockTracesResponse,
  UpdatePurchaseOrderBody,
  UpdatePurchaseOrderParams,
  UpdatePurchaseOrderResponse,
  UpdatePurchasingDepartmentBody,
  UpdatePurchasingDepartmentParams,
  UpdatePurchasingDepartmentResponse,
} from "@workspace/api-zod";
import {
  accountingResponsibilityCentersTable,
  businessPartnersTable,
  db,
  goodsReceiptItemsTable,
  goodsReceiptsTable,
  purchaseOrderItemsTable,
  purchaseOrdersTable,
  purchasingDepartmentsTable,
  putawayTasksTable,
  qualityControlPlansTable,
  stockCardsTable,
  stockLocationsTable,
  stockMovementsTable,
  warehousesTable,
} from "@workspace/db";
import { requireUser } from "../lib/requireUser";
import {
  addStockCostLayer,
  consumeStockFifo,
  ensureStockCostInitialized,
  FifoCostLayerShortageError,
  roundStockCost,
} from "../lib/stockFifo";
import {
  listStockTraceBalances,
  recordStockTraceAllocations,
  StockTraceConflictError,
} from "../lib/stock-trace-allocations";
import { resolveProductionAccess } from "../lib/productionAccess";

const router: IRouter = Router();
type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type MovementRow = typeof stockMovementsTable.$inferSelect;

router.get("/purchasing-departments", async (req, res): Promise<void> => {
  const ownerId = requireUser(req, res);
  if (!ownerId) return;
  const rows = await db.select().from(purchasingDepartmentsTable)
    .where(eq(purchasingDepartmentsTable.ownerId, ownerId))
    .orderBy(asc(purchasingDepartmentsTable.name));
  res.json(GetPurchasingDepartmentsResponse.parse(rows));
});

router.post("/purchasing-departments", async (req, res): Promise<void> => {
  const ownerId = requireUser(req, res);
  if (!ownerId) return;
  const parsed = CreatePurchasingDepartmentBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  try {
    const [department] = await db.insert(purchasingDepartmentsTable).values({
      ownerId,
      name: parsed.data.name.trim(),
    }).returning();
    if (!department) {
      res.status(500).json({ error: "Bölüm kaydı oluşturulamadı." });
      return;
    }
    res.status(201).json(CreatePurchasingDepartmentResponse.parse(department));
  } catch (error) {
    if (databaseCode(error) === "23505") {
      res.status(409).json({ error: "Bu bölüm adı zaten kayıtlı." });
      return;
    }
    throw error;
  }
});

router.patch("/purchasing-departments/:id", async (req, res): Promise<void> => {
  const ownerId = requireUser(req, res);
  if (!ownerId) return;
  const params = UpdatePurchasingDepartmentParams.safeParse(req.params);
  const parsed = UpdatePurchasingDepartmentBody.safeParse(req.body);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const [department] = await db.update(purchasingDepartmentsTable).set({
    active: parsed.data.active,
  }).where(and(
    eq(purchasingDepartmentsTable.ownerId, ownerId),
    eq(purchasingDepartmentsTable.id, params.data.id),
  )).returning();
  if (!department) {
    res.status(404).json({ error: "Bölüm bulunamadı." });
    return;
  }
  res.json(UpdatePurchasingDepartmentResponse.parse(department));
});

router.get("/stock-traces", async (req, res): Promise<void> => {
  const ownerId = requireUser(req, res);
  if (!ownerId) return;
  const access = await resolveProductionAccess(req, res);
  if (!access || access.ownerId !== ownerId) return;
  const parsed = GetStockTracesQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const [card] = await db.select({ id: stockCardsTable.id }).from(stockCardsTable).where(and(
    eq(stockCardsTable.ownerId, ownerId),
    eq(stockCardsTable.id, parsed.data.stockCardId),
  )).limit(1);
  if (!card) {
    res.status(404).json({ error: "Stok kartı bulunamadı." });
    return;
  }
  const [warehouse] = await db.select({ id: warehousesTable.id }).from(warehousesTable).where(and(
    eq(warehousesTable.ownerId, ownerId),
    eq(warehousesTable.id, parsed.data.warehouseId),
    ...(access.branchId ? [eq(warehousesTable.branchId, access.branchId)] : []),
  )).limit(1);
  if (!warehouse) {
    res.status(404).json({ error: "Depo bulunamadı." });
    return;
  }
  const balances = await listStockTraceBalances(ownerId, parsed.data.stockCardId, parsed.data.warehouseId);
  res.json(GetStockTracesResponse.parse(balances));
});

function dateOnly(value: Date | string): string {
  return value instanceof Date ? value.toISOString().slice(0, 10) : value.slice(0, 10);
}

function roundQuantity(value: number): number {
  return Math.round((value + Number.EPSILON) * 10_000) / 10_000;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "İşlem tamamlanamadı.";
}

function databaseCode(error: unknown): string | null {
  return typeof error === "object" && error !== null && "code" in error &&
    typeof error.code === "string"
    ? error.code
    : null;
}

async function loadPurchaseOrder(tx: Transaction, ownerId: string, id: string) {
  const [order] = await tx.select().from(purchaseOrdersTable).where(and(
    eq(purchaseOrdersTable.ownerId, ownerId),
    eq(purchaseOrdersTable.id, id),
  )).limit(1);
  if (!order) return null;
  const [supplier] = await tx.select({
    id: businessPartnersTable.id,
    name: businessPartnersTable.name,
  }).from(businessPartnersTable).where(and(
    eq(businessPartnersTable.ownerId, ownerId),
    eq(businessPartnersTable.id, order.supplierId),
  )).limit(1);
  const lines = await tx.select({
    item: purchaseOrderItemsTable,
    card: {
      id: stockCardsTable.id,
      code: stockCardsTable.code,
      name: stockCardsTable.name,
      mainUnit: stockCardsTable.mainUnit,
      productKind: stockCardsTable.productKind,
      trackingMode: stockCardsTable.trackingMode,
    },
    department: purchasingDepartmentsTable,
    center: {
      id: accountingResponsibilityCentersTable.id,
      code: accountingResponsibilityCentersTable.code,
      name: accountingResponsibilityCentersTable.name,
    },
  }).from(purchaseOrderItemsTable).leftJoin(
    stockCardsTable,
    and(
      eq(stockCardsTable.id, purchaseOrderItemsTable.stockCardId),
      eq(stockCardsTable.ownerId, ownerId),
    ),
  ).leftJoin(
    purchasingDepartmentsTable,
    and(
      eq(purchasingDepartmentsTable.id, purchaseOrderItemsTable.departmentId),
      eq(purchasingDepartmentsTable.ownerId, ownerId),
    ),
  ).leftJoin(
    accountingResponsibilityCentersTable,
    and(
      eq(accountingResponsibilityCentersTable.id, purchaseOrderItemsTable.responsibilityCenterId),
      eq(accountingResponsibilityCentersTable.ownerId, ownerId),
    ),
  ).where(and(
    eq(purchaseOrderItemsTable.ownerId, ownerId),
    eq(purchaseOrderItemsTable.purchaseOrderId, order.id),
  )).orderBy(asc(purchaseOrderItemsTable.createdAt));
  const receiptTotals = await tx.select({
    purchaseOrderItemId: goodsReceiptItemsTable.purchaseOrderItemId,
    quantity: sql<number>`sum(${goodsReceiptItemsTable.receivedQuantity})::float`,
  }).from(goodsReceiptItemsTable).innerJoin(
    goodsReceiptsTable,
    eq(goodsReceiptsTable.id, goodsReceiptItemsTable.goodsReceiptId),
  ).where(and(
    eq(goodsReceiptsTable.ownerId, ownerId),
    eq(goodsReceiptsTable.purchaseOrderId, order.id),
    eq(goodsReceiptsTable.status, "posted"),
  )).groupBy(goodsReceiptItemsTable.purchaseOrderItemId);
  const receivedByLine = new Map(receiptTotals.map((row) => [
    row.purchaseOrderItemId,
    Number(row.quantity ?? 0),
  ]));
  const items = lines.map(({ item, card, department, center }) => {
    const receivedQuantity = roundQuantity(receivedByLine.get(item.id) ?? 0);
    const lineNet = roundStockCost(item.orderedQuantity * item.unitCost);
    const lineVat = roundStockCost(lineNet * item.vatRate / 100);
    return {
      id: item.id,
      itemType: item.itemType,
      stockCardId: card?.id ?? null,
      stockCode: card?.code ?? null,
      stockName: card?.name ?? item.description ?? "Gider kalemi",
      mainUnit: card?.mainUnit ?? item.unit,
      productKind: card?.productKind ?? null,
      trackingMode: card?.trackingMode ?? null,
      description: item.description,
      departmentId: item.departmentId,
      departmentName: department?.name ?? null,
      responsibilityCenterId: item.responsibilityCenterId,
      responsibilityCenterCode: center?.code ?? null,
      responsibilityCenterName: center?.name ?? null,
      orderedQuantity: item.orderedQuantity,
      receivedQuantity,
      remainingQuantity: roundQuantity(Math.max(item.orderedQuantity - receivedQuantity, 0)),
      unitCost: item.unitCost,
      vatRate: item.vatRate,
      lineTotal: lineNet,
      notes: item.notes,
    };
  });
  const totalNet = roundStockCost(lines.reduce((sum, { item }) => sum + item.orderedQuantity * item.unitCost, 0));
  const totalVat = roundStockCost(lines.reduce((sum, { item }) => sum + item.orderedQuantity * item.unitCost * item.vatRate / 100, 0));
  return {
    id: order.id,
    supplierId: order.supplierId,
    supplierName: supplier?.name ?? "Tedarikçi",
    orderNumber: order.orderNumber,
    status: order.status,
    currency: order.currency,
    orderDate: order.orderDate,
    expectedDate: order.expectedDate,
    notes: order.notes,
    createdAt: order.createdAt,
    items,
    totalNet,
    totalVat,
    totalGross: roundStockCost(totalNet + totalVat),
  };
}

async function listPurchaseOrders(
  tx: Transaction,
  ownerId: string,
  filters: { status?: string; search?: string },
) {
  const conditions = [eq(purchaseOrdersTable.ownerId, ownerId)];
  if (filters.status) conditions.push(eq(purchaseOrdersTable.status, filters.status as typeof purchaseOrdersTable.$inferSelect.status));
  const rows = await tx.select({ id: purchaseOrdersTable.id }).from(purchaseOrdersTable)
    .innerJoin(businessPartnersTable, eq(businessPartnersTable.id, purchaseOrdersTable.supplierId))
    .where(and(
      ...conditions,
      ...(filters.search ? [or(
        ilike(purchaseOrdersTable.orderNumber, `%${filters.search}%`),
        ilike(businessPartnersTable.name, `%${filters.search}%`),
      )!] : []),
    )).orderBy(desc(purchaseOrdersTable.orderDate), desc(purchaseOrdersTable.createdAt));
  const orders = await Promise.all(rows.map(({ id }) => loadPurchaseOrder(tx, ownerId, id)));
  return orders.filter((order): order is NonNullable<typeof order> => order !== null);
}

async function validatePurchaseOrderInput(
  tx: Transaction,
  ownerId: string,
  data: {
    supplierId: string;
    items: Array<{
      itemType: "stock" | "expense";
      stockCardId?: string | null;
      description?: string | null;
      departmentId?: string | null;
      responsibilityCenterId?: string | null;
    }>;
  },
) {
  const [supplier] = await tx.select({ id: businessPartnersTable.id }).from(businessPartnersTable).where(and(
    eq(businessPartnersTable.ownerId, ownerId),
    eq(businessPartnersTable.id, data.supplierId),
    inArray(businessPartnersTable.type, ["supplier", "subcontractor"]),
    eq(businessPartnersTable.active, true),
  )).limit(1);
  if (!supplier) return "Aktif bir tedarikçi seçin.";
  if (data.items.some((item) => !item.departmentId || !item.responsibilityCenterId)) {
    return "Her sipariş satırı için bölüm ve sorumluluk merkezi seçin.";
  }
  if (data.items.some((item) => item.itemType === "expense" && (!item.description?.trim() || item.stockCardId))) {
    return "Stok dışı gider satırlarında açıklama girin ve stok kartı seçmeyin.";
  }
  if (data.items.some((item) => item.itemType === "stock" && !item.stockCardId)) {
    return "Stoklu satırların her biri için stok kartı seçin.";
  }
  const cardIds = [...new Set(data.items
    .filter((item) => item.itemType === "stock" && item.stockCardId)
    .map((item) => item.stockCardId!))];
  if (cardIds.length) {
    const cards = await tx.select({ id: stockCardsTable.id }).from(stockCardsTable).where(and(
      eq(stockCardsTable.ownerId, ownerId),
      inArray(stockCardsTable.id, cardIds),
    ));
    if (cards.length !== cardIds.length) return "Satırlardaki stok kartlarından biri bu firmada bulunamadı.";
  }
  const departmentIds = [...new Set(data.items.map((item) => item.departmentId!).filter(Boolean))];
  const departments = await tx.select({ id: purchasingDepartmentsTable.id }).from(purchasingDepartmentsTable).where(and(
    eq(purchasingDepartmentsTable.ownerId, ownerId),
    eq(purchasingDepartmentsTable.active, true),
    inArray(purchasingDepartmentsTable.id, departmentIds),
  ));
  if (departments.length !== departmentIds.length) return "Sipariş satırlarındaki bölümlerden biri eksik veya pasif.";
  const centerIds = [...new Set(data.items.map((item) => item.responsibilityCenterId!).filter(Boolean))];
  const centers = await tx.select({ id: accountingResponsibilityCentersTable.id }).from(accountingResponsibilityCentersTable).where(and(
    eq(accountingResponsibilityCentersTable.ownerId, ownerId),
    eq(accountingResponsibilityCentersTable.active, true),
    inArray(accountingResponsibilityCentersTable.id, centerIds),
  ));
  if (centers.length !== centerIds.length) return "Sipariş satırlarındaki sorumluluk merkezlerinden biri eksik veya pasif.";
  return null;
}

function nextNumber(prefix: string, date: string): string {
  return `${prefix}-${date.replaceAll("-", "")}-${randomUUID().slice(0, 8).toUpperCase()}`;
}

router.get("/purchase-orders", async (req, res): Promise<void> => {
  const ownerId = requireUser(req, res);
  if (!ownerId) return;
  const parsed = GetPurchaseOrdersQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const orders = await db.transaction((tx) => listPurchaseOrders(tx, ownerId, parsed.data));
  res.json(GetPurchaseOrdersResponse.parse(orders));
});

router.get("/purchase-orders/:id", async (req, res): Promise<void> => {
  const ownerId = requireUser(req, res);
  if (!ownerId) return;
  const params = GetPurchaseOrderParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const order = await db.transaction((tx) => loadPurchaseOrder(tx, ownerId, params.data.id));
  if (!order) {
    res.status(404).json({ error: "Satın alma siparişi bulunamadı." });
    return;
  }
  res.json(GetPurchaseOrderResponse.parse(order));
});

router.post("/purchase-orders", async (req, res): Promise<void> => {
  const ownerId = requireUser(req, res);
  if (!ownerId) return;
  const parsed = CreatePurchaseOrderBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  try {
    const id = await db.transaction(async (tx) => {
      const validationError = await validatePurchaseOrderInput(tx, ownerId, parsed.data);
      if (validationError) throw new Error(validationError);
      const orderDate = dateOnly(parsed.data.orderDate);
      const [order] = await tx.insert(purchaseOrdersTable).values({
        ownerId,
        supplierId: parsed.data.supplierId,
        orderNumber: nextNumber("PO", orderDate),
        status: "open",
        currency: parsed.data.currency,
        orderDate,
        expectedDate: parsed.data.expectedDate ? dateOnly(parsed.data.expectedDate) : null,
        notes: parsed.data.notes?.trim() || null,
      }).returning({ id: purchaseOrdersTable.id });
      if (!order) throw new Error("Satın alma siparişi oluşturulamadı.");
      await tx.insert(purchaseOrderItemsTable).values(parsed.data.items.map((item) => ({
        ownerId,
        purchaseOrderId: order.id,
        itemType: item.itemType,
        stockCardId: item.stockCardId ?? null,
        description: item.description?.trim() || null,
        unit: item.unit.trim(),
        departmentId: item.departmentId,
        responsibilityCenterId: item.responsibilityCenterId,
        orderedQuantity: item.orderedQuantity,
        unitCost: item.unitCost,
        vatRate: item.vatRate,
        notes: item.notes?.trim() || null,
      })));
      return order.id;
    });
    const order = await db.transaction((tx) => loadPurchaseOrder(tx, ownerId, id));
    if (!order) throw new Error("Oluşturulan sipariş okunamadı.");
    res.status(201).json(CreatePurchaseOrderResponse.parse(order));
  } catch (error) {
    res.status(databaseCode(error) === "23505" ? 409 : 400).json({ error: errorMessage(error) });
  }
});

router.patch("/purchase-orders/:id", async (req, res): Promise<void> => {
  const ownerId = requireUser(req, res);
  if (!ownerId) return;
  const params = UpdatePurchaseOrderParams.safeParse(req.params);
  const parsed = UpdatePurchaseOrderBody.safeParse(req.body);
  if (!params.success || !parsed.success) {
    res.status(400).json({ error: params.success ? parsed.error?.message : params.error.message });
    return;
  }
  try {
    await db.transaction(async (tx) => {
      const [order] = await tx.select().from(purchaseOrdersTable).where(and(
        eq(purchaseOrdersTable.ownerId, ownerId),
        eq(purchaseOrdersTable.id, params.data.id),
      )).for("update").limit(1);
      if (!order) throw new Error("Satın alma siparişi bulunamadı.");
      if (order.status !== "open") throw new Error("Yalnızca teslimat başlamamış açık siparişler düzenlenebilir.");
      const [receipts] = await tx.select({ count: sql<number>`count(*)::int` }).from(goodsReceiptsTable)
        .where(and(eq(goodsReceiptsTable.ownerId, ownerId), eq(goodsReceiptsTable.purchaseOrderId, order.id)));
      if (Number(receipts?.count ?? 0) > 0) throw new Error("Teslimat kaydı olan sipariş değiştirilemez.");
      const validationError = await validatePurchaseOrderInput(tx, ownerId, parsed.data);
      if (validationError) throw new Error(validationError);
      await tx.update(purchaseOrdersTable).set({
        supplierId: parsed.data.supplierId,
        currency: parsed.data.currency,
        orderDate: dateOnly(parsed.data.orderDate),
        expectedDate: parsed.data.expectedDate ? dateOnly(parsed.data.expectedDate) : null,
        notes: parsed.data.notes?.trim() || null,
      }).where(eq(purchaseOrdersTable.id, order.id));
      await tx.delete(purchaseOrderItemsTable).where(and(
        eq(purchaseOrderItemsTable.ownerId, ownerId),
        eq(purchaseOrderItemsTable.purchaseOrderId, order.id),
      ));
      await tx.insert(purchaseOrderItemsTable).values(parsed.data.items.map((item) => ({
        ownerId,
        purchaseOrderId: order.id,
        itemType: item.itemType,
        stockCardId: item.stockCardId ?? null,
        description: item.description?.trim() || null,
        unit: item.unit.trim(),
        departmentId: item.departmentId,
        responsibilityCenterId: item.responsibilityCenterId,
        orderedQuantity: item.orderedQuantity,
        unitCost: item.unitCost,
        vatRate: item.vatRate,
        notes: item.notes?.trim() || null,
      })));
    });
    const updated = await db.transaction((tx) => loadPurchaseOrder(tx, ownerId, params.data.id));
    if (!updated) throw new Error("Sipariş değişikliği kaydedilemedi.");
    res.json(UpdatePurchaseOrderResponse.parse(updated));
  } catch (error) {
    res.status(409).json({ error: errorMessage(error) });
  }
});

router.post("/purchase-orders/:id/cancel", async (req, res): Promise<void> => {
  const ownerId = requireUser(req, res);
  if (!ownerId) return;
  const params = CancelPurchaseOrderParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  try {
    const [order] = await db.update(purchaseOrdersTable).set({ status: "cancelled" })
      .where(and(
        eq(purchaseOrdersTable.ownerId, ownerId),
        eq(purchaseOrdersTable.id, params.data.id),
        inArray(purchaseOrdersTable.status, ["open", "partially_received"]),
      )).returning({ id: purchaseOrdersTable.id });
    if (!order) throw new Error("Yalnızca açık veya kısmi teslim edilmiş sipariş iptal edilebilir.");
    const updated = await db.transaction((tx) => loadPurchaseOrder(tx, ownerId, order.id));
    if (!updated) throw new Error("İptal edilen sipariş okunamadı.");
    res.json(CancelPurchaseOrderResponse.parse(updated));
  } catch (error) {
    res.status(409).json({ error: errorMessage(error) });
  }
});

async function loadGoodsReceipts(
  tx: Transaction,
  ownerId: string,
  filters: { purchaseOrderId?: string; search?: string; branchId?: string | null },
) {
  const conditions = [eq(goodsReceiptsTable.ownerId, ownerId)];
  if (filters.purchaseOrderId) {
    conditions.push(eq(goodsReceiptsTable.purchaseOrderId, filters.purchaseOrderId));
  }
  if (filters.search) {
    conditions.push(or(
      ilike(goodsReceiptsTable.receiptNumber, `%${filters.search}%`),
      ilike(purchaseOrdersTable.orderNumber, `%${filters.search}%`),
      ilike(businessPartnersTable.name, `%${filters.search}%`),
    )!);
  }
  if (filters.branchId) conditions.push(eq(warehousesTable.branchId, filters.branchId));
  const receipts = await tx.select({
    receipt: goodsReceiptsTable,
    orderNumber: purchaseOrdersTable.orderNumber,
    supplierName: businessPartnersTable.name,
    warehouseName: warehousesTable.name,
  }).from(goodsReceiptsTable)
    .innerJoin(purchaseOrdersTable, eq(purchaseOrdersTable.id, goodsReceiptsTable.purchaseOrderId))
    .innerJoin(businessPartnersTable, eq(businessPartnersTable.id, purchaseOrdersTable.supplierId))
    .innerJoin(warehousesTable, eq(warehousesTable.id, goodsReceiptsTable.receivingWarehouseId))
    .where(and(...conditions))
    .orderBy(desc(goodsReceiptsTable.receivedDate), desc(goodsReceiptsTable.createdAt));
  const result = [];
  for (const { receipt, orderNumber, supplierName, warehouseName } of receipts) {
    const lines = await tx.select({
      item: goodsReceiptItemsTable,
      card: {
        code: stockCardsTable.code,
        name: stockCardsTable.name,
        mainUnit: stockCardsTable.mainUnit,
      },
      orderLine: {
        itemType: purchaseOrderItemsTable.itemType,
        description: purchaseOrderItemsTable.description,
        unit: purchaseOrderItemsTable.unit,
      },
      department: purchasingDepartmentsTable,
      center: {
        code: accountingResponsibilityCentersTable.code,
        name: accountingResponsibilityCentersTable.name,
      },
    }).from(goodsReceiptItemsTable).innerJoin(
      purchaseOrderItemsTable,
      and(
        eq(purchaseOrderItemsTable.id, goodsReceiptItemsTable.purchaseOrderItemId),
        eq(purchaseOrderItemsTable.ownerId, ownerId),
      ),
    ).leftJoin(
      stockCardsTable,
      and(
        eq(stockCardsTable.id, goodsReceiptItemsTable.stockCardId),
        eq(stockCardsTable.ownerId, ownerId),
      ),
    ).leftJoin(
      purchasingDepartmentsTable,
      and(
        eq(purchasingDepartmentsTable.id, purchaseOrderItemsTable.departmentId),
        eq(purchasingDepartmentsTable.ownerId, ownerId),
      ),
    ).leftJoin(
      accountingResponsibilityCentersTable,
      and(
        eq(accountingResponsibilityCentersTable.id, purchaseOrderItemsTable.responsibilityCenterId),
        eq(accountingResponsibilityCentersTable.ownerId, ownerId),
      ),
    ).where(and(
      eq(goodsReceiptItemsTable.ownerId, ownerId),
      eq(goodsReceiptItemsTable.goodsReceiptId, receipt.id),
    )).orderBy(asc(goodsReceiptItemsTable.createdAt));
    result.push({
      id: receipt.id,
      purchaseOrderId: receipt.purchaseOrderId,
      orderNumber,
      supplierName,
      receiptNumber: receipt.receiptNumber,
      deliveryNoteNumber: receipt.deliveryNoteNumber,
      supplierInvoiceNumber: receipt.supplierInvoiceNumber,
      receivedDate: receipt.receivedDate,
      receivingWarehouseId: receipt.receivingWarehouseId,
      receivingWarehouseName: warehouseName,
      status: receipt.status,
      notes: receipt.notes,
      createdAt: receipt.createdAt,
      items: lines.map(({ item, card, orderLine, department, center }) => ({
        id: item.id,
        purchaseOrderItemId: item.purchaseOrderItemId,
        itemType: orderLine.itemType,
        stockCardId: item.stockCardId,
        stockCode: card?.code ?? null,
        stockName: card?.name ?? orderLine.description ?? "Gider kalemi",
        mainUnit: card?.mainUnit ?? orderLine.unit,
        departmentName: department?.name ?? null,
        responsibilityCenterCode: center?.code ?? null,
        responsibilityCenterName: center?.name ?? null,
        receivedQuantity: item.receivedQuantity,
        damagedQuantity: item.damagedQuantity,
        usableQuantity: roundQuantity(item.receivedQuantity - item.damagedQuantity),
        unitCost: item.unitCost,
        inspectionStatus: item.inspectionStatus,
        traceAllocations: item.traceAllocations,
        notes: item.notes,
      })),
    });
  }
  return result;
}

async function createReceiptMovement(
  tx: Transaction,
  input: {
    ownerId: string;
    stockCard: typeof stockCardsTable.$inferSelect;
    warehouseId: string;
    quantity: number;
    movementDate: string;
    unitCost: number;
    responsibilityCenterId: string | null;
    reference: string;
    notes: string | null;
    traceAllocations: Array<{ identifier: string; quantity: number }>;
  },
): Promise<MovementRow | null> {
  if (input.quantity <= 0) return null;
  await ensureStockCostInitialized(tx, input.ownerId, input.stockCard, input.warehouseId);
  const [movement] = await tx.insert(stockMovementsTable).values({
    ownerId: input.ownerId,
    stockCardId: input.stockCard.id,
    movementType: "receipt",
    warehouseId: input.warehouseId,
    targetWarehouseId: null,
    locationId: null,
    targetLocationId: null,
    quantity: input.quantity,
    movementDate: input.movementDate,
    notes: input.notes,
    stockCountId: null,
    receiptSource: "purchase_invoice",
    sourceReference: input.reference,
    unitCost: input.unitCost,
    totalCost: roundStockCost(input.quantity * input.unitCost),
    responsibilityCenterId: input.responsibilityCenterId,
  }).returning();
  if (!movement) throw new Error("Mal kabul stok hareketi oluşturulamadı.");
  await addStockCostLayer(tx, {
    ownerId: input.ownerId,
    stockCardId: input.stockCard.id,
    warehouseId: input.warehouseId,
    movementId: movement.id,
    layerType: "receipt",
    quantity: input.quantity,
    unitCost: input.unitCost,
  });
  await recordStockTraceAllocations(tx, {
    ownerId: input.ownerId,
    stockCardId: input.stockCard.id,
    movement,
    allocations: input.traceAllocations,
  });
  return movement;
}

router.get("/goods-receipts", async (req, res): Promise<void> => {
  const ownerId = requireUser(req, res);
  if (!ownerId) return;
  const access = await resolveProductionAccess(req, res);
  if (!access || access.ownerId !== ownerId) {
    if (access) res.status(403).json({ error: "Mal kabul kayıtları yalnız firma sahibi tarafından yönetilebilir." });
    return;
  }
  const parsed = GetGoodsReceiptsQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const receipts = await db.transaction((tx) => loadGoodsReceipts(tx, ownerId, { ...parsed.data, branchId: access.branchId }));
  res.json(GetGoodsReceiptsResponse.parse(receipts));
});

router.post("/goods-receipts", async (req, res): Promise<void> => {
  const ownerId = requireUser(req, res);
  if (!ownerId) return;
  const access = await resolveProductionAccess(req, res);
  if (!access || access.ownerId !== ownerId) {
    if (access) res.status(403).json({ error: "Mal kabul kayıtları yalnız firma sahibi tarafından yönetilebilir." });
    return;
  }
  const parsed = CreateGoodsReceiptBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  try {
    const receiptId = await db.transaction(async (tx) => {
      const [order] = await tx.select().from(purchaseOrdersTable).where(and(
        eq(purchaseOrdersTable.ownerId, ownerId),
        eq(purchaseOrdersTable.id, parsed.data.purchaseOrderId),
      )).for("update").limit(1);
      if (!order || !["open", "partially_received"].includes(order.status)) {
        throw new Error("Teslimat için açık bir satın alma siparişi seçin.");
      }
      const d03 = await tx.select().from(warehousesTable).where(and(
        eq(warehousesTable.ownerId, ownerId),
        eq(warehousesTable.code, "D-03"),
        eq(warehousesTable.type, "normal"),
        ...(access.branchId ? [eq(warehousesTable.branchId, access.branchId)] : []),
      )).limit(1).then((rows) => rows[0]);
      const quarantineWarehouses = await tx.select().from(warehousesTable).where(and(
        eq(warehousesTable.ownerId, ownerId),
        eq(warehousesTable.type, "quarantine"),
        ...(access.branchId ? [eq(warehousesTable.branchId, access.branchId)] : []),
      )).orderBy(asc(warehousesTable.code));
      const quarantine = quarantineWarehouses.find((warehouse) => warehouse.code === "DP-KAR") ??
        quarantineWarehouses[0];
      if (!d03) throw new Error("D-03 Mal Kabul deposu bulunamadı. Depolar bölümünde bu kodla bir normal depo tanımlayın.");

      const itemIds = parsed.data.items.map((item) => item.purchaseOrderItemId);
      if (new Set(itemIds).size !== itemIds.length) throw new Error("Aynı sipariş satırı teslimatta bir kez yer alabilir.");
      const orderLines = await tx.select({
        item: purchaseOrderItemsTable,
        card: stockCardsTable,
      }).from(purchaseOrderItemsTable).leftJoin(
        stockCardsTable,
        and(
          eq(stockCardsTable.id, purchaseOrderItemsTable.stockCardId),
          eq(stockCardsTable.ownerId, ownerId),
        ),
      ).where(and(
        eq(purchaseOrderItemsTable.ownerId, ownerId),
        eq(purchaseOrderItemsTable.purchaseOrderId, order.id),
        inArray(purchaseOrderItemsTable.id, itemIds),
      )).for("update");
      if (orderLines.length !== itemIds.length) throw new Error("Teslimat satırlarından biri seçilen siparişe ait değil.");
      if (!quarantine && orderLines.some(({ item }) => item.itemType === "stock")) {
        throw new Error("Karantina deposu bulunamadı. Stok kalemlerinin hasarlı veya kalite bekleyen miktarlarını güvenli biçimde yönlendirmek için önce karantina deposu tanımlayın.");
      }
      const receivedRows = await tx.select({
        purchaseOrderItemId: goodsReceiptItemsTable.purchaseOrderItemId,
        quantity: sql<number>`sum(${goodsReceiptItemsTable.receivedQuantity})::float`,
      }).from(goodsReceiptItemsTable).innerJoin(
        goodsReceiptsTable,
        eq(goodsReceiptsTable.id, goodsReceiptItemsTable.goodsReceiptId),
      ).where(and(
        eq(goodsReceiptsTable.ownerId, ownerId),
        eq(goodsReceiptsTable.purchaseOrderId, order.id),
        eq(goodsReceiptsTable.status, "posted"),
      )).groupBy(goodsReceiptItemsTable.purchaseOrderItemId);
      const receivedByItem = new Map(receivedRows.map((row) => [row.purchaseOrderItemId, Number(row.quantity ?? 0)]));
      const lineMap = new Map(orderLines.map(({ item, card }) => [item.id, { item, card }]));
      for (const inputLine of parsed.data.items) {
        const line = lineMap.get(inputLine.purchaseOrderItemId);
        if (!line) throw new Error("Sipariş satırı bulunamadı.");
        const remaining = roundQuantity(line.item.orderedQuantity - (receivedByItem.get(line.item.id) ?? 0));
        if (inputLine.receivedQuantity > remaining) {
          throw new Error(`${line.card?.code ?? line.item.description ?? "Gider kalemi"} için kalan sipariş miktarı ${remaining}; fazla mal kabul yapılamaz.`);
        }
        if (inputLine.damagedQuantity > inputLine.receivedQuantity) {
          throw new Error(`${line.card?.code ?? line.item.description ?? "Gider kalemi"} için hasarlı miktar teslim alınan miktarı aşamaz.`);
        }
        if (line.item.itemType === "expense") {
          if (inputLine.traceAllocations.length) throw new Error("Stokta tutulmayan gider satırlarına lot/seri numarası eklenemez.");
          continue;
        }
        if (!line.card) throw new Error("Sipariş satırındaki stok kartı bulunamadı.");
        const tracking = line.card.trackingMode;
        const traceQuantity = roundQuantity(inputLine.traceAllocations.reduce((sum, trace) => sum + trace.quantity, 0));
        if ((tracking === "lot" || tracking === "serial") && traceQuantity !== inputLine.receivedQuantity) {
          throw new StockTraceConflictError(`${line.card.code} için lot/seri miktar toplamı teslim alınan miktarla aynı olmalıdır.`);
        }
        if (tracking !== "lot" && tracking !== "serial" && inputLine.traceAllocations.length) {
          throw new StockTraceConflictError(`${line.card.code} lot/seri takibi istemiyor; iz numarası satırlarını kaldırın.`);
        }
        const usableTrace = roundQuantity(inputLine.traceAllocations
          .filter((trace) => trace.disposition === "usable")
          .reduce((sum, trace) => sum + trace.quantity, 0));
        const damagedTrace = roundQuantity(inputLine.traceAllocations
          .filter((trace) => trace.disposition === "damaged")
          .reduce((sum, trace) => sum + trace.quantity, 0));
        if ((tracking === "lot" || tracking === "serial") &&
          (usableTrace !== inputLine.receivedQuantity - inputLine.damagedQuantity || damagedTrace !== inputLine.damagedQuantity)) {
          throw new StockTraceConflictError(`${line.card.code} için kullanılabilir ve hasarlı lot/seri miktarları kendi toplamlarıyla eşleşmelidir.`);
        }
        if (tracking === "serial" && inputLine.receivedQuantity % 1 !== 0) {
          throw new StockTraceConflictError(`${line.card.code} seri takibinde miktar tam sayı olmalıdır.`);
        }
      }

      const qualityPlanMap = new Map<string, boolean>();
      for (const { item, card } of orderLines) {
        if (item.itemType !== "stock" || !card) continue;
        if (qualityPlanMap.has(card.id)) continue;
        const plans = await tx.select({
          id: qualityControlPlansTable.id,
          stockCardId: qualityControlPlansTable.stockCardId,
        }).from(qualityControlPlansTable).where(and(
          eq(qualityControlPlansTable.ownerId, ownerId),
          eq(qualityControlPlansTable.stage, "incoming"),
          eq(qualityControlPlansTable.isActive, true),
          or(
            eq(qualityControlPlansTable.stockCardId, card.id),
            isNull(qualityControlPlansTable.stockCardId),
          ),
        ));
        const specific = plans.filter((plan) => plan.stockCardId === card.id);
        const applicable = specific.length ? specific : plans;
        if (applicable.length > 1) throw new Error(`${card.code} için birden fazla aktif Giriş kalite planı var. Tek bir planı etkin bırakın.`);
        qualityPlanMap.set(card.id, applicable.length === 1);
      }

      const receivedDate = dateOnly(parsed.data.receivedDate);
      const receiptNumber = nextNumber("GRN", receivedDate);
      const [receipt] = await tx.insert(goodsReceiptsTable).values({
        ownerId,
        purchaseOrderId: order.id,
        receiptNumber,
        deliveryNoteNumber: parsed.data.deliveryNoteNumber?.trim() || null,
        supplierInvoiceNumber: parsed.data.supplierInvoiceNumber?.trim() || null,
        receivedDate,
        receivingWarehouseId: d03.id,
        status: "posted",
        notes: parsed.data.notes?.trim() || null,
      }).returning({ id: goodsReceiptsTable.id });
      if (!receipt) throw new Error("Mal kabul kaydı oluşturulamadı.");

      for (const inputLine of parsed.data.items) {
        const { item, card } = lineMap.get(inputLine.purchaseOrderItemId)!;
        const usableQuantity = roundQuantity(inputLine.receivedQuantity - inputLine.damagedQuantity);
        if (item.itemType === "stock" && !card) throw new Error("Sipariş satırındaki stok kartı bulunamadı.");
        const needsInspection = Boolean(card && qualityPlanMap.get(card.id) === true && usableQuantity > 0);
        if (needsInspection && !quarantine) throw new Error("Kalite bekleyen miktar için karantina deposu bulunamadı.");
        const goodWarehouseId = needsInspection ? quarantine!.id : d03.id;
        const goodTrace = inputLine.traceAllocations
          .filter((trace) => trace.disposition === "usable")
          .map(({ identifier, quantity }) => ({ identifier, quantity }));
        const damagedTrace = inputLine.traceAllocations
          .filter((trace) => trace.disposition === "damaged")
          .map(({ identifier, quantity }) => ({ identifier, quantity }));
        const goodMovement = card && usableQuantity > 0
          ? await createReceiptMovement(tx, {
            ownerId,
            stockCard: card,
            warehouseId: goodWarehouseId,
            quantity: usableQuantity,
            movementDate: receivedDate,
            unitCost: item.unitCost,
            reference: `${receiptNumber} / ${order.orderNumber}`,
            notes: needsInspection ? "Giriş kalite kontrolü bekliyor." : "Satın alma siparişi mal kabulü.",
            responsibilityCenterId: item.responsibilityCenterId,
            traceAllocations: goodTrace,
          })
          : null;
        const damagedMovement = card && inputLine.damagedQuantity > 0
          ? await createReceiptMovement(tx, {
            ownerId,
            stockCard: card,
            warehouseId: quarantine!.id,
            quantity: inputLine.damagedQuantity,
            movementDate: receivedDate,
            unitCost: item.unitCost,
            reference: `${receiptNumber} / hasarlı`,
            notes: "Mal kabulde hasarlı olarak işaretlendi; karantinada tutuluyor.",
            responsibilityCenterId: item.responsibilityCenterId,
            traceAllocations: damagedTrace,
          })
          : null;
        const [receiptItem] = await tx.insert(goodsReceiptItemsTable).values({
          ownerId,
          goodsReceiptId: receipt.id,
          purchaseOrderItemId: item.id,
          stockCardId: card?.id ?? null,
          receivedQuantity: inputLine.receivedQuantity,
          damagedQuantity: inputLine.damagedQuantity,
          unitCost: item.unitCost,
          goodMovementId: goodMovement?.id ?? null,
          damagedMovementId: damagedMovement?.id ?? null,
          traceAllocations: inputLine.traceAllocations,
          inspectionStatus: needsInspection ? "pending" : "not_required",
          notes: inputLine.notes?.trim() || null,
        }).returning({ id: goodsReceiptItemsTable.id });
        if (!receiptItem) throw new Error("Mal kabul satırı kaydedilemedi.");
        if (card && !needsInspection && usableQuantity > 0) {
          await tx.insert(putawayTasksTable).values({
            ownerId,
            goodsReceiptItemId: receiptItem.id,
            stockCardId: card.id,
            sourceWarehouseId: d03.id,
            sourceLocationId: null,
            quantity: usableQuantity,
            status: "pending",
          });
        }
      }

      const allLines = await tx.select({ item: purchaseOrderItemsTable }).from(purchaseOrderItemsTable)
        .where(and(
          eq(purchaseOrderItemsTable.ownerId, ownerId),
          eq(purchaseOrderItemsTable.purchaseOrderId, order.id),
        ));
      const allReceivedRows = await tx.select({
        purchaseOrderItemId: goodsReceiptItemsTable.purchaseOrderItemId,
        quantity: sql<number>`sum(${goodsReceiptItemsTable.receivedQuantity})::float`,
      }).from(goodsReceiptItemsTable).innerJoin(
        goodsReceiptsTable,
        eq(goodsReceiptsTable.id, goodsReceiptItemsTable.goodsReceiptId),
      ).where(and(
        eq(goodsReceiptsTable.ownerId, ownerId),
        eq(goodsReceiptsTable.purchaseOrderId, order.id),
        eq(goodsReceiptsTable.status, "posted"),
      )).groupBy(goodsReceiptItemsTable.purchaseOrderItemId);
      const totals = new Map(allReceivedRows.map((row) => [row.purchaseOrderItemId, Number(row.quantity ?? 0)]));
      const complete = allLines.every(({ item: line }) => (totals.get(line.id) ?? 0) >= line.orderedQuantity);
      await tx.update(purchaseOrdersTable).set({ status: complete ? "received" : "partially_received" })
        .where(eq(purchaseOrdersTable.id, order.id));
      return receipt.id;
    });
    const rows = await db.transaction((tx) => loadGoodsReceipts(tx, ownerId, { branchId: access.branchId }));
    const receipt = rows.find((row) => row.id === receiptId);
    if (!receipt) throw new Error("Oluşturulan mal kabul kaydı okunamadı.");
    res.status(201).json(CreateGoodsReceiptResponse.parse(receipt));
  } catch (error) {
    const status = error instanceof StockTraceConflictError || error instanceof FifoCostLayerShortageError ||
      databaseCode(error) === "23505" ? 409 : 400;
    res.status(status).json({ error: errorMessage(error) });
  }
});

router.get("/putaway-tasks", async (req, res): Promise<void> => {
  const ownerId = requireUser(req, res);
  if (!ownerId) return;
  const access = await resolveProductionAccess(req, res);
  if (!access || access.ownerId !== ownerId) {
    if (access) res.status(403).json({ error: "Mal kabul kayıtları yalnız firma sahibi tarafından yönetilebilir." });
    return;
  }
  const parsed = GetPutawayTasksQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const conditions = [eq(putawayTasksTable.ownerId, ownerId)];
  if (parsed.data.status) conditions.push(eq(putawayTasksTable.status, parsed.data.status));
  if (access.branchId) conditions.push(eq(warehousesTable.branchId, access.branchId));
  const rows = await db.select({
    task: putawayTasksTable,
    receipt: goodsReceiptsTable,
    orderNumber: purchaseOrdersTable.orderNumber,
    card: {
      id: stockCardsTable.id,
      code: stockCardsTable.code,
      name: stockCardsTable.name,
      mainUnit: stockCardsTable.mainUnit,
    },
    sourceWarehouseName: sql<string>`'D-03 · Mal Kabul'`,
    targetLocationName: stockLocationsTable.name,
  }).from(putawayTasksTable)
    .innerJoin(warehousesTable, eq(warehousesTable.id, putawayTasksTable.sourceWarehouseId))
    .innerJoin(goodsReceiptItemsTable, eq(goodsReceiptItemsTable.id, putawayTasksTable.goodsReceiptItemId))
    .innerJoin(goodsReceiptsTable, eq(goodsReceiptsTable.id, goodsReceiptItemsTable.goodsReceiptId))
    .innerJoin(purchaseOrdersTable, eq(purchaseOrdersTable.id, goodsReceiptsTable.purchaseOrderId))
    .innerJoin(stockCardsTable, eq(stockCardsTable.id, goodsReceiptItemsTable.stockCardId))
    .leftJoin(stockLocationsTable, eq(stockLocationsTable.id, putawayTasksTable.targetLocationId))
    .where(and(...conditions))
    .orderBy(desc(putawayTasksTable.createdAt));
  const tasks = rows.map(({ task, receipt, orderNumber, card, sourceWarehouseName, targetLocationName }) => ({
    id: task.id,
    goodsReceiptItemId: task.goodsReceiptItemId,
    receiptNumber: receipt.receiptNumber,
    purchaseOrderNumber: orderNumber,
    stockCardId: card.id,
    stockCode: card.code,
    stockName: card.name,
    mainUnit: card.mainUnit,
    sourceWarehouseId: task.sourceWarehouseId,
    sourceWarehouseName,
    quantity: task.quantity,
    status: task.status,
    targetWarehouseId: task.targetWarehouseId,
    targetLocationId: task.targetLocationId,
    targetLocationName: targetLocationName ?? null,
    createdAt: task.createdAt,
    completedAt: task.completedAt,
  }));
  res.json(GetPutawayTasksResponse.parse(tasks));
});

router.post("/putaway-tasks/:id/complete", async (req, res): Promise<void> => {
  const ownerId = requireUser(req, res);
  if (!ownerId) return;
  const access = await resolveProductionAccess(req, res);
  if (!access || access.ownerId !== ownerId) {
    if (access) res.status(403).json({ error: "Rafa yerleştirme yalnız firma sahibi tarafından yönetilebilir." });
    return;
  }
  const params = CompletePutawayTaskParams.safeParse(req.params);
  const parsed = CompletePutawayTaskBody.safeParse(req.body);
  if (!params.success || !parsed.success) {
    res.status(400).json({ error: params.success ? parsed.error?.message : params.error.message });
    return;
  }
  try {
    const task = await db.transaction(async (tx) => {
      const [putaway] = await tx.select().from(putawayTasksTable).where(and(
        eq(putawayTasksTable.ownerId, ownerId),
        eq(putawayTasksTable.id, params.data.id),
      )).for("update").limit(1);
      if (!putaway || putaway.status !== "pending") throw new Error("Bekleyen yerleştirme görevi bulunamadı.");
      const [source] = await tx.select().from(warehousesTable).where(and(
        eq(warehousesTable.ownerId, ownerId),
        eq(warehousesTable.id, putaway.sourceWarehouseId),
        eq(warehousesTable.type, "normal"),
        ...(access.branchId ? [eq(warehousesTable.branchId, access.branchId)] : []),
      )).limit(1);
      const [target] = await tx.select().from(warehousesTable).where(and(
        eq(warehousesTable.ownerId, ownerId),
        eq(warehousesTable.id, parsed.data.targetWarehouseId),
        eq(warehousesTable.type, "normal"),
        ...(access.branchId ? [eq(warehousesTable.branchId, access.branchId)] : []),
      )).limit(1);
      if (!source || !target) throw new Error("Kaynak veya hedef depo bulunamadı; karantina/hurda deposuna yerleştirme yapılamaz.");
      if (source.id === target.id) throw new Error("Yerleştirme hedefi kaynak depodan farklı olmalıdır.");
      if (parsed.data.targetLocationId) {
        const [location] = await tx.select({ id: stockLocationsTable.id }).from(stockLocationsTable).where(and(
          eq(stockLocationsTable.ownerId, ownerId),
          eq(stockLocationsTable.warehouseId, target.id),
          eq(stockLocationsTable.id, parsed.data.targetLocationId),
          eq(stockLocationsTable.isActive, "active"),
        )).limit(1);
        if (!location) throw new Error("Seçilen raf bu depoda bulunamadı veya pasif.");
      }
      const [item] = await tx.select({
        card: stockCardsTable,
        receiptItem: goodsReceiptItemsTable,
        orderLine: {
          responsibilityCenterId: purchaseOrderItemsTable.responsibilityCenterId,
        },
      }).from(goodsReceiptItemsTable).innerJoin(
        stockCardsTable,
        eq(stockCardsTable.id, goodsReceiptItemsTable.stockCardId),
      ).innerJoin(
        purchaseOrderItemsTable,
        and(
          eq(purchaseOrderItemsTable.id, goodsReceiptItemsTable.purchaseOrderItemId),
          eq(purchaseOrderItemsTable.ownerId, ownerId),
        ),
      ).where(and(
        eq(goodsReceiptItemsTable.ownerId, ownerId),
        eq(goodsReceiptItemsTable.id, putaway.goodsReceiptItemId),
      )).limit(1);
      if (!item) throw new Error("Mal kabul satırı bulunamadı.");
      const [receipt] = await tx.select().from(goodsReceiptsTable).where(and(
        eq(goodsReceiptsTable.ownerId, ownerId),
        eq(goodsReceiptsTable.id, item.receiptItem.goodsReceiptId),
      )).limit(1);
      if (!receipt || item.receiptItem.inspectionStatus === "pending") {
        throw new Error("Giriş kalite kontrolü tamamlanmadan ürün rafa yerleştirilemez.");
      }
      await ensureStockCostInitialized(tx, ownerId, item.card, source.id);
      await ensureStockCostInitialized(tx, ownerId, item.card, target.id);
      const [movement] = await tx.insert(stockMovementsTable).values({
        ownerId,
        stockCardId: item.card.id,
        movementType: "transfer",
        warehouseId: source.id,
        targetWarehouseId: target.id,
        locationId: putaway.sourceLocationId,
        targetLocationId: parsed.data.targetLocationId,
        quantity: putaway.quantity,
        movementDate: dateOnly(new Date()),
        notes: `Mal kabul yerleştirme · ${receipt.receiptNumber}`,
        stockCountId: null,
        receiptSource: null,
        sourceReference: receipt.receiptNumber,
        responsibilityCenterId: item.orderLine.responsibilityCenterId,
        unitCost: null,
        totalCost: null,
      }).returning();
      if (!movement) throw new Error("Yerleştirme stok hareketi oluşturulamadı.");
      const cost = await consumeStockFifo(tx, {
        ownerId,
        stockCardId: item.card.id,
        warehouseId: source.id,
        movementId: movement.id,
        quantity: putaway.quantity,
        targetWarehouseId: target.id,
      });
      await tx.update(stockMovementsTable).set({
        unitCost: cost.unitCost,
        totalCost: cost.totalCost,
      }).where(eq(stockMovementsTable.id, movement.id));
      await recordStockTraceAllocations(tx, {
        ownerId,
        stockCardId: item.card.id,
        movement,
      });
      const [updated] = await tx.update(putawayTasksTable).set({
        targetWarehouseId: target.id,
        targetLocationId: parsed.data.targetLocationId,
        status: "completed",
        completedAt: new Date(),
      }).where(and(
        eq(putawayTasksTable.ownerId, ownerId),
        eq(putawayTasksTable.id, putaway.id),
      )).returning();
      return updated;
    });
    const [receiptItem] = await db.select().from(goodsReceiptItemsTable).where(and(
      eq(goodsReceiptItemsTable.ownerId, ownerId),
      eq(goodsReceiptItemsTable.id, task.goodsReceiptItemId),
    )).limit(1);
    const [receipt] = receiptItem ? await db.select().from(goodsReceiptsTable)
      .where(eq(goodsReceiptsTable.id, receiptItem.goodsReceiptId)).limit(1) : [];
    const [order] = receipt ? await db.select().from(purchaseOrdersTable)
      .where(eq(purchaseOrdersTable.id, receipt.purchaseOrderId)).limit(1) : [];
    const [card] = receiptItem?.stockCardId ? await db.select().from(stockCardsTable)
      .where(eq(stockCardsTable.id, receiptItem.stockCardId)).limit(1) : [];
    const [source] = await db.select().from(warehousesTable)
      .where(eq(warehousesTable.id, task.sourceWarehouseId)).limit(1);
    const [target] = await db.select().from(warehousesTable)
      .where(eq(warehousesTable.id, task.targetWarehouseId!)).limit(1);
    const [location] = task.targetLocationId
      ? await db.select().from(stockLocationsTable).where(eq(stockLocationsTable.id, task.targetLocationId)).limit(1)
      : [];
    if (!receipt || !order || !card || !source || !target) throw new Error("Tamamlanan yerleştirme kaydı okunamadı.");
    res.json(CompletePutawayTaskResponse.parse({
      id: task.id,
      goodsReceiptItemId: task.goodsReceiptItemId,
      receiptNumber: receipt.receiptNumber,
      purchaseOrderNumber: order.orderNumber,
      stockCardId: card.id,
      stockCode: card.code,
      stockName: card.name,
      mainUnit: card.mainUnit,
      sourceWarehouseId: task.sourceWarehouseId,
      sourceWarehouseName: source.name,
      quantity: task.quantity,
      status: task.status,
      targetWarehouseId: task.targetWarehouseId,
      targetLocationId: task.targetLocationId,
      targetLocationName: location?.name ?? null,
      createdAt: task.createdAt,
      completedAt: task.completedAt,
    }));
  } catch (error) {
    const status = error instanceof StockTraceConflictError || error instanceof FifoCostLayerShortageError ? 409 : 400;
    res.status(status).json({ error: errorMessage(error) });
  }
});

export default router;
