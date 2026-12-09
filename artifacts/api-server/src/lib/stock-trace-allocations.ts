import { and, eq } from "drizzle-orm";
import {
  db,
  stockCardsTable,
  stockMovementTraceAllocationsTable,
  stockMovementsTable,
  stockTraceIdentitiesTable,
  stockLocationsTable,
} from "@workspace/db";
import type { StockMovementTraceInput } from "@workspace/api-zod";

type Transaction = Parameters<Parameters<typeof import("@workspace/db").db.transaction>[0]>[0];
type MovementRow = typeof stockMovementsTable.$inferSelect;
type AllocationInput = StockMovementTraceInput;

export class StockTraceConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StockTraceConflictError";
  }
}

function roundQuantity(value: number): number {
  return Math.round((value + Number.EPSILON) * 10_000) / 10_000;
}

function movementQuantityAt(
  movement: MovementRow,
  warehouseId: string,
  locationId: string | null,
): number {
  if (movement.movementType === "receipt") {
    return movement.warehouseId === warehouseId && movement.locationId === locationId
      ? movement.quantity
      : 0;
  }
  if (movement.movementType === "issue") {
    return movement.warehouseId === warehouseId && movement.locationId === locationId
      ? -movement.quantity
      : 0;
  }
  if (movement.movementType === "transfer") {
    if (movement.warehouseId === warehouseId && movement.locationId === locationId) {
      return -movement.quantity;
    }
    if (movement.targetWarehouseId === warehouseId && movement.targetLocationId === locationId) {
      return movement.quantity;
    }
    return 0;
  }
  return movement.warehouseId === warehouseId && movement.locationId === locationId
    ? movement.quantity
    : 0;
}

export async function getStockTraceBalances(
  tx: Transaction,
  input: { ownerId: string; stockCardId: string; warehouseId: string; locationId?: string | null },
): Promise<Array<{
  id: string;
  trackingType: "lot" | "serial";
  identifier: string;
  warehouseId: string;
  locationId: string | null;
  availableQuantity: number;
}>> {
  const rows = await tx.select({
    identity: stockTraceIdentitiesTable,
    allocation: stockMovementTraceAllocationsTable,
    movement: stockMovementsTable,
  }).from(stockMovementTraceAllocationsTable)
    .innerJoin(
      stockTraceIdentitiesTable,
      eq(stockTraceIdentitiesTable.id, stockMovementTraceAllocationsTable.traceIdentityId),
    )
    .innerJoin(
      stockMovementsTable,
      eq(stockMovementsTable.id, stockMovementTraceAllocationsTable.movementId),
    )
    .where(and(
      eq(stockMovementTraceAllocationsTable.ownerId, input.ownerId),
      eq(stockTraceIdentitiesTable.ownerId, input.ownerId),
      eq(stockTraceIdentitiesTable.stockCardId, input.stockCardId),
      eq(stockMovementsTable.ownerId, input.ownerId),
    ));
  const balances = new Map<string, {
    id: string;
    trackingType: "lot" | "serial";
    identifier: string;
    warehouseId: string;
    locationId: string | null;
    availableQuantity: number;
  }>();
  for (const row of rows) {
    const identity = row.identity;
    const allocation = row.allocation;
    const movement = row.movement;
    const keys = new Set<string>();
    if (movement.warehouseId === input.warehouseId) {
      keys.add(`${input.warehouseId}:${movement.locationId ?? ""}`);
    }
    if (movement.targetWarehouseId === input.warehouseId) {
      keys.add(`${input.warehouseId}:${movement.targetLocationId ?? ""}`);
    }
    for (const key of keys) {
      const [, locationKey] = key.split(":");
      const locationId = locationKey || null;
      if (input.locationId !== undefined && locationId !== input.locationId) continue;
      const balanceKey = `${identity.id}:${key}`;
      const existing = balances.get(balanceKey);
      const delta = movementQuantityAt(movement, input.warehouseId, locationId) === 0
        ? 0
        : Math.sign(movementQuantityAt(movement, input.warehouseId, locationId)) * allocation.quantity;
      if (!existing) {
        balances.set(balanceKey, {
          id: identity.id,
          trackingType: identity.trackingType,
          identifier: identity.identifier,
          warehouseId: input.warehouseId,
          locationId,
          availableQuantity: roundQuantity(delta),
        });
      } else {
        existing.availableQuantity = roundQuantity(existing.availableQuantity + delta);
      }
    }
  }
  return [...balances.values()].filter((item) => item.availableQuantity > 0)
    .sort((a, b) => a.identifier.localeCompare(b.identifier, "tr"));
}

async function getOrCreateIdentity(
  tx: Transaction,
  input: { ownerId: string; stockCardId: string; trackingType: "lot" | "serial"; identifier: string },
): Promise<typeof stockTraceIdentitiesTable.$inferSelect> {
  const [created] = await tx.insert(stockTraceIdentitiesTable).values({
    ...input,
  }).onConflictDoNothing().returning();
  if (created) return created;
  const [existing] = await tx.select().from(stockTraceIdentitiesTable).where(and(
    eq(stockTraceIdentitiesTable.ownerId, input.ownerId),
    eq(stockTraceIdentitiesTable.stockCardId, input.stockCardId),
    eq(stockTraceIdentitiesTable.trackingType, input.trackingType),
    eq(stockTraceIdentitiesTable.identifier, input.identifier),
  )).limit(1);
  if (!existing) throw new Error("Stok izleme kimliği oluşturulamadı.");
  return existing;
}

function normalizeAllocations(allocations: AllocationInput[]): AllocationInput[] {
  const combined = new Map<string, number>();
  for (const allocation of allocations) {
    const identifier = allocation.identifier.trim();
    if (!identifier || !Number.isFinite(allocation.quantity) || allocation.quantity <= 0) {
      throw new StockTraceConflictError("Lot veya seri numarası ve miktarı geçerli olmalıdır.");
    }
    combined.set(identifier, roundQuantity((combined.get(identifier) ?? 0) + allocation.quantity));
  }
  return [...combined].map(([identifier, quantity]) => ({ identifier, quantity }));
}

export async function recordStockTraceAllocations(
  tx: Transaction,
  input: {
    ownerId: string;
    stockCardId: string;
    movement: MovementRow;
    allocations?: AllocationInput[];
  },
): Promise<void> {
  const [card] = await tx.select({
    trackingMode: stockCardsTable.trackingMode,
  }).from(stockCardsTable).where(and(
    eq(stockCardsTable.id, input.stockCardId),
    eq(stockCardsTable.ownerId, input.ownerId),
  )).limit(1);
  if (!card) throw new StockTraceConflictError("Stok kartı bulunamadı.");
  const trackingType = card.trackingMode;
  if (trackingType !== "lot" && trackingType !== "serial") {
    if (input.allocations?.length) {
      throw new StockTraceConflictError("Takip biçimi olmayan stok kartına lot veya seri numarası eklenemez.");
    }
    return;
  }

  let allocations = normalizeAllocations(input.allocations ?? []);
  const requiredQuantity = roundQuantity(Math.abs(input.movement.quantity));
  if (input.movement.movementType === "receipt" || input.movement.movementType === "count_adjustment" && input.movement.quantity > 0) {
    if (!allocations.length) {
      throw new StockTraceConflictError(trackingType === "lot"
        ? "Lot takibi açık stok için girişte lot numarası ve miktarı girin."
        : "Seri takibi açık stok için her ürünün seri numarasını girin.");
    }
    const enteredQuantity = roundQuantity(allocations.reduce((sum, item) => sum + item.quantity, 0));
    if (enteredQuantity !== requiredQuantity) {
      throw new StockTraceConflictError(`Lot/seri miktarlarının toplamı hareket miktarıyla (${requiredQuantity}) aynı olmalıdır.`);
    }
    if (trackingType === "serial" && allocations.some((item) => item.quantity !== 1)) {
      throw new StockTraceConflictError("Seri takibinde her seri numarası tam olarak 1 adet temsil etmelidir.");
    }
    for (const allocation of allocations) {
      const identity = await getOrCreateIdentity(tx, {
        ownerId: input.ownerId,
        stockCardId: input.stockCardId,
        trackingType,
        identifier: allocation.identifier,
      });
      const [existing] = await tx.select({ id: stockMovementTraceAllocationsTable.id })
        .from(stockMovementTraceAllocationsTable)
        .where(and(
          eq(stockMovementTraceAllocationsTable.ownerId, input.ownerId),
          eq(stockMovementTraceAllocationsTable.movementId, input.movement.id),
          eq(stockMovementTraceAllocationsTable.traceIdentityId, identity.id),
        )).limit(1);
      if (existing) throw new StockTraceConflictError("Aynı lot/seri kaydı bu stok hareketine iki kez eklenemez.");
      await tx.insert(stockMovementTraceAllocationsTable).values({
        ownerId: input.ownerId,
        movementId: input.movement.id,
        traceIdentityId: identity.id,
        quantity: allocation.quantity,
      });
    }
    return;
  }

  if (!allocations.length) {
    const available = await getStockTraceBalances(tx, {
      ownerId: input.ownerId,
      stockCardId: input.stockCardId,
      warehouseId: input.movement.warehouseId,
      locationId: input.movement.locationId,
    });
    let remaining = requiredQuantity;
    const picked: AllocationInput[] = [];
    for (const trace of available) {
      const quantity = Math.min(trace.availableQuantity, remaining);
      if (quantity <= 0) continue;
      if (trackingType === "serial" && (quantity !== 1 || remaining < 1)) continue;
      picked.push({ identifier: trace.identifier, quantity });
      remaining = roundQuantity(remaining - quantity);
      if (remaining === 0) break;
    }
    if (remaining > 0) {
      throw new StockTraceConflictError(`Seçilen depo ve rafta izlenebilir lot/seri bakiyesi yetersiz. Eksik miktar: ${remaining}.`);
    }
    allocations = picked;
  }

  const available = await getStockTraceBalances(tx, {
    ownerId: input.ownerId,
    stockCardId: input.stockCardId,
    warehouseId: input.movement.warehouseId,
    locationId: input.movement.locationId,
  });
  const availableByIdentifier = new Map(available.map((trace) => [trace.identifier, trace.availableQuantity]));
  if (roundQuantity(allocations.reduce((sum, item) => sum + item.quantity, 0)) !== requiredQuantity) {
    throw new StockTraceConflictError(`Lot/seri miktarlarının toplamı hareket miktarıyla (${requiredQuantity}) aynı olmalıdır.`);
  }
  for (const allocation of allocations) {
    if ((availableByIdentifier.get(allocation.identifier) ?? 0) < allocation.quantity) {
      throw new StockTraceConflictError(`${allocation.identifier} lot/seri numarasının raftaki bakiyesi yetersiz.`);
    }
    const [identity] = await tx.select().from(stockTraceIdentitiesTable).where(and(
      eq(stockTraceIdentitiesTable.ownerId, input.ownerId),
      eq(stockTraceIdentitiesTable.stockCardId, input.stockCardId),
      eq(stockTraceIdentitiesTable.trackingType, trackingType),
      eq(stockTraceIdentitiesTable.identifier, allocation.identifier),
    )).limit(1);
    if (!identity) throw new StockTraceConflictError(`${allocation.identifier} lot/seri numarası bu stok kartında bulunamadı.`);
    await tx.insert(stockMovementTraceAllocationsTable).values({
      ownerId: input.ownerId,
      movementId: input.movement.id,
      traceIdentityId: identity.id,
      quantity: allocation.quantity,
    });
  }
}

export async function listStockTraceBalances(
  ownerId: string,
  stockCardId: string,
  warehouseId: string,
): Promise<Array<{
  id: string;
  stockCardId: string;
  trackingType: "lot" | "serial";
  identifier: string;
  warehouseId: string;
  locationId: string | null;
  locationName: string;
  availableQuantity: number;
}>> {
  return db.transaction(async (tx) => {
    const rows = await getStockTraceBalances(tx, { ownerId, stockCardId, warehouseId });
    const locationIds = [...new Set(rows.flatMap((row) => row.locationId ? [row.locationId] : []))];
    const locations = locationIds.length
      ? await tx.select({ id: stockLocationsTable.id, name: stockLocationsTable.name })
        .from(stockLocationsTable)
        .where(and(
          eq(stockLocationsTable.ownerId, ownerId),
          eq(stockLocationsTable.warehouseId, warehouseId),
        ))
      : [];
    const locationNames = new Map(locations.map((location) => [location.id, location.name]));
    return rows.map((row) => ({
      ...row,
      stockCardId,
      locationName: row.locationId ? locationNames.get(row.locationId) ?? "Bilinmeyen raf" : "Rafı belirlenmemiş",
    }));
  });
}
