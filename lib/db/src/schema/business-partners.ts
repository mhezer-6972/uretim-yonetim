import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { exchangeRateDirectionEnum } from "./exchange-rates";

export const accountTypeEnum = pgEnum("account_type", ["customer", "supplier", "subcontractor"]);

export const businessPartnersTable = pgTable(
  "business_partners",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    type: accountTypeEnum("type").notNull(),
    code: text("code"),
    accountingCode: text("accounting_code"),
    warehouseCode: text("warehouse_code"),
    name: text("name").notNull(),
    email: text("email"),
    phone: text("phone"),
    taxNumber: text("tax_number"),
    taxOffice: text("tax_office"),
    address: text("address"),
    notes: text("notes"),
    exchangeRateDirection: exchangeRateDirectionEnum("exchange_rate_direction")
      .notNull()
      .default("selling"),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("business_partners_owner_id_idx").on(table.ownerId, table.id),
    uniqueIndex("business_partners_owner_code_unique_idx")
      .on(table.ownerId, sql`lower(${table.code})`)
      .where(sql`${table.code} IS NOT NULL`),
    uniqueIndex("business_partners_owner_accounting_code_unique_idx")
      .on(table.ownerId, sql`lower(${table.accountingCode})`)
      .where(sql`${table.accountingCode} IS NOT NULL`),
    uniqueIndex("business_partners_owner_warehouse_code_unique_idx")
      .on(table.ownerId, sql`lower(${table.warehouseCode})`)
      .where(sql`${table.warehouseCode} IS NOT NULL`),
    uniqueIndex("business_partners_owner_name_type_idx").on(
      table.ownerId,
      table.type,
      table.name,
    ),
    check(
      "business_partners_name_nonblank_check",
      sql`length(trim(${table.name})) > 0`,
    ),
    check(
      "business_partners_code_nonblank_check",
      sql`${table.code} IS NULL OR length(trim(${table.code})) > 0`,
    ),
    check(
      "business_partners_accounting_code_format_check",
      sql`${table.accountingCode} IS NULL OR ${table.accountingCode} ~ '^(120|320)\\.[0-9]{2}\\.[0-9]{3,}$'`,
    ),
    check(
      "business_partners_warehouse_code_format_check",
      sql`${table.warehouseCode} IS NULL OR ${table.warehouseCode} ~ '^(MUS|TED|TAS)-[0-9]{4,}$'`,
    ),
    check(
      "business_partners_email_nonblank_check",
      sql`${table.email} IS NULL OR length(trim(${table.email})) > 0`,
    ),
  ],
);

export const insertBusinessPartnerSchema = createInsertSchema(
  businessPartnersTable,
).omit({ id: true, createdAt: true, updatedAt: true });

export type InsertBusinessPartner = z.infer<typeof insertBusinessPartnerSchema>;
export type BusinessPartner = typeof businessPartnersTable.$inferSelect;