import {
  date,
  foreignKey,
  integer,
  index,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { z } from "zod/v4";
import { createInsertSchema } from "drizzle-zod";
import { businessPartnersTable } from "./business-partners";
import { branchesTable } from "./company-production";
import { stockCardsTable } from "./stock";

export const orderStatusEnum = pgEnum("order_status", [
  "new",
  "planned",
  "in_progress",
  "ready",
  "shipped",
  "cancelled",
]);

export const orderPriorityEnum = pgEnum("order_priority", [
  "low",
  "normal",
  "high",
  "urgent",
]);

export const ordersTable = pgTable(
  "orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    orderNumber: text("order_number").notNull(),
    customerName: text("customer_name").notNull(),
    customerAccountId: uuid("customer_account_id"),
    branchId: uuid("branch_id"),
    stockCardId: uuid("stock_card_id"),
    productName: text("product_name").notNull(),
    quantity: integer("quantity").notNull(),
    dueDate: date("due_date", { mode: "string" }).notNull(),
    status: orderStatusEnum("status").notNull().default("new"),
    priority: orderPriorityEnum("priority").notNull().default("normal"),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    foreignKey({
      name: "orders_customer_account_id_fk",
      columns: [table.customerAccountId],
      foreignColumns: [businessPartnersTable.id],
    }).onDelete("set null"),
    foreignKey({
      name: "orders_branch_id_fk",
      columns: [table.branchId],
      foreignColumns: [branchesTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "orders_stock_card_id_fk",
      columns: [table.stockCardId],
      foreignColumns: [stockCardsTable.id],
    }).onDelete("set null"),
    uniqueIndex("orders_owner_order_number_idx").on(
      table.ownerId,
      table.orderNumber,
    ),
    index("orders_owner_customer_account_idx").on(
      table.ownerId,
      table.customerAccountId,
    ),
    index("orders_owner_branch_idx").on(table.ownerId, table.branchId),
    index("orders_owner_stock_card_idx").on(table.ownerId, table.stockCardId),
  ],
);

export const insertOrderSchema = createInsertSchema(ordersTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertOrder = z.infer<typeof insertOrderSchema>;
export type Order = typeof ordersTable.$inferSelect;