import { and, eq, or } from "drizzle-orm";
import {
  stockCardsTable,
  stockMovementsTable,
  warehousesTable,
} from "@workspace/db";
import { consumeStockFifo, ensureStockCostInitialized } from "./stockFifo";
import { recordStockTraceAllocations } from "./stock-trace-allocations";

type Transaction = Parameters<Parameters<typeof import("@workspace/db").db.transaction>[0]>[0];

export async function transferQualityStock(
  tx: Transaction,
  input: {
    ownerId: string;
    stockCardId: string;
    sourceWarehouseId: string;
    sourceLocationId: string | null;
    targetWarehouseId: string;
    targetLocationId: string | null;
    quantity: number;
    movementDate: string;
    notes: string;
    traceAllocations?: Array<{ identifier: string; quantity: number }>;
  },
): Promise<
  | { kind: "ok"; movementId: string }
  | { kind: "not-found" }
  | { kind: "insufficient"; available: number }
  | { kind: "same-location" }
> {
  if (
    input.sourceWarehouseId === input.targetWarehouseId &&
    input.sourceLocationId === input.targetLocationId
  ) {
    return { kind: "same-location" };
  }

  const [card] = await tx
    .select()
    .from(stockCardsTable)
    .where(and(
      eq(stockCardsTable.id, input.stockCardId),
      eq(stockCardsTable.ownerId, input.ownerId),
    ))
    .limit(1)
    .for("update");
  if (!card) return { kind: "not-found" };
  const [sourceWarehouse, targetWarehouse] = await Promise.all([
    tx.select({ id: warehousesTable.id }).from(warehousesTable).where(and(
      eq(warehousesTable.id, input.sourceWarehouseId),
      eq(warehousesTable.ownerId, input.ownerId),
    )).limit(1),
    tx.select({ id: warehousesTable.id }).from(warehousesTable).where(and(
      eq(warehousesTable.id, input.targetWarehouseId),
      eq(warehousesTable.ownerId, input.ownerId),
    )).limit(1),
  ]);
  if (!sourceWarehouse[0] || !targetWarehouse[0]) return { kind: "not-found" };

  const movements = await tx
    .select()
    .from(stockMovementsTable)
    .where(and(
      eq(stockMovementsTable.ownerId, input.ownerId),
      eq(stockMovementsTable.stockCardId, input.stockCardId),
      or(
        eq(stockMovementsTable.warehouseId, input.sourceWarehouseId),
        eq(stockMovementsTable.targetWarehouseId, input.sourceWarehouseId),
      ),
    ));
  let available = 0;
  for (const movement of movements) {
    if (movement.movementType === "receipt" && movement.warehouseId === input.sourceWarehouseId) {
      if (movement.locationId === input.sourceLocationId) available += movement.quantity;
    } else if (movement.movementType === "issue" && movement.warehouseId === input.sourceWarehouseId) {
      if (movement.locationId === input.sourceLocationId) available -= movement.quantity;
    } else if (movement.movementType === "transfer") {
      if (
        movement.warehouseId === input.sourceWarehouseId &&
        movement.locationId === input.sourceLocationId
      ) {
        available -= movement.quantity;
      }
      if (
        movement.targetWarehouseId === input.sourceWarehouseId &&
        movement.targetLocationId === input.sourceLocationId
      ) {
        available += movement.quantity;
      }
    } else if (
      movement.movementType === "count_adjustment" &&
      movement.warehouseId === input.sourceWarehouseId &&
      movement.locationId === input.sourceLocationId
    ) {
      available += movement.quantity;
    }
  }
  available = Math.round((available + Number.EPSILON) * 10_000) / 10_000;
  if (input.quantity > available) return { kind: "insufficient", available };

  await ensureStockCostInitialized(tx, input.ownerId, card, input.sourceWarehouseId);
  await ensureStockCostInitialized(tx, input.ownerId, card, input.targetWarehouseId);
  const [movement] = await tx
    .insert(stockMovementsTable)
    .values({
      ownerId: input.ownerId,
      stockCardId: input.stockCardId,
      movementType: "transfer",
      warehouseId: input.sourceWarehouseId,
      targetWarehouseId: input.targetWarehouseId,
      locationId: input.sourceLocationId,
      targetLocationId: input.targetLocationId,
      quantity: input.quantity,
      movementDate: input.movementDate,
      notes: input.notes,
      stockCountId: null,
      shipmentId: null,
      receiptSource: null,
      sourceReference: null,
      unitCost: null,
      totalCost: null,
    })
    .returning();
  if (!movement) throw new Error("Kalite stok transferi kaydedilemedi.");
  await recordStockTraceAllocations(tx, {
    ownerId: input.ownerId,
    stockCardId: input.stockCardId,
    movement,
    allocations: input.traceAllocations,
  });

  const cost = await consumeStockFifo(tx, {
    ownerId: input.ownerId,
    stockCardId: input.stockCardId,
    warehouseId: input.sourceWarehouseId,
    movementId: movement.id,
    quantity: input.quantity,
    targetWarehouseId: input.targetWarehouseId,
  });
  await tx
    .update(stockMovementsTable)
    .set({ unitCost: cost.unitCost, totalCost: cost.totalCost })
    .where(eq(stockMovementsTable.id, movement.id));

  return { kind: "ok", movementId: movement.id };
}
