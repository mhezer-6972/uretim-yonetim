import { pgTable, text, timestamp, boolean } from "drizzle-orm/pg-core";

export const cartonLabelSettingsTable = pgTable("carton_label_settings", {
  ownerId: text("owner_id").primaryKey(),
  template: text("template").notNull().default("system"),
  ean13StartingNumber: text("ean13_starting_number")
    .notNull()
    .default("550034260000"),
  ean13NextNumber: text("ean13_next_number").default("550034260000"),
  customerSetting: boolean("customer_setting").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export type CartonLabelSettingsRow = typeof cartonLabelSettingsTable.$inferSelect;
