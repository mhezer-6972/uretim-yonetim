import { sql } from "drizzle-orm";
import {
  boolean,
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
import { z } from "zod/v4";
import { accountingChartAccountsTable, accountingResponsibilityCentersTable } from "./general-ledger";
import { workCentersTable } from "./company-production";
import { stockMovementsTable } from "./stock-inventory";
import { workOrdersTable } from "./work-orders";

export const productionLaborCostSettingsTable = pgTable(
  "production_labor_cost_settings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    employerSgkRate: numeric("employer_sgk_rate", {
      precision: 7,
      scale: 4,
      mode: "number",
    }).notNull(),
    unemploymentRate: numeric("unemployment_rate", {
      precision: 7,
      scale: 4,
      mode: "number",
    }).notNull(),
    benefitsRate: numeric("benefits_rate", {
      precision: 7,
      scale: 4,
      mode: "number",
    }).notNull(),
    overtimeMultiplier: numeric("overtime_multiplier", {
      precision: 5,
      scale: 3,
      mode: "number",
    }).notNull().default(1.5),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("production_labor_cost_settings_owner_idx").on(table.ownerId),
    check(
      "production_labor_cost_settings_sgk_range_check",
      sql`${table.employerSgkRate} >= 0 AND ${table.employerSgkRate} <= 100`,
    ),
    check(
      "production_labor_cost_settings_unemployment_range_check",
      sql`${table.unemploymentRate} >= 0 AND ${table.unemploymentRate} <= 100`,
    ),
    check(
      "production_labor_cost_settings_benefits_range_check",
      sql`${table.benefitsRate} >= 0 AND ${table.benefitsRate} <= 100`,
    ),
    check(
      "production_labor_cost_settings_overtime_multiplier_check",
      sql`${table.overtimeMultiplier} >= 1 AND ${table.overtimeMultiplier} <= 5`,
    ),
  ],
);

export const productionCostAccountMappingsTable = pgTable(
  "production_cost_account_mappings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    chartAccountId: uuid("chart_account_id").notNull(),
    subcategory: text("subcategory").notNull(),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    foreignKey({
      name: "production_cost_account_mappings_account_id_fk",
      columns: [table.chartAccountId],
      foreignColumns: [accountingChartAccountsTable.id],
    }).onDelete("restrict"),
    uniqueIndex("production_cost_account_mappings_owner_account_idx")
      .on(table.ownerId, table.chartAccountId),
    index("production_cost_account_mappings_owner_active_idx").on(table.ownerId, table.active),
    check(
      "production_cost_account_mappings_subcategory_check",
      sql`${table.subcategory} IN ('indirect_material', 'indirect_labor', 'depreciation', 'utilities', 'maintenance', 'external_services', 'setup_downtime', 'scrap_rework', 'internal_logistics', 'inventory_holding', 'disposal', 'other')`,
    ),
  ],
);

export const productionWorkCenterCostCentersTable = pgTable(
  "production_work_center_cost_centers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    workCenterId: uuid("work_center_id").notNull(),
    responsibilityCenterId: uuid("responsibility_center_id").notNull(),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    foreignKey({
      name: "production_work_center_cost_centers_work_center_id_fk",
      columns: [table.workCenterId],
      foreignColumns: [workCentersTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "production_work_center_cost_centers_center_id_fk",
      columns: [table.responsibilityCenterId],
      foreignColumns: [accountingResponsibilityCentersTable.id],
    }).onDelete("restrict"),
    uniqueIndex("production_work_center_cost_centers_owner_work_center_idx")
      .on(table.ownerId, table.workCenterId),
    index("production_work_center_cost_centers_owner_center_idx")
      .on(table.ownerId, table.responsibilityCenterId, table.active),
  ],
);

export const productionMaterialSubcategoryValues = [
  "raw_material",
  "semi_finished",
  "primary_packaging",
] as const;

export const workOrderMaterialConsumptionsTable = pgTable(
  "work_order_material_consumptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    workOrderId: uuid("work_order_id").notNull(),
    stockMovementId: uuid("stock_movement_id").notNull(),
    subcategory: text("subcategory").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: "work_order_material_consumptions_work_order_id_fk",
      columns: [table.workOrderId],
      foreignColumns: [workOrdersTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "work_order_material_consumptions_movement_id_fk",
      columns: [table.stockMovementId],
      foreignColumns: [stockMovementsTable.id],
    }).onDelete("restrict"),
    uniqueIndex("work_order_material_consumptions_owner_movement_idx")
      .on(table.ownerId, table.stockMovementId),
    index("work_order_material_consumptions_owner_order_created_idx")
      .on(table.ownerId, table.workOrderId, table.createdAt),
    check(
      "work_order_material_consumptions_subcategory_check",
      sql`${table.subcategory} IN ('raw_material', 'semi_finished', 'primary_packaging')`,
    ),
  ],
);

export const workOrderScrapRecordsTable = pgTable(
  "work_order_scrap_records",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    workOrderId: uuid("work_order_id").notNull(),
    operationId: uuid("operation_id"),
    quantity: numeric("quantity", { precision: 14, scale: 4, mode: "number" }).notNull(),
    reason: text("reason").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: "work_order_scrap_records_work_order_id_fk",
      columns: [table.workOrderId],
      foreignColumns: [workOrdersTable.id],
    }).onDelete("restrict"),
    uniqueIndex("work_order_scrap_records_owner_id_idx").on(table.ownerId, table.id),
    index("work_order_scrap_records_owner_order_created_idx")
      .on(table.ownerId, table.workOrderId, table.createdAt),
    check("work_order_scrap_records_quantity_positive_check", sql`${table.quantity} > 0`),
    check("work_order_scrap_records_reason_nonblank_check", sql`length(trim(${table.reason})) > 0`),
  ],
);

export const insertProductionCostAccountMappingSchema = createInsertSchema(
  productionCostAccountMappingsTable,
).omit({ id: true, createdAt: true, updatedAt: true });
export const insertProductionWorkCenterCostCenterSchema = createInsertSchema(
  productionWorkCenterCostCentersTable,
).omit({ id: true, createdAt: true, updatedAt: true });
export const insertWorkOrderMaterialConsumptionSchema = createInsertSchema(
  workOrderMaterialConsumptionsTable,
).omit({ id: true, createdAt: true });
export const insertWorkOrderScrapRecordSchema = createInsertSchema(
  workOrderScrapRecordsTable,
).omit({ id: true, createdAt: true });

export type ProductionCostAccountMapping =
  typeof productionCostAccountMappingsTable.$inferSelect;
export type ProductionWorkCenterCostCenter =
  typeof productionWorkCenterCostCentersTable.$inferSelect;
export type WorkOrderMaterialConsumption =
  typeof workOrderMaterialConsumptionsTable.$inferSelect;
export type WorkOrderScrapRecord = typeof workOrderScrapRecordsTable.$inferSelect;
