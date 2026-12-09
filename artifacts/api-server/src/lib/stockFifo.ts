import { and, asc, eq, gt, or } from "drizzle-orm";
import {
  db,
  stockCardsTable,
  stockCostInitializationsTable,
  stockCostLayersTable,
  stockMovementCostAllocationsTable,
  stockMovementsTable,
} from "@workspace/db";
import { planStockFifoAllocations } from "./stockFifoMath";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type StockCardRow = typeof stockCardsTable.$inferSelect;

export class LegacyNegativeStockError extends Error {
  constructor() {
    super("Negatif geçmiş bakiye FIFO açılış maliyetine çevrilemez; önce stok sayımını düzeltin.");
    this.name = "LegacyNegativeStockError";
  }
}

export class FifoCostLayerShortageError extends Error {
  constructor() {
    super("FIFO maliyet katmanları mevcut stok miktarını karşılamıyor. İşlem geri alındı.");
    this.name = "FifoCostLayerShortageError";
  }
}

export function roundStockQuantity(value: number): number {
  return Math.round((value + Number.EPSILON) * 10_000) / 10_000;
}

export function roundStockCost(value: number): number {
  return Math.round((value + Number.EPSILON) * 10_000) / 10_000;
}

function deltaForWarehouse(
  movement: typeof stockMovementsTable.$inferSelect,
  warehouseId: string,
): number {
  if (movement.movementType === "receipt") {
    return movement.warehouseId === warehouseId ? movement.quantity : 0;
  }
  if (movement.movementType === "issue") {
    return movement.warehouseId === warehouseId ? -movement.quantity : 0;
  }
  if (movement.movementType === "transfer") {
    if (movement.warehouseId === warehouseId) return -movement.quantity;
    if (movement.targetWarehouseId === warehouseId) return movement.quantity;
    return 0;
  }
  return movement.warehouseId === warehouseId ? movement.quantity : 0;
}

async function calculateWarehouseBalance(
  tx: Transaction,
  ownerId: string,
  stockCardId: string,
  warehouseId: string,
): Promise<number> {
  const movements = await tx
    .select()
    .from(stockMovementsTable)
    .where(and(
      eq(stockMovementsTable.ownerId, ownerId),
      eq(stockMovementsTable.stockCardId, stockCardId),
      or(
        eq(stockMovementsTable.warehouseId, warehouseId),
        eq(stockMovementsTable.targetWarehouseId, warehouseId),
      ),
    ));
  return roundStockQuantity(
    movements.reduce((sum, movement) => sum + deltaForWarehouse(movement, warehouseId), 0),
  );
}

/**
 * Turns a warehouse/card's current legacy balance into one opening FIFO layer.
 * The initialization row is also written for zero balances so later writes do
 * not repeatedly scan the entire historical movement log.
 */
export async function ensureStockCostInitialized(
  tx: Transaction,
  ownerId: string,
  card: StockCardRow,
  warehouseId: string,
): Promise<void> {
  const [existing] = await tx
    .select({ id: stockCostInitializationsTable.id })
    .from(stockCostInitializationsTable)
    .where(and(
      eq(stockCostInitializationsTable.ownerId, ownerId),
      eq(stockCostInitializationsTable.stockCardId, card.id),
      eq(stockCostInitializationsTable.warehouseId, warehouseId),
    ))
    .limit(1);
  if (existing) return;

  const openingQuantity = await calculateWarehouseBalance(tx, ownerId, card.id, warehouseId);
  if (openingQuantity < 0) throw new LegacyNegativeStockError();
  const openingUnitCost = roundStockCost(card.purchasePrice);
  const [initialization] = await tx
    .insert(stockCostInitializationsTable)
    .values({
      ownerId,
      stockCardId: card.id,
      warehouseId,
      openingQuantity,
      openingUnitCost,
    })
    .onConflictDoNothing()
    .returning({ id: stockCostInitializationsTable.id });
  if (!initialization || openingQuantity === 0) return;

  await tx.insert(stockCostLayersTable).values({
    ownerId,
    stockCardId: card.id,
    warehouseId,
    sourceMovementId: null,
    sourceLayerId: null,
    layerType: "opening",
    originalQuantity: openingQuantity,
    remainingQuantity: openingQuantity,
    unitCost: openingUnitCost,
  });
}

export async function addStockCostLayer(
  tx: Transaction,
  input: {
    ownerId: string;
    stockCardId: string;
    warehouseId: string;
    movementId: string;
    layerType: "receipt" | "count_surplus";
    quantity: number;
    unitCost: number;
  },
): Promise<void> {
  const quantity = roundStockQuantity(input.quantity);
  const unitCost = roundStockCost(input.unitCost);
  if (quantity <= 0 || unitCost < 0) throw new Error("FIFO giriş katmanı için geçersiz miktar veya maliyet.");
  await tx.insert(stockCostLayersTable).values({
    ownerId: input.ownerId,
    stockCardId: input.stockCardId,
    warehouseId: input.warehouseId,
    sourceMovementId: input.movementId,
    sourceLayerId: null,
    layerType: input.layerType,
    originalQuantity: quantity,
    remainingQuantity: quantity,
    unitCost,
  });
}

/**
 * Consumes stock by oldest layer. For a transfer, the consumed quantities are
 * recreated in the destination with the same unit costs, preserving FIFO cost.
 */
export async function consumeStockFifo(
  tx: Transaction,
  input: {
    ownerId: string;
    stockCardId: string;
    warehouseId: string;
    movementId: string;
    quantity: number;
    targetWarehouseId?: string;
  },
): Promise<{ unitCost: number; totalCost: number }> {
  const requested = roundStockQuantity(input.quantity);
  if (requested <= 0) throw new Error("FIFO çıkış miktarı sıfırdan büyük olmalıdır.");

  const layers = await tx
    .select()
    .from(stockCostLayersTable)
    .where(and(
      eq(stockCostLayersTable.ownerId, input.ownerId),
      eq(stockCostLayersTable.stockCardId, input.stockCardId),
      eq(stockCostLayersTable.warehouseId, input.warehouseId),
      gt(stockCostLayersTable.remainingQuantity, 0),
    ))
    .orderBy(asc(stockCostLayersTable.createdAt), asc(stockCostLayersTable.id))
    .for("update");

  const plan = planStockFifoAllocations(layers, requested);
  if (plan.shortfall > 0) throw new FifoCostLayerShortageError();
  const allocations: Array<{
    ownerId: string;
    movementId: string;
    costLayerId: string;
    quantity: number;
    unitCost: number;
    totalCost: number;
  }> = [];

  for (const allocation of plan.allocations) {
    const layer = layers.find((item) => item.id === allocation.layerId);
    if (!layer) throw new Error("FIFO katmanı işlem sırasında bulunamadı.");
    await tx
      .update(stockCostLayersTable)
      .set({ remainingQuantity: allocation.remainingQuantity })
      .where(eq(stockCostLayersTable.id, layer.id));

    allocations.push({
      ownerId: input.ownerId,
      movementId: input.movementId,
      costLayerId: layer.id,
      quantity: allocation.quantity,
      unitCost: allocation.unitCost,
      totalCost: allocation.totalCost,
    });
    if (input.targetWarehouseId) {
      await tx.insert(stockCostLayersTable).values({
        ownerId: input.ownerId,
        stockCardId: input.stockCardId,
        warehouseId: input.targetWarehouseId,
        sourceMovementId: input.movementId,
        sourceLayerId: layer.id,
        layerType: "transfer",
        originalQuantity: allocation.quantity,
        remainingQuantity: allocation.quantity,
        unitCost: allocation.unitCost,
      });
    }
  }

  if (allocations.length) {
    await tx.insert(stockMovementCostAllocationsTable).values(allocations);
  }
  return {
    unitCost: plan.unitCost,
    totalCost: plan.totalCost,
  };
}