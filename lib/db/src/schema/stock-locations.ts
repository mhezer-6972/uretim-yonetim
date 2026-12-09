import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { warehousesTable } from "./stock";

export const stockLocationsTable = pgTable(
  "stock_locations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    warehouseId: uuid("warehouse_id").notNull(),
    code: text("code").notNull(),
    name: text("name").notNull(),
    isActive: text("is_active", { enum: ["active", "inactive"] }).notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("stock_locations_owner_warehouse_code_idx").on(table.ownerId, table.warehouseId, table.code),
    index("stock_locations_owner_warehouse_idx").on(table.ownerId, table.warehouseId, table.isActive),
    foreignKey({
      name: "stock_locations_warehouse_id_fk",
      columns: [table.warehouseId],
      foreignColumns: [warehousesTable.id],
    }).onDelete("restrict"),
    check("stock_locations_code_nonblank_check", sql`length(trim(${table.code})) > 0`),
    check("stock_locations_name_nonblank_check", sql`length(trim(${table.name})) > 0`),
  ],
);

export type StockLocation = typeof stockLocationsTable.$inferSelect;
