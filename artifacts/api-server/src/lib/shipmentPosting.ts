import {
  and,
  eq,
  inArray,
  isNull,
  or,
  sql,
} from "drizzle-orm";
import {
  CreateShipmentBody,
} from "@workspace/api-zod";
import {
  activitiesTable,
  businessPartnersTable,
  db,
  ordersTable,
  shipmentItemsTable,
  shipmentsTable,
  stockCardsTable,
  stockLocationsTable,
  stockMovementsTable,
  warehousesTable,
  workOrderCartonsTable,
  workOrdersTable,
} from "@workspace/db";
import {
  consumeStockFifo,
  ensureStockCostInitialized,
} from "./stockFifo";
import { allocateFiscalNumber } from "./fiscal-document-numbers";
import { findUninspectedFinalProductionCards } from "./qualityProductionRelease";
import { recordStockTraceAllocations } from "./stock-trace-allocations";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type ShipmentRow = typeof shipmentsTable.$inferSelect;
type ShipmentItemRow = typeof shipmentItemsTable.$inferSelect;
export type ShipmentInput = typeof CreateShipmentBody._output;

type ResolvedItem = {
  stockCardId: string;
  stockCode: string;
  stockName: string;
  unit: string;
  quantity: number;
  locationId: string | null;
  cartonId: string | null;
};

function serializeShipment(shipment: ShipmentRow, items: ShipmentItemRow[]) {
  return {
    ...shipment,
    shipmentDate: shipment.shipmentDate,
    createdAt: shipment.createdAt.toISOString(),
    items: items.map((item) => ({ ...item })),
  };
}

function roundQuantity(value: number): number {
  return Math.round((value + Number.EPSILON) * 10_000) / 10_000;
}

async function readShipment(
  tx: Transaction,
  ownerId: string,
  shipment: ShipmentRow,
) {
  const items = await tx
    .select()
    .from(shipmentItemsTable)
    .where(and(
      eq(shipmentItemsTable.ownerId, ownerId),
      eq(shipmentItemsTable.shipmentId, shipment.id),
    ))
    .orderBy(shipmentItemsTable.createdAt, shipmentItemsTable.id);
  return serializeShipment(shipment, items);
}

async function shippedQuantityForOrder(
  tx: Transaction,
  ownerId: string,
  orderId: string,
): Promise<number> {
  const [result] = await tx
    .select({
      quantity: sql<number>`coalesce(sum(${shipmentItemsTable.quantity}), 0)::float8`,
    })
    .from(shipmentItemsTable)
    .innerJoin(shipmentsTable, eq(shipmentItemsTable.shipmentId, shipmentsTable.id))
    .where(and(
      eq(shipmentsTable.ownerId, ownerId),
      eq(shipmentsTable.orderId, orderId),
    ));
  return Number(result?.quantity ?? 0);
}

export function findDuplicateCartonId(
  items: readonly { cartonId?: string }[],
): string | null {
  const seen = new Set<string>();
  for (const item of items) {
    if (!item.cartonId) continue;
    const normalizedId = item.cartonId.toLowerCase();
    if (seen.has(normalizedId)) return item.cartonId;
    seen.add(normalizedId);
  }
  return null;
}

/**
 * All writes performed here are part of the caller's transaction. Returning a
 * conflict or shortage before the first insert leaves shipment, stock, and
 * order records untouched; a database error rolls back the same transaction.
 */
export async function postShipmentInTransaction(
  tx: Transaction,
  ownerId: string,
  input: ShipmentInput,
  shipmentNumber?: string,
) {
  const shipmentDate = input.shipmentDate.toISOString().slice(0, 10);
  const freeTextCustomer = input.customerName.trim();

  const [existing] = await tx
    .select()
    .from(shipmentsTable)
    .where(and(
      eq(shipmentsTable.ownerId, ownerId),
      eq(shipmentsTable.requestKey, input.requestKey),
    ))
    .limit(1);
  if (existing) {
    return {
      kind: "existing" as const,
      shipment: await readShipment(tx, ownerId, existing),
    };
  }

  let order: typeof ordersTable.$inferSelect | null = null;
  if (input.orderId) {
    const [foundOrder] = await tx
      .select()
      .from(ordersTable)
      .where(and(
        eq(ordersTable.id, input.orderId),
        eq(ordersTable.ownerId, ownerId),
      ))
      .limit(1)
      .for("update");
    if (!foundOrder) return { kind: "not-found" as const };
    if (foundOrder.status === "cancelled" || foundOrder.status === "shipped") {
      return {
        kind: "conflict" as const,
        message: "İptal edilmiş veya tamamı sevk edilmiş siparişe yeni sevkiyat eklenemez.",
      };
    }
    order = foundOrder;
  }

  const [warehouse] = await tx
    .select({ id: warehousesTable.id, type: warehousesTable.type })
    .from(warehousesTable)
    .where(and(
      eq(warehousesTable.id, input.warehouseId),
      eq(warehousesTable.ownerId, ownerId),
    ))
    .limit(1);
  if (!warehouse) return { kind: "not-found" as const };
  if (warehouse.type === "quarantine" || warehouse.type === "scrap") {
    return {
      kind: "conflict" as const,
      message: "Karantina veya hurda deposundaki stok sevkiyata çıkarılamaz.",
    };
  }

  let linkedAccount: typeof businessPartnersTable.$inferSelect | null = null;
  if (!order && input.customerAccountId) {
    const [account] = await tx
      .select()
      .from(businessPartnersTable)
      .where(and(
        eq(businessPartnersTable.id, input.customerAccountId),
        eq(businessPartnersTable.ownerId, ownerId),
      ))
      .limit(1);
    if (!account || account.type !== "customer" || !account.active) {
      return { kind: "not-found" as const };
    }
    linkedAccount = account;
  }

  const resolvedItems: ResolvedItem[] = [];
  for (const item of input.items) {
    if (!item.cartonId) {
      resolvedItems.push({
        stockCardId: item.stockCardId!,
        stockCode: "",
        stockName: "",
        unit: "",
        quantity: roundQuantity(item.quantity!),
        locationId: item.locationId ?? null,
        cartonId: null,
      });
      continue;
    }

    // Corrections and cancellations lock the work order before mutating its
    // cartons. Shipment posting must take the same lock before it reads a
    // carton, so only one side of a shipment/correction race can commit.
    const [cartonReference] = await tx
      .select({ workOrderId: workOrderCartonsTable.workOrderId })
      .from(workOrderCartonsTable)
      .where(and(
        eq(workOrderCartonsTable.id, item.cartonId),
        eq(workOrderCartonsTable.ownerId, ownerId),
        isNull(workOrderCartonsTable.voidedAt),
      ))
      .limit(1);
    if (!cartonReference) return { kind: "not-found" as const };

    const [lockedWorkOrder] = await tx
      .select({ id: workOrdersTable.id })
      .from(workOrdersTable)
      .where(and(
        eq(workOrdersTable.id, cartonReference.workOrderId),
        eq(workOrdersTable.ownerId, ownerId),
      ))
      .limit(1)
      .for("update");
    if (!lockedWorkOrder) return { kind: "not-found" as const };

    const [packageResult] = await tx
      .select({
        carton: workOrderCartonsTable,
        workOrder: workOrdersTable,
        stockCard: stockCardsTable,
      })
      .from(workOrderCartonsTable)
      .innerJoin(workOrdersTable, eq(workOrderCartonsTable.workOrderId, workOrdersTable.id))
      .innerJoin(stockCardsTable, eq(workOrdersTable.stockCardId, stockCardsTable.id))
      .where(and(
        eq(workOrderCartonsTable.id, item.cartonId),
        eq(workOrderCartonsTable.ownerId, ownerId),
        isNull(workOrderCartonsTable.voidedAt),
        eq(workOrdersTable.ownerId, ownerId),
        eq(stockCardsTable.ownerId, ownerId),
      ))
      .limit(1);
    if (!packageResult) return { kind: "not-found" as const };

    const [alreadyShipped] = await tx
      .select({ id: shipmentItemsTable.id })
      .from(shipmentItemsTable)
      .where(and(
        eq(shipmentItemsTable.ownerId, ownerId),
        eq(shipmentItemsTable.cartonId, packageResult.carton.id),
      ))
      .limit(1);
    if (alreadyShipped) {
      return {
        kind: "conflict" as const,
        message: `Paket ${packageResult.carton.cartonNumber} daha önce sevk edilmiş.`,
      };
    }
    if (!order && packageResult.workOrder.orderId) {
      return {
        kind: "conflict" as const,
        message: "Bir siparişe bağlı paket, siparişsiz irsaliyede kullanılamaz.",
      };
    }
    if (order && packageResult.workOrder.orderId && packageResult.workOrder.orderId !== order.id) {
      return {
        kind: "conflict" as const,
        message: "Okutulan paket seçili siparişe bağlı değil.",
      };
    }
    resolvedItems.push({
      stockCardId: packageResult.stockCard.id,
      stockCode: packageResult.stockCard.code,
      stockName: packageResult.stockCard.name,
      unit: packageResult.stockCard.mainUnit,
      quantity: packageResult.carton.quantity,
      locationId: item.locationId ?? null,
      cartonId: packageResult.carton.id,
    });
  }

  const stockCardIds = [...new Set(resolvedItems.map((item) => item.stockCardId))].sort();
  const stockCards = stockCardIds.length
    ? await tx
        .select()
        .from(stockCardsTable)
        .where(and(
          eq(stockCardsTable.ownerId, ownerId),
          inArray(stockCardsTable.id, stockCardIds),
        ))
        .orderBy(stockCardsTable.id)
        .for("update")
    : [];
  if (stockCards.length !== stockCardIds.length) {
    return { kind: "not-found" as const };
  }
  const uninspectedFinalCards = await findUninspectedFinalProductionCards(tx, ownerId, stockCardIds);
  if (uninspectedFinalCards.size) {
    const blockedCard = stockCards.find((card) => uninspectedFinalCards.has(card.id));
    return {
      kind: "conflict" as const,
      message: `${blockedCard?.code ?? "Mamul"} için Final kalite kontrolü bekleyen üretim girişi var. Kalite kontrolünü tamamlamadan stok sevk edilemez.`,
    };
  }
  const stockCardById = new Map(stockCards.map((card) => [card.id, card]));
  for (const item of resolvedItems) {
    const card = stockCardById.get(item.stockCardId);
    if (!card) return { kind: "not-found" as const };
    if (!item.cartonId) {
      item.stockCode = card.code;
      item.stockName = card.name;
      item.unit = card.mainUnit;
    }
  }

  if (order) {
    if (stockCardIds.length !== 1) {
      return {
        kind: "conflict" as const,
        message: "Tek ürünlü siparişe aynı stok kartından ürünler ekleyin.",
      };
    }
    const shipmentStockCardId = stockCardIds[0]!;
    if (order.stockCardId && order.stockCardId !== shipmentStockCardId) {
      return {
        kind: "conflict" as const,
        message: "Okutulan ürün siparişe bağlı stok kartıyla eşleşmiyor.",
      };
    }
    const alreadyShippedQuantity = await shippedQuantityForOrder(tx, ownerId, order.id);
    const remainingQuantity = roundQuantity(order.quantity - alreadyShippedQuantity);
    const requestedQuantity = roundQuantity(
      resolvedItems.reduce((sum, item) => sum + item.quantity, 0),
    );
    if (requestedQuantity > remainingQuantity) {
      return {
        kind: "conflict" as const,
        message: `Bu siparişte kalan miktar ${remainingQuantity} ${stockCardById.get(shipmentStockCardId)!.mainUnit}.`,
      };
    }
  }

  const relevantMovements = await tx
    .select()
    .from(stockMovementsTable)
    .where(and(
      eq(stockMovementsTable.ownerId, ownerId),
      inArray(stockMovementsTable.stockCardId, stockCardIds),
      or(
        eq(stockMovementsTable.warehouseId, input.warehouseId),
        eq(stockMovementsTable.targetWarehouseId, input.warehouseId),
      ),
    ));
  const requestedLocations = [...new Set(resolvedItems.flatMap((item) => item.locationId ? [item.locationId] : []))];
  if (requestedLocations.length) {
    const locations = await tx.select({
      id: stockLocationsTable.id,
      warehouseId: stockLocationsTable.warehouseId,
      isActive: stockLocationsTable.isActive,
    }).from(stockLocationsTable).where(and(
      eq(stockLocationsTable.ownerId, ownerId),
      inArray(stockLocationsTable.id, requestedLocations),
    ));
    if (locations.length !== requestedLocations.length || locations.some((location) =>
      location.warehouseId !== input.warehouseId || location.isActive !== "active",
    )) {
      return { kind: "conflict" as const, message: "Sevkiyat satırlarından birinde seçilen raf geçersiz, pasif veya seçilen depoya ait değil." };
    }
  }
  const locationKey = (cardId: string, locationId: string | null) => `${cardId}:${locationId ?? "unassigned"}`;
  const availableByLocation = new Map<string, number>();
  const addLocationBalance = (cardId: string, locationId: string | null, delta: number) => {
    const key = locationKey(cardId, locationId);
    availableByLocation.set(key, roundQuantity((availableByLocation.get(key) ?? 0) + delta));
  };
  for (const movement of relevantMovements) {
    const quantity = movement.quantity;
    if (movement.movementType === "receipt" && movement.warehouseId === input.warehouseId) {
      addLocationBalance(movement.stockCardId, movement.locationId, quantity);
    } else if (movement.movementType === "issue" && movement.warehouseId === input.warehouseId) {
      addLocationBalance(movement.stockCardId, movement.locationId, -quantity);
    } else if (movement.movementType === "transfer") {
      if (movement.warehouseId === input.warehouseId) addLocationBalance(movement.stockCardId, movement.locationId, -quantity);
      if (movement.targetWarehouseId === input.warehouseId) addLocationBalance(movement.stockCardId, movement.targetLocationId, quantity);
    } else if (movement.movementType === "count_adjustment" && movement.warehouseId === input.warehouseId) {
      addLocationBalance(movement.stockCardId, movement.locationId, quantity);
    }
  }
  const requiredByLocation = new Map<string, { stockCardId: string; locationId: string | null; quantity: number }>();
  for (const item of resolvedItems) {
    const key = locationKey(item.stockCardId, item.locationId);
    const current = requiredByLocation.get(key);
    requiredByLocation.set(key, {
      stockCardId: item.stockCardId,
      locationId: item.locationId,
      quantity: roundQuantity((current?.quantity ?? 0) + item.quantity),
    });
  }
  for (const [key, required] of requiredByLocation) {
    const available = availableByLocation.get(key) ?? 0;
    if (required.quantity > available) {
      const card = stockCardById.get(required.stockCardId)!;
      return {
        kind: "insufficient" as const,
        message: `${card.code} için ${required.locationId ? "seçilen rafta" : "rafı belirlenmemiş stokta"} yeterli miktar yok. Kullanılabilir: ${available} ${card.mainUnit}.`,
      };
    }
  }
  for (const stockCardId of stockCardIds) {
    const card = stockCardById.get(stockCardId);
    if (!card) return { kind: "not-found" as const };
    await ensureStockCostInitialized(tx, ownerId, card, input.warehouseId);
  }

  const customer = order
    ? order.customerName
    : linkedAccount?.name ?? freeTextCustomer;
  const accountId = order?.customerAccountId ?? linkedAccount?.id ?? null;
  shipmentNumber ??= await allocateFiscalNumber(tx, ownerId, "shipment", shipmentDate);
  const [shipment] = await tx
    .insert(shipmentsTable)
    .values({
      ownerId,
      requestKey: input.requestKey,
      shipmentNumber,
      orderId: order?.id ?? null,
      customerAccountId: accountId,
      customerName: customer,
      warehouseId: input.warehouseId,
      shipmentDate,
      notes: input.notes?.trim() || null,
    })
    .returning();
  if (!shipment) throw new Error("Sevkiyat kaydı oluşturulamadı.");

  const movementNotes = order
    ? `Sevkiyat ${shipment.shipmentNumber} · Sipariş ${order.orderNumber}`
    : `Sevkiyat ${shipment.shipmentNumber}`;
  const itemRows: ShipmentItemRow[] = [];
  for (const item of resolvedItems) {
    const [movement] = await tx.insert(stockMovementsTable).values({
      ownerId,
      stockCardId: item.stockCardId,
      movementType: "issue",
      warehouseId: input.warehouseId,
      targetWarehouseId: null,
      locationId: item.locationId,
      targetLocationId: null,
      quantity: item.quantity,
      movementDate: shipmentDate,
      notes: movementNotes,
      stockCountId: null,
      shipmentId: shipment.id,
      receiptSource: null,
      sourceReference: null,
      unitCost: null,
      totalCost: null,
    }).returning();
    if (!movement) throw new Error("Sevkiyat stok hareketi oluşturulamadı.");
    await recordStockTraceAllocations(tx, {
      ownerId,
      stockCardId: item.stockCardId,
      movement,
    });
    const cost = await consumeStockFifo(tx, {
      ownerId,
      stockCardId: item.stockCardId,
      warehouseId: input.warehouseId,
      movementId: movement.id,
      quantity: item.quantity,
    });
    await tx
      .update(stockMovementsTable)
      .set({ unitCost: cost.unitCost, totalCost: cost.totalCost })
      .where(eq(stockMovementsTable.id, movement.id));
    const [itemRow] = await tx
      .insert(shipmentItemsTable)
      .values({
        ownerId,
        shipmentId: shipment.id,
        stockCardId: item.stockCardId,
        stockCode: item.stockCode,
        stockName: item.stockName,
        unit: item.unit,
        quantity: item.quantity,
        locationId: item.locationId,
        cartonId: item.cartonId,
      })
      .returning();
    if (itemRow) itemRows.push(itemRow);
  }

  if (order) {
    const alreadyShippedQuantity = await shippedQuantityForOrder(tx, ownerId, order.id);
    const fullyShipped = alreadyShippedQuantity >= order.quantity - 0.0001;
    const orderUpdate: Partial<typeof ordersTable.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (!order.stockCardId) orderUpdate.stockCardId = stockCardIds[0]!;
    if (fullyShipped) orderUpdate.status = "shipped";
    if (Object.keys(orderUpdate).length > 1) {
      await tx
        .update(ordersTable)
        .set(orderUpdate)
        .where(and(
          eq(ordersTable.id, order.id),
          eq(ordersTable.ownerId, ownerId),
        ));
    }
    await tx.insert(activitiesTable).values({
      ownerId,
      entityType: "order",
      entityId: order.id,
      title: fullyShipped ? "Sipariş sevkiyatı tamamlandı" : "Kısmi sevkiyat kaydedildi",
      details: `${shipment.shipmentNumber} · ${roundQuantity(alreadyShippedQuantity)} / ${order.quantity} ${stockCardById.get(stockCardIds[0]!)!.mainUnit}`,
    });
  }

  return {
    kind: "created" as const,
    shipment: serializeShipment(shipment, itemRows),
  };
}