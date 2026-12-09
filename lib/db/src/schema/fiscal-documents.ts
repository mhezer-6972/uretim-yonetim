import { sql } from "drizzle-orm";
import { check, foreignKey, integer, numeric, pgTable, primaryKey, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { invoicesTable } from "./accounting";
import { shipmentsTable } from "./shipments";
import { stockCardsTable } from "./stock";

export const fiscalDocumentCountersTable = pgTable("fiscal_document_counters", {
  ownerId: text("owner_id").notNull(),
  series: text("series").notNull(),
  year: integer("year").notNull(),
  lastSequence: integer("last_sequence").notNull().default(0),
}, (t) => [
  primaryKey({ columns: [t.ownerId, t.series, t.year] }),
  check("fiscal_document_counters_series_check", sql`${t.series} IN ('invoice', 'shipment')`),
  check("fiscal_document_counters_year_check", sql`${t.year} BETWEEN 1 AND 9999`),
  check("fiscal_document_counters_sequence_check", sql`${t.lastSequence} BETWEEN 0 AND 999999999`),
]);

export const invoiceShipmentAllocationsTable = pgTable("invoice_shipment_allocations", {
  id: uuid("id").primaryKey().defaultRandom(),
  ownerId: text("owner_id").notNull(),
  invoiceId: uuid("invoice_id").notNull(),
  shipmentId: uuid("shipment_id").notNull(),
  stockCardId: uuid("stock_card_id").notNull(),
  quantity: numeric("quantity", { precision: 14, scale: 4, mode: "number" }).notNull(),
}, (t) => [
  foreignKey({ name: "invoice_shipment_allocations_invoice_fk", columns: [t.invoiceId], foreignColumns: [invoicesTable.id] }).onDelete("restrict"),
  foreignKey({ name: "invoice_shipment_allocations_shipment_fk", columns: [t.shipmentId], foreignColumns: [shipmentsTable.id] }).onDelete("restrict"),
  foreignKey({ name: "invoice_shipment_allocations_stock_fk", columns: [t.stockCardId], foreignColumns: [stockCardsTable.id] }).onDelete("restrict"),
  uniqueIndex("invoice_shipment_allocations_owner_invoice_shipment_stock_idx").on(t.ownerId, t.invoiceId, t.shipmentId, t.stockCardId),
  check("invoice_shipment_allocations_quantity_check", sql`${t.quantity} > 0`),
]);
