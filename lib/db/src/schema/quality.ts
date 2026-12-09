import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { branchesTable, employeesTable } from "./company-production";
import { stockCardsTable, warehousesTable } from "./stock";
import { stockMovementsTable } from "./stock-inventory";
import { stockLocationsTable } from "./stock-locations";
import { goodsReceiptItemsTable } from "./purchasing";
import { workOrderOperationsTable } from "./work-order-execution";
import { workOrdersTable } from "./work-orders";

export type QualityStage = "incoming" | "process" | "final";
export type QualityProductionPhase = "prototype" | "pre_series" | "serial";
export type QualityControlPlanDetails = {
  productionPhase: QualityProductionPhase;
  planNumber: string | null;
  companyName: string | null;
  partRevision: string | null;
  originalDate: string | null;
  revisionDate: string | null;
  responsibleName: string | null;
  responsibleContact: string | null;
  approvedBy: string | null;
  approvedByContact: string | null;
  approvalDate: string | null;
};
export type QualityCriterion = {
  id: string;
  name: string;
  method: "visual" | "measurement" | "functional" | "document";
  unit: string | null;
  targetValue: string | null;
  lowerLimit: number | null;
  upperLimit: number | null;
  required: boolean;
  processNumber?: string | null;
  processName?: string | null;
  machineEquipment?: string | null;
  characteristicNumber?: string | null;
  characteristicType?: "product" | "process" | null;
  specialCharacteristicClass?: string | null;
  specificationTolerance?: string | null;
  evaluationTechnique?: string | null;
  sampleQuantity?: number | null;
  sampleFrequency?: string | null;
  controlMethod?: string | null;
  reactionPlan?: string | null;
};
export type QualityCriterionResult = {
  criterionId: string;
  criterionName: string;
  outcome: "pass" | "fail" | "not_applicable";
  measuredValue: string | null;
  notes: string | null;
};

export const qualityControlPlansTable = pgTable(
  "quality_control_plans",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    name: text("name").notNull(),
    stage: text("stage", { enum: ["incoming", "process", "final"] }).notNull(),
    stockCardId: uuid("stock_card_id"),
    revision: text("revision").notNull().default("A"),
    sampleSize: integer("sample_size").notNull().default(1),
    details: jsonb("details").$type<QualityControlPlanDetails | null>(),
    criteria: jsonb("criteria").$type<QualityCriterion[]>().notNull().default([]),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("quality_control_plans_owner_id_idx").on(table.ownerId, table.id),
    index("quality_control_plans_owner_stage_active_idx").on(table.ownerId, table.stage, table.isActive),
    foreignKey({
      name: "quality_control_plans_stock_card_id_fk",
      columns: [table.stockCardId],
      foreignColumns: [stockCardsTable.id],
    }).onDelete("restrict"),
    check("quality_control_plans_name_nonblank_check", sql`length(trim(${table.name})) > 0`),
    check("quality_control_plans_revision_nonblank_check", sql`length(trim(${table.revision})) > 0`),
    check("quality_control_plans_sample_size_check", sql`${table.sampleSize} > 0`),
    check("quality_control_plans_stage_check", sql`${table.stage} IN ('incoming', 'process', 'final')`),
  ],
);

export const workOrderQualityCheckpointsTable = pgTable(
  "work_order_quality_checkpoints",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    workOrderId: uuid("work_order_id").notNull(),
    sequence: integer("sequence").notNull(),
    kind: text("kind", { enum: ["first_sample", "process", "final"] }).notNull(),
    planId: uuid("plan_id").notNull(),
    operationId: uuid("operation_id"),
    label: text("label").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("work_order_quality_checkpoints_owner_id_idx").on(table.ownerId, table.id),
    uniqueIndex("work_order_quality_checkpoints_owner_sequence_idx").on(
      table.ownerId,
      table.workOrderId,
      table.sequence,
    ),
    uniqueIndex("work_order_quality_checkpoints_first_sample_idx")
      .on(table.ownerId, table.workOrderId)
      .where(sql`${table.kind} = 'first_sample'`),
    uniqueIndex("work_order_quality_checkpoints_final_idx")
      .on(table.ownerId, table.workOrderId)
      .where(sql`${table.kind} = 'final'`),
    index("work_order_quality_checkpoints_owner_order_idx").on(
      table.ownerId,
      table.workOrderId,
      table.kind,
      table.sequence,
    ),
    foreignKey({
      name: "work_order_quality_checkpoints_work_order_id_fk",
      columns: [table.workOrderId],
      foreignColumns: [workOrdersTable.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "work_order_quality_checkpoints_plan_id_fk",
      columns: [table.planId],
      foreignColumns: [qualityControlPlansTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "work_order_quality_checkpoints_operation_id_fk",
      columns: [table.operationId],
      foreignColumns: [workOrderOperationsTable.id],
    }).onDelete("restrict"),
    check("work_order_quality_checkpoints_sequence_check", sql`${table.sequence} > 0`),
    check("work_order_quality_checkpoints_label_nonblank_check", sql`length(trim(${table.label})) > 0`),
    check(
      "work_order_quality_checkpoints_kind_check",
      sql`(${table.kind} IN ('first_sample', 'process') AND ${table.operationId} IS NOT NULL) OR (${table.kind} = 'final' AND ${table.operationId} IS NULL)`,
    ),
  ],
);

export const qualityInspectionsTable = pgTable(
  "quality_inspections",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    branchId: uuid("branch_id"),
    inspectionNumber: text("inspection_number").notNull(),
    planId: uuid("plan_id").notNull(),
    stage: text("stage", { enum: ["incoming", "process", "final"] }).notNull(),
    status: text("status", { enum: ["passed", "failed"] }).notNull(),
    stockCardId: uuid("stock_card_id").notNull(),
    goodsReceiptItemId: uuid("goods_receipt_item_id"),
    workOrderId: uuid("work_order_id"),
    checkpointId: uuid("checkpoint_id"),
    reinspectionOfId: uuid("reinspection_of_id"),
    lotNumber: text("lot_number"),
    sourceDocument: text("source_document"),
    supplierName: text("supplier_name"),
    quantity: numeric("quantity", { precision: 14, scale: 4, mode: "number" }).notNull(),
    acceptedQuantity: numeric("accepted_quantity", { precision: 14, scale: 4, mode: "number" }).notNull(),
    rejectedQuantity: numeric("rejected_quantity", { precision: 14, scale: 4, mode: "number" }).notNull(),
    sampleSize: integer("sample_size").notNull(),
    inspectedBy: text("inspected_by").notNull(),
    inspectionDate: date("inspection_date", { mode: "string" }).notNull(),
    results: jsonb("results").$type<QualityCriterionResult[]>().notNull().default([]),
    sourceWarehouseId: uuid("source_warehouse_id"),
    sourceLocationId: uuid("source_location_id"),
    quarantineWarehouseId: uuid("quarantine_warehouse_id"),
    quarantineLocationId: uuid("quarantine_location_id"),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("quality_inspections_owner_number_idx").on(table.ownerId, table.inspectionNumber),
    index("quality_inspections_owner_branch_date_idx").on(table.ownerId, table.branchId, table.inspectionDate),
    index("quality_inspections_owner_card_stage_idx").on(table.ownerId, table.stockCardId, table.stage),
    foreignKey({
      name: "quality_inspections_branch_id_fk",
      columns: [table.branchId],
      foreignColumns: [branchesTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "quality_inspections_plan_id_fk",
      columns: [table.planId],
      foreignColumns: [qualityControlPlansTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "quality_inspections_stock_card_id_fk",
      columns: [table.stockCardId],
      foreignColumns: [stockCardsTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "quality_inspections_goods_receipt_item_id_fk",
      columns: [table.goodsReceiptItemId],
      foreignColumns: [goodsReceiptItemsTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "quality_inspections_work_order_id_fk",
      columns: [table.workOrderId],
      foreignColumns: [workOrdersTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "quality_inspections_checkpoint_id_fk",
      columns: [table.checkpointId],
      foreignColumns: [workOrderQualityCheckpointsTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "quality_inspections_reinspection_of_id_fk",
      columns: [table.reinspectionOfId],
      foreignColumns: [table.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "quality_inspections_source_warehouse_id_fk",
      columns: [table.sourceWarehouseId],
      foreignColumns: [warehousesTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "quality_inspections_source_location_id_fk",
      columns: [table.sourceLocationId],
      foreignColumns: [stockLocationsTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "quality_inspections_quarantine_warehouse_id_fk",
      columns: [table.quarantineWarehouseId],
      foreignColumns: [warehousesTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "quality_inspections_quarantine_location_id_fk",
      columns: [table.quarantineLocationId],
      foreignColumns: [stockLocationsTable.id],
    }).onDelete("restrict"),
    check("quality_inspections_number_nonblank_check", sql`length(trim(${table.inspectionNumber})) > 0`),
    check("quality_inspections_quantity_check", sql`${table.quantity} > 0 AND ${table.acceptedQuantity} >= 0 AND ${table.rejectedQuantity} >= 0 AND ${table.acceptedQuantity} + ${table.rejectedQuantity} <= ${table.quantity}`),
    check("quality_inspections_sample_size_check", sql`${table.sampleSize} > 0`),
    check("quality_inspections_stage_check", sql`${table.stage} IN ('incoming', 'process', 'final')`),
    check("quality_inspections_status_check", sql`${table.status} IN ('passed', 'failed')`),
  ],
);

export const qualityNonconformitiesTable = pgTable(
  "quality_nonconformities",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    branchId: uuid("branch_id"),
    inspectionId: uuid("inspection_id").notNull(),
    code: text("code").notNull(),
    title: text("title").notNull(),
    description: text("description").notNull(),
    severity: text("severity", { enum: ["minor", "major", "critical"] }).notNull().default("major"),
    status: text("status", { enum: ["open", "in_progress", "effectiveness", "closed"] }).notNull().default("open"),
    rootCause: text("root_cause"),
    immediateCorrection: text("immediate_correction"),
    correctiveAction: text("corrective_action"),
    preventiveAction: text("preventive_action"),
    responsibleEmployeeId: uuid("responsible_employee_id"),
    dueDate: date("due_date", { mode: "string" }),
    closureNotes: text("closure_notes"),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("quality_nonconformities_owner_code_idx").on(table.ownerId, table.code),
    uniqueIndex("quality_nonconformities_owner_inspection_idx").on(table.ownerId, table.inspectionId),
    index("quality_nonconformities_owner_branch_status_idx").on(table.ownerId, table.branchId, table.status),
    foreignKey({
      name: "quality_nonconformities_branch_id_fk",
      columns: [table.branchId],
      foreignColumns: [branchesTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "quality_nonconformities_inspection_id_fk",
      columns: [table.inspectionId],
      foreignColumns: [qualityInspectionsTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "quality_nonconformities_responsible_employee_id_fk",
      columns: [table.responsibleEmployeeId],
      foreignColumns: [employeesTable.id],
    }).onDelete("restrict"),
    check("quality_nonconformities_code_nonblank_check", sql`length(trim(${table.code})) > 0`),
    check("quality_nonconformities_title_nonblank_check", sql`length(trim(${table.title})) > 0`),
    check("quality_nonconformities_description_nonblank_check", sql`length(trim(${table.description})) > 0`),
    check("quality_nonconformities_severity_check", sql`${table.severity} IN ('minor', 'major', 'critical')`),
    check("quality_nonconformities_status_check", sql`${table.status} IN ('open', 'in_progress', 'effectiveness', 'closed')`),
  ],
);

export const qualityHoldsTable = pgTable(
  "quality_holds",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    branchId: uuid("branch_id"),
    inspectionId: uuid("inspection_id").notNull(),
    stockCardId: uuid("stock_card_id").notNull(),
    sourceWarehouseId: uuid("source_warehouse_id").notNull(),
    sourceLocationId: uuid("source_location_id"),
    quarantineWarehouseId: uuid("quarantine_warehouse_id").notNull(),
    quarantineLocationId: uuid("quarantine_location_id"),
    quantity: numeric("quantity", { precision: 14, scale: 4, mode: "number" }).notNull(),
    status: text("status", { enum: ["active", "released", "scrapped"] }).notNull().default("active"),
    quarantineMovementId: uuid("quarantine_movement_id"),
    resolutionMovementId: uuid("resolution_movement_id"),
    resolutionReason: text("resolution_reason"),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("quality_holds_owner_inspection_idx").on(table.ownerId, table.inspectionId),
    index("quality_holds_owner_status_idx").on(table.ownerId, table.status),
    foreignKey({
      name: "quality_holds_branch_id_fk",
      columns: [table.branchId],
      foreignColumns: [branchesTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "quality_holds_inspection_id_fk",
      columns: [table.inspectionId],
      foreignColumns: [qualityInspectionsTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "quality_holds_stock_card_id_fk",
      columns: [table.stockCardId],
      foreignColumns: [stockCardsTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "quality_holds_source_warehouse_id_fk",
      columns: [table.sourceWarehouseId],
      foreignColumns: [warehousesTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "quality_holds_source_location_id_fk",
      columns: [table.sourceLocationId],
      foreignColumns: [stockLocationsTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "quality_holds_quarantine_warehouse_id_fk",
      columns: [table.quarantineWarehouseId],
      foreignColumns: [warehousesTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "quality_holds_quarantine_location_id_fk",
      columns: [table.quarantineLocationId],
      foreignColumns: [stockLocationsTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "quality_holds_quarantine_movement_id_fk",
      columns: [table.quarantineMovementId],
      foreignColumns: [stockMovementsTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "quality_holds_resolution_movement_id_fk",
      columns: [table.resolutionMovementId],
      foreignColumns: [stockMovementsTable.id],
    }).onDelete("restrict"),
    check("quality_holds_quantity_check", sql`${table.quantity} > 0`),
    check("quality_holds_status_check", sql`${table.status} IN ('active', 'released', 'scrapped')`),
  ],
);

export const insertQualityControlPlanSchema = createInsertSchema(qualityControlPlansTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export const insertQualityInspectionSchema = createInsertSchema(qualityInspectionsTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export const insertQualityNonconformitySchema = createInsertSchema(qualityNonconformitiesTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export const insertQualityHoldSchema = createInsertSchema(qualityHoldsTable).omit({
  id: true,
  createdAt: true,
});

export type InsertQualityControlPlan = z.infer<typeof insertQualityControlPlanSchema>;
export type InsertQualityInspection = z.infer<typeof insertQualityInspectionSchema>;
export type InsertQualityNonconformity = z.infer<typeof insertQualityNonconformitySchema>;
export type InsertQualityHold = z.infer<typeof insertQualityHoldSchema>;
export type QualityControlPlan = typeof qualityControlPlansTable.$inferSelect;
export type QualityInspection = typeof qualityInspectionsTable.$inferSelect;
export type QualityNonconformity = typeof qualityNonconformitiesTable.$inferSelect;
export type QualityHold = typeof qualityHoldsTable.$inferSelect;
