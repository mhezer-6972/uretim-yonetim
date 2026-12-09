import { foreignKey, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { businessPartnersTable } from "./business-partners";

export const shipmentParametersTable = pgTable(
  "shipment_parameters",
  {
    ownerId: text("owner_id").primaryKey(),
    defaultCustomerAccountId: uuid("default_customer_account_id"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    foreignKey({
      name: "shipment_parameters_default_customer_account_id_fk",
      columns: [table.defaultCustomerAccountId],
      foreignColumns: [businessPartnersTable.id],
    }).onDelete("set null"),
  ],
);
