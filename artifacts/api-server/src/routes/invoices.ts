import { and, desc, eq, ilike, inArray, ne, or, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { Router, type IRouter } from "express";
import {
  CreateInvoiceBody,
  CreateInvoiceResponse,
  CreateWholesaleInvoiceBody,
  CreateWholesaleInvoiceResponse,
  GetInvoiceParams,
  GetInvoiceResponse,
  GetInvoicesQueryParams,
  GetInvoicesResponse,
  UpdateInvoiceBody,
  UpdateInvoiceParams,
  UpdateInvoiceResponse,
} from "@workspace/api-zod";
import {
  accountTransactionsTable,
  businessPartnersTable,
  db,
  invoiceLinesTable,
  invoiceShipmentAllocationsTable,
  invoicesTable,
  ordersTable,
  shipmentItemsTable,
  shipmentsTable,
  stockCardsTable,
  warehousesTable,
} from "@workspace/db";
import { requireUser } from "../lib/requireUser";
import { getAccountingBranchId, requireAccountingBranchForCreate } from "../lib/accounting-branch-scope";
import { allocateFiscalNumber } from "../lib/fiscal-document-numbers";
import { allocateShipmentQuantities, getInvoiceShipmentRefs, getShipmentBilling, lockInvoiceBilling } from "../lib/invoice-shipments";
import { postIssuedInvoiceToAccounting } from "../lib/accounting-auto-post";
import { logger } from "../lib/logger";

const router: IRouter = Router();

function dateOnly(value: Date | string): string {
  return value instanceof Date ? value.toISOString().slice(0, 10) : value.slice(0, 10);
}

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function textOrNull(value: string | null | undefined): string | null {
  return value?.trim() || null;
}

function balanceDelta(
  accountType: "customer" | "supplier" | "subcontractor",
  transactionType: "charge" | "payment" | "adjustment",
  amount: number,
): number {
  if (transactionType === "adjustment") return amount;
  const customerDirection = transactionType === "charge" ? 1 : -1;
  return accountType === "customer"
    ? customerDirection * amount
    : -customerDirection * amount;
}

type InvoiceRow = typeof invoicesTable.$inferSelect;
type InvoiceWithNames = {
  invoice: InvoiceRow;
  accountName: string;
  orderNumber: string | null;
  shipmentNumber: string | null;
};

type InvoiceLineView = {
  id: string | null;
  stockCardId: string | null;
  stockCode: string | null;
  productName: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  taxRate: number;
  subtotal: number;
  taxAmount: number;
  totalAmount: number;
};

function serializeInvoice(row: InvoiceWithNames, lines?: InvoiceLineView[], references?: Array<{ id: string; shipmentNumber: string }>) {
  const { ownerId: _ownerId, ...invoice } = row.invoice;
  const legacyLine: InvoiceLineView = {
    id: null,
    stockCardId: null,
    stockCode: null,
    productName: row.invoice.productName,
    unit: "adet",
    quantity: row.invoice.quantity,
    unitPrice: row.invoice.unitPrice,
    taxRate: row.invoice.taxRate,
    subtotal: row.invoice.subtotal,
    taxAmount: row.invoice.taxAmount,
    totalAmount: row.invoice.totalAmount,
  };
  return {
    ...invoice,
    accountName: row.accountName,
    orderNumber: row.orderNumber,
    shipmentNumber: row.shipmentNumber,
    shipments: references?.length ? references : row.invoice.shipmentId && row.shipmentNumber ? [{ id: row.invoice.shipmentId, shipmentNumber: row.shipmentNumber }] : [],
    lines: lines?.length ? lines : [legacyLine],
    invoiceDate: dateOnly(row.invoice.invoiceDate),
    dueDate: dateOnly(row.invoice.dueDate),
    createdAt: row.invoice.createdAt.toISOString(),
    updatedAt: row.invoice.updatedAt.toISOString(),
  };
}

async function loadInvoiceLines(ownerId: string, invoiceId: string): Promise<InvoiceLineView[]> {
  const rows = await db
    .select()
    .from(invoiceLinesTable)
    .where(and(
      eq(invoiceLinesTable.ownerId, ownerId),
      eq(invoiceLinesTable.invoiceId, invoiceId),
    ))
    .orderBy(invoiceLinesTable.createdAt, invoiceLinesTable.id);
  return rows.map(({
    ownerId: _ownerId,
    invoiceId: _invoiceId,
    createdAt: _createdAt,
    ...line
  }) => line);
}

async function loadInvoice(
  ownerId: string,
  id: string,
  branchId: string | null = null,
): Promise<InvoiceWithNames | undefined> {
  const [row] = await db
    .select({
      invoice: invoicesTable,
      accountName: businessPartnersTable.name,
      orderNumber: ordersTable.orderNumber,
      shipmentNumber: shipmentsTable.shipmentNumber,
    })
    .from(invoicesTable)
    .innerJoin(businessPartnersTable, and(
      eq(businessPartnersTable.id, invoicesTable.accountId),
      eq(businessPartnersTable.ownerId, ownerId),
    ))
    .leftJoin(ordersTable, and(
      eq(ordersTable.id, invoicesTable.orderId),
      eq(ordersTable.ownerId, ownerId),
    ))
    .leftJoin(shipmentsTable, and(
      eq(shipmentsTable.id, invoicesTable.shipmentId),
      eq(shipmentsTable.ownerId, ownerId),
    ))
    .where(and(
      eq(invoicesTable.id, id),
      eq(invoicesTable.ownerId, ownerId),
      ...(branchId ? [eq(invoicesTable.branchId, branchId)] : []),
    ))
    .limit(1);
  return row;
}

function dbCode(error: unknown): string | null {
  return typeof error === "object" && error !== null && "code" in error &&
    typeof error.code === "string"
    ? error.code
    : null;
}

router.get("/invoices", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const query = GetInvoicesQueryParams.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ error: query.error.message });
    return;
  }
  const filters = [eq(invoicesTable.ownerId, userId)];
  const branchId = getAccountingBranchId(res);
  if (branchId) filters.push(eq(invoicesTable.branchId, branchId));
  if (query.data.status) filters.push(eq(invoicesTable.status, query.data.status));
  if (query.data.accountId) filters.push(eq(invoicesTable.accountId, query.data.accountId));
  if (query.data.search?.trim()) {
    const term = `%${query.data.search.trim()}%`;
    filters.push(or(
      ilike(invoicesTable.invoiceNumber, term),
      ilike(businessPartnersTable.name, term),
      ilike(ordersTable.orderNumber, term),
      ilike(shipmentsTable.shipmentNumber, term),
      ilike(invoicesTable.productName, term),
      sql`EXISTS (SELECT 1 FROM invoice_shipment_allocations a JOIN shipments s ON s.id=a.shipment_id AND s.owner_id=${userId} WHERE a.invoice_id=${invoicesTable.id} AND a.owner_id=${userId} AND s.shipment_number ILIKE ${term})`,
    )!);
  }
  const rows = await db
    .select({
      invoice: invoicesTable,
      accountName: businessPartnersTable.name,
      orderNumber: ordersTable.orderNumber,
      shipmentNumber: shipmentsTable.shipmentNumber,
    })
    .from(invoicesTable)
    .innerJoin(businessPartnersTable, and(
      eq(businessPartnersTable.id, invoicesTable.accountId),
      eq(businessPartnersTable.ownerId, userId),
    ))
    .leftJoin(ordersTable, and(
      eq(ordersTable.id, invoicesTable.orderId),
      eq(ordersTable.ownerId, userId),
    ))
    .leftJoin(shipmentsTable, and(
      eq(shipmentsTable.id, invoicesTable.shipmentId),
      eq(shipmentsTable.ownerId, userId),
    ))
    .where(and(...filters))
    .orderBy(desc(invoicesTable.invoiceDate), desc(invoicesTable.createdAt));
  if (rows.length === 0) {
    res.json(GetInvoicesResponse.parse([]));
    return;
  }
  const lineRows = await db
    .select()
    .from(invoiceLinesTable)
    .where(and(
      eq(invoiceLinesTable.ownerId, userId),
      inArray(invoiceLinesTable.invoiceId, rows.map(({ invoice }) => invoice.id)),
    ))
    .orderBy(invoiceLinesTable.createdAt, invoiceLinesTable.id);
  const linesByInvoice = new Map<string, InvoiceLineView[]>();
  for (const { ownerId: _ownerId, createdAt: _createdAt, ...line } of lineRows) {
    const group = linesByInvoice.get(line.invoiceId) ?? [];
    const { invoiceId: _invoiceId, ...view } = line;
    group.push(view);
    linesByInvoice.set(line.invoiceId, group);
  }
  const references = await getInvoiceShipmentRefs(userId, rows.map(r => r.invoice.id));
  res.json(GetInvoicesResponse.parse(rows.map(({ invoice, ...names }) =>
    serializeInvoice({ invoice, ...names }, linesByInvoice.get(invoice.id), references.get(invoice.id)),
  )));
});

router.post("/invoices", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const branchId = await requireAccountingBranchForCreate(userId, res);
  if (branchId === undefined) return;
  const input = CreateInvoiceBody.safeParse(req.body);
  if (!input.success) {
    res.status(400).json({ error: input.error.message });
    return;
  }
  const body = input.data;
  const accountId = body.accountId;
  const orderId = body.orderId;
  const invoiceDate = dateOnly(body.invoiceDate);
  const dueDate = dateOnly(body.dueDate);
  if (dueDate < invoiceDate) {
    res.status(400).json({ error: "Vade tarihi fatura tarihinden önce olamaz." });
    return;
  }
  try {
    const created = await db.transaction(async (tx) => {
      await lockInvoiceBilling(tx, userId);
      const [account] = await tx
        .select()
        .from(businessPartnersTable)
        .where(and(
          eq(businessPartnersTable.id, accountId),
          eq(businessPartnersTable.ownerId, userId),
        ))
        .limit(1);
      if (!account || account.type !== "customer" || !account.active) {
        return { error: "account-not-found" as const };
      }
      const [order] = await tx
        .select()
        .from(ordersTable)
        .where(and(
          eq(ordersTable.id, orderId),
          eq(ordersTable.ownerId, userId),
        ))
        .limit(1);
      if (!order) return { error: "order-not-found" as const };
      const accountNameMatches =
        order.customerName.trim().toLocaleLowerCase("tr-TR") ===
        account.name.trim().toLocaleLowerCase("tr-TR");
      if (
        (order.customerAccountId && order.customerAccountId !== account.id) ||
        (!order.customerAccountId && !accountNameMatches)
      ) {
        return { error: "account-order-mismatch" as const };
      }
      const [existingInvoice] = await tx
        .select({ id: invoicesTable.id })
        .from(invoicesTable)
        .where(and(
          eq(invoicesTable.ownerId, userId),
          eq(invoicesTable.orderId, order.id),
        ))
        .limit(1);
      if (existingInvoice) return { error: "order-already-invoiced" as const };
      const [billedDispatch] = await tx.select({ id: invoicesTable.id }).from(invoicesTable)
        .innerJoin(shipmentsTable, and(eq(shipmentsTable.id, invoicesTable.shipmentId), eq(shipmentsTable.ownerId, userId)))
        .where(and(eq(invoicesTable.ownerId, userId), eq(shipmentsTable.orderId, order.id), ne(invoicesTable.status, "cancelled"))).limit(1);
      const [allocatedDispatch] = await tx.select({ id: invoiceShipmentAllocationsTable.id }).from(invoiceShipmentAllocationsTable)
        .innerJoin(shipmentsTable, and(eq(shipmentsTable.id, invoiceShipmentAllocationsTable.shipmentId), eq(shipmentsTable.ownerId, userId)))
        .innerJoin(invoicesTable, and(eq(invoicesTable.id, invoiceShipmentAllocationsTable.invoiceId), eq(invoicesTable.ownerId, userId)))
        .where(and(eq(invoiceShipmentAllocationsTable.ownerId, userId), eq(shipmentsTable.orderId, order.id), ne(invoicesTable.status, "cancelled"))).limit(1);
      if (billedDispatch || allocatedDispatch) return { error: "order-already-invoiced" as const };
      const quantity = order.quantity;
      const subtotal = roundMoney(quantity * body.unitPrice);
      const taxAmount = roundMoney(subtotal * body.taxRate / 100);
      const totalAmount = roundMoney(subtotal + taxAmount);
      const [invoice] = await tx
        .insert(invoicesTable)
        .values({
          ownerId: userId,
          branchId,
          invoiceNumber: `TASLAK-${randomUUID()}`,
          automaticNumber: true,
          accountId: account.id,
          orderId: order.id,
          productName: order.productName,
          quantity,
          invoiceDate,
          dueDate,
          unitPrice: body.unitPrice,
          taxRate: body.taxRate,
          subtotal,
          taxAmount,
          totalAmount,
          status: "draft",
          notes: textOrNull(body.notes),
        })
        .returning();
      return {
        invoice: invoice!,
        accountName: account.name,
        orderNumber: order.orderNumber,
        shipmentNumber: null,
      };
    });
    if ("error" in created) {
      if (created.error === "account-not-found" || created.error === "order-not-found") {
        res.status(404).json({ error: "Sipariş veya aktif müşteri hesabı bulunamadı." });
        return;
      }
      const message = created.error === "order-already-invoiced"
        ? "Bu sipariş için zaten bir fatura kaydı var."
        : "Fatura hesabı, siparişin müşterisiyle eşleşmiyor.";
      res.status(409).json({ error: message });
      return;
    }
    res.status(201).json(CreateInvoiceResponse.parse(serializeInvoice(created)));
  } catch (error) {
    if (dbCode(error) === "23505") {
      res.status(409).json({ error: "Fatura numarası veya sipariş bağlantısı zaten kullanılıyor." });
      return;
    }
    throw error;
  }
});

router.post("/invoices/wholesale", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const branchId = await requireAccountingBranchForCreate(userId, res);
  if (branchId === undefined) return;
  const input = CreateWholesaleInvoiceBody.safeParse(req.body);
  if (!input.success) {
    res.status(400).json({ error: input.error.message });
    return;
  }

  const body = input.data;
  const invoiceDate = dateOnly(body.invoiceDate);
  const dueDate = dateOnly(body.dueDate);
  if (body.shipmentId && body.shipmentIds?.length) {
    res.status(400).json({ error: "Tekli ve çoklu irsaliye seçimleri birlikte gönderilemez." });
    return;
  }
  if (dueDate < invoiceDate) {
    res.status(400).json({ error: "Vade tarihi fatura tarihinden önce olamaz." });
    return;
  }

  try {
    const created = await db.transaction(async (tx) => {
      await lockInvoiceBilling(tx, userId);
      const [account] = await tx
        .select()
        .from(businessPartnersTable)
        .where(and(
          eq(businessPartnersTable.id, body.accountId),
          eq(businessPartnersTable.ownerId, userId),
        ))
        .limit(1);
      if (!account || account.type !== "customer" || !account.active) {
        return { error: "account-not-found" as const };
      }

      const stockCardIds = [...new Set(body.lines.map((line) => line.stockCardId))];
      const stockCards = await tx
        .select()
        .from(stockCardsTable)
        .where(and(
          eq(stockCardsTable.ownerId, userId),
          inArray(stockCardsTable.id, stockCardIds),
        ));
      if (stockCards.length !== stockCardIds.length) {
        return { error: "stock-card-not-found" as const };
      }
      const stockCardsById = new Map(stockCards.map((card) => [card.id, card]));

      const selectedIds = body.shipmentIds?.length ? body.shipmentIds : body.shipmentId ? [body.shipmentId] : [];
      const shipmentIds = [...new Set(selectedIds)].sort();
      if (selectedIds.length !== shipmentIds.length) return { error: "duplicate-shipment" as const };
      const selectedShipments = shipmentIds.length ? await tx.select().from(shipmentsTable)
        .where(and(eq(shipmentsTable.ownerId, userId), inArray(shipmentsTable.id, shipmentIds)))
        .orderBy(shipmentsTable.id).for("update") : [];
      if (selectedShipments.length !== shipmentIds.length) return { error: "shipment-not-found" as const };
      if (branchId) {
        const scopedShipments = await tx.select({ id: shipmentsTable.id })
          .from(shipmentsTable)
          .innerJoin(warehousesTable, eq(warehousesTable.id, shipmentsTable.warehouseId))
          .where(and(
            eq(shipmentsTable.ownerId, userId),
            eq(warehousesTable.branchId, branchId),
            inArray(shipmentsTable.id, shipmentIds),
          ));
        if (scopedShipments.length !== shipmentIds.length) return { error: "shipment-branch-mismatch" as const };
      }
      for (const shipment of selectedShipments) {
        const matches = shipment.customerAccountId ? shipment.customerAccountId === account.id
          : shipment.customerName.trim().toLocaleLowerCase("tr-TR") === account.name.trim().toLocaleLowerCase("tr-TR");
        if (!matches) return { error: "shipment-account-mismatch" as const };
      }
      const shipment = selectedShipments[0];

      const requestedQuantities = new Map<string, number>();
      const lineData = body.lines.map((line) => {
        const stockCard = stockCardsById.get(line.stockCardId)!;
        const subtotal = roundMoney(line.quantity * line.unitPrice);
        const taxAmount = roundMoney(subtotal * line.taxRate / 100);
        const totalAmount = roundMoney(subtotal + taxAmount);
        requestedQuantities.set(
          line.stockCardId,
          (requestedQuantities.get(line.stockCardId) ?? 0) + line.quantity,
        );
        return {
          stockCardId: stockCard.id,
          stockCode: stockCard.code,
          productName: stockCard.name,
          unit: stockCard.mainUnit,
          quantity: line.quantity,
          unitPrice: line.unitPrice,
          taxRate: line.taxRate,
          subtotal,
          taxAmount,
          totalAmount,
        };
      });

      const allocations = shipmentIds.length
        ? allocateShipmentQuantities(shipmentIds, await getShipmentBilling(tx, userId, shipmentIds), requestedQuantities)
        : [];
      if (!allocations) return { error: "shipment-quantity-exceeded" as const };

      const subtotal = roundMoney(lineData.reduce((sum, line) => sum + line.subtotal, 0));
      const taxAmount = roundMoney(lineData.reduce((sum, line) => sum + line.taxAmount, 0));
      const totalAmount = roundMoney(lineData.reduce((sum, line) => sum + line.totalAmount, 0));
      const maxStoredAmount = 999999999999.99;
      if (
        ![subtotal, taxAmount, totalAmount].every(
          (amount) => Number.isFinite(amount) && amount <= maxStoredAmount,
        )
      ) {
        return { error: "amount-out-of-range" as const };
      }

      const firstLine = lineData[0]!;
      const productSummary = lineData.map((line) => line.productName).join(", ");
      const [invoice] = await tx
        .insert(invoicesTable)
        .values({
          ownerId: userId,
          branchId,
          invoiceNumber: `TASLAK-${randomUUID()}`,
          automaticNumber: true,
          accountId: account.id,
          orderId: null,
          shipmentId: shipment?.id ?? null,
          productName: productSummary,
          quantity: firstLine.quantity,
          invoiceDate,
          dueDate,
          unitPrice: firstLine.unitPrice,
          taxRate: firstLine.taxRate,
          subtotal,
          taxAmount,
          totalAmount,
          status: "draft",
          notes: textOrNull(body.notes),
        })
        .returning();
      if (!invoice) throw new Error("Invoice insert did not return a row");
      if (allocations.length) await tx.insert(invoiceShipmentAllocationsTable).values(
        allocations.map(a => ({ ...a, ownerId: userId, invoiceId: invoice.id })),
      );

      const lines = await tx
        .insert(invoiceLinesTable)
        .values(lineData.map((line) => ({
          ...line,
          ownerId: userId,
          invoiceId: invoice.id,
        })))
        .returning();

      return {
        invoice,
        accountName: account.name,
        orderNumber: null,
        shipmentNumber: shipment?.shipmentNumber ?? null,
        references: selectedShipments.map(s => ({ id: s.id, shipmentNumber: s.shipmentNumber })),
        lines,
      };
    });

    if ("error" in created) {
      if (
        created.error === "account-not-found" ||
        created.error === "stock-card-not-found" ||
        created.error === "shipment-not-found"
      ) {
        res.status(404).json({ error: "Cari, stok kartı veya irsaliye bulunamadı." });
        return;
      }
      if (created.error === "amount-out-of-range") {
        res.status(400).json({ error: "Fatura tutarı desteklenen sınırı aşıyor." });
        return;
      }
      const message = created.error === "shipment-account-mismatch"
        ? "Seçilen irsaliye bu cari hesaba ait değil."
        : created.error === "duplicate-shipment"
          ? "Aynı irsaliye birden fazla seçilemez."
          : "Fatura miktarı, irsaliyelerin faturalanabilir kalan miktarını aşıyor veya seçilen irsaliyelerden biri faturaya kalem sağlamıyor.";
      res.status(409).json({ error: message });
      return;
    }

    const lineViews = created.lines.map(
      ({ ownerId: _ownerId, invoiceId: _invoiceId, createdAt: _createdAt, ...line }) => line,
    );
    res.status(201).json(CreateWholesaleInvoiceResponse.parse(
      serializeInvoice(created, lineViews, created.references),
    ));
  } catch (error) {
    if (dbCode(error) === "23505") {
      res.status(409).json({ error: "Bu fatura numarası zaten kullanılıyor." });
      return;
    }
    throw error;
  }
});

router.get("/invoices/:id", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const params = GetInvoiceParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const invoice = await loadInvoice(userId, params.data.id, getAccountingBranchId(res));
  if (!invoice) {
    res.status(404).json({ error: "Fatura bulunamadı." });
    return;
  }
  const lines = await loadInvoiceLines(userId, invoice.invoice.id);
  const references = await getInvoiceShipmentRefs(userId, [invoice.invoice.id]);
  res.json(GetInvoiceResponse.parse(serializeInvoice(invoice, lines, references.get(invoice.invoice.id))));
});

router.patch("/invoices/:id", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const params = UpdateInvoiceParams.safeParse(req.params);
  const input = UpdateInvoiceBody.safeParse(req.body);
  if (!params.success || !input.success) {
    res.status(400).json({ error: params.error?.message ?? input.error?.message });
    return;
  }
  const branchId = getAccountingBranchId(res);
  const result = await db.transaction(async (tx) => {
    await lockInvoiceBilling(tx, userId);
    const [invoice] = await tx
      .select()
      .from(invoicesTable)
      .where(and(
        eq(invoicesTable.id, params.data.id),
        eq(invoicesTable.ownerId, userId),
        ...(branchId ? [eq(invoicesTable.branchId, branchId)] : []),
      ))
      .limit(1)
      .for("update");
    if (!invoice) return { error: "not-found" as const };
    const nextStatus = input.data.status;
    if (nextStatus === invoice.status) return { invoice };
    const allowed =
      (invoice.status === "draft" && (nextStatus === "issued" || nextStatus === "cancelled")) ||
      (invoice.status === "issued" && (nextStatus === "paid" || nextStatus === "cancelled"));
    if (!allowed) return { error: "invalid-transition" as const };
    const [account] = await tx
      .select()
      .from(businessPartnersTable)
      .where(and(
        eq(businessPartnersTable.id, invoice.accountId),
        eq(businessPartnersTable.ownerId, userId),
      ))
      .limit(1);
    if (!account || account.type !== "customer") return { error: "account-not-found" as const };
    const movements = await tx
      .select()
      .from(accountTransactionsTable)
      .where(and(
        eq(accountTransactionsTable.ownerId, userId),
        eq(accountTransactionsTable.invoiceId, invoice.id),
      ));
    const invoiceBalance = movements.reduce(
      (balance, movement) =>
        balance + balanceDelta(account.type, movement.transactionType, movement.amount),
      0,
    );
    const assignedNumber = nextStatus === "issued" && invoice.automaticNumber
      ? await allocateFiscalNumber(tx, userId, "invoice", dateOnly(invoice.invoiceDate))
      : invoice.invoiceNumber;
    if (nextStatus === "issued" && invoice.totalAmount > 0) {
      await tx.insert(accountTransactionsTable).values({
        ownerId: userId,
        accountId: account.id,
        invoiceId: invoice.id,
        branchId: invoice.branchId,
        transactionType: "charge",
        amount: invoice.totalAmount,
        description: `Fatura ${assignedNumber} kesildi`,
        movementDate: dateOnly(invoice.invoiceDate),
      });
    } else if (nextStatus === "paid") {
      const outstanding = roundMoney(invoiceBalance);
      if (outstanding < -0.0001) return { error: "invoice-overpaid" as const };
      if (outstanding > 0) {
        await tx.insert(accountTransactionsTable).values({
          ownerId: userId,
          accountId: account.id,
          invoiceId: invoice.id,
          branchId: invoice.branchId,
          transactionType: "payment",
          amount: outstanding,
          description: `Fatura ${invoice.invoiceNumber} tahsil edildi`,
          movementDate: new Date().toISOString().slice(0, 10),
        });
      }
    } else if (nextStatus === "cancelled" && invoice.status === "issued") {
      if (movements.some((movement) => movement.transactionType === "payment")) {
        return { error: "invoice-has-payments" as const };
      }
      if (Math.abs(invoiceBalance - invoice.totalAmount) > 0.0001) {
        return { error: "invoice-balance-conflict" as const };
      }
      if (invoice.totalAmount > 0) {
        await tx.insert(accountTransactionsTable).values({
          ownerId: userId,
          accountId: account.id,
          invoiceId: invoice.id,
          branchId: invoice.branchId,
          transactionType: "adjustment",
          amount: -invoice.totalAmount,
          description: `Fatura ${invoice.invoiceNumber} iptal düzeltmesi`,
          movementDate: new Date().toISOString().slice(0, 10),
        });
      }
    }
    const [updated] = await tx
      .update(invoicesTable)
      .set({ status: nextStatus, invoiceNumber: assignedNumber, updatedAt: new Date() })
      .where(and(
        eq(invoicesTable.id, invoice.id),
        eq(invoicesTable.ownerId, userId),
      ))
      .returning();
    return { invoice: updated! };
  });
  if ("error" in result) {
    if (result.error === "not-found" || result.error === "account-not-found") {
      res.status(404).json({ error: "Fatura veya müşteri hesabı bulunamadı." });
      return;
    }
    const message = result.error === "invoice-has-payments"
      ? "Tahsilat kaydı bulunan fatura iptal edilemez."
      : result.error === "invoice-overpaid"
        ? "Fatura bakiyesi tahsilat kayıtlarıyla tutarsız."
        : result.error === "invoice-balance-conflict"
          ? "Fatura bakiyesi değiştiği için iptal edilemiyor."
          : "Fatura durumu için geçersiz geçiş.";
    res.status(409).json({ error: message });
    return;
  }
  const invoice = await loadInvoice(userId, result.invoice.id, branchId);
  if (!invoice) {
    res.status(404).json({ error: "Fatura bulunamadı." });
    return;
  }
  if (input.data.status === "issued") {
    try {
      await postIssuedInvoiceToAccounting(userId, invoice.invoice.id);
    } catch (error) {
      // Accounting is an additive module; it must never undo or block the
      // already-committed operational invoice transition.
      logger.warn({ error, ownerId: userId, invoiceId: invoice.invoice.id }, "Invoice issued but accounting auto-post was unavailable");
    }
  }
  const references = await getInvoiceShipmentRefs(userId, [invoice.invoice.id]);
  res.json(UpdateInvoiceResponse.parse(serializeInvoice(
    invoice,
    await loadInvoiceLines(userId, invoice.invoice.id),
    references.get(invoice.invoice.id),
  )));
});

export default router;