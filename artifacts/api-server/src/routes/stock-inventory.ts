import { and, asc, desc, eq, ilike, inArray, isNull, or, sql, type SQLWrapper } from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  CreateStockCountBody,
  CreateStockCountResponse,
  CreateStockMovementBody,
  CreateStockMovementResponse,
  CreateWorkOrderMaterialConsumptionBody,
  CreateWorkOrderMaterialConsumptionParams,
  CreateWorkOrderMaterialConsumptionResponse,
  DeleteStockMovementParams,
  DeleteStockMovementResponse,
  GetStockBalancesQueryParams,
  GetStockBalancesResponse,
  GetStockCountsQueryParams,
  GetStockCountsResponse,
  GetStockMovementsQueryParams,
  GetStockMovementsResponse,
  GetStockLocationBalancesQueryParams,
  GetStockLocationBalancesResponse,
  GetWorkOrderMaterialConsumptionsParams,
  GetWorkOrderMaterialConsumptionsResponse,
  UpdateStockMovementBody,
  UpdateStockMovementParams,
  UpdateStockMovementResponse,
} from "@workspace/api-zod";
import {
  db,
  goodsReceiptItemsTable,
  putawayTasksTable,
  stockCardsTable,
  workOrderMaterialConsumptionsTable,
  workOrdersTable,
  stockCountItemsTable,
  stockCountsTable,
  stockCostInitializationsTable,
  stockCostLayersTable,
  stockMovementCostAllocationsTable,
  stockMovementTraceAllocationsTable,
  stockMovementsTable,
  stockLocationsTable,
  stockTraceIdentitiesTable,
  stockWarehouseSettingsTable,
  warehousesTable,
  qualityControlPlansTable,
} from "@workspace/db";
import { requireUser } from "../lib/requireUser";
import {
  requireAnyProductionMenuPermission,
  requireProductionMenuPermission,
  requireProductionPermission,
  resolveProductionAccess,
} from "../lib/productionAccess";
import { selectRequiredFinalQualityPlan } from "../lib/requiredFinalQualityPlan";
import { findUninspectedFinalProductionCards } from "../lib/qualityProductionRelease";
import {
  addStockCostLayer,
  consumeStockFifo,
  ensureStockCostInitialized,
  FifoCostLayerShortageError,
  LegacyNegativeStockError,
  roundStockCost,
} from "../lib/stockFifo";
import { calculateAverageFifoUnitCost } from "../lib/stockFifoMath";
import {
  getStockTraceBalances,
  recordStockTraceAllocations,
  StockTraceConflictError,
} from "../lib/stock-trace-allocations";
import {
  areStockWarehousesAccessible,
  resolveStockAccess,
  warehouseBranchFilter,
} from "../lib/stockBranchScope";
import {
  movementDeltaAtLocation,
  movementEditBlockReason,
} from "../lib/stockMovementMutationPolicy";
import { workOrderStockReceiptReference } from "../lib/workOrderStockReceipt";

const router: IRouter = Router();

function normalizeScannerSearch(value: string) {
  return value.trim().normalize("NFKC").replace(/[*‐‑‒–—−]/g, "-").toUpperCase();
}

function scannerNormalized(column: SQLWrapper) {
  return sql`translate(upper(${column}), '*‐‑‒–—−', '-------')`;
}
type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type MovementRow = typeof stockMovementsTable.$inferSelect;

function dbCode(error: unknown): string | null {
  return typeof error === "object" && error !== null && "code" in error &&
    typeof error.code === "string"
    ? error.code
    : null;
}

function dateOnly(value: Date | string): string {
  return value instanceof Date ? value.toISOString().slice(0, 10) : value.slice(0, 10);
}

function roundQuantity(value: number): number {
  return Math.round((value + Number.EPSILON) * 10_000) / 10_000;
}

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function balanceKey(stockCardId: string, warehouseId: string): string {
  return `${stockCardId}:${warehouseId}`;
}

function balancesFromRows(rows: MovementRow[], warehouseFilter?: string): Map<string, number> {
  const balances = new Map<string, number>();
  const add = (cardId: string, warehouseId: string, delta: number) => {
    if (warehouseFilter && warehouseFilter !== warehouseId) return;
    const key = balanceKey(cardId, warehouseId);
    balances.set(key, (balances.get(key) ?? 0) + delta);
  };

  for (const movement of rows) {
    if (movement.movementType === "receipt") {
      add(movement.stockCardId, movement.warehouseId, movement.quantity);
    } else if (movement.movementType === "issue") {
      add(movement.stockCardId, movement.warehouseId, -movement.quantity);
    } else if (movement.movementType === "transfer") {
      add(movement.stockCardId, movement.warehouseId, -movement.quantity);
      if (movement.targetWarehouseId) {
        add(movement.stockCardId, movement.targetWarehouseId, movement.quantity);
      }
    } else {
      add(movement.stockCardId, movement.warehouseId, movement.quantity);
    }
  }

  for (const [key, value] of balances) balances.set(key, roundQuantity(value));
  return balances;
}

async function readBalances(
  tx: Transaction,
  ownerId: string,
  stockCardIds: string[],
  warehouseId: string,
): Promise<Map<string, number>> {
  if (stockCardIds.length === 0) return new Map();
  const movements = await tx
    .select()
    .from(stockMovementsTable)
    .where(and(
      eq(stockMovementsTable.ownerId, ownerId),
      inArray(stockMovementsTable.stockCardId, stockCardIds),
      or(
        eq(stockMovementsTable.warehouseId, warehouseId),
        eq(stockMovementsTable.targetWarehouseId, warehouseId),
      ),
    ));
  return balancesFromRows(movements, warehouseId);
}

function locationBalanceKey(stockCardId: string, locationId: string | null): string {
  return `${stockCardId}:${locationId ?? "unassigned"}`;
}

async function readLocationBalances(
  tx: Transaction,
  ownerId: string,
  stockCardIds: string[],
  warehouseId: string,
  locationId: string | null,
): Promise<Map<string, number>> {
  if (stockCardIds.length === 0) return new Map();
  const rows = await tx.select().from(stockMovementsTable).where(and(
    eq(stockMovementsTable.ownerId, ownerId),
    inArray(stockMovementsTable.stockCardId, stockCardIds),
    or(
      eq(stockMovementsTable.warehouseId, warehouseId),
      eq(stockMovementsTable.targetWarehouseId, warehouseId),
    ),
  ));
  const balances = new Map<string, number>();
  const add = (cardId: string, location: string | null, delta: number) => {
    if (location !== locationId) return;
    const key = locationBalanceKey(cardId, location);
    balances.set(key, (balances.get(key) ?? 0) + delta);
  };
  for (const row of rows) {
    if (row.movementType === "receipt") {
      if (row.warehouseId === warehouseId) add(row.stockCardId, row.locationId, row.quantity);
    } else if (row.movementType === "issue") {
      if (row.warehouseId === warehouseId) add(row.stockCardId, row.locationId, -row.quantity);
    } else if (row.movementType === "transfer") {
      if (row.warehouseId === warehouseId) add(row.stockCardId, row.locationId, -row.quantity);
      if (row.targetWarehouseId === warehouseId) add(row.stockCardId, row.targetLocationId, row.quantity);
    } else if (row.warehouseId === warehouseId) {
      add(row.stockCardId, row.locationId, row.quantity);
    }
  }
  for (const [key, value] of balances) balances.set(key, roundQuantity(value));
  return balances;
}

function publicMovement(
  row: MovementRow,
  traceAllocations: Array<{ identifier: string; quantity: number }> = [],
) {
  const { ownerId: _ownerId, ...movement } = row;
  return {
    ...movement,
    movementDate: dateOnly(row.movementDate),
    createdAt: row.createdAt.toISOString(),
    traceAllocations,
  };
}

async function removalWouldMakeNegative(
  tx: Transaction,
  ownerId: string,
  movement: MovementRow,
): Promise<boolean> {
  const affectedLocations = [
    { warehouseId: movement.warehouseId, locationId: movement.locationId },
    ...(movement.movementType === "transfer" && movement.targetWarehouseId
      ? [{ warehouseId: movement.targetWarehouseId, locationId: movement.targetLocationId }]
      : []),
  ];
  for (const location of affectedLocations) {
    const balances = await readLocationBalances(
      tx,
      ownerId,
      [movement.stockCardId],
      location.warehouseId,
      location.locationId,
    );
    const current = balances.get(locationBalanceKey(movement.stockCardId, location.locationId)) ?? 0;
    const afterRemoval = roundQuantity(
      current - movementDeltaAtLocation(
        movement,
        movement.stockCardId,
        location.warehouseId,
        location.locationId,
      ),
    );
    if (afterRemoval < -0.0001) return true;
  }
  return false;
}

async function hasPurchasingLink(
  tx: Transaction,
  ownerId: string,
  movementId: string,
): Promise<boolean> {
  const [receiptItem] = await tx.select({ id: goodsReceiptItemsTable.id })
    .from(goodsReceiptItemsTable)
    .where(and(
      eq(goodsReceiptItemsTable.ownerId, ownerId),
      or(
        eq(goodsReceiptItemsTable.goodMovementId, movementId),
        eq(goodsReceiptItemsTable.damagedMovementId, movementId),
      ),
    ))
    .limit(1);
  if (receiptItem) return true;

  const [putawayTask] = await tx.select({ id: putawayTasksTable.id })
    .from(putawayTasksTable)
    .where(and(
      eq(putawayTasksTable.ownerId, ownerId),
      eq(putawayTasksTable.movementId, movementId),
    ))
    .limit(1);
  return Boolean(putawayTask);
}

async function isLatestMovementForCard(
  tx: Transaction,
  ownerId: string,
  stockCardId: string,
  movementId: string,
): Promise<boolean> {
  const [latest] = await tx.select({ id: stockMovementsTable.id })
    .from(stockMovementsTable)
    .where(and(
      eq(stockMovementsTable.ownerId, ownerId),
      eq(stockMovementsTable.stockCardId, stockCardId),
    ))
    .orderBy(desc(stockMovementsTable.createdAt), desc(stockMovementsTable.id))
    .limit(1);
  return latest?.id === movementId;
}

async function reverseMovementFifo(
  tx: Transaction,
  ownerId: string,
  movement: MovementRow,
): Promise<boolean> {
  const allocations = await tx.select().from(stockMovementCostAllocationsTable)
    .where(and(
      eq(stockMovementCostAllocationsTable.ownerId, ownerId),
      eq(stockMovementCostAllocationsTable.movementId, movement.id),
    ))
    .for("update");

  const allocationLayers = allocations.length
    ? await tx.select().from(stockCostLayersTable)
      .where(and(
        eq(stockCostLayersTable.ownerId, ownerId),
        inArray(stockCostLayersTable.id, [...new Set(allocations.map((allocation) => allocation.costLayerId))]),
      ))
      .for("update")
    : [];
  const allocationLayerById = new Map(allocationLayers.map((layer) => [layer.id, layer]));
  for (const allocation of allocations) {
    const layer = allocationLayerById.get(allocation.costLayerId);
    if (!layer || layer.remainingQuantity + allocation.quantity > layer.originalQuantity + 0.0001) {
      return false;
    }
  }

  const movementLayers = await tx.select().from(stockCostLayersTable)
    .where(and(
      eq(stockCostLayersTable.ownerId, ownerId),
      eq(stockCostLayersTable.sourceMovementId, movement.id),
    ))
    .for("update");
  if (
    (movement.movementType === "receipt" && movementLayers.length !== 1) ||
    (movement.movementType === "issue" && allocations.length === 0) ||
    (movement.movementType === "transfer" && movementLayers.length !== allocations.length)
  ) {
    return false;
  }
  for (const layer of movementLayers) {
    const [dependentAllocation] = await tx.select({ id: stockMovementCostAllocationsTable.id })
      .from(stockMovementCostAllocationsTable)
      .where(and(
        eq(stockMovementCostAllocationsTable.ownerId, ownerId),
        eq(stockMovementCostAllocationsTable.costLayerId, layer.id),
      ))
      .limit(1);
    const [dependentLayer] = await tx.select({ id: stockCostLayersTable.id })
      .from(stockCostLayersTable)
      .where(and(
        eq(stockCostLayersTable.ownerId, ownerId),
        eq(stockCostLayersTable.sourceLayerId, layer.id),
      ))
      .limit(1);
    if (
      dependentAllocation ||
      dependentLayer ||
      Math.abs(layer.remainingQuantity - layer.originalQuantity) > 0.0001
    ) {
      return false;
    }
  }

  for (const allocation of allocations) {
    const layer = allocationLayerById.get(allocation.costLayerId)!;
    await tx.update(stockCostLayersTable)
      .set({ remainingQuantity: roundQuantity(layer.remainingQuantity + allocation.quantity) })
      .where(eq(stockCostLayersTable.id, layer.id));
  }
  await tx.delete(stockMovementCostAllocationsTable).where(and(
    eq(stockMovementCostAllocationsTable.ownerId, ownerId),
    eq(stockMovementCostAllocationsTable.movementId, movement.id),
  ));
  if (movementLayers.length) {
    await tx.delete(stockCostLayersTable).where(and(
      eq(stockCostLayersTable.ownerId, ownerId),
      inArray(stockCostLayersTable.id, movementLayers.map((layer) => layer.id)),
    ));
  }
  return true;
}

router.get("/stock-balances", async (req, res): Promise<void> => {
  const access = await resolveStockAccess(req, res, "read", "view");
  if (!access) return;
  const userId = access.ownerId;
  const query = GetStockBalancesQueryParams.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ error: query.error.message });
    return;
  }

  const cardFilters = [eq(stockCardsTable.ownerId, userId)];
  if (query.data.search?.trim()) {
    const rawTerm = `%${query.data.search.trim()}%`;
    const scannerTerm = `%${normalizeScannerSearch(query.data.search)}%`;
    cardFilters.push(or(
      ilike(scannerNormalized(stockCardsTable.code), scannerTerm),
      ilike(stockCardsTable.name, rawTerm),
      ilike(scannerNormalized(stockCardsTable.barcode), scannerTerm),
      ilike(stockCardsTable.oemReference, rawTerm),
    )!);
  }
  const cards = await db.select().from(stockCardsTable).where(and(...cardFilters));
  const branchFilter = warehouseBranchFilter(access);
  const warehouses = await db.select().from(warehousesTable).where(and(
    eq(warehousesTable.ownerId, userId),
    ...(query.data.warehouseId ? [eq(warehousesTable.id, query.data.warehouseId)] : []),
    ...(branchFilter ? [branchFilter] : []),
  ));
  if (!cards.length || !warehouses.length) {
    res.json(GetStockBalancesResponse.parse([]));
    return;
  }

  const movements = await db.select().from(stockMovementsTable)
    .where(eq(stockMovementsTable.ownerId, userId));
  const balances = balancesFromRows(movements, query.data.warehouseId);
  const cardIds = new Set(cards.map((card) => card.id));
  const warehouseIds = new Set(warehouses.map((warehouse) => warehouse.id));
  const nonzeroPairs = [...balances.entries()].filter(([key, quantity]) => {
    const [cardId, warehouseId] = key.split(":");
    return quantity !== 0 && cardIds.has(cardId!) && warehouseIds.has(warehouseId!);
  });
  const settings = await db.select().from(stockWarehouseSettingsTable).where(and(
    eq(stockWarehouseSettingsTable.ownerId, userId),
    inArray(stockWarehouseSettingsTable.stockCardId, cards.map((card) => card.id)),
    inArray(stockWarehouseSettingsTable.warehouseId, warehouses.map((warehouse) => warehouse.id)),
  ));
  const settingByPair = new Map(settings.map((item) => [
    balanceKey(item.stockCardId, item.warehouseId),
    item,
  ]));
  const cardById = new Map(cards.map((card) => [card.id, card]));
  const warehouseById = new Map(warehouses.map((warehouse) => [warehouse.id, warehouse]));
  const pairQuantities = new Map(nonzeroPairs);
  for (const card of cards) {
    for (const warehouse of warehouses) {
      const key = balanceKey(card.id, warehouse.id);
      const setting = settingByPair.get(key);
      const quantity = balances.get(key) ?? 0;
      const minimumQuantity = setting?.minimumQuantity ?? card.minimumQuantity;
      if (quantity !== 0 || minimumQuantity > 0) pairQuantities.set(key, quantity);
    }
  }
  const visiblePairs = [...pairQuantities.entries()];
  if (!visiblePairs.length) {
    res.json(GetStockBalancesResponse.parse([]));
    return;
  }
  const pairCardIds = [...new Set(visiblePairs.map(([key]) => key.split(":")[0]!))];
  const pairWarehouseIds = [...new Set(visiblePairs.map(([key]) => key.split(":")[1]!))];
  const [costLayers, initializedPairs] = await Promise.all([
    db.select().from(stockCostLayersTable).where(and(
      eq(stockCostLayersTable.ownerId, userId),
      inArray(stockCostLayersTable.stockCardId, pairCardIds),
      inArray(stockCostLayersTable.warehouseId, pairWarehouseIds),
    )),
    db.select().from(stockCostInitializationsTable).where(and(
      eq(stockCostInitializationsTable.ownerId, userId),
      inArray(stockCostInitializationsTable.stockCardId, pairCardIds),
      inArray(stockCostInitializationsTable.warehouseId, pairWarehouseIds),
    )),
  ]);
  const initialized = new Set(initializedPairs.map((item) => balanceKey(item.stockCardId, item.warehouseId)));
  const layerTotals = new Map<string, { value: number; openingQuantity: number }>();
  for (const layer of costLayers) {
    const key = balanceKey(layer.stockCardId, layer.warehouseId);
    const current = layerTotals.get(key) ?? { value: 0, openingQuantity: 0 };
    current.value += layer.remainingQuantity * layer.unitCost;
    if (layer.layerType === "opening") current.openingQuantity += layer.remainingQuantity;
    layerTotals.set(key, current);
  }
  const body = visiblePairs.flatMap(([key, quantity]) => {
    const [stockCardId, warehouseId] = key.split(":") as [string, string];
    const card = cardById.get(stockCardId);
    const warehouse = warehouseById.get(warehouseId);
    if (!card || !warehouse) return [];
    const setting = settingByPair.get(key);
    const layerTotal = layerTotals.get(key) ?? { value: 0, openingQuantity: 0 };
    const usesOpeningEstimate = !initialized.has(key) && quantity > 0;
    const inventoryValue = roundMoney(
      layerTotal.value + (usesOpeningEstimate ? quantity * card.purchasePrice : 0),
    );
    return [{
      stockCardId: card.id,
      stockCode: card.code,
      stockName: card.name,
      mainUnit: card.mainUnit,
      productKind: card.productKind,
      trackingMode: card.trackingMode,
      warehouseId: warehouse.id,
      warehouseCode: warehouse.code,
      warehouseName: warehouse.name,
      quantity,
      inventoryValue,
      averageUnitCost: quantity > 0 ? roundStockCost(inventoryValue / quantity) : null,
      valuationIsEstimated: usesOpeningEstimate || layerTotal.openingQuantity > 0,
      minimumQuantity: setting?.minimumQuantity ?? card.minimumQuantity,
      reorderQuantity: setting?.reorderQuantity ?? null,
      maximumQuantity: setting?.maximumQuantity ?? null,
    }];
  });
  res.json(GetStockBalancesResponse.parse(body));
});

router.get("/stock-location-balances", async (req, res): Promise<void> => {
  const access = await resolveStockAccess(req, res, "read", "view");
  if (!access) return;
  const userId = access.ownerId;
  const query = GetStockLocationBalancesQueryParams.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ error: query.error.message });
    return;
  }
  const cardFilters = [eq(stockCardsTable.ownerId, userId)];
  if (query.data.search?.trim()) {
    const rawTerm = `%${query.data.search.trim()}%`;
    const scannerTerm = `%${normalizeScannerSearch(query.data.search)}%`;
    cardFilters.push(or(
      ilike(scannerNormalized(stockCardsTable.code), scannerTerm),
      ilike(stockCardsTable.name, rawTerm),
      ilike(scannerNormalized(stockCardsTable.barcode), scannerTerm),
      ilike(stockCardsTable.oemReference, rawTerm),
    )!);
  }
  const branchFilter = warehouseBranchFilter(access);
  const [cards, warehouses, locations, movements] = await Promise.all([
    db.select().from(stockCardsTable).where(and(...cardFilters)),
    db.select().from(warehousesTable).where(and(
      eq(warehousesTable.ownerId, userId),
      ...(query.data.warehouseId ? [eq(warehousesTable.id, query.data.warehouseId)] : []),
      ...(branchFilter ? [branchFilter] : []),
    )),
    db.select().from(stockLocationsTable).where(and(
      eq(stockLocationsTable.ownerId, userId),
      ...(query.data.warehouseId ? [eq(stockLocationsTable.warehouseId, query.data.warehouseId)] : []),
    )),
    db.select().from(stockMovementsTable).where(eq(stockMovementsTable.ownerId, userId)),
  ]);
  if (!cards.length || !warehouses.length) {
    res.json(GetStockLocationBalancesResponse.parse([]));
    return;
  }
  const cardById = new Map(cards.map((card) => [card.id, card]));
  const warehouseById = new Map(warehouses.map((warehouse) => [warehouse.id, warehouse]));
  const locationById = new Map(locations.map((location) => [location.id, location]));
  const quantities = new Map<string, number>();
  const add = (cardId: string, warehouseId: string, locationId: string | null, delta: number) => {
    const key = `${cardId}:${warehouseId}:${locationId ?? "unassigned"}`;
    quantities.set(key, (quantities.get(key) ?? 0) + delta);
  };
  for (const movement of movements) {
    if (movement.movementType === "receipt") {
      add(movement.stockCardId, movement.warehouseId, movement.locationId, movement.quantity);
    } else if (movement.movementType === "issue") {
      add(movement.stockCardId, movement.warehouseId, movement.locationId, -movement.quantity);
    } else if (movement.movementType === "transfer") {
      add(movement.stockCardId, movement.warehouseId, movement.locationId, -movement.quantity);
      if (movement.targetWarehouseId) {
        add(movement.stockCardId, movement.targetWarehouseId, movement.targetLocationId, movement.quantity);
      }
    } else {
      add(movement.stockCardId, movement.warehouseId, movement.locationId, movement.quantity);
    }
  }
  const rows = [...quantities.entries()].flatMap(([key, rawQuantity]) => {
    const [stockCardId, warehouseId, locationToken] = key.split(":");
    const card = cardById.get(stockCardId!);
    const warehouse = warehouseById.get(warehouseId!);
    if (!card || !warehouse || rawQuantity === 0) return [];
    const locationId = locationToken === "unassigned" ? null : locationToken!;
    const location = locationId ? locationById.get(locationId) : undefined;
    return [{
      stockCardId: card.id,
      stockCode: card.code,
      stockName: card.name,
      mainUnit: card.mainUnit,
      warehouseId: warehouse.id,
      warehouseCode: warehouse.code,
      warehouseName: warehouse.name,
      locationId,
      locationCode: location?.code ?? null,
      locationName: location?.name ?? "Rafı belirlenmemiş",
      quantity: roundQuantity(rawQuantity),
    }];
  }).sort((a, b) =>
    a.warehouseCode.localeCompare(b.warehouseCode, "tr") ||
    (a.locationCode ?? "~~~~").localeCompare(b.locationCode ?? "~~~~", "tr") ||
    a.stockCode.localeCompare(b.stockCode, "tr"),
  );
  res.json(GetStockLocationBalancesResponse.parse(rows));
});

router.get("/stock-movements", async (req, res): Promise<void> => {
  const access = await resolveStockAccess(req, res, "read", "view");
  if (!access) return;
  const userId = access.ownerId;
  const query = GetStockMovementsQueryParams.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ error: query.error.message });
    return;
  }

  const filters = [eq(stockMovementsTable.ownerId, userId)];
  if (access.branchId) {
    const scopedWarehouses = await db.select({ id: warehousesTable.id }).from(warehousesTable)
      .where(and(
        eq(warehousesTable.ownerId, userId),
        eq(warehousesTable.branchId, access.branchId),
      ));
    const scopedIds = scopedWarehouses.map((warehouse) => warehouse.id);
    if (!scopedIds.length) {
      res.json(GetStockMovementsResponse.parse([]));
      return;
    }
    filters.push(or(
      inArray(stockMovementsTable.warehouseId, scopedIds),
      inArray(stockMovementsTable.targetWarehouseId, scopedIds),
    )!);
  }
  if (query.data.stockCardId) {
    filters.push(eq(stockMovementsTable.stockCardId, query.data.stockCardId));
  }
  if (query.data.warehouseId) {
    filters.push(or(
      eq(stockMovementsTable.warehouseId, query.data.warehouseId),
      eq(stockMovementsTable.targetWarehouseId, query.data.warehouseId),
    )!);
  }
  const rows = await db.select().from(stockMovementsTable)
    .where(and(...filters))
    .orderBy(desc(stockMovementsTable.movementDate), desc(stockMovementsTable.createdAt));
  const locationIds = [...new Set(rows.flatMap((row) => [
    ...(row.locationId ? [row.locationId] : []),
    ...(row.targetLocationId ? [row.targetLocationId] : []),
  ]))];
  const locations = locationIds.length
    ? await db.select({ id: stockLocationsTable.id, name: stockLocationsTable.name })
      .from(stockLocationsTable)
      .where(and(eq(stockLocationsTable.ownerId, userId), inArray(stockLocationsTable.id, locationIds)))
    : [];
  const locationById = new Map(locations.map((location) => [location.id, location.name]));
  const traceRows = rows.length
    ? await db.select({
      movementId: stockMovementTraceAllocationsTable.movementId,
      identifier: stockTraceIdentitiesTable.identifier,
      quantity: stockMovementTraceAllocationsTable.quantity,
    }).from(stockMovementTraceAllocationsTable)
      .innerJoin(
        stockTraceIdentitiesTable,
        eq(stockTraceIdentitiesTable.id, stockMovementTraceAllocationsTable.traceIdentityId),
      )
      .where(and(
        eq(stockMovementTraceAllocationsTable.ownerId, userId),
        inArray(stockMovementTraceAllocationsTable.movementId, rows.map((row) => row.id)),
      ))
      .orderBy(asc(stockMovementTraceAllocationsTable.createdAt), asc(stockTraceIdentitiesTable.identifier))
    : [];
  const tracesByMovement = new Map<string, Array<{ identifier: string; quantity: number }>>();
  for (const trace of traceRows) {
    const current = tracesByMovement.get(trace.movementId) ?? [];
    current.push({ identifier: trace.identifier, quantity: trace.quantity });
    tracesByMovement.set(trace.movementId, current);
  }
  res.json(GetStockMovementsResponse.parse(rows.map((row) => ({
    ...publicMovement(row, tracesByMovement.get(row.id) ?? []),
    locationName: row.locationId ? locationById.get(row.locationId) ?? "Bilinmeyen raf" : "Rafı belirlenmemiş",
    targetLocationName: row.targetLocationId ? locationById.get(row.targetLocationId) ?? "Bilinmeyen raf" : "Rafı belirlenmemiş",
  }))));
});

router.post("/stock-movements", async (req, res, next): Promise<void> => {
  const access = await resolveStockAccess(req, res, "execute", "edit");
  if (!access) return;
  const userId = access.ownerId;
  const parsed = CreateStockMovementBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { movementType, stockCardId, warehouseId, quantity } = parsed.data;
  const targetWarehouseId = parsed.data.targetWarehouseId ?? null;
  if (!(await areStockWarehousesAccessible(access, [warehouseId, ...(targetWarehouseId ? [targetWarehouseId] : [])]))) {
    res.status(403).json({ error: "Hareket yalnız seçili şubeye bağlı depolarda kaydedilebilir." });
    return;
  }
  const locationId = parsed.data.locationId ?? null;
  const targetLocationId = parsed.data.targetLocationId ?? null;
  const receiptSource = parsed.data.receiptSource ?? null;
  const sourceReference = parsed.data.sourceReference?.trim() || null;
  const unitCost = parsed.data.unitCost ?? null;
  if (
    movementType === "receipt" &&
    (!receiptSource || unitCost === null)
  ) {
    res.status(400).json({ error: "Stok girişi için kaynak türü ve birim maliyet girin." });
    return;
  }
  if (
    movementType !== "receipt" &&
    (receiptSource !== null || sourceReference !== null || unitCost !== null)
  ) {
    res.status(400).json({ error: "Kaynak ve birim maliyet bilgileri yalnız stok girişinde kullanılabilir." });
    return;
  }
  if (movementType === "transfer" && !targetWarehouseId) {
    res.status(400).json({ error: "Depolar arası transfer için hedef depo seçin." });
    return;
  }
  if (movementType !== "transfer" && targetWarehouseId) {
    res.status(400).json({ error: "Hedef depo yalnız transfer hareketinde kullanılabilir." });
    return;
  }
  if (movementType !== "transfer" && targetLocationId) {
    res.status(400).json({ error: "Hedef raf yalnız transfer hareketinde kullanılabilir." });
    return;
  }
  if (movementType === "transfer" && targetWarehouseId === warehouseId && locationId === targetLocationId) {
    res.status(400).json({ error: "Raf transferinde kaynak ve hedef raf farklı olmalıdır." });
    return;
  }

  try {
    const result = await db.transaction(async (tx) => {
      const [card] = await tx.select().from(stockCardsTable).where(and(
        eq(stockCardsTable.id, stockCardId),
        eq(stockCardsTable.ownerId, userId),
      )).limit(1).for("update");
      if (!card) return { kind: "not-found" as const };
      const requestedWarehouseIds = [...new Set([warehouseId, ...(targetWarehouseId ? [targetWarehouseId] : [])])];
      const ownedWarehouses = await tx.select({
        id: warehousesTable.id,
        type: warehousesTable.type,
      }).from(warehousesTable).where(and(
        eq(warehousesTable.ownerId, userId),
        inArray(warehousesTable.id, requestedWarehouseIds),
      ));
      if (ownedWarehouses.length !== requestedWarehouseIds.length) {
        return { kind: "not-found" as const };
      }
      const sourceWarehouse = ownedWarehouses.find((warehouse) => warehouse.id === warehouseId);
      const finalPlans = await tx.select({
        id: qualityControlPlansTable.id,
        stage: qualityControlPlansTable.stage,
        stockCardId: qualityControlPlansTable.stockCardId,
        isActive: qualityControlPlansTable.isActive,
      }).from(qualityControlPlansTable).where(and(
        eq(qualityControlPlansTable.ownerId, userId),
        eq(qualityControlPlansTable.stage, "final"),
        eq(qualityControlPlansTable.isActive, true),
        or(
          eq(qualityControlPlansTable.stockCardId, card.id),
          isNull(qualityControlPlansTable.stockCardId),
        ),
      ));
      const finalPlan = selectRequiredFinalQualityPlan(finalPlans, card.id);
      if (finalPlan.kind === "ambiguous") return { kind: "final-plan-ambiguous" as const };
      if (
        finalPlan.kind === "selected" &&
        movementType === "receipt"
      ) {
        return { kind: "final-quality-required" as const };
      }
      const targetWarehouse = targetWarehouseId
        ? ownedWarehouses.find((warehouse) => warehouse.id === targetWarehouseId)
        : undefined;
      if (
        finalPlan.kind === "selected" &&
        movementType === "transfer" &&
        (targetWarehouse?.type === "quarantine" || targetWarehouse?.type === "scrap")
      ) {
        return { kind: "final-quality-required" as const };
      }
      if (finalPlan.kind === "selected" && (movementType === "issue" || movementType === "transfer")) {
        const uninspected = await findUninspectedFinalProductionCards(tx, userId, [card.id]);
        if (uninspected.has(card.id)) return { kind: "final-inspection-required" as const };
      }
      if (
        (movementType === "issue" || movementType === "transfer") &&
        (sourceWarehouse?.type === "quarantine" || sourceWarehouse?.type === "scrap")
      ) {
        return { kind: "quality-restricted-source" as const };
      }

      const requestedLocations = [
        ...(locationId ? [{ id: locationId, warehouseId }] : []),
        ...(targetLocationId && targetWarehouseId ? [{ id: targetLocationId, warehouseId: targetWarehouseId }] : []),
      ];
      if (requestedLocations.length) {
        const ownedLocations = await tx.select({
          id: stockLocationsTable.id,
          warehouseId: stockLocationsTable.warehouseId,
          isActive: stockLocationsTable.isActive,
        }).from(stockLocationsTable).where(and(
          eq(stockLocationsTable.ownerId, userId),
          inArray(stockLocationsTable.id, requestedLocations.map((item) => item.id)),
        ));
        if (
          ownedLocations.length !== requestedLocations.length ||
          ownedLocations.some((location) =>
            location.isActive !== "active" ||
            requestedLocations.find((item) => item.id === location.id)?.warehouseId !== location.warehouseId,
          )
        ) {
          return { kind: "location-not-found" as const };
        }
      }

      if (movementType === "issue" || movementType === "transfer") {
        const balanceMap = await readLocationBalances(tx, userId, [stockCardId], warehouseId, locationId);
        const available = balanceMap.get(locationBalanceKey(stockCardId, locationId)) ?? 0;
        if (quantity > available) {
          return { kind: "insufficient" as const, available, locationId };
        }
      }

      await ensureStockCostInitialized(tx, userId, card, warehouseId);
      if (targetWarehouseId) {
        await ensureStockCostInitialized(tx, userId, card, targetWarehouseId);
      }

      const [row] = await tx.insert(stockMovementsTable).values({
        ownerId: userId,
        stockCardId,
        movementType,
        warehouseId,
        targetWarehouseId,
        locationId,
        targetLocationId: movementType === "transfer" ? targetLocationId : null,
        quantity,
        movementDate: dateOnly(parsed.data.movementDate),
        notes: parsed.data.notes?.trim() || null,
        stockCountId: null,
        receiptSource: movementType === "receipt" ? receiptSource : null,
        sourceReference: movementType === "receipt" ? sourceReference : null,
        unitCost: movementType === "receipt" ? unitCost : null,
        totalCost: movementType === "receipt" && unitCost !== null
          ? roundStockCost(quantity * unitCost)
          : null,
      }).returning();
      if (!row) throw new Error("Stok hareketi oluşturulamadı.");
      await recordStockTraceAllocations(tx, {
        ownerId: userId,
        stockCardId,
        movement: row,
        allocations: parsed.data.traceAllocations ?? [],
      });

      if (movementType === "receipt") {
        await addStockCostLayer(tx, {
          ownerId: userId,
          stockCardId,
          warehouseId,
          movementId: row.id,
          layerType: "receipt",
          quantity,
          unitCost: unitCost!,
        });
        return { kind: "created" as const, row };
      }

      const cost = await consumeStockFifo(tx, {
        ownerId: userId,
        stockCardId,
        warehouseId,
        movementId: row.id,
        quantity,
        ...(targetWarehouseId ? { targetWarehouseId } : {}),
      });
      const [costedRow] = await tx
        .update(stockMovementsTable)
        .set({ unitCost: cost.unitCost, totalCost: cost.totalCost })
        .where(eq(stockMovementsTable.id, row.id))
        .returning();
      return { kind: "created" as const, row: costedRow ?? row };
    });

    if (result.kind === "not-found") {
      res.status(404).json({ error: "Stok kartı veya depo bulunamadı." });
      return;
    }
    if (result.kind === "location-not-found") {
      res.status(404).json({ error: "Seçilen raf bulunamadı, pasif veya seçilen depoya ait değil." });
      return;
    }
    if (result.kind === "quality-restricted-source") {
      res.status(409).json({ error: "Karantina veya hurda deposundan stok çıkışı yalnızca Kalite modülündeki kontrollü sonuçlandırma işlemiyle yapılabilir." });
      return;
    }
    if (result.kind === "final-plan-ambiguous") {
      res.status(409).json({ error: "Bu ürün için birden fazla etkin Final kontrol planı var. Tek bir planı etkin bırakın." });
      return;
    }
    if (result.kind === "final-quality-required") {
      res.status(409).json({ error: "Etkin Final kalite planı olan mamuller, iş emrine bağlı kalite kontrolü ve kontrollü üretim girişi olmadan doğrudan stok hareketiyle eklenemez." });
      return;
    }
    if (result.kind === "final-inspection-required") {
      res.status(409).json({ error: "Bu mamulde Final kalite kontrolü bekleyen eski bir üretim girişi var. İş emrinin Final kontrolünü tamamlayıp stok bakiyesini gözden geçirin." });
      return;
    }
    if (result.kind === "insufficient") {
      const locationLabel = result.locationId ? "Bu rafta" : "Rafı belirlenmemiş stokta";
      res.status(409).json({ error: `${locationLabel} yeterli stok yok. Kullanılabilir miktar: ${result.available}.` });
      return;
    }
    const body = publicMovement(result.row, parsed.data.traceAllocations ?? []);
    CreateStockMovementResponse.parse(body);
    res.status(201).json(body);
  } catch (error) {
    if (error instanceof LegacyNegativeStockError || error instanceof FifoCostLayerShortageError || error instanceof StockTraceConflictError) {
      res.status(409).json({ error: error.message });
      return;
    }
    if (dbCode(error) === "23503") {
      res.status(400).json({ error: "Bağlı stok kartı veya depo bulunamadı." });
      return;
    }
    next(error);
  }
});

router.patch("/stock-movements/:id", async (req, res, next): Promise<void> => {
  const access = await resolveStockAccess(req, res, "execute", "edit");
  if (!access) return;
  const userId = access.ownerId;
  const params = UpdateStockMovementParams.safeParse(req.params);
  const parsed = UpdateStockMovementBody.safeParse(req.body);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const {
    movementType,
    stockCardId,
    warehouseId,
    quantity,
  } = parsed.data;
  const targetWarehouseId = parsed.data.targetWarehouseId ?? null;
  if (!(await areStockWarehousesAccessible(access, [warehouseId, ...(targetWarehouseId ? [targetWarehouseId] : [])]))) {
    res.status(403).json({ error: "Hareket yalnız seçili şubeye bağlı depolarda kaydedilebilir." });
    return;
  }
  const locationId = parsed.data.locationId ?? null;
  const targetLocationId = parsed.data.targetLocationId ?? null;
  const receiptSource = parsed.data.receiptSource ?? null;
  const sourceReference = parsed.data.sourceReference?.trim() || null;
  const unitCost = parsed.data.unitCost ?? null;
  if (movementType === "receipt" && (!receiptSource || unitCost === null)) {
    res.status(400).json({ error: "Stok girişi için kaynak türü ve birim maliyet girin." });
    return;
  }
  if (movementType === "receipt" && receiptSource === "production") {
    res.status(409).json({ error: "Üretim girişi iş emri ve kalite onayından yapılmalıdır." });
    return;
  }
  if (
    movementType !== "receipt" &&
    (receiptSource !== null || sourceReference !== null || unitCost !== null)
  ) {
    res.status(400).json({ error: "Kaynak ve birim maliyet bilgileri yalnız stok girişinde kullanılabilir." });
    return;
  }
  if (movementType === "transfer" && !targetWarehouseId) {
    res.status(400).json({ error: "Depolar arası transfer için hedef depo seçin." });
    return;
  }
  if (movementType !== "transfer" && (targetWarehouseId || targetLocationId)) {
    res.status(400).json({ error: "Hedef depo ve raf yalnız transfer hareketinde kullanılabilir." });
    return;
  }
  if (movementType === "transfer" && targetWarehouseId === warehouseId && locationId === targetLocationId) {
    res.status(400).json({ error: "Raf transferinde kaynak ve hedef raf farklı olmalıdır." });
    return;
  }

  try {
    const result = await db.transaction(async (tx) => {
      const [original] = await tx.select().from(stockMovementsTable).where(and(
        eq(stockMovementsTable.id, params.data.id),
        eq(stockMovementsTable.ownerId, userId),
      )).limit(1).for("update");
      if (!original) return { kind: "not-found" as const };
      if (!(await areStockWarehousesAccessible(access, [
        original.warehouseId,
        ...(original.targetWarehouseId ? [original.targetWarehouseId] : []),
      ]))) return { kind: "not-found" as const };

      const cardIds = [...new Set([original.stockCardId, stockCardId])];
      const cards = await tx.select().from(stockCardsTable).where(and(
        eq(stockCardsTable.ownerId, userId),
        inArray(stockCardsTable.id, cardIds),
      )).for("update");
      const card = cards.find((item) => item.id === stockCardId);
      if (cards.length !== cardIds.length || !card) return { kind: "not-found" as const };

      const blockedReason = movementEditBlockReason(original);
      if (blockedReason) return { kind: "blocked" as const, message: blockedReason };
      if (await hasPurchasingLink(tx, userId, original.id)) {
        return {
          kind: "blocked" as const,
          message: "Mal Kabul veya rafa yerleştirmeye bağlı hareket doğrudan değiştirilemez; ilgili Mal Kabul kaydını düzenleyin.",
        };
      }
      if (!(await isLatestMovementForCard(tx, userId, original.stockCardId, original.id))) {
        return {
          kind: "blocked" as const,
          message: "Bu stok kartında daha yeni hareketler var. FIFO ve izlenebilirlik bozulmaması için yalnızca en son hareket doğrudan düzenlenebilir.",
        };
      }
      if (stockCardId !== original.stockCardId) {
        const [existingTargetMovement] = await tx.select({ id: stockMovementsTable.id })
          .from(stockMovementsTable)
          .where(and(
            eq(stockMovementsTable.ownerId, userId),
            eq(stockMovementsTable.stockCardId, stockCardId),
          ))
          .limit(1);
        if (existingTargetMovement) {
          return {
            kind: "blocked" as const,
            message: "Hedef stok kartında daha önce hareket var. Bu kayıt başka bir stok kartına taşınamaz.",
          };
        }
      }

      const requestedWarehouseIds = [...new Set([
        warehouseId,
        ...(targetWarehouseId ? [targetWarehouseId] : []),
      ])];
      const ownedWarehouses = await tx.select({
        id: warehousesTable.id,
        type: warehousesTable.type,
      }).from(warehousesTable).where(and(
        eq(warehousesTable.ownerId, userId),
        inArray(warehousesTable.id, requestedWarehouseIds),
      ));
      if (ownedWarehouses.length !== requestedWarehouseIds.length) return { kind: "not-found" as const };

      const originalCostWarehouses = [...new Set([
        original.warehouseId,
        ...(original.movementType === "transfer" && original.targetWarehouseId
          ? [original.targetWarehouseId]
          : []),
      ])];
      const originalCostInitializations = await tx.select({
        warehouseId: stockCostInitializationsTable.warehouseId,
      }).from(stockCostInitializationsTable).where(and(
        eq(stockCostInitializationsTable.ownerId, userId),
        eq(stockCostInitializationsTable.stockCardId, original.stockCardId),
        inArray(stockCostInitializationsTable.warehouseId, originalCostWarehouses),
      ));
      if (originalCostInitializations.length !== originalCostWarehouses.length) {
        return {
          kind: "blocked" as const,
          message: "Bu hareket için eski FIFO maliyet başlangıcı bulunamadı. Maliyet güvenliği için doğrudan düzenleme kapalı.",
        };
      }

      const finalPlans = await tx.select({
        id: qualityControlPlansTable.id,
        stage: qualityControlPlansTable.stage,
        stockCardId: qualityControlPlansTable.stockCardId,
        isActive: qualityControlPlansTable.isActive,
      }).from(qualityControlPlansTable).where(and(
        eq(qualityControlPlansTable.ownerId, userId),
        eq(qualityControlPlansTable.stage, "final"),
        eq(qualityControlPlansTable.isActive, true),
        or(
          eq(qualityControlPlansTable.stockCardId, card.id),
          isNull(qualityControlPlansTable.stockCardId),
        ),
      ));
      const finalPlan = selectRequiredFinalQualityPlan(finalPlans, card.id);
      if (finalPlan.kind === "ambiguous") return { kind: "final-plan-ambiguous" as const };
      if (finalPlan.kind === "selected" && movementType === "receipt") {
        return { kind: "final-quality-required" as const };
      }

      const sourceWarehouse = ownedWarehouses.find((warehouse) => warehouse.id === warehouseId);
      const targetWarehouse = targetWarehouseId
        ? ownedWarehouses.find((warehouse) => warehouse.id === targetWarehouseId)
        : undefined;
      if (
        finalPlan.kind === "selected" &&
        movementType === "transfer" &&
        (targetWarehouse?.type === "quarantine" || targetWarehouse?.type === "scrap")
      ) {
        return { kind: "final-quality-required" as const };
      }
      if (finalPlan.kind === "selected" && (movementType === "issue" || movementType === "transfer")) {
        const uninspected = await findUninspectedFinalProductionCards(tx, userId, [card.id]);
        if (uninspected.has(card.id)) return { kind: "final-inspection-required" as const };
      }
      if (
        (movementType === "issue" || movementType === "transfer") &&
        (sourceWarehouse?.type === "quarantine" || sourceWarehouse?.type === "scrap")
      ) {
        return { kind: "quality-restricted-source" as const };
      }

      const requestedLocations = [
        ...(locationId ? [{ id: locationId, warehouseId }] : []),
        ...(targetLocationId && targetWarehouseId
          ? [{ id: targetLocationId, warehouseId: targetWarehouseId }]
          : []),
      ];
      if (requestedLocations.length) {
        const ownedLocations = await tx.select({
          id: stockLocationsTable.id,
          warehouseId: stockLocationsTable.warehouseId,
          isActive: stockLocationsTable.isActive,
        }).from(stockLocationsTable).where(and(
          eq(stockLocationsTable.ownerId, userId),
          inArray(stockLocationsTable.id, requestedLocations.map((item) => item.id)),
        ));
        if (
          ownedLocations.length !== requestedLocations.length ||
          ownedLocations.some((location) =>
            location.isActive !== "active" ||
            requestedLocations.find((item) => item.id === location.id)?.warehouseId !== location.warehouseId,
          )
        ) {
          return { kind: "location-not-found" as const };
        }
      }

      if (await removalWouldMakeNegative(tx, userId, original)) {
        return {
          kind: "blocked" as const,
          message: "Bu hareket kaldırıldığında mevcut stok eksiye düşecek. Önce bağlı sonraki hareketleri kaynak ekranlarından düzeltin.",
        };
      }
      if (movementType === "issue" || movementType === "transfer") {
        const balanceMap = await readLocationBalances(tx, userId, [stockCardId], warehouseId, locationId);
        const current = balanceMap.get(locationBalanceKey(stockCardId, locationId)) ?? 0;
        const available = roundQuantity(current - movementDeltaAtLocation(
          original,
          stockCardId,
          warehouseId,
          locationId,
        ));
        if (quantity > available) return { kind: "insufficient" as const, available, locationId };
      }

      const latestMovementDate = await tx.select({ movementDate: stockMovementsTable.movementDate })
        .from(stockMovementsTable)
        .where(and(
          eq(stockMovementsTable.ownerId, userId),
          eq(stockMovementsTable.stockCardId, stockCardId),
        ));
      if (latestMovementDate.some((row) =>
        row.movementDate > dateOnly(parsed.data.movementDate) && row.movementDate !== original.movementDate
      )) {
        return {
          kind: "blocked" as const,
          message: "Yeni hareket tarihi bu stok kartındaki başka bir hareketten daha eski olamaz.",
        };
      }

      if (!(await reverseMovementFifo(tx, userId, original))) {
        return {
          kind: "blocked" as const,
          message: "Bu hareketin FIFO maliyet katmanları başka hareketlerde kullanılmış. Kaynak hareketi doğrudan değiştirmek güvenli değil.",
        };
      }
      await tx.delete(stockMovementTraceAllocationsTable).where(and(
        eq(stockMovementTraceAllocationsTable.ownerId, userId),
        eq(stockMovementTraceAllocationsTable.movementId, original.id),
      ));

      await ensureStockCostInitialized(tx, userId, card, warehouseId);
      if (targetWarehouseId) {
        await ensureStockCostInitialized(tx, userId, card, targetWarehouseId);
      }

      const [updated] = await tx.update(stockMovementsTable).set({
        stockCardId,
        movementType,
        warehouseId,
        targetWarehouseId,
        locationId,
        targetLocationId: movementType === "transfer" ? targetLocationId : null,
        quantity,
        movementDate: dateOnly(parsed.data.movementDate),
        notes: parsed.data.notes?.trim() || null,
        stockCountId: null,
        shipmentId: null,
        receiptSource: movementType === "receipt" ? receiptSource : null,
        sourceReference: movementType === "receipt" ? sourceReference : null,
        unitCost: movementType === "receipt" ? unitCost : null,
        totalCost: movementType === "receipt" && unitCost !== null
          ? roundStockCost(quantity * unitCost)
          : null,
      }).where(and(
        eq(stockMovementsTable.id, original.id),
        eq(stockMovementsTable.ownerId, userId),
      )).returning();
      if (!updated) throw new Error("Stok hareketi güncellenemedi.");

      await recordStockTraceAllocations(tx, {
        ownerId: userId,
        stockCardId,
        movement: updated,
        allocations: parsed.data.traceAllocations ?? [],
      });
      if (movementType === "receipt") {
        await addStockCostLayer(tx, {
          ownerId: userId,
          stockCardId,
          warehouseId,
          movementId: updated.id,
          layerType: "receipt",
          quantity,
          unitCost: unitCost!,
        });
        return { kind: "updated" as const, row: updated };
      }

      const cost = await consumeStockFifo(tx, {
        ownerId: userId,
        stockCardId,
        warehouseId,
        movementId: updated.id,
        quantity,
        ...(targetWarehouseId ? { targetWarehouseId } : {}),
      });
      const [costedRow] = await tx.update(stockMovementsTable)
        .set({ unitCost: cost.unitCost, totalCost: cost.totalCost })
        .where(eq(stockMovementsTable.id, updated.id))
        .returning();
      return { kind: "updated" as const, row: costedRow ?? updated };
    });

    if (result.kind === "not-found") {
      res.status(404).json({ error: "Stok hareketi, kartı veya depo bulunamadı." });
      return;
    }
    if (result.kind === "blocked") {
      res.status(409).json({ error: result.message });
      return;
    }
    if (result.kind === "location-not-found") {
      res.status(404).json({ error: "Seçilen raf bulunamadı, pasif veya seçilen depoya ait değil." });
      return;
    }
    if (result.kind === "quality-restricted-source") {
      res.status(409).json({ error: "Karantina veya hurda deposundan stok çıkışı yalnızca Kalite modülündeki kontrollü sonuçlandırma işlemiyle yapılabilir." });
      return;
    }
    if (result.kind === "final-plan-ambiguous") {
      res.status(409).json({ error: "Bu ürün için birden fazla etkin Final kontrol planı var. Tek bir planı etkin bırakın." });
      return;
    }
    if (result.kind === "final-quality-required") {
      res.status(409).json({ error: "Etkin Final kalite planı olan mamuller, iş emrine bağlı kalite kontrolü ve kontrollü üretim girişi olmadan doğrudan stok hareketiyle eklenemez." });
      return;
    }
    if (result.kind === "final-inspection-required") {
      res.status(409).json({ error: "Bu mamulde Final kalite kontrolü bekleyen eski bir üretim girişi var. İş emrinin Final kontrolünü tamamlayıp stok bakiyesini gözden geçirin." });
      return;
    }
    if (result.kind === "insufficient") {
      const locationLabel = result.locationId ? "Bu rafta" : "Rafı belirlenmemiş stokta";
      res.status(409).json({ error: `${locationLabel} yeterli stok yok. Kullanılabilir miktar: ${result.available}.` });
      return;
    }
    const body = publicMovement(result.row, parsed.data.traceAllocations ?? []);
    res.json(UpdateStockMovementResponse.parse(body));
  } catch (error) {
    if (
      error instanceof LegacyNegativeStockError ||
      error instanceof FifoCostLayerShortageError ||
      error instanceof StockTraceConflictError
    ) {
      res.status(409).json({ error: error.message });
      return;
    }
    if (dbCode(error) === "23503") {
      res.status(409).json({ error: "Bağlı belge kaydı bulundu. Bu hareket, bağlı olduğu kaynak ekrandan düzeltilmelidir." });
      return;
    }
    next(error);
  }
});

router.delete("/stock-movements/:id", async (req, res, next): Promise<void> => {
  const access = await resolveStockAccess(req, res, "execute", "edit");
  if (!access) return;
  const userId = access.ownerId;
  const params = DeleteStockMovementParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  try {
    const result = await db.transaction(async (tx) => {
      const [movement] = await tx.select().from(stockMovementsTable).where(and(
        eq(stockMovementsTable.id, params.data.id),
        eq(stockMovementsTable.ownerId, userId),
      )).limit(1).for("update");
      if (!movement) return { kind: "not-found" as const };
      if (!(await areStockWarehousesAccessible(access, [
        movement.warehouseId,
        ...(movement.targetWarehouseId ? [movement.targetWarehouseId] : []),
      ]))) return { kind: "not-found" as const };

      const [card] = await tx.select({ id: stockCardsTable.id })
        .from(stockCardsTable)
        .where(and(
          eq(stockCardsTable.id, movement.stockCardId),
          eq(stockCardsTable.ownerId, userId),
        ))
        .limit(1)
        .for("update");
      if (!card) return { kind: "not-found" as const };

      const blockedReason = movementEditBlockReason(movement);
      if (blockedReason) return { kind: "blocked" as const, message: blockedReason };
      if (await hasPurchasingLink(tx, userId, movement.id)) {
        return {
          kind: "blocked" as const,
          message: "Mal Kabul veya rafa yerleştirmeye bağlı hareket doğrudan silinemez; ilgili Mal Kabul kaydını düzeltin.",
        };
      }
      if (!(await isLatestMovementForCard(tx, userId, movement.stockCardId, movement.id))) {
        return {
          kind: "blocked" as const,
          message: "Bu stok kartında daha yeni hareketler var. FIFO ve izlenebilirlik bozulmaması için yalnızca en son hareket doğrudan silinebilir.",
        };
      }
      if (await removalWouldMakeNegative(tx, userId, movement)) {
        return {
          kind: "blocked" as const,
          message: "Bu hareket silindiğinde mevcut stok eksiye düşecek. Önce bağlı sonraki hareketleri kaynak ekranlarından düzeltin.",
        };
      }
      if (!(await reverseMovementFifo(tx, userId, movement))) {
        return {
          kind: "blocked" as const,
          message: "Bu hareketin FIFO maliyet katmanları başka hareketlerde kullanılmış. Kayıt doğrudan silinemez.",
        };
      }

      await tx.delete(stockMovementTraceAllocationsTable).where(and(
        eq(stockMovementTraceAllocationsTable.ownerId, userId),
        eq(stockMovementTraceAllocationsTable.movementId, movement.id),
      ));
      await tx.delete(stockMovementsTable).where(and(
        eq(stockMovementsTable.ownerId, userId),
        eq(stockMovementsTable.id, movement.id),
      ));
      return { kind: "deleted" as const, id: movement.id };
    });

    if (result.kind === "not-found") {
      res.status(404).json({ error: "Stok hareketi bulunamadı." });
      return;
    }
    if (result.kind === "blocked") {
      res.status(409).json({ error: result.message });
      return;
    }
    res.json(DeleteStockMovementResponse.parse({ id: result.id }));
  } catch (error) {
    if (dbCode(error) === "23503") {
      res.status(409).json({ error: "Bu harekete bağlı belge kaydı var. Hareketi silmek yerine bağlı kaynak kaydını düzeltin." });
      return;
    }
    next(error);
  }
});

router.get("/stock-counts", async (req, res): Promise<void> => {
  const access = await resolveStockAccess(req, res, "read", "view");
  if (!access) return;
  const userId = access.ownerId;
  const query = GetStockCountsQueryParams.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ error: query.error.message });
    return;
  }
  const countFilters = [eq(stockCountsTable.ownerId, userId)];
  if (access.branchId) {
    const branchWarehouses = await db.select({ id: warehousesTable.id }).from(warehousesTable)
      .where(and(
        eq(warehousesTable.ownerId, userId),
        eq(warehousesTable.branchId, access.branchId),
      ));
    const branchWarehouseIds = branchWarehouses.map((warehouse) => warehouse.id);
    if (!branchWarehouseIds.length) {
      res.json(GetStockCountsResponse.parse([]));
      return;
    }
    countFilters.push(inArray(stockCountsTable.warehouseId, branchWarehouseIds));
  }
  if (query.data.warehouseId) {
    countFilters.push(eq(stockCountsTable.warehouseId, query.data.warehouseId));
  }
  const counts = await db.select().from(stockCountsTable)
    .where(and(...countFilters))
    .orderBy(desc(stockCountsTable.countDate), desc(stockCountsTable.createdAt));
  if (!counts.length) {
    res.json(GetStockCountsResponse.parse([]));
    return;
  }

  const countIds = counts.map((count) => count.id);
  const items = await db.select().from(stockCountItemsTable).where(and(
    eq(stockCountItemsTable.ownerId, userId),
    inArray(stockCountItemsTable.stockCountId, countIds),
  ));
  const cardIds = [...new Set(items.map((item) => item.stockCardId))];
  const warehouseIds = [...new Set(counts.map((count) => count.warehouseId))];
  const locationIds = [...new Set(counts.flatMap((count) => count.locationId ? [count.locationId] : []))];
  const [cards, warehouses, locations] = await Promise.all([
    db.select().from(stockCardsTable).where(and(
      eq(stockCardsTable.ownerId, userId),
      inArray(stockCardsTable.id, cardIds),
    )),
    db.select().from(warehousesTable).where(and(
      eq(warehousesTable.ownerId, userId),
      inArray(warehousesTable.id, warehouseIds),
    )),
    locationIds.length
      ? db.select().from(stockLocationsTable).where(and(
        eq(stockLocationsTable.ownerId, userId),
        inArray(stockLocationsTable.id, locationIds),
      ))
      : Promise.resolve([]),
  ]);
  const cardById = new Map(cards.map((card) => [card.id, card]));
  const warehouseById = new Map(warehouses.map((warehouse) => [warehouse.id, warehouse]));
  const locationById = new Map(locations.map((location) => [location.id, location]));
  const itemsByCount = new Map<string, typeof items>();
  for (const item of items) {
    const rows = itemsByCount.get(item.stockCountId) ?? [];
    rows.push(item);
    itemsByCount.set(item.stockCountId, rows);
  }
  const body = counts.flatMap((count) => {
    const warehouse = warehouseById.get(count.warehouseId);
    if (!warehouse) return [];
    const { ownerId: _ownerId, ...publicCount } = count;
    return [{
      ...publicCount,
      countDate: dateOnly(count.countDate),
      createdAt: count.createdAt.toISOString(),
      postedAt: count.postedAt.toISOString(),
      warehouseCode: warehouse.code,
      warehouseName: warehouse.name,
      locationId: count.locationId,
      locationCode: count.locationId ? locationById.get(count.locationId)?.code ?? null : null,
      locationName: count.locationId ? locationById.get(count.locationId)?.name ?? "Bilinmeyen raf" : "Rafı belirlenmemiş",
      items: (itemsByCount.get(count.id) ?? []).flatMap((item) => {
        const card = cardById.get(item.stockCardId);
        return card ? [{
          id: item.id,
          stockCardId: card.id,
          stockCode: card.code,
          stockName: card.name,
          mainUnit: card.mainUnit,
          systemQuantity: item.systemQuantity,
          countedQuantity: item.countedQuantity,
          variance: item.variance,
          traceAllocations: item.traceAllocations ?? [],
        }] : [];
      }),
    }];
  });
  res.json(GetStockCountsResponse.parse(body));
});

router.post("/stock-counts", async (req, res, next): Promise<void> => {
  const access = await resolveStockAccess(req, res, "execute", "edit");
  if (!access) return;
  const userId = access.ownerId;
  const parsed = CreateStockCountBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const cardIds = parsed.data.items.map((item) => item.stockCardId);
  if (new Set(cardIds).size !== cardIds.length) {
    res.status(400).json({ error: "Aynı stok kartı sayımda birden fazla kez yer alamaz." });
    return;
  }
  if (!(await areStockWarehousesAccessible(access, [parsed.data.warehouseId]))) {
    res.status(403).json({ error: "Sayım yalnız seçili şubeye bağlı depoda kaydedilebilir." });
    return;
  }

  try {
    const result = await db.transaction(async (tx) => {
      const [warehouse] = await tx.select().from(warehousesTable).where(and(
        eq(warehousesTable.id, parsed.data.warehouseId),
        eq(warehousesTable.ownerId, userId),
      )).limit(1);
      if (!warehouse) return { kind: "warehouse-not-found" as const };
      let location: typeof stockLocationsTable.$inferSelect | null = null;
      if (parsed.data.locationId) {
        const [foundLocation] = await tx.select().from(stockLocationsTable).where(and(
          eq(stockLocationsTable.id, parsed.data.locationId),
          eq(stockLocationsTable.ownerId, userId),
          eq(stockLocationsTable.warehouseId, warehouse.id),
          eq(stockLocationsTable.isActive, "active"),
        )).limit(1);
        if (!foundLocation) return { kind: "location-not-found" as const };
        location = foundLocation;
      }

      const cards = await tx.select().from(stockCardsTable).where(and(
        eq(stockCardsTable.ownerId, userId),
        inArray(stockCardsTable.id, cardIds),
      )).orderBy(stockCardsTable.id).for("update");
      if (cards.length !== cardIds.length) return { kind: "card-not-found" as const };
      const cardById = new Map(cards.map((card) => [card.id, card]));

      const [balances, warehouseBalances] = await Promise.all([
        readLocationBalances(tx, userId, cardIds, warehouse.id, location?.id ?? null),
        readBalances(tx, userId, cardIds, warehouse.id),
      ]);
      const traceCountDiffsByCard = new Map<string, Array<{ identifier: string; quantity: number }>>();
      for (const item of parsed.data.items) {
        const card = cardById.get(item.stockCardId);
        if (!card) return { kind: "card-not-found" as const };
        const allocations = item.traceAllocations ?? [];
        if (card.trackingMode !== "lot" && card.trackingMode !== "serial") {
          if (allocations.length) return { kind: "trace-count-invalid" as const, stockCode: card.code };
          continue;
        }
        const normalized = allocations.map((allocation) => ({
          identifier: allocation.identifier.trim(),
          quantity: allocation.quantity,
        }));
        if (
          normalized.some((allocation) => !allocation.identifier || !Number.isFinite(allocation.quantity) || allocation.quantity <= 0) ||
          new Set(normalized.map((allocation) => allocation.identifier)).size !== normalized.length ||
          (card.trackingMode === "serial" && normalized.some((allocation) => allocation.quantity !== 1)) ||
          Math.round(normalized.reduce((sum, allocation) => sum + allocation.quantity, 0) * 10_000) !== Math.round(item.countedQuantity * 10_000)
        ) {
          return { kind: "trace-count-invalid" as const, stockCode: card.code };
        }
        const existingTraces = await getStockTraceBalances(tx, {
          ownerId: userId,
          stockCardId: item.stockCardId,
          warehouseId: warehouse.id,
          locationId: location?.id ?? null,
        });
        const systemQuantity = balances.get(locationBalanceKey(item.stockCardId, location?.id ?? null)) ?? 0;
        const traceSystemQuantity = roundQuantity(existingTraces.reduce((sum, trace) => sum + trace.availableQuantity, 0));
        if (Math.abs(traceSystemQuantity - systemQuantity) > 0.0001) {
          return { kind: "trace-balance-mismatch" as const, stockCode: card.code };
        }
        const currentByIdentifier = new Map(existingTraces.map((trace) => [trace.identifier, trace.availableQuantity]));
        const countedByIdentifier = new Map(normalized.map((allocation) => [allocation.identifier, allocation.quantity]));
        const identifiers = new Set([...currentByIdentifier.keys(), ...countedByIdentifier.keys()]);
        traceCountDiffsByCard.set(item.stockCardId, [...identifiers].flatMap((identifier) => {
          const quantity = roundQuantity((countedByIdentifier.get(identifier) ?? 0) - (currentByIdentifier.get(identifier) ?? 0));
          return quantity === 0 ? [] : [{ identifier, quantity }];
        }));
      }
      const finalPlans = await tx.select({
        id: qualityControlPlansTable.id,
        stage: qualityControlPlansTable.stage,
        stockCardId: qualityControlPlansTable.stockCardId,
        isActive: qualityControlPlansTable.isActive,
      }).from(qualityControlPlansTable).where(and(
        eq(qualityControlPlansTable.ownerId, userId),
        eq(qualityControlPlansTable.stage, "final"),
        eq(qualityControlPlansTable.isActive, true),
        or(
          inArray(qualityControlPlansTable.stockCardId, cardIds),
          isNull(qualityControlPlansTable.stockCardId),
        ),
      ));
      const finalGateCardIds = new Set(cards.flatMap((card) =>
        selectRequiredFinalQualityPlan(finalPlans, card.id).kind === "selected" ? [card.id] : [],
      ));
      const unapprovedSurplus = parsed.data.items.find((item) =>
        finalGateCardIds.has(item.stockCardId) &&
        item.countedQuantity > (balances.get(locationBalanceKey(item.stockCardId, location?.id ?? null)) ?? 0),
      );
      if (unapprovedSurplus) return { kind: "final-quality-required" as const, stockCode: cards.find((card) => card.id === unapprovedSurplus.stockCardId)?.code ?? "" };
      const staleLine = parsed.data.items.find((item) =>
        roundQuantity(item.expectedSystemQuantity) !==
        (balances.get(locationBalanceKey(item.stockCardId, location?.id ?? null)) ?? 0),
      );
      if (staleLine) {
        return {
          kind: "stale" as const,
          stockCode: cards.find((card) => card.id === staleLine.stockCardId)?.code ?? "",
        };
      }
      const surplusItems = parsed.data.items.filter((item) =>
        item.countedQuantity > (balances.get(locationBalanceKey(item.stockCardId, location?.id ?? null)) ?? 0) ||
        (traceCountDiffsByCard.get(item.stockCardId) ?? []).some((allocation) => allocation.quantity > 0),
      );
      const surplusUnitCostByCard = new Map<string, number>();
      if (surplusItems.length) {
        const surplusCardIds = surplusItems.map((item) => item.stockCardId);
        const [costLayers, costInitializations] = await Promise.all([
          tx.select({
            stockCardId: stockCostLayersTable.stockCardId,
            remainingQuantity: stockCostLayersTable.remainingQuantity,
            unitCost: stockCostLayersTable.unitCost,
          })
            .from(stockCostLayersTable)
            .where(and(
              eq(stockCostLayersTable.ownerId, userId),
              eq(stockCostLayersTable.warehouseId, warehouse.id),
              inArray(stockCostLayersTable.stockCardId, surplusCardIds),
            ))
            .for("update"),
          tx.select({ stockCardId: stockCostInitializationsTable.stockCardId })
            .from(stockCostInitializationsTable)
            .where(and(
              eq(stockCostInitializationsTable.ownerId, userId),
              eq(stockCostInitializationsTable.warehouseId, warehouse.id),
              inArray(stockCostInitializationsTable.stockCardId, surplusCardIds),
            )),
        ]);
        const layersByCard = new Map<string, Array<{ remainingQuantity: number; unitCost: number }>>();
        for (const layer of costLayers) {
          const cardLayers = layersByCard.get(layer.stockCardId) ?? [];
          cardLayers.push({ remainingQuantity: layer.remainingQuantity, unitCost: layer.unitCost });
          layersByCard.set(layer.stockCardId, cardLayers);
        }
        const initializedCardIds = new Set(costInitializations.map((item) => item.stockCardId));
        for (const item of surplusItems) {
          const card = cardById.get(item.stockCardId);
          if (!card) return { kind: "card-not-found" as const };
          const warehouseQuantity = warehouseBalances.get(balanceKey(item.stockCardId, warehouse.id)) ?? 0;
          const averageUnitCost = calculateAverageFifoUnitCost(
            layersByCard.get(item.stockCardId) ?? [],
            warehouseQuantity,
            !initializedCardIds.has(item.stockCardId) && warehouseQuantity > 0
              ? { unitCost: card.purchasePrice }
              : undefined,
          );
          const unitCost = averageUnitCost ?? item.surplusUnitCost;
          if (unitCost == null) {
            return { kind: "missing-surplus-cost" as const, stockCode: card.code };
          }
          surplusUnitCostByCard.set(item.stockCardId, unitCost);
        }
      }
      const [count] = await tx.insert(stockCountsTable).values({
        ownerId: userId,
        warehouseId: warehouse.id,
        locationId: location?.id ?? null,
        countDate: dateOnly(parsed.data.countDate),
        notes: parsed.data.notes?.trim() || null,
      }).returning();
      const countItems = parsed.data.items.map((input) => {
        const systemQuantity = balances.get(locationBalanceKey(input.stockCardId, location?.id ?? null)) ?? 0;
        return {
          ownerId: userId,
          stockCountId: count!.id,
          stockCardId: input.stockCardId,
          systemQuantity,
          countedQuantity: input.countedQuantity,
          variance: roundQuantity(input.countedQuantity - systemQuantity),
          traceAllocations: (input.traceAllocations ?? []).map((allocation) => ({
            identifier: allocation.identifier.trim(),
            quantity: allocation.quantity,
          })),
        };
      });
      const savedItems = await tx.insert(stockCountItemsTable).values(countItems).returning();
      const adjustments: Array<{
        item: (typeof savedItems)[number];
        quantity: number;
        trace: { identifier: string; quantity: number } | null;
      }> = [];
      for (const item of savedItems) {
        const traceDiffs = traceCountDiffsByCard.get(item.stockCardId);
        if (traceDiffs) {
          adjustments.push(...traceDiffs.map((allocation) => ({
            item,
            quantity: allocation.quantity,
            trace: { identifier: allocation.identifier, quantity: Math.abs(allocation.quantity) },
          })));
        } else if (item.variance !== 0) {
          adjustments.push({ item, quantity: item.variance, trace: null });
        }
      }
      adjustments.sort((a, b) => a.quantity - b.quantity);
      for (const adjustment of adjustments) {
        const { item } = adjustment;
        const card = cardById.get(item.stockCardId);
        if (!card) return { kind: "card-not-found" as const };
        await ensureStockCostInitialized(tx, userId, card, warehouse.id);
        const surplus = adjustment.quantity > 0;
        const surplusUnitCost = surplus ? surplusUnitCostByCard.get(item.stockCardId) ?? null : null;
        if (surplus && surplusUnitCost === null) throw new Error("Sayım fazlası maliyeti kaydedilmeden önce doğrulanmalıdır.");
        const [movement] = await tx.insert(stockMovementsTable).values({
          ownerId: userId,
          stockCardId: item.stockCardId,
          movementType: "count_adjustment",
          warehouseId: warehouse.id,
          targetWarehouseId: null,
          locationId: location?.id ?? null,
          targetLocationId: null,
          quantity: adjustment.quantity,
          movementDate: dateOnly(parsed.data.countDate),
          notes: [
            parsed.data.notes?.trim() ? `Sayım: ${parsed.data.notes.trim()}` : "Fiziksel stok sayımı",
            adjustment.trace ? `Lot/seri: ${adjustment.trace.identifier}` : null,
          ].filter(Boolean).join(" · "),
          stockCountId: count!.id,
          receiptSource: surplus ? "count_surplus" : null,
          sourceReference: null,
          unitCost: surplus ? surplusUnitCost : null,
          totalCost: surplus && surplusUnitCost !== null
            ? roundStockCost(adjustment.quantity * surplusUnitCost)
            : null,
        }).returning();
        if (!movement) throw new Error("Sayım farkı hareketi oluşturulamadı.");
        if (adjustment.trace) {
          await recordStockTraceAllocations(tx, {
            ownerId: userId,
            stockCardId: item.stockCardId,
            movement,
            allocations: [adjustment.trace],
          });
        }
        if (surplus) {
          await addStockCostLayer(tx, {
            ownerId: userId,
            stockCardId: item.stockCardId,
            warehouseId: warehouse.id,
            movementId: movement.id,
            layerType: "count_surplus",
            quantity: adjustment.quantity,
            unitCost: surplusUnitCost!,
          });
        } else {
          const cost = await consumeStockFifo(tx, {
            ownerId: userId,
            stockCardId: item.stockCardId,
            warehouseId: warehouse.id,
            movementId: movement.id,
            quantity: Math.abs(adjustment.quantity),
          });
          await tx
            .update(stockMovementsTable)
            .set({ unitCost: cost.unitCost, totalCost: cost.totalCost })
            .where(eq(stockMovementsTable.id, movement.id));
        }
      }

      const countById = new Map(savedItems.map((item) => [item.stockCardId, item]));
      const { ownerId: _ownerId, ...publicCount } = count!;
      return {
        kind: "created" as const,
        body: {
          ...publicCount,
          countDate: dateOnly(count!.countDate),
          createdAt: count!.createdAt.toISOString(),
          postedAt: count!.postedAt.toISOString(),
          warehouseCode: warehouse.code,
          warehouseName: warehouse.name,
          locationId: location?.id ?? null,
          locationCode: location?.code ?? null,
          locationName: location?.name ?? "Rafı belirlenmemiş",
          items: parsed.data.items.flatMap((input) => {
            const item = countById.get(input.stockCardId);
            const card = cardById.get(input.stockCardId);
            return item && card ? [{
              id: item.id,
              stockCardId: card.id,
              stockCode: card.code,
              stockName: card.name,
              mainUnit: card.mainUnit,
              systemQuantity: item.systemQuantity,
              countedQuantity: item.countedQuantity,
              variance: item.variance,
              traceAllocations: item.traceAllocations ?? [],
            }] : [];
          }),
        },
      };
    });

    if (result.kind === "warehouse-not-found") {
      res.status(404).json({ error: "Depo bulunamadı." });
      return;
    }
    if (result.kind === "location-not-found") {
      res.status(404).json({ error: "Seçilen depo rafı bulunamadı veya pasif." });
      return;
    }
    if (result.kind === "card-not-found") {
      res.status(404).json({ error: "Bir veya daha fazla stok kartı bulunamadı." });
      return;
    }
    if (result.kind === "trace-count-invalid") {
      res.status(400).json({ error: `${result.stockCode} kartında lot/seri kimlikleri ve miktarları girilen fiziksel sayımla eşleşmiyor.` });
      return;
    }
    if (result.kind === "trace-balance-mismatch") {
      res.status(409).json({ error: `${result.stockCode} kartının mevcut stok hareketlerinde eksik lot/seri izi var. Sayım farkı uygulamadan önce bu stok için izlenebilirlik açılış mutabakatı yapılmalıdır.` });
      return;
    }
    if (result.kind === "final-quality-required") {
      res.status(409).json({ error: `${result.stockCode} için etkin Final kalite planı var. Sayım fazlası normal stoğa eklenmeden önce iş emrine bağlı kalite kontrolü yapın.` });
      return;
    }
    if (result.kind === "stale") {
      res.status(409).json({ error: `${result.stockCode} kartının sistem bakiyesi sayım sırasında değişti. Miktarı yenileyip tekrar kaydedin.` });
      return;
    }
    if (result.kind === "missing-surplus-cost") {
      res.status(400).json({ error: `${result.stockCode} için sayım fazlası birim maliyetini girin.` });
      return;
    }
    const body = CreateStockCountResponse.parse(result.body);
    res.status(201).json(body);
  } catch (error) {
    if (error instanceof LegacyNegativeStockError || error instanceof FifoCostLayerShortageError || error instanceof StockTraceConflictError) {
      res.status(409).json({ error: error.message });
      return;
    }
    if (dbCode(error) === "23503") {
      res.status(400).json({ error: "Bağlı stok kartı veya depo bulunamadı." });
      return;
    }
    if (dbCode(error) === "23505") {
      res.status(409).json({ error: "Sayımda aynı stok kartı birden fazla kez kullanılamaz." });
      return;
    }
    next(error);
  }
});

router.get("/work-orders/:id/material-consumptions", async (req, res) => {
  const access = await resolveProductionAccess(req, res);
  if (
    !access ||
    !requireProductionPermission(access, "read", res) ||
    !requireAnyProductionMenuPermission(access, ["workOrders", "operations"], "view", res)
  ) return;
  const userId = access.ownerId;
  const params = GetWorkOrderMaterialConsumptionsParams.safeParse(req.params);
  if (!userId) return;
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const [workOrder] = await db.select({ id: workOrdersTable.id }).from(workOrdersTable)
    .where(and(
      eq(workOrdersTable.id, params.data.id),
      eq(workOrdersTable.ownerId, userId),
      ...(access.branchId ? [eq(workOrdersTable.branchId, access.branchId)] : []),
    )).limit(1);
  if (!workOrder) {
    res.status(404).json({ error: "İş emri bulunamadı." });
    return;
  }
  const rows = await db.select({
    id: workOrderMaterialConsumptionsTable.id,
    stockCardId: stockMovementsTable.stockCardId,
    stockCardName: stockCardsTable.name,
    warehouseId: stockMovementsTable.warehouseId,
    warehouseName: warehousesTable.name,
    locationId: stockMovementsTable.locationId,
    locationName: stockLocationsTable.name,
    quantity: stockMovementsTable.quantity,
    unit: stockCardsTable.mainUnit,
    unitCost: stockMovementsTable.unitCost,
    totalCost: stockMovementsTable.totalCost,
    subcategory: workOrderMaterialConsumptionsTable.subcategory,
    consumedAt: workOrderMaterialConsumptionsTable.createdAt,
  }).from(workOrderMaterialConsumptionsTable)
    .innerJoin(stockMovementsTable, eq(workOrderMaterialConsumptionsTable.stockMovementId, stockMovementsTable.id))
    .innerJoin(stockCardsTable, eq(stockMovementsTable.stockCardId, stockCardsTable.id))
    .innerJoin(warehousesTable, eq(stockMovementsTable.warehouseId, warehousesTable.id))
    .leftJoin(stockLocationsTable, eq(stockMovementsTable.locationId, stockLocationsTable.id))
    .where(and(
      eq(workOrderMaterialConsumptionsTable.ownerId, userId),
      eq(workOrderMaterialConsumptionsTable.workOrderId, workOrder.id),
      eq(stockMovementsTable.ownerId, userId),
    ))
    .orderBy(asc(workOrderMaterialConsumptionsTable.createdAt));
  const items = rows.map((row) => ({
    ...row,
    locationName: row.locationName ?? null,
    unitCost: row.unitCost ?? 0,
    totalCost: row.totalCost ?? 0,
  }));
  res.json(GetWorkOrderMaterialConsumptionsResponse.parse({
    items,
    totalCost: roundStockCost(items.reduce((sum, item) => sum + item.totalCost, 0)),
  }));
});

router.post("/work-orders/:id/material-consumptions", async (req, res, next) => {
  const access = await resolveProductionAccess(req, res);
  if (
    !access ||
    !requireProductionPermission(access, "execute", res) ||
    !requireProductionMenuPermission(access, "operations", "edit", res)
  ) return;
  const userId = access.ownerId;
  const params = CreateWorkOrderMaterialConsumptionParams.safeParse(req.params);
  const body = CreateWorkOrderMaterialConsumptionBody.safeParse(req.body);
  if (!userId) return;
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  if (!body.success) {
    res.status(400).json({ error: body.error.message });
    return;
  }
  if (!(await areStockWarehousesAccessible(access, [body.data.warehouseId]))) {
    res.status(403).json({ error: "Malzeme tüketimi yalnız seçili şubeye bağlı depodan yapılabilir." });
    return;
  }
  try {
    const result = await db.transaction(async (tx) => {
      const [workOrder] = await tx.select().from(workOrdersTable).where(and(
        eq(workOrdersTable.id, params.data.id),
        eq(workOrdersTable.ownerId, userId),
        ...(access.branchId ? [eq(workOrdersTable.branchId, access.branchId)] : []),
      )).limit(1).for("update");
      if (!workOrder) return { kind: "work-order-missing" as const };
      if (workOrder.status !== "in_progress" && workOrder.status !== "paused") {
        return { kind: "work-order-inactive" as const };
      }
      const [receipt] = await tx.select({ id: stockMovementsTable.id }).from(stockMovementsTable)
        .where(and(
          eq(stockMovementsTable.ownerId, userId),
          eq(stockMovementsTable.sourceReference, workOrderStockReceiptReference(workOrder.id)),
          eq(stockMovementsTable.movementType, "receipt"),
          eq(stockMovementsTable.receiptSource, "production"),
        )).limit(1);
      if (receipt) return { kind: "already-received" as const };

      const [card] = await tx.select().from(stockCardsTable).where(and(
        eq(stockCardsTable.id, body.data.stockCardId),
        eq(stockCardsTable.ownerId, userId),
      )).limit(1).for("update");
      const [warehouse] = await tx.select().from(warehousesTable).where(and(
        eq(warehousesTable.id, body.data.warehouseId),
        eq(warehousesTable.ownerId, userId),
      )).limit(1).for("update");
      if (!card || !warehouse) return { kind: "source-missing" as const };
      if (warehouse.type === "quarantine" || warehouse.type === "scrap") {
        return { kind: "invalid-warehouse" as const };
      }
      const locationId = body.data.locationId ?? null;
      if (locationId) {
        const [location] = await tx.select({ id: stockLocationsTable.id }).from(stockLocationsTable).where(and(
          eq(stockLocationsTable.id, locationId),
          eq(stockLocationsTable.ownerId, userId),
          eq(stockLocationsTable.warehouseId, warehouse.id),
          eq(stockLocationsTable.isActive, "active"),
        )).limit(1);
        if (!location) return { kind: "location-missing" as const };
      }
      const balances = await readLocationBalances(tx, userId, [card.id], warehouse.id, locationId);
      const available = balances.get(locationBalanceKey(card.id, locationId)) ?? 0;
      if (body.data.quantity > available) return { kind: "insufficient" as const, available };

      await ensureStockCostInitialized(tx, userId, card, warehouse.id);
      const [movement] = await tx.insert(stockMovementsTable).values({
        ownerId: userId,
        stockCardId: card.id,
        movementType: "issue",
        warehouseId: warehouse.id,
        targetWarehouseId: null,
        locationId,
        targetLocationId: null,
        quantity: body.data.quantity,
        movementDate: dateOnly(new Date()),
        notes: `İş emri ${workOrder.workOrderNumber} gerçek malzeme tüketimi`,
        stockCountId: null,
        shipmentId: null,
        receiptSource: null,
        sourceReference: null,
        unitCost: null,
        totalCost: null,
      }).returning();
      if (!movement) throw new Error("İş emri malzeme çıkışı oluşturulamadı.");
      await recordStockTraceAllocations(tx, {
        ownerId: userId,
        stockCardId: card.id,
        movement,
        allocations: body.data.traceAllocations ?? [],
      });
      const cost = await consumeStockFifo(tx, {
        ownerId: userId,
        stockCardId: card.id,
        warehouseId: warehouse.id,
        movementId: movement.id,
        quantity: body.data.quantity,
      });
      const [costedMovement] = await tx.update(stockMovementsTable).set({
        unitCost: cost.unitCost,
        totalCost: cost.totalCost,
        sourceReference: `WO-CONSUMPTION:${workOrder.id}:${movement.id}`,
      }).where(eq(stockMovementsTable.id, movement.id)).returning();
      if (!costedMovement) throw new Error("FIFO maliyetli malzeme çıkışı kaydedilemedi.");
      const [consumption] = await tx.insert(workOrderMaterialConsumptionsTable).values({
        ownerId: userId,
        workOrderId: workOrder.id,
        stockMovementId: costedMovement.id,
        subcategory: body.data.subcategory,
      }).returning();
      if (!consumption) throw new Error("İş emri tüketim satırı oluşturulamadı.");
      const [location] = locationId
        ? await tx.select({ name: stockLocationsTable.name }).from(stockLocationsTable)
          .where(eq(stockLocationsTable.id, locationId)).limit(1)
        : [undefined];
      return { kind: "created" as const, consumption, movement: costedMovement, card, warehouse, locationName: location?.name ?? null };
    });
    if (result.kind === "work-order-missing" || result.kind === "source-missing") {
      res.status(404).json({ error: result.kind === "work-order-missing" ? "İş emri bulunamadı." : "Stok kartı veya depo bulunamadı." });
      return;
    }
    if (result.kind === "work-order-inactive") {
      res.status(409).json({ error: "Gerçek malzeme tüketimi yalnız devam eden veya duraklatılmış iş emrine kaydedilebilir." });
      return;
    }
    if (result.kind === "already-received") {
      res.status(409).json({ error: "Stoğa aktarılmış iş emrine yeni malzeme tüketimi eklenemez." });
      return;
    }
    if (result.kind === "invalid-warehouse") {
      res.status(409).json({ error: "Karantina veya hurda deposundan üretim malzemesi tüketilemez." });
      return;
    }
    if (result.kind === "location-missing") {
      res.status(404).json({ error: "Seçilen raf bulunamadı veya seçilen depoya ait değil." });
      return;
    }
    if (result.kind === "insufficient") {
      res.status(409).json({ error: `Seçilen stok/rafta yeterli miktar yok. Mevcut: ${result.available}.` });
      return;
    }
    res.status(201).json(CreateWorkOrderMaterialConsumptionResponse.parse({
      id: result.consumption.id,
      stockCardId: result.card.id,
      stockCardName: result.card.name,
      warehouseId: result.warehouse.id,
      warehouseName: result.warehouse.name,
      locationId: result.movement.locationId,
      locationName: result.locationName,
      quantity: result.movement.quantity,
      unit: result.card.mainUnit,
      unitCost: result.movement.unitCost ?? 0,
      totalCost: result.movement.totalCost ?? 0,
      subcategory: result.consumption.subcategory,
      consumedAt: result.consumption.createdAt,
    }));
  } catch (error) {
    if (error instanceof StockTraceConflictError) {
      res.status(409).json({ error: error.message });
      return;
    }
    if (error instanceof FifoCostLayerShortageError || error instanceof LegacyNegativeStockError) {
      res.status(409).json({ error: "FIFO maliyet katmanları mevcut stok miktarıyla uyuşmuyor; stok maliyet kaydını kontrol edin." });
      return;
    }
    if (dbCode(error) === "23505" || dbCode(error) === "23503" || dbCode(error) === "23514") {
      res.status(409).json({ error: "Stok tüketim kaydı çakıştı; yenileyip tekrar deneyin." });
      return;
    }
    next(error);
  }
});

export default router;