import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { businessPartnersTable } from "./business-partners";
import { branchesTable } from "./company-production";
import { ordersTable } from "./orders";
import { shipmentsTable } from "./shipments";

export const invoiceStatusEnum = pgEnum("invoice_status", [
  "draft",
  "issued",
  "paid",
  "cancelled",
]);
export const accountTransactionTypeEnum = pgEnum("account_transaction_type", [
  "charge",
  "payment",
  "adjustment",
]);

export const invoicesTable = pgTable(
  "invoices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    branchId: uuid("branch_id"),
    invoiceNumber: text("invoice_number").notNull(),
    automaticNumber: boolean("automatic_number").notNull().default(false),
    accountId: uuid("account_id").notNull(),
    orderId: uuid("order_id"),
    shipmentId: uuid("shipment_id"),
    productName: text("product_name").notNull(),
    quantity: numeric("quantity", { precision: 14, scale: 4, mode: "number" }).notNull(),
    invoiceDate: date("invoice_date", { mode: "string" }).notNull(),
    dueDate: date("due_date", { mode: "string" }).notNull(),
    unitPrice: numeric("unit_price", { precision: 14, scale: 4, mode: "number" }).notNull(),
    taxRate: numeric("tax_rate", { precision: 5, scale: 2, mode: "number" }).notNull(),
    subtotal: numeric("subtotal", { precision: 14, scale: 2, mode: "number" }).notNull(),
    taxAmount: numeric("tax_amount", { precision: 14, scale: 2, mode: "number" }).notNull(),
    totalAmount: numeric("total_amount", { precision: 14, scale: 2, mode: "number" }).notNull(),
    status: invoiceStatusEnum("status").notNull().default("draft"),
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
    uniqueIndex("invoices_owner_number_idx").on(table.ownerId, table.invoiceNumber),
    uniqueIndex("invoices_owner_order_idx").on(table.ownerId, table.orderId),
    uniqueIndex("invoices_owner_id_idx").on(table.ownerId, table.id),
    foreignKey({
      name: "invoices_branch_id_fk",
      columns: [table.branchId],
      foreignColumns: [branchesTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "invoices_account_id_fk",
      columns: [table.accountId],
      foreignColumns: [businessPartnersTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "invoices_order_id_fk",
      columns: [table.orderId],
      foreignColumns: [ordersTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "invoices_shipment_id_fk",
      columns: [table.shipmentId],
      foreignColumns: [shipmentsTable.id],
    }).onDelete("restrict"),
    index("invoices_owner_status_date_idx").on(
      table.ownerId,
      table.status,
      table.invoiceDate,
    ),
    index("invoices_owner_branch_date_idx").on(table.ownerId, table.branchId, table.invoiceDate),
    index("invoices_owner_shipment_idx").on(table.ownerId, table.shipmentId),
    check("invoices_number_nonblank_check", sql`length(trim(${table.invoiceNumber})) > 0`),
    check("invoices_product_nonblank_check", sql`length(trim(${table.productName})) > 0`),
    check("invoices_quantity_positive_check", sql`${table.quantity} > 0`),
    check("invoices_unit_price_nonnegative_check", sql`${table.unitPrice} >= 0`),
    check("invoices_tax_rate_range_check", sql`${table.taxRate} BETWEEN 0 AND 100`),
    check(
      "invoices_amounts_nonnegative_check",
      sql`${table.subtotal} >= 0 AND ${table.taxAmount} >= 0 AND ${table.totalAmount} >= 0`,
    ),
  ],
);

export const accountTransactionsTable = pgTable(
  "account_transactions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    branchId: uuid("branch_id"),
    accountId: uuid("account_id").notNull(),
    invoiceId: uuid("invoice_id"),
    transactionType: accountTransactionTypeEnum("transaction_type").notNull(),
    amount: numeric("amount", { precision: 14, scale: 4, mode: "number" }).notNull(),
    description: text("description").notNull(),
    movementDate: date("movement_date", { mode: "string" }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    foreignKey({
      name: "account_transactions_account_id_fk",
      columns: [table.accountId],
      foreignColumns: [businessPartnersTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "account_transactions_invoice_id_fk",
      columns: [table.invoiceId],
      foreignColumns: [invoicesTable.id],
    }).onDelete("restrict"),
    uniqueIndex("account_transactions_owner_id_idx").on(table.ownerId, table.id),
    foreignKey({
      name: "account_transactions_branch_id_fk",
      columns: [table.branchId],
      foreignColumns: [branchesTable.id],
    }).onDelete("restrict"),
    index("account_transactions_owner_account_date_idx").on(
      table.ownerId,
      table.accountId,
      table.movementDate,
      table.createdAt,
    ),
    index("account_transactions_owner_invoice_idx").on(
      table.ownerId,
      table.invoiceId,
    ),
    index("account_transactions_owner_branch_account_date_idx").on(
      table.ownerId,
      table.branchId,
      table.accountId,
      table.movementDate,
    ),
    uniqueIndex("account_transactions_invoice_charge_idx")
      .on(table.ownerId, table.invoiceId)
      .where(sql`${table.invoiceId} IS NOT NULL AND ${table.transactionType} = 'charge'`),
    check(
      "account_transactions_amount_check",
      sql`(${table.transactionType} = 'adjustment' AND ${table.amount} <> 0) OR (${table.transactionType} <> 'adjustment' AND ${table.amount} > 0)`,
    ),
    check(
      "account_transactions_description_nonblank_check",
      sql`length(trim(${table.description})) > 0`,
    ),
  ],
);

export const insertInvoiceSchema = createInsertSchema(invoicesTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export const insertAccountTransactionSchema = createInsertSchema(
  accountTransactionsTable,
).omit({ id: true, createdAt: true });

export type InsertInvoice = z.infer<typeof insertInvoiceSchema>;
export type InsertAccountTransaction = z.infer<typeof insertAccountTransactionSchema>;
export type Invoice = typeof invoicesTable.$inferSelect;
export type AccountTransaction = typeof accountTransactionsTable.$inferSelect;