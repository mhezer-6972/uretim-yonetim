import { pgTable, text, timestamp } from "drizzle-orm/pg-core";

export const companyBrandingSettingsTable = pgTable("company_branding_settings", {
  ownerId: text("owner_id").primaryKey(),
  displayName: text("display_name").notNull(),
  logoObjectPath: text("logo_object_path"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export type CompanyBrandingSettings = typeof companyBrandingSettingsTable.$inferSelect;