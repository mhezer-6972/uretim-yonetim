import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { db, invoiceLinesTable, invoiceShipmentAllocationsTable, invoicesTable, shipmentItemsTable, shipmentsTable } from "@workspace/db";
type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type BillingConnection = Pick<Transaction, "select" | "execute">;

// A common owner lock covers both creation paths and every invoice state transition.
// Draft reservations and cancellation cannot race a second invoice.
export async function lockInvoiceBilling(tx: BillingConnection, ownerId: string) {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('invoice-billing'), hashtext(${ownerId}))`);
}

export type BillableItem = { stockCardId: string; stockCode: string; stockName: string; unit: string; remainingQuantity: number };
export type ShipmentBilling = { billingStatus: "unbilled" | "draft" | "partially_invoiced" | "invoiced"; billableItems: BillableItem[] };
const rounded = (n: number) => Math.round(n * 10000) / 10000;

export async function getShipmentBilling(connection: BillingConnection, ownerId: string, ids: string[]): Promise<Map<string, ShipmentBilling>> {
  if (!ids.length) return new Map();
  const shipments = await connection.select().from(shipmentsTable).where(and(eq(shipmentsTable.ownerId, ownerId), inArray(shipmentsTable.id, ids)));
  const items = await connection.select().from(shipmentItemsTable).where(and(eq(shipmentItemsTable.ownerId, ownerId), inArray(shipmentItemsTable.shipmentId, ids)));
  const allocations = await connection.select({
    invoiceId: invoicesTable.id, shipmentId: invoiceShipmentAllocationsTable.shipmentId,
    stockCardId: invoiceShipmentAllocationsTable.stockCardId, quantity: invoiceShipmentAllocationsTable.quantity, status: invoicesTable.status,
  }).from(invoiceShipmentAllocationsTable).innerJoin(invoicesTable, and(eq(invoicesTable.id, invoiceShipmentAllocationsTable.invoiceId), eq(invoicesTable.ownerId, ownerId)))
    .where(and(eq(invoiceShipmentAllocationsTable.ownerId, ownerId), inArray(invoiceShipmentAllocationsTable.shipmentId, ids), ne(invoicesTable.status, "cancelled")));
  const orderIds = shipments.flatMap(s => s.orderId ? [s.orderId] : []);
  const legacy = await connection.select().from(invoicesTable).where(and(eq(invoicesTable.ownerId, ownerId), ne(invoicesTable.status, "cancelled"),
    sql`(${inArray(invoicesTable.shipmentId, ids)} ${orderIds.length ? sql`OR ${inArray(invoicesTable.orderId, orderIds)}` : sql``})`));
  const legacyIds = legacy.map(i => i.id);
  const legacyLines = legacyIds.length ? await connection.select().from(invoiceLinesTable).where(and(eq(invoiceLinesTable.ownerId, ownerId), inArray(invoiceLinesTable.invoiceId, legacyIds))) : [];
  const result = new Map<string, ShipmentBilling>();
  for (const shipment of shipments) {
    const grouped = new Map<string, { item: typeof items[number]; shipped: number; reserved: number; billed: number }>();
    for (const item of items.filter(i => i.shipmentId === shipment.id)) {
      const current = grouped.get(item.stockCardId) ?? { item, shipped: 0, reserved: 0, billed: 0 };
      current.shipped = rounded(current.shipped + item.quantity); grouped.set(item.stockCardId, current);
    }
    const add = (stockId: string, quantity: number, status: string) => {
      const g = grouped.get(stockId); if (!g) return;
      g.reserved = rounded(g.reserved + quantity);
      if (status === "issued" || status === "paid") g.billed = rounded(g.billed + quantity);
    };
    for (const allocation of allocations.filter(a => a.shipmentId === shipment.id)) add(allocation.stockCardId, allocation.quantity, allocation.status);
    for (const invoice of legacy) {
      if (invoice.orderId && invoice.orderId === shipment.orderId) {
        for (const [stockId, group] of grouped) add(stockId, group.shipped, invoice.status);
      } else if (invoice.shipmentId === shipment.id && !allocations.some(a => a.invoiceId === invoice.id)) {
        const lines = legacyLines.filter(l => l.invoiceId === invoice.id);
        if (lines.length) for (const line of lines) add(line.stockCardId, line.quantity, invoice.status);
        else for (const [stockId, group] of grouped) add(stockId, grouped.size === 1 ? invoice.quantity : group.shipped, invoice.status);
      }
    }
    const groups = [...grouped.values()];
    const fullyBilled = groups.length > 0 && groups.every(g => g.billed >= g.shipped - 0.00005);
    result.set(shipment.id, {
      billingStatus: fullyBilled ? "invoiced" : groups.some(g => g.billed > 0) ? "partially_invoiced" : groups.some(g => g.reserved > 0) ? "draft" : "unbilled",
      billableItems: groups.map(({ item, shipped, reserved }) => ({
        stockCardId: item.stockCardId, stockCode: item.stockCode, stockName: item.stockName, unit: item.unit,
        remainingQuantity: rounded(Math.max(0, shipped - reserved)),
      })).filter(i => i.remainingQuantity > 0),
    });
  }
  return result;
}

export function allocateShipmentQuantities(
  shipmentIds: string[], billing: Map<string, ShipmentBilling>, requested: Map<string, number>,
): Array<{ shipmentId: string; stockCardId: string; quantity: number }> | null {
  const allocations: Array<{ shipmentId: string; stockCardId: string; quantity: number }> = [];
  for (const [stockCardId, quantity] of requested) {
    let remaining = rounded(quantity);
    for (const shipmentId of [...shipmentIds].sort()) {
      const available = billing.get(shipmentId)?.billableItems.find(i => i.stockCardId === stockCardId)?.remainingQuantity ?? 0;
      const take = rounded(Math.min(remaining, available));
      if (take > 0) allocations.push({ shipmentId, stockCardId, quantity: take });
      remaining = rounded(remaining - take);
    }
    if (remaining > 0.00005) return null;
  }
  // Never attach a dispatch without any of its goods; such a reference is misleading.
  if (shipmentIds.some(id => !allocations.some(a => a.shipmentId === id))) return null;
  return allocations;
}

export async function getInvoiceShipmentRefs(ownerId: string, invoiceIds: string[]) {
  if (!invoiceIds.length) return new Map<string, Array<{ id: string; shipmentNumber: string }>>();
  const rows = await db.select({ invoiceId: invoiceShipmentAllocationsTable.invoiceId, id: shipmentsTable.id, shipmentNumber: shipmentsTable.shipmentNumber })
    .from(invoiceShipmentAllocationsTable).innerJoin(shipmentsTable, and(eq(shipmentsTable.id, invoiceShipmentAllocationsTable.shipmentId), eq(shipmentsTable.ownerId, ownerId)))
    .where(and(eq(invoiceShipmentAllocationsTable.ownerId, ownerId), inArray(invoiceShipmentAllocationsTable.invoiceId, invoiceIds)));
  const refs = new Map<string, Array<{ id: string; shipmentNumber: string }>>();
  for (const row of rows) {
    const group = refs.get(row.invoiceId) ?? [];
    if (!group.some(r => r.id === row.id)) group.push({ id: row.id, shipmentNumber: row.shipmentNumber });
    refs.set(row.invoiceId, group);
  }
  return refs;
}
