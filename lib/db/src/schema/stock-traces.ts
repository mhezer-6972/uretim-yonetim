import { sql } from "drizzle-orm";
import {
  check,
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
import { stockCardsTable } from "./stock";
import { stockMovementsTable } from "./stock-inventory";

export const stockTraceIdentitiesTable = pgTable(
  "stock_trace_identities",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    stockCardId: uuid("stock_card_id").notNull(),
    trackingType: text("tracking_type", { enum: ["lot", "serial"] }).notNull(),
    identifier: text("identifier").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("stock_trace_identity_owner_card_type_identifier_idx").on(
      table.ownerId,
      table.stockCardId,
      table.trackingType,
      table.identifier,
    ),
    index("stock_trace_identity_owner_card_idx").on(table.ownerId, table.stockCardId),
    foreignKey({
      name: "stock_trace_identity_stock_card_id_fk",
      columns: [table.stockCardId],
      foreignColumns: [stockCardsTable.id],
    }).onDelete("restrict"),
    check("stock_trace_identity_type_check", sql`${table.trackingType} IN ('lot', 'serial')`),
    check("stock_trace_identity_identifier_nonblank_check", sql`length(trim(${table.identifier})) > 0`),
  ],
);

export const stockMovementTraceAllocationsTable = pgTable(
  "stock_movement_trace_allocations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    movementId: uuid("movement_id").notNull(),
    traceIdentityId: uuid("trace_identity_id").notNull(),
    quantity: numeric("quantity", { precision: 14, scale: 4, mode: "number" }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("stock_movement_trace_owner_movement_identity_idx").on(
      table.ownerId,
      table.movementId,
      table.traceIdentityId,
    ),
    index("stock_movement_trace_owner_identity_idx").on(table.ownerId, table.traceIdentityId),
    foreignKey({
      name: "stock_movement_trace_movement_id_fk",
      columns: [table.movementId],
      foreignColumns: [stockMovementsTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "stock_movement_trace_identity_id_fk",
      columns: [table.traceIdentityId],
      foreignColumns: [stockTraceIdentitiesTable.id],
    }).onDelete("restrict"),
    check("stock_movement_trace_quantity_check", sql`${table.quantity} > 0`),
  ],
);

export const insertStockTraceIdentitySchema = createInsertSchema(stockTraceIdentitiesTable).omit({
  id: true,
  createdAt: true,
});
export const insertStockMovementTraceAllocationSchema = createInsertSchema(stockMovementTraceAllocationsTable).omit({
  id: true,
  createdAt: true,
});
