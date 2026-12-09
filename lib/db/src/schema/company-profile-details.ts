import { foreignKey, index, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { branchesTable, companiesTable } from "./company-production";

export const companyProfileDetailsTable = pgTable(
  "company_profile_details",
  {
    companyId: uuid("company_id").primaryKey(),
    ownerId: text("owner_id").notNull(),
    taxNumber: text("tax_number"),
    taxOffice: text("tax_office"),
    tradeRegistryNumber: text("trade_registry_number"),
    address: text("address"),
    phone: text("phone"),
    email: text("email"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    foreignKey({
      name: "company_profile_details_company_id_fkey",
      columns: [table.companyId],
      foreignColumns: [companiesTable.id],
    }).onDelete("cascade"),
    index("company_profile_details_owner_idx").on(table.ownerId, table.companyId),
  ],
);

export const branchContactDetailsTable = pgTable(
  "branch_contact_details",
  {
    branchId: uuid("branch_id").primaryKey(),
    companyId: uuid("company_id").notNull(),
    ownerId: text("owner_id").notNull(),
    contactName: text("contact_name"),
    address: text("address"),
    phone: text("phone"),
    email: text("email"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    foreignKey({
      name: "branch_contact_details_branch_id_fkey",
      columns: [table.branchId],
      foreignColumns: [branchesTable.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "branch_contact_details_company_id_fkey",
      columns: [table.companyId],
      foreignColumns: [companiesTable.id],
    }).onDelete("cascade"),
    index("branch_contact_details_owner_company_idx").on(table.ownerId, table.companyId),
  ],
);

export type CompanyProfileDetails = typeof companyProfileDetailsTable.$inferSelect;
export type BranchContactDetails = typeof branchContactDetailsTable.$inferSelect;
