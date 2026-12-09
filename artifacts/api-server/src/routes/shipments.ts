import { randomUUID } from "node:crypto";
import {
  and,
  desc,
  eq,
  inArray,
  isNull,
  or,
} from "drizzle-orm";
import { Router, type IRouter, type Request, type Response } from "express";
import {
  CreateShipmentBody,
  CreateShipmentResponse,
  GetShipmentsResponse,
  ScanShipmentBarcodeQueryParams,
  ScanShipmentBarcodeResponse,
} from "@workspace/api-zod";
import {
  db,
  shipmentItemsTable,
  shipmentsTable,
  stockCardsTable,
  workOrderCartonsTable,
  workOrdersTable,
} from "@workspace/db";
import {
  requireProductionMenuPermission,
  resolveProductionAccess,
} from "../lib/productionAccess";
import type { ProductionMenuAction } from "../lib/employee-menu-access";
import {
  findDuplicateCartonId,
  postShipmentInTransaction,
} from "../lib/shipmentPosting";
import { StockTraceConflictError } from "../lib/stock-trace-allocations";
import { ean13CheckDigit } from "../lib/carton-ean13";
import { getShipmentBilling } from "../lib/invoice-shipments";

const router: IRouter = Router();
type ShipmentRow = typeof shipmentsTable.$inferSelect;
type ShipmentItemRow = typeof shipmentItemsTable.$inferSelect;

function serializeShipment(shipment: ShipmentRow, items: ShipmentItemRow[]) {
  return {
    ...shipment,
    shipmentDate: shipment.shipmentDate,
    createdAt: shipment.createdAt.toISOString(),
    items: items.map((item) => ({ ...item })),
  };
}

function serializeParsedShipment<
  T extends { shipmentDate: Date; createdAt: Date },
>(shipment: T) {
  return {
    ...shipment,
    shipmentDate: shipment.shipmentDate.toISOString().slice(0, 10),
    createdAt: shipment.createdAt.toISOString(),
  };
}

function databaseErrorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("code" in error)) return undefined;
  return typeof error.code === "string" ? error.code : undefined;
}

function dateOnly(value: Date | string): string {
  return value instanceof Date ? value.toISOString().slice(0, 10) : value;
}

function cartonBarcode(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function cartonEan13(value: string): boolean {
  return /^[0-9]{13}$/.test(value) &&
    ean13CheckDigit(value.slice(0, 12)) === value.slice(12);
}

async function requireShipmentMenuAccess(
  req: Request,
  res: Response,
  action: ProductionMenuAction,
): Promise<string | null> {
  const access = await resolveProductionAccess(req, res);
  if (!access) return null;
  if (!requireProductionMenuPermission(access, "shipments", action, res)) return null;
  return access.ownerId;
}

router.get("/shipments", async (req, res): Promise<void> => {
  const userId = await requireShipmentMenuAccess(req, res, "view");
  if (!userId) return;

  const shipments = await db
    .select()
    .from(shipmentsTable)
    .where(eq(shipmentsTable.ownerId, userId))
    .orderBy(desc(shipmentsTable.createdAt))
    .limit(250);
  if (shipments.length === 0) {
    res.json(GetShipmentsResponse.parse([]));
    return;
  }

  const shipmentIds = shipments.map((shipment) => shipment.id);
  const items = await db
    .select()
    .from(shipmentItemsTable)
    .where(and(
      eq(shipmentItemsTable.ownerId, userId),
      inArray(shipmentItemsTable.shipmentId, shipmentIds),
    ))
    .orderBy(shipmentItemsTable.createdAt, shipmentItemsTable.id);
  const itemsByShipment = new Map<string, ShipmentItemRow[]>();
  for (const item of items) {
    const group = itemsByShipment.get(item.shipmentId) ?? [];
    group.push(item);
    itemsByShipment.set(item.shipmentId, group);
  }

  const billing = await getShipmentBilling(db, userId, shipmentIds);
  const response = GetShipmentsResponse.parse(
    shipments.map((shipment) => ({ ...serializeShipment(
      shipment,
      itemsByShipment.get(shipment.id) ?? [],
    ), ...billing.get(shipment.id) })),
  );
  res.json(response.map(serializeParsedShipment));
});

router.get("/shipments/scan", async (req, res): Promise<void> => {
  const userId = await requireShipmentMenuAccess(req, res, "view");
  if (!userId) return;
  const query = ScanShipmentBarcodeQueryParams.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ error: query.error.message });
    return;
  }

  const barcode = query.data.barcode.trim();
  const isUuid = cartonBarcode(barcode);
  const isEan = cartonEan13(barcode);
  if (!isUuid && !isEan) {
    res.status(404).json({ error: "Bu barkoda ait paket bulunamadı." });
    return;
  }

  const [result] = await db
    .select({
      carton: workOrderCartonsTable,
      workOrder: workOrdersTable,
      stockCard: stockCardsTable,
    })
    .from(workOrderCartonsTable)
    .innerJoin(workOrdersTable, eq(workOrderCartonsTable.workOrderId, workOrdersTable.id))
    .innerJoin(stockCardsTable, eq(workOrdersTable.stockCardId, stockCardsTable.id))
    .where(and(
      isUuid
        ? eq(workOrderCartonsTable.id, barcode)
        : eq(workOrderCartonsTable.ean13, barcode),
      eq(workOrderCartonsTable.ownerId, userId),
      isNull(workOrderCartonsTable.voidedAt),
      eq(workOrdersTable.ownerId, userId),
      eq(stockCardsTable.ownerId, userId),
    ))
    .limit(1);

  if (!result) {
    res.status(404).json({ error: "Bu barkoda ait, kullanılabilir paket bulunamadı." });
    return;
  }

  const [alreadyShipped] = await db
    .select({ id: shipmentItemsTable.id })
    .from(shipmentItemsTable)
    .where(and(
      eq(shipmentItemsTable.ownerId, userId),
      eq(shipmentItemsTable.cartonId, result.carton.id),
    ))
    .limit(1);
  if (alreadyShipped) {
    res.status(409).json({ error: "Bu paket daha önce sevk edilmiş." });
    return;
  }
  res.json(ScanShipmentBarcodeResponse.parse({
    barcode: result.carton.id,
    cartonId: result.carton.id,
    cartonNumber: result.carton.cartonNumber,
    workOrderId: result.workOrder.id,
    workOrderNumber: result.workOrder.workOrderNumber,
    orderId: result.workOrder.orderId,
    stockCardId: result.stockCard.id,
    stockCode: result.stockCard.code,
    stockName: result.stockCard.name,
    unit: result.stockCard.mainUnit,
    quantity: result.carton.quantity,
  }));
});

router.post("/shipments", async (req, res, next): Promise<void> => {
  const userId = await requireShipmentMenuAccess(req, res, "edit");
  if (!userId) return;
  const parsed = CreateShipmentBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const input = parsed.data;
  const freeTextCustomer = input.customerName.trim();
  if (!freeTextCustomer) {
    res.status(400).json({ error: "Sevkiyat alıcısı boş bırakılamaz." });
    return;
  }

  for (const item of input.items) {
    if (item.cartonId) {
      if (item.stockCardId !== undefined || item.quantity !== undefined) {
        res.status(400).json({ error: "Paket satırında yalnızca paket barkodu gönderilmelidir." });
        return;
      }
    } else if (
      !item.stockCardId ||
      item.quantity === undefined ||
      !Number.isFinite(item.quantity) ||
      item.quantity <= 0
    ) {
      res.status(400).json({ error: "Stok kartı satırında geçerli bir miktar gereklidir." });
      return;
    }
  }
  if (findDuplicateCartonId(input.items)) {
    res.status(409).json({ error: "Aynı paket birden fazla kez okutulmuş." });
    return;
  }

  const shipmentDate = dateOnly(input.shipmentDate);

  try {
    const result = await db.transaction((tx) =>
      postShipmentInTransaction(tx, userId, input),
    );

    if (result.kind === "not-found") {
      res.status(404).json({ error: "Sipariş, stok kartı, paket veya depo bulunamadı." });
      return;
    }
    if (result.kind === "conflict" || result.kind === "insufficient") {
      res.status(409).json({ error: result.message });
      return;
    }

    const response = serializeParsedShipment(CreateShipmentResponse.parse(result.shipment));
    if (result.kind === "existing") {
      res.status(200).json(response);
      return;
    }
    res.status(201).json(response);
  } catch (error) {
    if (error instanceof StockTraceConflictError) {
      res.status(409).json({ error: error.message });
      return;
    }
    if (databaseErrorCode(error) === "23505") {
      const [existing] = await db
        .select()
        .from(shipmentsTable)
        .where(and(
          eq(shipmentsTable.ownerId, userId),
          eq(shipmentsTable.requestKey, input.requestKey),
        ))
        .limit(1);
      if (existing) {
        const items = await db
          .select()
          .from(shipmentItemsTable)
          .where(and(
            eq(shipmentItemsTable.ownerId, userId),
            eq(shipmentItemsTable.shipmentId, existing.id),
          ))
          .orderBy(shipmentItemsTable.createdAt, shipmentItemsTable.id);
        res.status(200).json(serializeParsedShipment(
          CreateShipmentResponse.parse(serializeShipment(existing, items)),
        ));
        return;
      }
      res.status(409).json({ error: "Paket daha önce başka bir sevkiyatta kullanılmış." });
      return;
    }
    if (databaseErrorCode(error) === "23503") {
      res.status(400).json({ error: "Bağlı kayıt bulunamadı." });
      return;
    }
    next(error);
  }
});

export default router;