import { date, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const documentNumberSettingsTable = pgTable("document_number_settings", {
  ownerId: text("owner_id").primaryKey(),
  orderPeriodStart: date("order_period_start", { mode: "string" }).notNull(),
  orderStartingSequence: integer("order_starting_sequence").notNull().default(1),
  lotPeriodStart: date("lot_period_start", { mode: "string" }).notNull(),
  lotStartingSequence: integer("lot_starting_sequence").notNull().default(1),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const insertDocumentNumberSettingsSchema = createInsertSchema(
  documentNumberSettingsTable,
).omit({ createdAt: true, updatedAt: true });

export type InsertDocumentNumberSettings = z.infer<
  typeof insertDocumentNumberSettingsSchema
>;
export type DocumentNumberSettings = typeof documentNumberSettingsTable.$inferSelect;