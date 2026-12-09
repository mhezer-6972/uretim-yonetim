import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { and, eq } from "drizzle-orm";
import { CreateShipmentBody } from "@workspace/api-zod";
import {
  db,
  ordersTable,
  shipmentsTable,
  shipmentItemsTable,
  stockCardsTable,
  stockMovementsTable,
  warehousesTable,
} from "@workspace/db";
import {
  findDuplicateCartonId,
  postShipmentInTransaction,
} from "../src/lib/shipmentPosting.ts";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

class RollbackFixture extends Error {}

async function inRollbackTransaction(
  work: (tx: Transaction) => Promise<void>,
): Promise<void> {
  try {
    await db.transaction(async (tx) => {
      await work(tx);
      throw new RollbackFixture();
    });
  } catch (error) {
    if (!(error instanceof RollbackFixture)) throw error;
  }
}

async function createFixture(
  tx: Transaction,
  options: { available: number; orderQuantity?: number },
) {
  const ownerId = `shipment-test-${randomUUID()}`;
  const [warehouse] = await tx
    .insert(warehousesTable)
    .values({
      ownerId,
      code: `WH-${randomUUID()}`,
      name: "Shipment test warehouse",
      type: "normal",
    })
    .returning();
  assert.ok(warehouse);

  const [stockCard] = await tx
    .insert(stockCardsTable)
    .values({
      ownerId,
      code: `ITEM-${randomUUID()}`,
      name: "Shipment test item",
      mainUnit: "adet",
      cartonQuantity: 1,
      productKind: "finished",
      trackingMode: "none",
    })
    .returning();
  assert.ok(stockCard);

  const [order] = options.orderQuantity
    ? await tx
        .insert(ordersTable)
        .values({
          ownerId,
          orderNumber: `ORD-${randomUUID()}`,
          customerName: "Shipment test customer",
          productName: "Shipment test item",
          quantity: options.orderQuantity,
          dueDate: "2026-10-01",
          status: "new",
        })
        .returning()
    : [undefined];

  if (options.available > 0) {
    await tx.insert(stockMovementsTable).values({
      ownerId,
      stockCardId: stockCard.id,
      movementType: "receipt",
      warehouseId: warehouse.id,
      targetWarehouseId: null,
      quantity: options.available,
      movementDate: "2026-10-01",
      notes: "Shipment test opening stock",
      stockCountId: null,
      shipmentId: null,
    });
  }

  return { ownerId, warehouse, stockCard, order };
}

function shipmentInput(
  fixture: Awaited<ReturnType<typeof createFixture>>,
  quantities: number[],
  overrides: { orderId?: string | null; requestKey?: string } = {},
) {
  return CreateShipmentBody.parse({
    orderId: overrides.orderId ?? null,
    customerAccountId: null,
    customerName: "Shipment test customer",
    warehouseId: fixture.warehouse.id,
    shipmentDate: "2026-10-01",
    requestKey: overrides.requestKey ?? randomUUID(),
    notes: null,
    items: quantities.map((quantity) => ({
      stockCardId: fixture.stockCard.id,
      quantity,
    })),
  });
}

function shipmentNumber(): string {
  return `SVK-TEST-${randomUUID()}`;
}

test("retrying the same request key returns its shipment without adding another issue", async () => {
  await inRollbackTransaction(async (tx) => {
    const fixture = await createFixture(tx, { available: 10 });
    const input = shipmentInput(fixture, [4]);

    const first = await postShipmentInTransaction(
      tx,
      fixture.ownerId,
      input,
      shipmentNumber(),
    );
    const retry = await postShipmentInTransaction(
      tx,
      fixture.ownerId,
      input,
      shipmentNumber(),
    );

    assert.equal(first.kind, "created");
    assert.equal(retry.kind, "existing");
    if (first.kind !== "created" || retry.kind !== "existing") return;
    assert.equal(retry.shipment.id, first.shipment.id);

    const shipmentItems = await tx
      .select()
      .from(shipmentItemsTable)
      .where(eq(shipmentItemsTable.shipmentId, first.shipment.id));
    const movements = await tx
      .select()
      .from(stockMovementsTable)
      .where(eq(stockMovementsTable.shipmentId, first.shipment.id));
    assert.equal(shipmentItems.length, 1);
    assert.equal(movements.length, 1);
  });
});

test("a shortage on a later line creates no shipment, issue, or order update", async () => {
  await inRollbackTransaction(async (tx) => {
    const fixture = await createFixture(tx, { available: 8, orderQuantity: 10 });
    assert.ok(fixture.order);
    const input = shipmentInput(fixture, [5, 4], { orderId: fixture.order.id });

    const result = await postShipmentInTransaction(
      tx,
      fixture.ownerId,
      input,
      shipmentNumber(),
    );

    assert.equal(result.kind, "insufficient");
    const shipments = await tx
      .select()
      .from(shipmentsTable)
      .where(and(
        eq(shipmentsTable.ownerId, fixture.ownerId),
        eq(shipmentsTable.requestKey, input.requestKey),
      ));
    const movements = await tx
      .select()
      .from(stockMovementsTable)
      .where(eq(stockMovementsTable.ownerId, fixture.ownerId));
    const [order] = await tx
      .select()
      .from(ordersTable)
      .where(eq(ordersTable.id, fixture.order.id));

    assert.equal(shipments.length, 0);
    assert.equal(movements.length, 1);
    assert.equal(movements[0]?.movementType, "receipt");
    assert.equal(order?.status, "new");
    assert.equal(order?.stockCardId, null);
  });
});

test("partial fulfillment leaves an order open and only the final shipment marks it shipped", async () => {
  await inRollbackTransaction(async (tx) => {
    const fixture = await createFixture(tx, { available: 10, orderQuantity: 10 });
    assert.ok(fixture.order);

    const partialInput = shipmentInput(fixture, [4], { orderId: fixture.order.id });
    const partial = await postShipmentInTransaction(
      tx,
      fixture.ownerId,
      partialInput,
      shipmentNumber(),
    );
    assert.equal(partial.kind, "created");

    let [order] = await tx
      .select()
      .from(ordersTable)
      .where(eq(ordersTable.id, fixture.order.id));
    assert.equal(order?.status, "new");

    const finalInput = shipmentInput(fixture, [6], { orderId: fixture.order.id });
    const final = await postShipmentInTransaction(
      tx,
      fixture.ownerId,
      finalInput,
      shipmentNumber(),
    );
    assert.equal(final.kind, "created");

    [order] = await tx
      .select()
      .from(ordersTable)
      .where(eq(ordersTable.id, fixture.order.id));
    assert.equal(order?.status, "shipped");

    const issues = await tx
      .select()
      .from(stockMovementsTable)
      .where(and(
        eq(stockMovementsTable.ownerId, fixture.ownerId),
        eq(stockMovementsTable.movementType, "issue"),
      ));
    assert.equal(issues.length, 2);
  });
});

test("duplicate carton IDs are rejected even when UUID letter casing differs", () => {
  const cartonId = "08b80cb2-1e33-4c34-a1bd-8d114d44f83d";
  assert.equal(
    findDuplicateCartonId([
      { cartonId },
      { cartonId: cartonId.toUpperCase() },
    ]),
    cartonId.toUpperCase(),
  );
  assert.equal(findDuplicateCartonId([{ cartonId }, { cartonId: randomUUID() }]), null);
});

test("references owned by another account are not found and produce no shipment", async () => {
  await inRollbackTransaction(async (tx) => {
    const local = await createFixture(tx, { available: 5 });
    const foreignOwnerId = `shipment-test-${randomUUID()}`;
    const [foreignWarehouse] = await tx
      .insert(warehousesTable)
      .values({
        ownerId: foreignOwnerId,
        code: `WH-${randomUUID()}`,
        name: "Foreign shipment test warehouse",
        type: "normal",
      })
      .returning();
    assert.ok(foreignWarehouse);

    const [foreignOrder] = await tx
      .insert(ordersTable)
      .values({
        ownerId: foreignOwnerId,
        orderNumber: `ORD-${randomUUID()}`,
        customerName: "Other account",
        productName: "Shipment test item",
        quantity: 5,
        dueDate: "2026-10-01",
        status: "new",
      })
      .returning();
    assert.ok(foreignOrder);

    const foreignOrderInput = shipmentInput(local, [1], { orderId: foreignOrder.id });
    const orderResult = await postShipmentInTransaction(
      tx,
      local.ownerId,
      foreignOrderInput,
      shipmentNumber(),
    );
    const foreignWarehouseInput = CreateShipmentBody.parse({
      ...shipmentInput(local, [1]),
      warehouseId: foreignWarehouse.id,
    });
    const warehouseResult = await postShipmentInTransaction(
      tx,
      local.ownerId,
      foreignWarehouseInput,
      shipmentNumber(),
    );

    assert.equal(orderResult.kind, "not-found");
    assert.equal(warehouseResult.kind, "not-found");
    const shipments = await tx
      .select()
      .from(shipmentsTable)
      .where(eq(shipmentsTable.ownerId, local.ownerId));
    assert.equal(shipments.length, 0);
  });
});