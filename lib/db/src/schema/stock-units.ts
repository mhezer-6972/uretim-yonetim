import { sql } from "drizzle-orm";
import {
  check,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const stockUnitsTable = pgTable(
  "stock_units",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    code: text("code").notNull(),
    description: text("description"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("stock_units_owner_code_idx").on(table.ownerId, table.code),
    uniqueIndex("stock_units_owner_id_idx").on(table.ownerId, table.id),
    check("stock_units_code_nonblank_check", sql`length(trim(${table.code})) > 0`),
  ],
);

export const insertStockUnitSchema = createInsertSchema(stockUnitsTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertStockUnit = z.infer<typeof insertStockUnitSchema>;
export type StockUnit = typeof stockUnitsTable.$inferSelect;