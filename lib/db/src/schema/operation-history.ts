import { index, integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

// No cascading foreign keys: deleting a business record must not erase its history.
export const operationHistoryTable = pgTable("operation_history", {
  id: uuid("id").primaryKey().defaultRandom(),
  ownerId: text("owner_id").notNull(),
  companyId: uuid("company_id"),
  branchId: uuid("branch_id"),
  actorId: text("actor_id").notNull(),
  actorName: text("actor_name").notNull(),
  actorRole: text("actor_role").notNull(),
  environment: text("environment").notNull(),
  source: text("source").notNull().default("application"),
  module: text("module").notNull(),
  action: text("action").notNull(),
  method: text("method").notNull(),
  path: text("path").notNull(),
  recordId: text("record_id"),
  details: text("details").notNull(),
  statusCode: integer("status_code").notNull().default(0),
  durationMs: integer("duration_ms").notNull().default(0),
  occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("operation_history_owner_time_idx").on(table.ownerId, table.occurredAt, table.id),
  index("operation_history_owner_module_idx").on(table.ownerId, table.module),
]);

export const insertOperationHistorySchema = createInsertSchema(operationHistoryTable).omit({ id: true, occurredAt: true });
export type InsertOperationHistory = z.infer<typeof insertOperationHistorySchema>;
export type OperationHistory = typeof operationHistoryTable.$inferSelect;
