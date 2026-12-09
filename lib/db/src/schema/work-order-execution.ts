import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  integer,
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
import { workOrderStatusEnum, workOrdersTable } from "./work-orders";
import { operationDefinitionsTable, workCentersTable } from "./company-production";

export const workOrderOperationStatusEnum = pgEnum(
  "work_order_operation_status",
  ["pending", "in_progress", "completed", "skipped"],
);

export const workOrderStatusEventsTable = pgTable(
  "work_order_status_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    workOrderId: uuid("work_order_id").notNull(),
    fromStatus: workOrderStatusEnum("from_status"),
    toStatus: workOrderStatusEnum("to_status").notNull(),
    note: text("note"),
    occurredAt: timestamp("occurred_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    foreignKey({
      name: "work_order_status_events_work_order_id_fk",
      columns: [table.workOrderId],
      foreignColumns: [workOrdersTable.id],
    }).onDelete("cascade"),
    uniqueIndex("work_order_status_events_owner_id_idx").on(
      table.ownerId,
      table.id,
    ),
    index("work_order_status_events_owner_order_time_idx").on(
      table.ownerId,
      table.workOrderId,
      table.occurredAt,
    ),
    check(
      "work_order_status_events_note_nonblank_check",
      sql`${table.note} IS NULL OR length(trim(${table.note})) > 0`,
    ),
  ],
);

export const workOrderOperationsTable = pgTable(
  "work_order_operations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    workOrderId: uuid("work_order_id").notNull(),
    sequence: integer("sequence").notNull(),
    name: text("name").notNull(),
    station: text("station"),
    workCenterId: uuid("work_center_id"),
    operationDefinitionId: uuid("operation_definition_id"),
    notes: text("notes"),
    status: workOrderOperationStatusEnum("status").notNull().default("pending"),
    plannedMinutes: numeric("planned_minutes", {
      precision: 12,
      scale: 3,
      mode: "number",
    })
      .notNull()
      .default(0),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (table) => [
    foreignKey({
      name: "work_order_operations_work_order_id_fk",
      columns: [table.workOrderId],
      foreignColumns: [workOrdersTable.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "work_order_operations_work_center_id_fk",
      columns: [table.workCenterId],
      foreignColumns: [workCentersTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "work_order_operations_operation_definition_id_fk",
      columns: [table.operationDefinitionId],
      foreignColumns: [operationDefinitionsTable.id],
    }).onDelete("restrict"),
    uniqueIndex("work_order_operations_owner_id_idx").on(
      table.ownerId,
      table.id,
    ),
    uniqueIndex("work_order_operations_owner_order_sequence_idx").on(
      table.ownerId,
      table.workOrderId,
      table.sequence,
    ),
    check(
      "work_order_operations_sequence_nonnegative_check",
      sql`${table.sequence} >= 0`,
    ),
    check(
      "work_order_operations_name_nonblank_check",
      sql`length(trim(${table.name})) > 0`,
    ),
    check(
      "work_order_operations_station_nonblank_check",
      sql`${table.station} IS NULL OR length(trim(${table.station})) > 0`,
    ),
    check(
      "work_order_operations_planned_minutes_nonnegative_check",
      sql`${table.plannedMinutes} >= 0`,
    ),
    check(
      "work_order_operations_timing_check",
      sql`(${table.status} = 'pending' AND ${table.startedAt} IS NULL AND ${table.finishedAt} IS NULL) OR (${table.status} = 'in_progress' AND ${table.startedAt} IS NOT NULL AND ${table.finishedAt} IS NULL) OR (${table.status} = 'completed' AND ${table.startedAt} IS NOT NULL AND ${table.finishedAt} IS NOT NULL) OR (${table.status} = 'skipped' AND ${table.finishedAt} IS NOT NULL)`,
    ),
  ],
);

export const workOrderCartonsTable = pgTable(
  "work_order_cartons",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    workOrderId: uuid("work_order_id").notNull(),
    cartonNumber: integer("carton_number").notNull(),
    quantity: integer("quantity").notNull(),
     ean13: text("ean13"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    voidedAt: timestamp("voided_at", { withTimezone: true }),
    voidReason: text("void_reason"),
    voidedById: text("voided_by_id"),
    voidedByName: text("voided_by_name"),
    replacementCartonNumber: integer("replacement_carton_number"),
  },
  (table) => [
    foreignKey({
      name: "work_order_cartons_work_order_id_fk",
      columns: [table.workOrderId],
      foreignColumns: [workOrdersTable.id],
    }).onDelete("cascade"),
    uniqueIndex("work_order_cartons_owner_id_idx").on(table.ownerId, table.id),
    uniqueIndex("work_order_cartons_owner_ean13_idx").on(
      table.ownerId,
      table.ean13,
    ),
    uniqueIndex("work_order_cartons_owner_order_number_idx").on(
      table.ownerId,
      table.workOrderId,
      table.cartonNumber,
    ),
    check(
      "work_order_cartons_number_positive_check",
      sql`${table.cartonNumber} > 0`,
    ),
    check(
      "work_order_cartons_quantity_positive_check",
      sql`${table.quantity} > 0`,
    ),
    check(
      "work_order_cartons_ean13_check",
      sql`${table.ean13} IS NULL OR ${table.ean13} ~ '^[0-9]{13}$'`,
    ),
  ],
);

export const insertWorkOrderStatusEventSchema = createInsertSchema(
  workOrderStatusEventsTable,
).omit({ id: true, occurredAt: true });
export const insertWorkOrderOperationSchema = createInsertSchema(
  workOrderOperationsTable,
).omit({ id: true });
export const insertWorkOrderCartonSchema = createInsertSchema(
  workOrderCartonsTable,
).omit({ id: true, createdAt: true });

export type InsertWorkOrderStatusEvent = z.infer<
  typeof insertWorkOrderStatusEventSchema
>;
export type InsertWorkOrderOperation = z.infer<
  typeof insertWorkOrderOperationSchema
>;
export type InsertWorkOrderCarton = z.infer<
  typeof insertWorkOrderCartonSchema
>;
export type WorkOrderStatusEvent =
  typeof workOrderStatusEventsTable.$inferSelect;
export type WorkOrderOperation = typeof workOrderOperationsTable.$inferSelect;
export type WorkOrderCarton = typeof workOrderCartonsTable.$inferSelect;