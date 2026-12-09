import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { stockCardsTable, warehousesTable } from "./stock";
import { stockLocationsTable } from "./stock-locations";

export const stockWarehouseSettingsTable = pgTable(
  "stock_warehouse_settings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    stockCardId: uuid("stock_card_id").notNull(),
    warehouseId: uuid("warehouse_id").notNull(),
    minimumQuantity: numeric("minimum_quantity", { precision: 14, scale: 4, mode: "number" }).notNull().default(0),
    reorderQuantity: numeric("reorder_quantity", { precision: 14, scale: 4, mode: "number" }),
    maximumQuantity: numeric("maximum_quantity", { precision: 14, scale: 4, mode: "number" }),
    locationCode: text("location_code"),
    defaultLocationId: uuid("default_location_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("stock_warehouse_settings_owner_card_warehouse_idx").on(
      table.ownerId, table.stockCardId, table.warehouseId,
    ),
    foreignKey({
      name: "stock_warehouse_settings_card_id_fk",
      columns: [table.stockCardId],
      foreignColumns: [stockCardsTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "stock_warehouse_settings_warehouse_id_fk",
      columns: [table.warehouseId],
      foreignColumns: [warehousesTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "stock_warehouse_settings_default_location_id_fk",
      columns: [table.defaultLocationId],
      foreignColumns: [stockLocationsTable.id],
    }).onDelete("restrict"),
    check("stock_warehouse_settings_minimum_check", sql`${table.minimumQuantity} >= 0`),
    check("stock_warehouse_settings_reorder_check", sql`${table.reorderQuantity} IS NULL OR ${table.reorderQuantity} >= 0`),
    check("stock_warehouse_settings_maximum_check", sql`${table.maximumQuantity} IS NULL OR ${table.maximumQuantity} >= 0`),
    check("stock_warehouse_settings_range_check", sql`${table.maximumQuantity} IS NULL OR ${table.minimumQuantity} <= ${table.maximumQuantity}`),
    check("stock_warehouse_settings_location_check", sql`${table.locationCode} IS NULL OR length(trim(${table.locationCode})) > 0`),
  ],
);

export const insertStockWarehouseSettingSchema = createInsertSchema(stockWarehouseSettingsTable)
  .omit({ id: true, createdAt: true, updatedAt: true });
export type InsertStockWarehouseSetting = z.infer<typeof insertStockWarehouseSettingSchema>;
export type StockWarehouseSetting = typeof stockWarehouseSettingsTable.$inferSelect;