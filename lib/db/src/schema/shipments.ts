import { sql } from "drizzle-orm";
import {
  check,
  date,
  foreignKey,
  index,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { businessPartnersTable } from "./business-partners";
import { ordersTable } from "./orders";
import { stockCardsTable, warehousesTable } from "./stock";
import { stockLocationsTable } from "./stock-locations";
import { workOrderCartonsTable } from "./work-order-execution";

export const shipmentsTable = pgTable(
  "shipments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    requestKey: uuid("request_key").notNull(),
    shipmentNumber: text("shipment_number").notNull(),
    orderId: uuid("order_id"),
    customerAccountId: uuid("customer_account_id"),
    customerName: text("customer_name").notNull(),
    warehouseId: uuid("warehouse_id").notNull(),
    shipmentDate: date("shipment_date", { mode: "string" }).notNull(),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: "shipments_order_id_fk",
      columns: [table.orderId],
      foreignColumns: [ordersTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "shipments_customer_account_id_fk",
      columns: [table.customerAccountId],
      foreignColumns: [businessPartnersTable.id],
    }).onDelete("set null"),
    foreignKey({
      name: "shipments_warehouse_id_fk",
      columns: [table.warehouseId],
      foreignColumns: [warehousesTable.id],
    }).onDelete("restrict"),
    uniqueIndex("shipments_owner_request_key_idx").on(table.ownerId, table.requestKey),
    uniqueIndex("shipments_owner_number_idx").on(table.ownerId, table.shipmentNumber),
    index("shipments_owner_created_idx").on(table.ownerId, table.createdAt),
    index("shipments_owner_order_created_idx").on(table.ownerId, table.orderId, table.createdAt),
    check("shipments_customer_name_nonblank_check", sql`length(trim(${table.customerName})) > 0`),
    check("shipments_notes_nonblank_check", sql`${table.notes} IS NULL OR length(trim(${table.notes})) > 0`),
  ],
);

export const shipmentItemsTable = pgTable(
  "shipment_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    shipmentId: uuid("shipment_id").notNull(),
    stockCardId: uuid("stock_card_id").notNull(),
    stockCode: text("stock_code").notNull(),
    stockName: text("stock_name").notNull(),
    unit: text("unit").notNull(),
    quantity: numeric("quantity", { precision: 14, scale: 4, mode: "number" }).notNull(),
    locationId: uuid("location_id"),
    cartonId: uuid("carton_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: "shipment_items_shipment_id_fk",
      columns: [table.shipmentId],
      foreignColumns: [shipmentsTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "shipment_items_stock_card_id_fk",
      columns: [table.stockCardId],
      foreignColumns: [stockCardsTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "shipment_items_location_id_fk",
      columns: [table.locationId],
      foreignColumns: [stockLocationsTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "shipment_items_carton_id_fk",
      columns: [table.cartonId],
      foreignColumns: [workOrderCartonsTable.id],
    }).onDelete("restrict"),
    index("shipment_items_owner_shipment_idx").on(table.ownerId, table.shipmentId),
    uniqueIndex("shipment_items_owner_carton_idx")
      .on(table.ownerId, table.cartonId)
      .where(sql`${table.cartonId} IS NOT NULL`),
    check("shipment_items_quantity_positive_check", sql`${table.quantity} > 0`),
    check("shipment_items_stock_code_nonblank_check", sql`length(trim(${table.stockCode})) > 0`),
    check("shipment_items_stock_name_nonblank_check", sql`length(trim(${table.stockName})) > 0`),
    check("shipment_items_unit_nonblank_check", sql`length(trim(${table.unit})) > 0`),
  ],
);

export const insertShipmentSchema = createInsertSchema(shipmentsTable).omit({
  id: true,
  createdAt: true,
});
export const insertShipmentItemSchema = createInsertSchema(shipmentItemsTable).omit({
  id: true,
  createdAt: true,
});

export type InsertShipment = z.infer<typeof insertShipmentSchema>;
export type InsertShipmentItem = z.infer<typeof insertShipmentItemSchema>;
export type Shipment = typeof shipmentsTable.$inferSelect;
export type ShipmentItem = typeof shipmentItemsTable.$inferSelect;