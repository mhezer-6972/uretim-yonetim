import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  numeric,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { invoicesTable } from "./accounting";
import { stockCardsTable } from "./stock";

export const invoiceLinesTable = pgTable(
  "invoice_lines",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    invoiceId: uuid("invoice_id").notNull(),
    stockCardId: uuid("stock_card_id").notNull(),
    stockCode: text("stock_code").notNull(),
    productName: text("product_name").notNull(),
    unit: text("unit").notNull(),
    quantity: numeric("quantity", { precision: 14, scale: 4, mode: "number" }).notNull(),
    unitPrice: numeric("unit_price", { precision: 14, scale: 4, mode: "number" }).notNull(),
    taxRate: numeric("tax_rate", { precision: 5, scale: 2, mode: "number" }).notNull(),
    subtotal: numeric("subtotal", { precision: 14, scale: 2, mode: "number" }).notNull(),
    taxAmount: numeric("tax_amount", { precision: 14, scale: 2, mode: "number" }).notNull(),
    totalAmount: numeric("total_amount", { precision: 14, scale: 2, mode: "number" }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: "invoice_lines_invoice_id_fk",
      columns: [table.invoiceId],
      foreignColumns: [invoicesTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "invoice_lines_stock_card_id_fk",
      columns: [table.stockCardId],
      foreignColumns: [stockCardsTable.id],
    }).onDelete("restrict"),
    index("invoice_lines_owner_invoice_idx").on(table.ownerId, table.invoiceId),
    check("invoice_lines_quantity_positive_check", sql`${table.quantity} > 0`),
    check("invoice_lines_unit_price_nonnegative_check", sql`${table.unitPrice} >= 0`),
    check("invoice_lines_tax_rate_range_check", sql`${table.taxRate} BETWEEN 0 AND 100`),
    check(
      "invoice_lines_amounts_nonnegative_check",
      sql`${table.subtotal} >= 0 AND ${table.taxAmount} >= 0 AND ${table.totalAmount} >= 0`,
    ),
    check("invoice_lines_stock_code_nonblank_check", sql`length(trim(${table.stockCode})) > 0`),
    check("invoice_lines_product_name_nonblank_check", sql`length(trim(${table.productName})) > 0`),
    check("invoice_lines_unit_nonblank_check", sql`length(trim(${table.unit})) > 0`),
  ],
);

export const insertInvoiceLineSchema = createInsertSchema(invoiceLinesTable).omit({
  id: true,
  createdAt: true,
});

export type InsertInvoiceLine = z.infer<typeof insertInvoiceLineSchema>;
export type InvoiceLine = typeof invoiceLinesTable.$inferSelect;