import {
  date,
  foreignKey,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { z } from "zod/v4";
import { createInsertSchema } from "drizzle-zod";
import { ordersTable } from "./orders";
import { recipesTable } from "./recipes";
import { stockCardsTable } from "./stock";
import {
  branchesTable,
  companiesTable,
  employeesTable,
  workCentersTable,
} from "./company-production";

export const workOrderStatusEnum = pgEnum("work_order_status", [
  "planned",
  "in_progress",
  "paused",
  "completed",
  "cancelled",
]);

export const workOrdersTable = pgTable(
  "work_orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    workOrderNumber: text("work_order_number").notNull(),
    lotNumber: text("lot_number"),
    orderId: uuid("order_id").references(() => ordersTable.id, {
      onDelete: "set null",
    }),
    recipeId: uuid("recipe_id"),
    stockCardId: uuid("stock_card_id"),
    companyId: uuid("company_id"),
    branchId: uuid("branch_id"),
    workCenterId: uuid("work_center_id"),
    operatorEmployeeId: uuid("operator_employee_id"),
    productName: text("product_name").notNull(),
    quantity: integer("quantity").notNull(),
    plannedStart: date("planned_start", { mode: "string" }).notNull(),
    dueDate: date("due_date", { mode: "string" }).notNull(),
    status: workOrderStatusEnum("status").notNull().default("planned"),
    progress: integer("progress").notNull().default(0),
    station: text("station"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("work_orders_owner_number_idx").on(
      table.ownerId,
      table.workOrderNumber,
    ),
    uniqueIndex("work_orders_owner_lot_number_idx").on(
      table.ownerId,
      table.lotNumber,
    ),
    uniqueIndex("work_orders_owner_id_idx").on(table.ownerId, table.id),
    foreignKey({
      name: "work_orders_recipe_id_fk",
      columns: [table.recipeId],
      foreignColumns: [recipesTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "work_orders_stock_card_id_fk",
      columns: [table.stockCardId],
      foreignColumns: [stockCardsTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "work_orders_company_id_fk",
      columns: [table.companyId],
      foreignColumns: [companiesTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "work_orders_branch_id_fk",
      columns: [table.branchId],
      foreignColumns: [branchesTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "work_orders_work_center_id_fk",
      columns: [table.workCenterId],
      foreignColumns: [workCentersTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "work_orders_operator_employee_id_fk",
      columns: [table.operatorEmployeeId],
      foreignColumns: [employeesTable.id],
    }).onDelete("set null"),
  ],
);

export const insertWorkOrderSchema = createInsertSchema(workOrdersTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertWorkOrder = z.infer<typeof insertWorkOrderSchema>;
export type WorkOrder = typeof workOrdersTable.$inferSelect;

