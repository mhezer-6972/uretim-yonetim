import { sql } from "drizzle-orm";
import {
  boolean,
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
  integer,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { branchesTable } from "./company-production";
import { businessPartnersTable } from "./business-partners";
import { stockCardsTable } from "./stock";

export const accountingChartAccountsTable = pgTable(
  "accounting_chart_accounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    code: text("code").notNull(),
    name: text("name").notNull(),
    accountClass: text("account_class", {
      enum: ["asset", "liability", "equity", "revenue", "expense"],
    }).notNull(),
    parentId: uuid("parent_id"),
    active: boolean("active").notNull().default(true),
    isControlAccount: boolean("is_control_account").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("accounting_chart_accounts_owner_code_idx").on(table.ownerId, table.code),
    uniqueIndex("accounting_chart_accounts_owner_id_idx").on(table.ownerId, table.id),
    foreignKey({
      name: "accounting_chart_accounts_parent_id_fk",
      columns: [table.parentId],
      foreignColumns: [table.id],
    }).onDelete("restrict"),
    index("accounting_chart_accounts_owner_active_idx").on(table.ownerId, table.active),
    check("accounting_chart_accounts_code_nonblank_check", sql`length(trim(${table.code})) > 0`),
    check("accounting_chart_accounts_name_nonblank_check", sql`length(trim(${table.name})) > 0`),
  ],
);

export const accountingResponsibilityCentersTable = pgTable(
  "accounting_responsibility_centers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    code: text("code").notNull(),
    name: text("name").notNull(),
    branchId: uuid("branch_id"),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("accounting_responsibility_centers_owner_code_idx").on(table.ownerId, table.code),
    uniqueIndex("accounting_responsibility_centers_owner_id_idx").on(table.ownerId, table.id),
    foreignKey({
      name: "accounting_responsibility_centers_branch_id_fk",
      columns: [table.branchId],
      foreignColumns: [branchesTable.id],
    }).onDelete("restrict"),
    index("accounting_responsibility_centers_owner_active_idx").on(table.ownerId, table.active),
    check("accounting_responsibility_centers_code_nonblank_check", sql`length(trim(${table.code})) > 0`),
    check("accounting_responsibility_centers_name_nonblank_check", sql`length(trim(${table.name})) > 0`),
  ],
);

export const accountingCashAccountsTable = pgTable(
  "accounting_cash_accounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    accountType: text("account_type", { enum: ["bank", "cash"] }).notNull(),
    code: text("code").notNull(),
    name: text("name").notNull(),
    bankName: text("bank_name"),
    iban: text("iban"),
    currencyCode: text("currency_code").notNull().default("TRY"),
    chartAccountId: uuid("chart_account_id"),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("accounting_cash_accounts_owner_code_idx").on(table.ownerId, table.code),
    uniqueIndex("accounting_cash_accounts_owner_id_idx").on(table.ownerId, table.id),
    foreignKey({
      name: "accounting_cash_accounts_chart_account_id_fk",
      columns: [table.chartAccountId],
      foreignColumns: [accountingChartAccountsTable.id],
    }).onDelete("restrict"),
    index("accounting_cash_accounts_owner_active_idx").on(table.ownerId, table.active),
    check("accounting_cash_accounts_code_nonblank_check", sql`length(trim(${table.code})) > 0`),
    check("accounting_cash_accounts_name_nonblank_check", sql`length(trim(${table.name})) > 0`),
    check("accounting_cash_accounts_currency_nonblank_check", sql`length(trim(${table.currencyCode})) > 0`),
  ],
);

export const accountingVouchersTable = pgTable(
  "accounting_vouchers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    branchId: uuid("branch_id"),
    voucherNumber: text("voucher_number").notNull(),
    voucherType: text("voucher_type", {
      enum: ["journal", "automatic", "opening", "reversal"],
    }).notNull().default("journal"),
    status: text("status", { enum: ["draft", "posted", "reversed"] }).notNull().default("draft"),
    voucherDate: date("voucher_date", { mode: "string" }).notNull(),
    description: text("description").notNull(),
    currencyCode: text("currency_code").notNull().default("TRY"),
    sourceType: text("source_type"),
    sourceId: uuid("source_id"),
    debitTotal: numeric("debit_total", { precision: 16, scale: 2, mode: "number" }).notNull().default(0),
    creditTotal: numeric("credit_total", { precision: 16, scale: 2, mode: "number" }).notNull().default(0),
    postedAt: timestamp("posted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("accounting_vouchers_owner_number_idx").on(table.ownerId, table.voucherNumber),
    uniqueIndex("accounting_vouchers_owner_id_idx").on(table.ownerId, table.id),
    foreignKey({
      name: "accounting_vouchers_branch_id_fk",
      columns: [table.branchId],
      foreignColumns: [branchesTable.id],
    }).onDelete("restrict"),
    uniqueIndex("accounting_vouchers_owner_source_idx")
      .on(table.ownerId, table.sourceType, table.sourceId)
      .where(sql`${table.sourceType} IS NOT NULL AND ${table.sourceId} IS NOT NULL`),
    index("accounting_vouchers_owner_status_date_idx").on(table.ownerId, table.status, table.voucherDate),
    index("accounting_vouchers_owner_branch_date_idx").on(table.ownerId, table.branchId, table.voucherDate),
    check("accounting_vouchers_number_nonblank_check", sql`length(trim(${table.voucherNumber})) > 0`),
    check("accounting_vouchers_description_nonblank_check", sql`length(trim(${table.description})) > 0`),
    check("accounting_vouchers_totals_nonnegative_check", sql`${table.debitTotal} >= 0 AND ${table.creditTotal} >= 0`),
  ],
);

export const accountingVoucherLinesTable = pgTable(
  "accounting_voucher_lines",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    voucherId: uuid("voucher_id").notNull(),
    lineNumber: integer("line_number").notNull(),
    chartAccountId: uuid("chart_account_id").notNull(),
    responsibilityCenterId: uuid("responsibility_center_id"),
    businessPartnerId: uuid("business_partner_id"),
    stockCardId: uuid("stock_card_id"),
    description: text("description").notNull(),
    debit: numeric("debit", { precision: 16, scale: 2, mode: "number" }).notNull().default(0),
    credit: numeric("credit", { precision: 16, scale: 2, mode: "number" }).notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("accounting_voucher_lines_voucher_number_idx").on(table.voucherId, table.lineNumber),
    foreignKey({
      name: "accounting_voucher_lines_voucher_id_fk",
      columns: [table.voucherId],
      foreignColumns: [accountingVouchersTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "accounting_voucher_lines_chart_account_id_fk",
      columns: [table.chartAccountId],
      foreignColumns: [accountingChartAccountsTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "accounting_voucher_lines_responsibility_center_id_fk",
      columns: [table.responsibilityCenterId],
      foreignColumns: [accountingResponsibilityCentersTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "accounting_voucher_lines_business_partner_id_fk",
      columns: [table.businessPartnerId],
      foreignColumns: [businessPartnersTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "accounting_voucher_lines_stock_card_id_fk",
      columns: [table.stockCardId],
      foreignColumns: [stockCardsTable.id],
    }).onDelete("restrict"),
    index("accounting_voucher_lines_owner_account_idx").on(table.ownerId, table.chartAccountId),
    check("accounting_voucher_lines_amounts_nonnegative_check", sql`${table.debit} >= 0 AND ${table.credit} >= 0`),
    check("accounting_voucher_lines_one_side_check", sql`(${table.debit} > 0 AND ${table.credit} = 0) OR (${table.credit} > 0 AND ${table.debit} = 0)`),
    check("accounting_voucher_lines_description_nonblank_check", sql`length(trim(${table.description})) > 0`),
  ],
);

export const accountingPostingRulesTable = pgTable(
  "accounting_posting_rules",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    eventType: text("event_type").notNull(),
    name: text("name").notNull(),
    autoPost: boolean("auto_post").notNull().default(true),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("accounting_posting_rules_owner_event_idx").on(table.ownerId, table.eventType),
    uniqueIndex("accounting_posting_rules_owner_id_idx").on(table.ownerId, table.id),
    check("accounting_posting_rules_event_nonblank_check", sql`length(trim(${table.eventType})) > 0`),
    check("accounting_posting_rules_name_nonblank_check", sql`length(trim(${table.name})) > 0`),
  ],
);

export const accountingPostingRuleLinesTable = pgTable(
  "accounting_posting_rule_lines",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    ruleId: uuid("rule_id").notNull(),
    lineNumber: integer("line_number").notNull(),
    amountBasis: text("amount_basis").notNull(),
    direction: text("direction", { enum: ["debit", "credit"] }).notNull(),
    chartAccountId: uuid("chart_account_id").notNull(),
    description: text("description").notNull(),
  },
  (table) => [
    uniqueIndex("accounting_posting_rule_lines_rule_number_idx").on(table.ruleId, table.lineNumber),
    foreignKey({
      name: "accounting_posting_rule_lines_rule_id_fk",
      columns: [table.ruleId],
      foreignColumns: [accountingPostingRulesTable.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "accounting_posting_rule_lines_chart_account_id_fk",
      columns: [table.chartAccountId],
      foreignColumns: [accountingChartAccountsTable.id],
    }).onDelete("restrict"),
    check("accounting_posting_rule_lines_basis_nonblank_check", sql`length(trim(${table.amountBasis})) > 0`),
    check("accounting_posting_rule_lines_description_nonblank_check", sql`length(trim(${table.description})) > 0`),
  ],
);

export const accountingPostingEventsTable = pgTable(
  "accounting_posting_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    branchId: uuid("branch_id"),
    sourceType: text("source_type").notNull(),
    sourceId: uuid("source_id").notNull(),
    eventType: text("event_type").notNull(),
    status: text("status", { enum: ["posted", "needs_mapping", "draft", "error"] }).notNull(),
    voucherId: uuid("voucher_id"),
    message: text("message"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("accounting_posting_events_owner_source_event_idx").on(
      table.ownerId,
      table.sourceType,
      table.sourceId,
      table.eventType,
    ),
    foreignKey({
      name: "accounting_posting_events_voucher_id_fk",
      columns: [table.voucherId],
      foreignColumns: [accountingVouchersTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "accounting_posting_events_branch_id_fk",
      columns: [table.branchId],
      foreignColumns: [branchesTable.id],
    }).onDelete("restrict"),
    index("accounting_posting_events_owner_branch_created_idx").on(table.ownerId, table.branchId, table.createdAt),
    index("accounting_posting_events_owner_status_idx").on(table.ownerId, table.status, table.createdAt),
  ],
);

export const accountingElectronicDocumentsTable = pgTable(
  "accounting_electronic_documents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    branchId: uuid("branch_id"),
    sourceType: text("source_type").notNull(),
    sourceId: uuid("source_id").notNull(),
    documentType: text("document_type", { enum: ["e_invoice", "e_dispatch"] }).notNull(),
    direction: text("direction", { enum: ["outbound", "inbound"] }).notNull().default("outbound"),
    status: text("status", { enum: ["draft", "ready", "queued", "sent", "accepted", "rejected", "error"] }).notNull().default("draft"),
    provider: text("provider").notNull().default("unconfigured"),
    externalId: text("external_id"),
    gibUuid: text("gib_uuid"),
    responseSummary: text("response_summary"),
    lastAttemptAt: timestamp("last_attempt_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("accounting_electronic_documents_owner_source_type_idx").on(
      table.ownerId,
      table.sourceType,
      table.sourceId,
      table.documentType,
      table.direction,
    ),
    index("accounting_electronic_documents_owner_status_idx").on(table.ownerId, table.status, table.createdAt),
    foreignKey({
      name: "accounting_electronic_documents_branch_id_fk",
      columns: [table.branchId],
      foreignColumns: [branchesTable.id],
    }).onDelete("restrict"),
    index("accounting_electronic_documents_owner_branch_created_idx").on(table.ownerId, table.branchId, table.createdAt),
    check("accounting_electronic_documents_provider_nonblank_check", sql`length(trim(${table.provider})) > 0`),
  ],
);

export const accountingReferenceCatalogsTable = pgTable(
  "accounting_reference_catalogs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    category: text("category", {
      enum: ["manufacturer", "stock_reyon", "stock_sector", "business_partner_group"],
    }).notNull(),
    code: text("code").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    parentId: uuid("parent_id"),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("accounting_reference_catalogs_owner_category_code_idx").on(table.ownerId, table.category, table.code),
    foreignKey({
      name: "accounting_reference_catalogs_parent_id_fk",
      columns: [table.parentId],
      foreignColumns: [table.id],
    }).onDelete("restrict"),
    index("accounting_reference_catalogs_owner_parent_idx").on(table.ownerId, table.parentId),
    check("accounting_reference_catalogs_code_nonblank_check", sql`length(trim(${table.code})) > 0`),
    check("accounting_reference_catalogs_name_nonblank_check", sql`length(trim(${table.name})) > 0`),
    check("accounting_reference_catalogs_parent_group_check", sql`${table.parentId} IS NULL OR ${table.category} = 'business_partner_group'`),
    check("accounting_reference_catalogs_parent_not_self_check", sql`${table.parentId} IS NULL OR ${table.parentId} <> ${table.id}`),
  ],
);

export const insertChartAccountSchema = createInsertSchema(accountingChartAccountsTable).omit({ id: true, createdAt: true, updatedAt: true });
export const insertResponsibilityCenterSchema = createInsertSchema(accountingResponsibilityCentersTable).omit({ id: true, createdAt: true, updatedAt: true });
export const insertCashAccountSchema = createInsertSchema(accountingCashAccountsTable).omit({ id: true, createdAt: true, updatedAt: true });
export const insertVoucherSchema = createInsertSchema(accountingVouchersTable).omit({ id: true, createdAt: true, updatedAt: true, postedAt: true });
export const insertVoucherLineSchema = createInsertSchema(accountingVoucherLinesTable).omit({ id: true, createdAt: true });
export const insertPostingRuleSchema = createInsertSchema(accountingPostingRulesTable).omit({ id: true, createdAt: true, updatedAt: true });
export const insertPostingRuleLineSchema = createInsertSchema(accountingPostingRuleLinesTable).omit({ id: true });
export const insertElectronicDocumentSchema = createInsertSchema(accountingElectronicDocumentsTable).omit({ id: true, createdAt: true, updatedAt: true });
export const insertReferenceCatalogSchema = createInsertSchema(accountingReferenceCatalogsTable).omit({ id: true, createdAt: true, updatedAt: true });
export type AccountingChartAccount = typeof accountingChartAccountsTable.$inferSelect;
export type AccountingResponsibilityCenter = typeof accountingResponsibilityCentersTable.$inferSelect;
export type AccountingCashAccount = typeof accountingCashAccountsTable.$inferSelect;
export type AccountingVoucher = typeof accountingVouchersTable.$inferSelect;
export type AccountingVoucherLine = typeof accountingVoucherLinesTable.$inferSelect;
export type AccountingPostingRule = typeof accountingPostingRulesTable.$inferSelect;
export type AccountingPostingRuleLine = typeof accountingPostingRuleLinesTable.$inferSelect;
export type AccountingPostingEvent = typeof accountingPostingEventsTable.$inferSelect;
export type AccountingElectronicDocument = typeof accountingElectronicDocumentsTable.$inferSelect;
export type AccountingReferenceCatalog = typeof accountingReferenceCatalogsTable.$inferSelect;
export type InsertAccountingChartAccount = z.infer<typeof insertChartAccountSchema>;
export type InsertAccountingVoucher = z.infer<typeof insertVoucherSchema>;
