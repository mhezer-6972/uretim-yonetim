import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import express, { type Request } from "express";
import { and, eq } from "drizzle-orm";
import {
  activitiesTable,
  companiesTable,
  cartonLabelSettingsTable,
  db,
  shipmentItemsTable,
  shipmentsTable,
  stockCostInitializationsTable,
  stockCostLayersTable,
  stockCardsTable,
  stockLocationsTable,
  stockMovementCostAllocationsTable,
  stockMovementsTable,
  warehousesTable,
  workOrderCartonsTable,
  workOrdersTable,
} from "@workspace/db";
import shipmentsRouter from "../src/routes/shipments.ts";
import workOrdersRouter from "../src/routes/workOrders.ts";
import workOrderExecutionRouter from "../src/routes/workOrderExecution.ts";
import cartonLabelSettingsRouter from "../src/routes/carton-label-settings.ts";
import { workOrderStockReceiptReference } from "../src/lib/workOrderStockReceipt.ts";
import {
  ean13FromPrefix,
  incrementEan13Prefix,
} from "../src/lib/carton-ean13.ts";

type CartonFixture = Awaited<ReturnType<typeof createFixture>>;
type ApiRequest = (path: string, init?: RequestInit) => Promise<Response>;

async function createFixture(openingStock = 20) {
  const ownerId = `carton-api-test-${randomUUID()}`;
  await db.insert(companiesTable).values({
    ownerId,
    code: `COMPANY-${randomUUID()}`,
    name: "Carton API test company",
  });
  const [warehouse] = await db
    .insert(warehousesTable)
    .values({
      ownerId,
      code: `WH-${randomUUID()}`,
      name: "Carton API test warehouse",
      type: "normal",
    })
    .returning();
  assert.ok(warehouse);

  const [stockCard] = await db
    .insert(stockCardsTable)
    .values({
      ownerId,
      code: `ITEM-${randomUUID()}`,
      name: "Carton API test item",
      mainUnit: "adet",
      cartonQuantity: 1,
      productKind: "finished",
      trackingMode: "none",
    })
    .returning();
  assert.ok(stockCard);

  const [workOrder] = await db
    .insert(workOrdersTable)
    .values({
      ownerId,
      workOrderNumber: `WO-${randomUUID()}`,
      productName: stockCard.name,
      quantity: 20,
      plannedStart: "2026-10-03",
      dueDate: "2026-10-03",
      status: "in_progress",
      stockCardId: stockCard.id,
    })
    .returning();
  assert.ok(workOrder);

  const [carton] = await db
    .insert(workOrderCartonsTable)
    .values({
      ownerId,
      workOrderId: workOrder.id,
      cartonNumber: 1,
      quantity: 2,
    })
    .returning();
  assert.ok(carton);

  if (openingStock > 0) {
    await db.insert(stockMovementsTable).values({
      ownerId,
      stockCardId: stockCard.id,
      movementType: "receipt",
      warehouseId: warehouse.id,
      targetWarehouseId: null,
      quantity: openingStock,
      movementDate: "2026-10-03",
      notes: "Carton API test opening stock",
      stockCountId: null,
      shipmentId: null,
    });
  }

  return { ownerId, warehouse, stockCard, workOrder, carton };
}

async function deleteFixture(fixture: CartonFixture): Promise<void> {
  await db
    .delete(activitiesTable)
    .where(eq(activitiesTable.ownerId, fixture.ownerId));
  await db
    .delete(shipmentItemsTable)
    .where(eq(shipmentItemsTable.ownerId, fixture.ownerId));
  await db
    .delete(stockMovementCostAllocationsTable)
    .where(eq(stockMovementCostAllocationsTable.ownerId, fixture.ownerId));
  await db
    .delete(stockCostLayersTable)
    .where(eq(stockCostLayersTable.ownerId, fixture.ownerId));
  await db
    .delete(stockCostInitializationsTable)
    .where(eq(stockCostInitializationsTable.ownerId, fixture.ownerId));
  await db
    .delete(stockMovementsTable)
    .where(eq(stockMovementsTable.ownerId, fixture.ownerId));
  await db
    .delete(stockLocationsTable)
    .where(eq(stockLocationsTable.ownerId, fixture.ownerId));
  await db.delete(shipmentsTable).where(eq(shipmentsTable.ownerId, fixture.ownerId));
  await db
    .delete(workOrderCartonsTable)
    .where(eq(workOrderCartonsTable.ownerId, fixture.ownerId));
  await db
    .delete(cartonLabelSettingsTable)
    .where(eq(cartonLabelSettingsTable.ownerId, fixture.ownerId));
  await db.delete(workOrdersTable).where(eq(workOrdersTable.ownerId, fixture.ownerId));
  await db.delete(stockCardsTable).where(eq(stockCardsTable.ownerId, fixture.ownerId));
  await db.delete(warehousesTable).where(eq(warehousesTable.ownerId, fixture.ownerId));
  await db.delete(companiesTable).where(eq(companiesTable.ownerId, fixture.ownerId));
}

async function withFixture(
  work: (fixture: CartonFixture, request: ApiRequest) => Promise<void>,
  openingStock = 20,
): Promise<void> {
  const fixture = await createFixture(openingStock);
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const auth = Object.assign(
      () => ({ userId: fixture.ownerId, tokenType: "session_token" }),
      { [Symbol.for("@clerk/express.auth")]: true },
    );
    (req as Request & { auth: typeof auth }).auth = auth;
    next();
  });
  app.use(cartonLabelSettingsRouter);
  app.use(shipmentsRouter);
  app.use(workOrdersRouter);
  app.use(workOrderExecutionRouter);

  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address() as AddressInfo;
  const request: ApiRequest = (path, init) =>
    fetch(`http://127.0.0.1:${address.port}${path}`, init);

  try {
    await work(fixture, request);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
    await deleteFixture(fixture);
  }
}

function postJson(
  request: ApiRequest,
  path: string,
  body: unknown,
): Promise<Response> {
  return request(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function shipmentBody(fixture: CartonFixture, cartonId: string, locationId: string | null = null) {
  return {
    orderId: null,
    customerAccountId: null,
    customerName: "Carton API test customer",
    warehouseId: fixture.warehouse.id,
    shipmentDate: "2026-10-03",
    requestKey: randomUUID(),
    notes: null,
    items: [{ cartonId, locationId }],
  };
}

test("the remaining 10,000 units form four cartons at 2,500 units per carton", async () => {
  await withFixture(async (fixture, request) => {
    await db
      .update(stockCardsTable)
      .set({ cartonQuantity: 10_000 })
      .where(eq(stockCardsTable.id, fixture.stockCard.id));
    await db
      .update(workOrdersTable)
      .set({ quantity: 10_002 })
      .where(eq(workOrdersTable.id, fixture.workOrder.id));

    const response = await postJson(
      request,
      `/work-orders/${fixture.workOrder.id}/cartons/batch`,
      { quantityPerCarton: 2_500 },
    );
    assert.equal(response.status, 201);
    const cartons = await response.json();
    assert.deepEqual(cartons.map((carton: { quantity: number }) => carton.quantity), [
      2_500,
      2_500,
      2_500,
      2_500,
    ]);
    const ean13Values = cartons.map((carton: { ean13: string | null }) => carton.ean13);
    assert.ok(ean13Values.every((value: string | null) => value && /^[0-9]{13}$/.test(value)));
    assert.equal(new Set(ean13Values).size, ean13Values.length);
  });
});

test("saved carton label settings set the first EAN-13 values assigned to new cartons", async () => {
  await withFixture(async (fixture, request) => {
    const startingNumber = "400638133393";
    const initialSettings = await request("/settings/carton-label-settings");
    assert.equal(initialSettings.status, 200);
    assert.equal((await initialSettings.json()).template, "system");

    const save = await request("/settings/carton-label-settings", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        template: "formplast",
        ean13StartingNumber: startingNumber,
        customerSetting: false,
      }),
    });
    assert.equal(save.status, 200);
    assert.deepEqual(await save.json(), {
      template: "formplast",
      ean13StartingNumber: startingNumber,
      customerSetting: false,
    });

    const persisted = await request("/settings/carton-label-settings");
    assert.deepEqual(await persisted.json(), {
      template: "formplast",
      ean13StartingNumber: startingNumber,
      customerSetting: false,
    });

    const batch = await postJson(
      request,
      `/work-orders/${fixture.workOrder.id}/cartons/batch`,
      { quantityToPack: 2, quantityPerCarton: 1 },
    );
    assert.equal(batch.status, 201);
    const cartons = await batch.json();
    const nextStartingNumber = incrementEan13Prefix(startingNumber);
    assert.equal(cartons[0].ean13, ean13FromPrefix(startingNumber));
    assert.ok(nextStartingNumber);
    assert.equal(cartons[1].ean13, ean13FromPrefix(nextStartingNumber));
  });
});

test("a batch cannot exceed the stock-card carton capacity", async () => {
  await withFixture(async (fixture, request) => {
    await db
      .update(stockCardsTable)
      .set({ cartonQuantity: 10_000 })
      .where(eq(stockCardsTable.id, fixture.stockCard.id));

    const response = await postJson(
      request,
      `/work-orders/${fixture.workOrder.id}/cartons/batch`,
      { quantityToPack: 10, quantityPerCarton: 10_001 },
    );
    assert.equal(response.status, 409);
    const body = await response.json();
    assert.match(body.error, /kapasitesini aşamaz/);
  });
});

test("a work order without a carton standard can create separate custom carton groups", async () => {
  await withFixture(async (fixture, request) => {
    await db
      .update(workOrdersTable)
      .set({ quantity: 10_002, stockCardId: null })
      .where(eq(workOrdersTable.id, fixture.workOrder.id));

    const firstGroup = await postJson(
      request,
      `/work-orders/${fixture.workOrder.id}/cartons/batch`,
      { quantityToPack: 6_000, quantityPerCarton: 3_000 },
    );
    assert.equal(firstGroup.status, 201);
    const firstCartons = await firstGroup.json();
    assert.deepEqual(firstCartons.map((carton: { quantity: number }) => carton.quantity), [
      3_000,
      3_000,
    ]);

    const secondGroup = await postJson(
      request,
      `/work-orders/${fixture.workOrder.id}/cartons/batch`,
      { quantityToPack: 4_000, quantityPerCarton: 4_000 },
    );
    assert.equal(secondGroup.status, 201);
    const secondCartons = await secondGroup.json();
    assert.deepEqual(secondCartons.map((carton: { quantity: number }) => carton.quantity), [
      4_000,
    ]);
  });
});

test("cancellation and correction reject a missing or blank reason", async () => {
  await withFixture(async (fixture, request) => {
    const basePath = `/work-orders/${fixture.workOrder.id}/cartons/${fixture.carton.id}`;

    const cancellation = await postJson(request, `${basePath}/void`, {});
    assert.equal(cancellation.status, 400);

    const correction = await postJson(request, `${basePath}/replace`, {
      quantity: 3,
      reason: "   ",
    });
    assert.equal(correction.status, 400);

    const [carton] = await db
      .select()
      .from(workOrderCartonsTable)
      .where(eq(workOrderCartonsTable.id, fixture.carton.id));
    assert.equal(carton?.voidedAt, null);
  });
});

test("a correction preserves audit history, issues a fresh barcode, and makes the old barcode unusable", async () => {
  await withFixture(async (fixture, request) => {
    const response = await postJson(
      request,
      `/work-orders/${fixture.workOrder.id}/cartons/${fixture.carton.id}/replace`,
      { quantity: 3, reason: "Miktar düzeltmesi" },
    );
    assert.equal(response.status, 201);
    const replacement = await response.json();
    assert.notEqual(replacement.id, fixture.carton.id);
    assert.notEqual(replacement.id.toLowerCase(), fixture.carton.id.toLowerCase());
    assert.equal(replacement.cartonNumber, 2);
    assert.equal(replacement.quantity, 3);
    assert.match(replacement.ean13, /^[0-9]{13}$/);

    const [oldCarton] = await db
      .select()
      .from(workOrderCartonsTable)
      .where(eq(workOrderCartonsTable.id, fixture.carton.id));
    assert.ok(oldCarton?.voidedAt);
    assert.equal(oldCarton?.voidReason, "Miktar düzeltmesi");
    assert.equal(oldCarton?.voidedById, fixture.ownerId);
    assert.equal(oldCarton?.voidedByName, "Firma sahibi");
    assert.equal(oldCarton?.replacementCartonNumber, replacement.cartonNumber);

    const oldBarcodeResponse = await request(
      `/shipments/scan?barcode=${encodeURIComponent(fixture.carton.id)}`,
    );
    assert.equal(oldBarcodeResponse.status, 404);

    const replacementScan = await request(
      `/shipments/scan?barcode=${encodeURIComponent(replacement.id)}`,
    );
    assert.equal(replacementScan.status, 200);
    const scanned = await replacementScan.json();
    assert.equal(scanned.cartonId, replacement.id);
    assert.equal(scanned.quantity, 3);

    const ean13Scan = await request(
      `/shipments/scan?barcode=${encodeURIComponent(replacement.ean13)}`,
    );
    assert.equal(ean13Scan.status, 200);
    assert.equal((await ean13Scan.json()).cartonId, replacement.id);
  });
});

test("cancellation records its reason and actor and removes the old barcode from scanning", async () => {
  await withFixture(async (fixture, request) => {
    const response = await postJson(
      request,
      `/work-orders/${fixture.workOrder.id}/cartons/${fixture.carton.id}/void`,
      { reason: "Etiket hasarlı" },
    );
    assert.equal(response.status, 204);

    const [carton] = await db
      .select()
      .from(workOrderCartonsTable)
      .where(eq(workOrderCartonsTable.id, fixture.carton.id));
    assert.ok(carton?.voidedAt);
    assert.equal(carton?.voidReason, "Etiket hasarlı");
    assert.equal(carton?.voidedById, fixture.ownerId);
    assert.equal(carton?.voidedByName, "Firma sahibi");

    const scan = await request(
      `/shipments/scan?barcode=${encodeURIComponent(fixture.carton.id)}`,
    );
    assert.equal(scan.status, 404);
  });
});

test("a shipment-linked carton rejects both cancellation and correction", async () => {
  await withFixture(async (fixture, request) => {
    const shipment = await postJson(
      request,
      "/shipments",
      shipmentBody(fixture, fixture.carton.id),
    );
    assert.equal(shipment.status, 201);

    const basePath = `/work-orders/${fixture.workOrder.id}/cartons/${fixture.carton.id}`;
    const cancellation = await postJson(request, `${basePath}/void`, {
      reason: "İptal denemesi",
    });
    const correction = await postJson(request, `${basePath}/replace`, {
      quantity: 3,
      reason: "Düzeltme denemesi",
    });

    assert.equal(cancellation.status, 409);
    assert.equal(correction.status, 409);
  });
});

test("shipment and carton correction cannot both succeed when started concurrently", async () => {
  await withFixture(async (fixture, request) => {
    const cartonPath =
      `/work-orders/${fixture.workOrder.id}/cartons/${fixture.carton.id}/replace`;
    const [shipment, correction] = await Promise.all([
      postJson(request, "/shipments", shipmentBody(fixture, fixture.carton.id)),
      postJson(request, cartonPath, {
        quantity: 3,
        reason: "Miktar düzeltmesi",
      }),
    ]);

    const shipmentSucceeded = shipment.status === 201;
    const correctionSucceeded = correction.status === 201;
    assert.equal(
      shipmentSucceeded && correctionSucceeded,
      false,
      "shipment and correction must serialize on their shared work-order lock",
    );
    assert.equal(
      Number(shipmentSucceeded) + Number(correctionSucceeded),
      1,
      "exactly one operation should commit",
    );
  });
});

test("unfinished work orders cannot create production stock receipts", async () => {
  await withFixture(async (fixture, request) => {
    const response = await postJson(
      request,
      `/work-orders/${fixture.workOrder.id}/stock-receipt`,
      { warehouseId: fixture.warehouse.id, unitCost: 2.75 },
    );
    assert.equal(response.status, 409);
    const body = await response.json();
    assert.match(body.error, /tamamlanmadan/);

    const receipts = await db
      .select()
      .from(stockMovementsTable)
      .where(eq(
        stockMovementsTable.sourceReference,
        workOrderStockReceiptReference(fixture.workOrder.id),
      ));
    assert.equal(receipts.length, 0);
  }, 0);
});

test("completed packed production enters FIFO stock once and shipment consumes that layer", async () => {
  await withFixture(async (fixture, request) => {
    const [location] = await db.insert(stockLocationsTable).values({
      ownerId: fixture.ownerId,
      warehouseId: fixture.warehouse.id,
      code: `FG-${randomUUID()}`,
      name: "Mamul rafı",
    }).returning();
    assert.ok(location);
    await db
      .update(workOrdersTable)
      .set({ status: "completed" })
      .where(eq(workOrdersTable.id, fixture.workOrder.id));
    await db.insert(workOrderCartonsTable).values([
      {
        ownerId: fixture.ownerId,
        workOrderId: fixture.workOrder.id,
        cartonNumber: 2,
        quantity: 3,
      },
      {
        ownerId: fixture.ownerId,
        workOrderId: fixture.workOrder.id,
        cartonNumber: 3,
        quantity: 8,
        voidedAt: new Date(),
        voidReason: "Test voided carton",
      },
    ]);

    const receiptResponse = await postJson(
      request,
      `/work-orders/${fixture.workOrder.id}/stock-receipt`,
      { warehouseId: fixture.warehouse.id, locationId: location.id, unitCost: 2.75 },
    );
    assert.equal(receiptResponse.status, 201);
    const receipt = await receiptResponse.json();
    assert.equal(receipt.quantity, 5);
    assert.equal(receipt.warehouseId, fixture.warehouse.id);
    assert.equal(receipt.warehouseName, fixture.warehouse.name);
    assert.equal(receipt.locationId, location.id);
    assert.equal(receipt.locationCode, location.code);
    assert.equal(receipt.locationName, location.name);

    const executionResponse = await request(
      `/work-orders/${fixture.workOrder.id}/execution`,
    );
    assert.equal(executionResponse.status, 200);
    const execution = await executionResponse.json();
    assert.equal(execution.packedQuantity, 5);
    assert.equal(execution.productionReceipt.stockMovementId, receipt.stockMovementId);
    assert.equal(execution.productionReceipt.quantity, 5);
    assert.equal(execution.productionReceipt.locationId, location.id);
    assert.equal(execution.productionReceipt.locationName, location.name);

    const retryResponse = await postJson(
      request,
      `/work-orders/${fixture.workOrder.id}/stock-receipt`,
      { warehouseId: fixture.warehouse.id, unitCost: 9.99 },
    );
    assert.equal(retryResponse.status, 200);
    const retryReceipt = await retryResponse.json();
    assert.equal(retryReceipt.stockMovementId, receipt.stockMovementId);

    const receiptMovements = await db
      .select()
      .from(stockMovementsTable)
      .where(and(
        eq(stockMovementsTable.ownerId, fixture.ownerId),
        eq(
          stockMovementsTable.sourceReference,
          workOrderStockReceiptReference(fixture.workOrder.id),
        ),
        eq(stockMovementsTable.receiptSource, "production"),
      ));
    assert.equal(receiptMovements.length, 1);
    assert.equal(receiptMovements[0]?.quantity, 5);
    assert.equal(receiptMovements[0]?.unitCost, 2.75);
    assert.equal(receiptMovements[0]?.totalCost, 13.75);

    const [productionLayer] = await db
      .select()
      .from(stockCostLayersTable)
      .where(eq(
        stockCostLayersTable.sourceMovementId,
        receipt.stockMovementId,
      ));
    assert.ok(productionLayer);
    assert.equal(productionLayer.originalQuantity, 5);
    assert.equal(productionLayer.unitCost, 2.75);

    const addMoreCartons = await postJson(
      request,
      `/work-orders/${fixture.workOrder.id}/cartons/batch`,
      { quantityToPack: 1, quantityPerCarton: 1 },
    );
    assert.equal(addMoreCartons.status, 409);

    const deletion = await request(`/work-orders/${fixture.workOrder.id}`, {
      method: "DELETE",
    });
    assert.equal(deletion.status, 409);

    const shipment = await postJson(
      request,
      "/shipments",
      shipmentBody(fixture, fixture.carton.id, location.id),
    );
    assert.equal(shipment.status, 201);

    const [issueMovement] = await db
      .select()
      .from(stockMovementsTable)
      .where(and(
        eq(stockMovementsTable.ownerId, fixture.ownerId),
        eq(stockMovementsTable.movementType, "issue"),
      ));
    assert.ok(issueMovement);
    assert.equal(issueMovement.quantity, 2);
    assert.equal(issueMovement.totalCost, 5.5);

    const [allocation] = await db
      .select()
      .from(stockMovementCostAllocationsTable)
      .where(eq(
        stockMovementCostAllocationsTable.movementId,
        issueMovement.id,
      ));
    assert.ok(allocation);
    assert.equal(allocation.costLayerId, productionLayer.id);
    assert.equal(allocation.unitCost, 2.75);

    const movements = await db
      .select()
      .from(stockMovementsTable)
      .where(eq(stockMovementsTable.ownerId, fixture.ownerId));
    const available = movements.reduce(
      (total, movement) =>
        total + (movement.movementType === "issue" ? -movement.quantity : movement.quantity),
      0,
    );
    assert.equal(available, 3);
  }, 0);
});