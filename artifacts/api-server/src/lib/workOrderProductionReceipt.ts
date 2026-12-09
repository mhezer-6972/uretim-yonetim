import { and, asc, eq } from "drizzle-orm";
import {
  activitiesTable,
  db,
  stockCardsTable,
  stockLocationsTable,
  stockMovementsTable,
  warehousesTable,
  workOrdersTable,
} from "@workspace/db";
import type { WorkOrderStockReceipt } from "@workspace/api-zod";
import { calculateWorkOrderCost } from "./workOrderCosting";
import { addStockCostLayer, ensureStockCostInitialized, roundStockCost } from "./stockFifo";
import { recordStockTraceAllocations, StockTraceConflictError } from "./stock-trace-allocations";
import { workOrderStockReceiptReference } from "./workOrderStockReceipt";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type WorkOrderReceiptSource = Pick<
  typeof workOrdersTable.$inferSelect,
  "id" | "workOrderNumber" | "lotNumber" | "stockCardId" | "quantity"
>;

function productionTraceAllocations(
  trackingMode: string | null,
  lotNumber: string | null,
  workOrderNumber: string,
  quantity: number,
) {
  if (trackingMode === "lot") {
    return [{ identifier: lotNumber?.trim() || `WO-${workOrderNumber}`, quantity }];
  }
  if (trackingMode === "serial") {
    if (!Number.isInteger(quantity)) {
      throw new StockTraceConflictError("Seri takibi açık mamulde Final kalite girişi tam sayı olmalıdır.");
    }
    return Array.from({ length: quantity }, (_, index) => ({
      identifier: `WO-${workOrderNumber}-S${String(index + 1).padStart(6, "0")}`,
      quantity: 1,
    }));
  }
  return [];
}

export async function createQualityApprovedWorkOrderReceipt(
  tx: Transaction,
  input: {
    ownerId: string;
    workOrder: WorkOrderReceiptSource;
    stockCard: typeof stockCardsTable.$inferSelect;
    warehouseId: string;
    locationId: string | null;
    movementDate: string;
  },
): Promise<{
  kind: "created" | "existing" | "cost-incomplete";
  receipt: WorkOrderStockReceipt | null;
  missingPrerequisites: string[];
}> {
  const sourceReference = workOrderStockReceiptReference(input.workOrder.id);
  const existingRows = await tx.select({
    stockMovementId: stockMovementsTable.id,
    warehouseId: stockMovementsTable.warehouseId,
    warehouseName: warehousesTable.name,
    warehouseType: warehousesTable.type,
    locationId: stockMovementsTable.locationId,
    locationCode: stockLocationsTable.code,
    locationName: stockLocationsTable.name,
    quantity: stockMovementsTable.quantity,
  }).from(stockMovementsTable)
    .innerJoin(warehousesTable, eq(stockMovementsTable.warehouseId, warehousesTable.id))
    .leftJoin(stockLocationsTable, eq(stockMovementsTable.locationId, stockLocationsTable.id))
    .where(and(
      eq(stockMovementsTable.ownerId, input.ownerId),
      eq(warehousesTable.ownerId, input.ownerId),
      eq(stockMovementsTable.sourceReference, sourceReference),
      eq(stockMovementsTable.movementType, "receipt"),
      eq(stockMovementsTable.receiptSource, "production"),
    ))
    .orderBy(asc(stockMovementsTable.createdAt));
  const existing = existingRows.find(
    (row) => row.warehouseType !== "quarantine" && row.warehouseType !== "scrap",
  ) ?? existingRows[0];
  if (existing) {
    return {
      kind: "existing",
      receipt: {
        stockMovementId: existing.stockMovementId,
        warehouseId: existing.warehouseId,
        warehouseName: existing.warehouseName,
        locationId: existing.locationId,
        locationCode: existing.locationCode,
        locationName: existing.locationName ?? "Rafı belirlenmemiş",
        quantity: Number(existing.quantity),
      },
      missingPrerequisites: [],
    };
  }

  const cost = await calculateWorkOrderCost(tx, input.ownerId, input.workOrder.id);
  if (cost.status !== "ready" || cost.unitCost === null || cost.outputQuantity <= 0) {
    return {
      kind: "cost-incomplete",
      receipt: null,
      missingPrerequisites: cost.missingPrerequisites.length
        ? cost.missingPrerequisites
        : ["Hesaplanabilir, kalite onaylı üretim miktarı bulunamadı."],
    };
  }

  const [warehouse] = await tx.select({
    id: warehousesTable.id,
    name: warehousesTable.name,
    type: warehousesTable.type,
  }).from(warehousesTable).where(and(
    eq(warehousesTable.id, input.warehouseId),
    eq(warehousesTable.ownerId, input.ownerId),
  )).limit(1);
  if (!warehouse || warehouse.type === "quarantine" || warehouse.type === "scrap") {
    throw new Error("Kalite onaylı üretim için normal veya emanet depo seçilmelidir.");
  }
  const [location] = input.locationId
    ? await tx.select({
        id: stockLocationsTable.id,
        code: stockLocationsTable.code,
        name: stockLocationsTable.name,
      }).from(stockLocationsTable).where(and(
        eq(stockLocationsTable.id, input.locationId),
        eq(stockLocationsTable.warehouseId, warehouse.id),
      )).limit(1)
    : [undefined];
  if (input.locationId && !location) {
    throw new Error("Seçilen üretim giriş rafı bu depoya ait değil.");
  }

  await ensureStockCostInitialized(tx, input.ownerId, input.stockCard, warehouse.id);
  const unitCost = roundStockCost(cost.unitCost);
  const totalCost = roundStockCost(cost.outputQuantity * unitCost);
  const [movement] = await tx.insert(stockMovementsTable).values({
    ownerId: input.ownerId,
    stockCardId: input.stockCard.id,
    movementType: "receipt",
    warehouseId: warehouse.id,
    targetWarehouseId: null,
    locationId: input.locationId,
    quantity: cost.outputQuantity,
    movementDate: input.movementDate,
    notes: `İş emri ${input.workOrder.workOrderNumber} kalite onayıyla üretim girişi`,
    stockCountId: null,
    shipmentId: null,
    receiptSource: "production",
    sourceReference,
    unitCost,
    totalCost,
  }).returning();
  if (!movement) throw new Error("Kalite onaylı üretim stok girişi oluşturulamadı.");

  await recordStockTraceAllocations(tx, {
    ownerId: input.ownerId,
    stockCardId: input.stockCard.id,
    movement,
    allocations: productionTraceAllocations(
      input.stockCard.trackingMode,
      input.workOrder.lotNumber,
      input.workOrder.workOrderNumber,
      cost.outputQuantity,
    ),
  });
  await addStockCostLayer(tx, {
    ownerId: input.ownerId,
    stockCardId: input.stockCard.id,
    warehouseId: warehouse.id,
    movementId: movement.id,
    layerType: "receipt",
    quantity: cost.outputQuantity,
    unitCost,
  });
  await tx.insert(activitiesTable).values({
    ownerId: input.ownerId,
    entityType: "work_order",
    entityId: input.workOrder.id,
    title: "Kalite onaylı üretim stoğa alındı",
    details: `${input.workOrder.workOrderNumber} · ${cost.outputQuantity} adet · ${warehouse.name} · birim maliyet ${unitCost.toFixed(2)} TL`,
  });

  return {
    kind: "created",
    receipt: {
      stockMovementId: movement.id,
      warehouseId: warehouse.id,
      warehouseName: warehouse.name,
      locationId: location?.id ?? null,
      locationCode: location?.code ?? null,
      locationName: location?.name ?? "Rafı belirlenmemiş",
      quantity: cost.outputQuantity,
    },
    missingPrerequisites: [],
  };
}
