import { check, numeric, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { sql } from "drizzle-orm";
import { z } from "zod/v4";

export const hourlyWageSettingsTable = pgTable(
  "hourly_wage_settings",
  {
    ownerId: text("owner_id").primaryKey(),
    monthlyGrossWage: numeric("monthly_gross_wage", {
      precision: 14,
      scale: 2,
      mode: "number",
    })
      .notNull()
      .default(65000),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    check(
      "hourly_wage_settings_monthly_gross_wage_positive_check",
      sql`${table.monthlyGrossWage} > 0`,
    ),
  ],
);

export const insertHourlyWageSettingsSchema = createInsertSchema(
  hourlyWageSettingsTable,
).omit({ createdAt: true, updatedAt: true });

export type InsertHourlyWageSettings = z.infer<
  typeof insertHourlyWageSettingsSchema
>;
export type HourlyWageSettings = typeof hourlyWageSettingsTable.$inferSelect;
