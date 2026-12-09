import {
  and,
  desc,
  eq,
  inArray,
  ilike,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  CreateOrderBody,
  CreateOrderResponse,
  DeleteOrderParams,
  GetOrderParams,
  GetOrderResponse,
  GetOrdersQueryParams,
  GetOrdersResponse,
  UpdateOrderBody,
  UpdateOrderParams,
  UpdateOrderResponse,
} from "@workspace/api-zod";
import {
  activitiesTable,
  businessPartnersTable,
  db,
  branchesTable,
  invoicesTable,
  ordersTable,
  shipmentsTable,
  shipmentItemsTable,
  stockCardsTable,
} from "@workspace/db";
import { allocateOrderNumber } from "../lib/documentNumbers";
import {
  requireProductionMenuPermission,
  requireProductionPermission,
  resolveProductionAccess,
} from "../lib/productionAccess";

const router: IRouter = Router();

function serializeOrder(order: typeof ordersTable.$inferSelect, shippedQuantity = 0) {
  return {
    ...order,
    shippedQuantity,
    remainingQuantity: Math.max(0, order.quantity - shippedQuantity),
    createdAt: order.createdAt.toISOString(),
    updatedAt: order.updatedAt.toISOString(),
  };
}

function serializeParsedOrder<
  T extends { dueDate: Date; createdAt: Date; updatedAt: Date },
>(order: T) {
  return {
    ...order,
    dueDate: order.dueDate.toISOString().slice(0, 10),
    createdAt: order.createdAt.toISOString(),
    updatedAt: order.updatedAt.toISOString(),
  };
}

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function getShippedQuantity(
  tx: Transaction,
  ownerId: string,
  orderId: string,
): Promise<number> {
  const [result] = await tx
    .select({ quantity: sql<number>`coalesce(sum(${shipmentItemsTable.quantity}), 0)::float8` })
    .from(shipmentItemsTable)
    .innerJoin(shipmentsTable, eq(shipmentItemsTable.shipmentId, shipmentsTable.id))
    .where(and(
      eq(shipmentsTable.ownerId, ownerId),
      eq(shipmentsTable.orderId, orderId),
    ));
  return Number(result?.quantity ?? 0);
}

async function getShippedQuantityFromDatabase(
  ownerId: string,
  orderId: string,
): Promise<number> {
  const [result] = await db
    .select({ quantity: sql<number>`coalesce(sum(${shipmentItemsTable.quantity}), 0)::float8` })
    .from(shipmentItemsTable)
    .innerJoin(shipmentsTable, eq(shipmentItemsTable.shipmentId, shipmentsTable.id))
    .where(and(
      eq(shipmentsTable.ownerId, ownerId),
      eq(shipmentsTable.orderId, orderId),
    ));
  return Number(result?.quantity ?? 0);
}

router.get("/orders", async (req, res): Promise<void> => {
  const access = await resolveProductionAccess(req, res);
  if (!access || !requireProductionMenuPermission(access, "orders", "view", res)) return;
  const userId = access.ownerId;

  const query = GetOrdersQueryParams.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ error: query.error.message });
    return;
  }

  const filters: SQL[] = [eq(ordersTable.ownerId, userId)];
  if (access.branchId) filters.push(eq(ordersTable.branchId, access.branchId));
  if (query.data.status) {
    filters.push(eq(ordersTable.status, query.data.status));
  }
  if (query.data.search?.trim()) {
    const term = `%${query.data.search.trim()}%`;
    filters.push(
      or(
        ilike(ordersTable.orderNumber, term),
        ilike(ordersTable.customerName, term),
        ilike(ordersTable.productName, term),
      )!,
    );
  }

  const orders = await db
    .select()
    .from(ordersTable)
    .where(and(...filters))
    .orderBy(desc(ordersTable.createdAt));

  const shippedRows = orders.length
    ? await db
        .select({
          orderId: shipmentsTable.orderId,
          quantity: sql<number>`coalesce(sum(${shipmentItemsTable.quantity}), 0)::float8`,
        })
        .from(shipmentItemsTable)
        .innerJoin(shipmentsTable, eq(shipmentItemsTable.shipmentId, shipmentsTable.id))
        .where(and(
          eq(shipmentsTable.ownerId, userId),
          inArray(shipmentsTable.orderId, orders.map((order) => order.id)),
        ))
        .groupBy(shipmentsTable.orderId)
    : [];
  const shippedByOrder = new Map(
    shippedRows.map((row) => [row.orderId!, Number(row.quantity)]),
  );

  const response = GetOrdersResponse.parse(
    orders.map((order) => serializeOrder(order, shippedByOrder.get(order.id) ?? 0)),
  );
  res.json(response.map(serializeParsedOrder));
});

router.post("/orders", async (req, res): Promise<void> => {
  const access = await resolveProductionAccess(req, res, { ignoreRequestedBranch: true });
  if (
    !access ||
    !requireProductionPermission(access, "plan", res) ||
    !requireProductionMenuPermission(access, "orders", "edit", res)
  ) return;
  const userId = access.ownerId;

  const input = CreateOrderBody.safeParse(req.body);
  if (!input.success) {
    res.status(400).json({ error: input.error.message });
    return;
  }
  if (!access.companyId) {
    res.status(409).json({ error: "Sipariş oluşturmadan önce firma ve şube tanımlarını tamamlayın." });
    return;
  }
  const [branch] = await db
    .select({ id: branchesTable.id })
    .from(branchesTable)
    .where(and(
      eq(branchesTable.id, input.data.branchId),
      eq(branchesTable.ownerId, userId),
      eq(branchesTable.companyId, access.companyId),
      eq(branchesTable.status, "active"),
    ))
    .limit(1);
  if (!branch) {
    res.status(400).json({ error: "Sipariş için aynı firmaya bağlı aktif bir şube seçin." });
    return;
  }
  if (!access.isOwner && access.branchId !== branch.id) {
    res.status(403).json({ error: "Siparişi yalnızca atanmış olduğunuz şubeye kaydedebilirsiniz." });
    return;
  }
  const customerAccountId = input.data.customerAccountId ?? null;
  let linkedCustomerName = input.data.customerName.trim();
  if (customerAccountId) {
    const [account] = await db
      .select()
      .from(businessPartnersTable)
      .where(and(
        eq(businessPartnersTable.id, customerAccountId),
        eq(businessPartnersTable.ownerId, userId),
      ))
      .limit(1);
    if (!account || account.type !== "customer" || !account.active) {
      res.status(404).json({ error: "Aktif müşteri hesabı bulunamadı." });
      return;
    }
    linkedCustomerName = account.name;
  }
  const stockCardId = input.data.stockCardId ?? null;
  if (stockCardId) {
    const [stockCard] = await db
      .select({ id: stockCardsTable.id })
      .from(stockCardsTable)
      .where(and(
        eq(stockCardsTable.id, stockCardId),
        eq(stockCardsTable.ownerId, userId),
      ))
      .limit(1);
    if (!stockCard) {
      res.status(404).json({ error: "Bağlı stok kartı bulunamadı." });
      return;
    }
  }

  const order = await db.transaction(async (tx) => {
    const orderNumber = await allocateOrderNumber(tx, userId);
    const [created] = await tx
      .insert(ordersTable)
      .values({
        ownerId: userId,
        orderNumber,
        customerName: linkedCustomerName,
        branchId: branch.id,
        customerAccountId,
        stockCardId,
        productName: input.data.productName.trim(),
        quantity: input.data.quantity,
        dueDate: input.data.dueDate.toISOString().slice(0, 10),
        priority: input.data.priority ?? "normal",
        notes: input.data.notes?.trim() || null,
      })
      .returning();

    await tx.insert(activitiesTable).values({
      ownerId: userId,
      entityType: "order",
      entityId: created.id,
      title: "Yeni sipariş oluşturuldu",
      details: `${created.orderNumber} · ${created.customerName}`,
    });

    return created;
  });

  res
    .status(201)
    .json(serializeParsedOrder(CreateOrderResponse.parse(serializeOrder(order))));
});

router.get("/orders/:id", async (req, res): Promise<void> => {
  const access = await resolveProductionAccess(req, res);
  if (!access || !requireProductionMenuPermission(access, "orders", "view", res)) return;
  const userId = access.ownerId;

  const params = GetOrderParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const [order] = await db
    .select()
    .from(ordersTable)
    .where(and(
      eq(ordersTable.id, params.data.id),
      eq(ordersTable.ownerId, userId),
      ...(access.branchId ? [eq(ordersTable.branchId, access.branchId)] : []),
    ))
    .limit(1);

  if (!order) {
    res.status(404).json({ error: "Sipariş bulunamadı." });
    return;
  }

  const shippedQuantity = await getShippedQuantityFromDatabase(userId, order.id);
  res.json(serializeParsedOrder(
    GetOrderResponse.parse(serializeOrder(order, shippedQuantity)),
  ));
});

router.patch("/orders/:id", async (req, res): Promise<void> => {
  const access = await resolveProductionAccess(req, res);
  if (
    !access ||
    !requireProductionPermission(access, "plan", res) ||
    !requireProductionMenuPermission(access, "orders", "edit", res)
  ) return;
  const userId = access.ownerId;

  const params = UpdateOrderParams.safeParse(req.params);
  const input = UpdateOrderBody.safeParse(req.body);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  if (!input.success) {
    res.status(400).json({ error: input.error.message });
    return;
  }

  const update: Partial<typeof ordersTable.$inferInsert> = {
    updatedAt: new Date(),
  };
  if (input.data.orderNumber !== undefined) {
    update.orderNumber = input.data.orderNumber.trim();
  }
  if (input.data.customerName !== undefined) {
    update.customerName = input.data.customerName.trim();
  }
  if (input.data.customerAccountId !== undefined) {
    if (input.data.customerAccountId === null) {
      update.customerAccountId = null;
    } else {
      const [account] = await db
        .select()
        .from(businessPartnersTable)
        .where(and(
          eq(businessPartnersTable.id, input.data.customerAccountId),
          eq(businessPartnersTable.ownerId, userId),
        ))
        .limit(1);
      if (!account || account.type !== "customer" || !account.active) {
        res.status(404).json({ error: "Aktif müşteri hesabı bulunamadı." });
        return;
      }
      update.customerAccountId = account.id;
      update.customerName = account.name;
    }
  } else if (input.data.customerName !== undefined) {
    update.customerAccountId = null;
  }
  if (input.data.productName !== undefined) {
    update.productName = input.data.productName.trim();
  }
  if (input.data.stockCardId !== undefined) {
    if (input.data.stockCardId === null) {
      update.stockCardId = null;
    } else {
      const [stockCard] = await db
        .select({ id: stockCardsTable.id })
        .from(stockCardsTable)
        .where(and(
          eq(stockCardsTable.id, input.data.stockCardId),
          eq(stockCardsTable.ownerId, userId),
        ))
        .limit(1);
      if (!stockCard) {
        res.status(404).json({ error: "Bağlı stok kartı bulunamadı." });
        return;
      }
      update.stockCardId = stockCard.id;
    }
  }
  if (input.data.quantity !== undefined) {
    update.quantity = input.data.quantity;
  }
  if (input.data.dueDate !== undefined) {
    update.dueDate =
      input.data.dueDate instanceof Date
        ? input.data.dueDate.toISOString().slice(0, 10)
        : input.data.dueDate;
  }
  if (input.data.status !== undefined) update.status = input.data.status;
  if (input.data.priority !== undefined) update.priority = input.data.priority;
  if (input.data.notes !== undefined) {
    update.notes = input.data.notes?.trim() || null;
  }

  const result = await db.transaction(async (tx) => {
    const [current] = await tx
      .select()
      .from(ordersTable)
      .where(and(
        eq(ordersTable.id, params.data.id),
        eq(ordersTable.ownerId, userId),
        ...(access.branchId ? [eq(ordersTable.branchId, access.branchId)] : []),
      ))
      .limit(1)
      .for("update");
    if (!current) return { kind: "not-found" as const };

    const shippedQuantity = await getShippedQuantity(tx, userId, current.id);
    const nextQuantity = update.quantity ?? current.quantity;
    const productNameChanged =
      update.productName !== undefined && update.productName !== current.productName;
    const stockCardChanged =
      input.data.stockCardId !== undefined &&
      input.data.stockCardId !== current.stockCardId;

    if (nextQuantity < shippedQuantity) {
      return {
        kind: "conflict" as const,
        message: "Sipariş miktarı sevk edilmiş miktardan az olamaz.",
      };
    }
    if (current.status === "shipped" && nextQuantity !== current.quantity) {
      return {
        kind: "conflict" as const,
        message: "Sevkiyatı tamamlanan siparişin miktarı değiştirilemez.",
      };
    }
    if (shippedQuantity > 0 && (productNameChanged || stockCardChanged)) {
      return {
        kind: "conflict" as const,
        message: "Sevkiyatı başlayan siparişin ürünü değiştirilemez.",
      };
    }
    if (productNameChanged && input.data.stockCardId === undefined) {
      update.stockCardId = null;
    }
    if (current.status === "shipped" && input.data.status !== undefined && input.data.status !== "shipped") {
      return {
        kind: "conflict" as const,
        message: "Sevkiyatı tamamlanan siparişin durumu geri alınamaz.",
      };
    }
    if (
      shippedQuantity > 0 &&
      shippedQuantity >= nextQuantity &&
      input.data.status !== undefined &&
      input.data.status !== "shipped"
    ) {
      return {
        kind: "conflict" as const,
        message: "Tamamı sevk edilmiş siparişin durumu geri alınamaz.",
      };
    }
    if (input.data.status === "shipped" && shippedQuantity < nextQuantity) {
      return {
        kind: "conflict" as const,
        message: "Sipariş, miktarının tamamı sevk edilmeden tamamlanamaz.",
      };
    }
    if (
      current.status !== "cancelled" &&
      shippedQuantity > 0 &&
      shippedQuantity >= nextQuantity
    ) {
      update.status = "shipped";
    }

    const [updated] = await tx
      .update(ordersTable)
      .set(update)
      .where(and(
        eq(ordersTable.id, params.data.id),
        eq(ordersTable.ownerId, userId),
        ...(access.branchId ? [eq(ordersTable.branchId, access.branchId)] : []),
      ))
      .returning();

    if (updated) {
      await tx.insert(activitiesTable).values({
        ownerId: userId,
        entityType: "order",
        entityId: updated.id,
        title: "Sipariş güncellendi",
        details: `${updated.orderNumber} · ${updated.status.replaceAll("_", " ")}`,
      });
    }

    return { kind: "updated" as const, order: updated!, shippedQuantity };
  });

  if (result.kind === "not-found") {
    res.status(404).json({ error: "Sipariş bulunamadı." });
    return;
  }
  if (result.kind === "conflict") {
    res.status(409).json({ error: result.message });
    return;
  }

  res.json(serializeParsedOrder(UpdateOrderResponse.parse(
    serializeOrder(result.order, result.shippedQuantity),
  )));
});

router.delete("/orders/:id", async (req, res): Promise<void> => {
  const access = await resolveProductionAccess(req, res);
  if (
    !access ||
    !requireProductionPermission(access, "plan", res) ||
    !requireProductionMenuPermission(access, "orders", "edit", res)
  ) return;
  const userId = access.ownerId;

  const params = DeleteOrderParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const result = await db.transaction(async (tx) => {
    const [current] = await tx
      .select({ id: ordersTable.id })
      .from(ordersTable)
      .where(and(
        eq(ordersTable.id, params.data.id),
        eq(ordersTable.ownerId, userId),
        ...(access.branchId ? [eq(ordersTable.branchId, access.branchId)] : []),
      ))
      .limit(1)
      .for("update");
    if (!current) return { kind: "not-found" as const };

    const [linkedInvoice] = await tx
      .select({ id: invoicesTable.id })
      .from(invoicesTable)
      .where(and(
        eq(invoicesTable.ownerId, userId),
        eq(invoicesTable.orderId, params.data.id),
      ))
      .limit(1);
    if (linkedInvoice) return { kind: "invoice-conflict" as const };

    const [linkedShipment] = await tx
      .select({ id: shipmentsTable.id })
      .from(shipmentsTable)
      .where(and(
        eq(shipmentsTable.ownerId, userId),
        eq(shipmentsTable.orderId, params.data.id),
      ))
      .limit(1);
    if (linkedShipment) return { kind: "shipment-conflict" as const };

    const [order] = await tx
      .delete(ordersTable)
      .where(
        and(
          eq(ordersTable.id, params.data.id),
          eq(ordersTable.ownerId, userId),
          ...(access.branchId ? [eq(ordersTable.branchId, access.branchId)] : []),
        ),
      )
      .returning();

    if (order) {
      await tx.insert(activitiesTable).values({
        ownerId: userId,
        entityType: "order",
        entityId: order.id,
        title: "Sipariş silindi",
        details: `${order.orderNumber} · ${order.customerName}`,
      });
    }

    return order ? { kind: "deleted" as const, order } : { kind: "not-found" as const };
  });

  if (result.kind === "not-found") {
    res.status(404).json({ error: "Sipariş bulunamadı." });
    return;
  }
  if (result.kind === "invoice-conflict") {
    res.status(409).json({ error: "Faturaya bağlı sipariş silinemez." });
    return;
  }
  if (result.kind === "shipment-conflict") {
    res.status(409).json({ error: "Sevkiyat kaydı bulunan sipariş silinemez." });
    return;
  }

  res.sendStatus(204);
});

export default router;