import { sql } from "drizzle-orm";
import {
  boolean,
  date,
  check,
  foreignKey,
  index,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { businessPartnersTable } from "./business-partners";
import { accountingResponsibilityCentersTable } from "./general-ledger";
import { stockCardsTable, warehousesTable } from "./stock";
import { stockMovementsTable } from "./stock-inventory";
import { stockLocationsTable } from "./stock-locations";

export type GoodsReceiptTraceAllocation = {
  identifier: string;
  quantity: number;
  disposition: "usable" | "damaged";
};

export const purchasingDepartmentsTable = pgTable(
  "purchasing_departments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    name: text("name").notNull(),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("purchasing_departments_owner_name_idx").on(table.ownerId, sql`lower(${table.name})`),
    uniqueIndex("purchasing_departments_owner_id_idx").on(table.ownerId, table.id),
    index("purchasing_departments_owner_active_idx").on(table.ownerId, table.active),
    check("purchasing_departments_name_nonblank_check", sql`length(trim(${table.name})) > 0`),
  ],
);

export const purchaseOrdersTable = pgTable(
  "purchase_orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    supplierId: uuid("supplier_id").notNull(),
    orderNumber: text("order_number").notNull(),
    status: text("status", {
      enum: ["draft", "open", "partially_received", "received", "cancelled"],
    }).notNull().default("draft"),
    currency: text("currency").notNull().default("TRY"),
    orderDate: date("order_date", { mode: "string" }).notNull(),
    expectedDate: date("expected_date", { mode: "string" }),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("purchase_orders_owner_number_idx").on(table.ownerId, table.orderNumber),
    index("purchase_orders_owner_supplier_status_idx").on(table.ownerId, table.supplierId, table.status),
    foreignKey({
      name: "purchase_orders_supplier_id_fk",
      columns: [table.supplierId],
      foreignColumns: [businessPartnersTable.id],
    }).onDelete("restrict"),
    check("purchase_orders_number_nonblank_check", sql`length(trim(${table.orderNumber})) > 0`),
    check("purchase_orders_currency_check", sql`${table.currency} ~ '^[A-Z]{3}$'`),
    check("purchase_orders_status_check", sql`${table.status} IN ('draft', 'open', 'partially_received', 'received', 'cancelled')`),
  ],
);

export const purchaseOrderItemsTable = pgTable(
  "purchase_order_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    purchaseOrderId: uuid("purchase_order_id").notNull(),
    itemType: text("item_type", { enum: ["stock", "expense"] }).notNull().default("stock"),
    stockCardId: uuid("stock_card_id"),
    description: text("description"),
    unit: text("unit").notNull().default("adet"),
    departmentId: uuid("department_id"),
    responsibilityCenterId: uuid("responsibility_center_id"),
    orderedQuantity: numeric("ordered_quantity", { precision: 14, scale: 4, mode: "number" }).notNull(),
    unitCost: numeric("unit_cost", { precision: 14, scale: 4, mode: "number" }).notNull(),
    vatRate: numeric("vat_rate", { precision: 5, scale: 2, mode: "number" }).notNull().default(0),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("purchase_order_items_owner_order_idx").on(table.ownerId, table.purchaseOrderId),
    index("purchase_order_items_owner_card_idx").on(table.ownerId, table.stockCardId),
    index("purchase_order_items_owner_department_center_idx").on(table.ownerId, table.departmentId, table.responsibilityCenterId),
    foreignKey({
      name: "purchase_order_items_order_id_fk",
      columns: [table.purchaseOrderId],
      foreignColumns: [purchaseOrdersTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "purchase_order_items_stock_card_id_fk",
      columns: [table.stockCardId],
      foreignColumns: [stockCardsTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "purchase_order_items_department_id_fk",
      columns: [table.departmentId],
      foreignColumns: [purchasingDepartmentsTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "purchase_order_items_responsibility_center_id_fk",
      columns: [table.responsibilityCenterId],
      foreignColumns: [accountingResponsibilityCentersTable.id],
    }).onDelete("restrict"),
    check("purchase_order_items_type_check", sql`(
      (${table.itemType} = 'stock' AND ${table.stockCardId} IS NOT NULL)
      OR (${table.itemType} = 'expense' AND ${table.stockCardId} IS NULL AND length(trim(coalesce(${table.description}, ''))) > 0)
    )`),
    check("purchase_order_items_quantity_check", sql`${table.orderedQuantity} > 0`),
    check("purchase_order_items_unit_cost_check", sql`${table.unitCost} >= 0`),
    check("purchase_order_items_vat_rate_check", sql`${table.vatRate} BETWEEN 0 AND 100`),
    check("purchase_order_items_unit_nonblank_check", sql`length(trim(${table.unit})) > 0`),
  ],
);

export const goodsReceiptsTable = pgTable(
  "goods_receipts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    purchaseOrderId: uuid("purchase_order_id").notNull(),
    receiptNumber: text("receipt_number").notNull(),
    deliveryNoteNumber: text("delivery_note_number"),
    supplierInvoiceNumber: text("supplier_invoice_number"),
    receivedDate: date("received_date", { mode: "string" }).notNull(),
    receivingWarehouseId: uuid("receiving_warehouse_id").notNull(),
    status: text("status", { enum: ["posted", "cancelled"] }).notNull().default("posted"),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("goods_receipts_owner_number_idx").on(table.ownerId, table.receiptNumber),
    index("goods_receipts_owner_order_idx").on(table.ownerId, table.purchaseOrderId, table.receivedDate),
    foreignKey({
      name: "goods_receipts_purchase_order_id_fk",
      columns: [table.purchaseOrderId],
      foreignColumns: [purchaseOrdersTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "goods_receipts_warehouse_id_fk",
      columns: [table.receivingWarehouseId],
      foreignColumns: [warehousesTable.id],
    }).onDelete("restrict"),
    check("goods_receipts_number_nonblank_check", sql`length(trim(${table.receiptNumber})) > 0`),
    check("goods_receipts_status_check", sql`${table.status} IN ('posted', 'cancelled')`),
  ],
);

export const goodsReceiptItemsTable = pgTable(
  "goods_receipt_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    goodsReceiptId: uuid("goods_receipt_id").notNull(),
    purchaseOrderItemId: uuid("purchase_order_item_id").notNull(),
    stockCardId: uuid("stock_card_id"),
    receivedQuantity: numeric("received_quantity", { precision: 14, scale: 4, mode: "number" }).notNull(),
    damagedQuantity: numeric("damaged_quantity", { precision: 14, scale: 4, mode: "number" }).notNull().default(0),
    unitCost: numeric("unit_cost", { precision: 14, scale: 4, mode: "number" }).notNull(),
    goodMovementId: uuid("good_movement_id"),
    damagedMovementId: uuid("damaged_movement_id"),
    traceAllocations: jsonb("trace_allocations").$type<GoodsReceiptTraceAllocation[]>().notNull().default([]),
    inspectionStatus: text("inspection_status", {
      enum: ["not_required", "pending", "passed", "failed"],
    }).notNull(),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("goods_receipt_items_owner_receipt_idx").on(table.ownerId, table.goodsReceiptId),
    index("goods_receipt_items_owner_po_item_idx").on(table.ownerId, table.purchaseOrderItemId),
    foreignKey({
      name: "goods_receipt_items_receipt_id_fk",
      columns: [table.goodsReceiptId],
      foreignColumns: [goodsReceiptsTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "goods_receipt_items_po_item_id_fk",
      columns: [table.purchaseOrderItemId],
      foreignColumns: [purchaseOrderItemsTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "goods_receipt_items_stock_card_id_fk",
      columns: [table.stockCardId],
      foreignColumns: [stockCardsTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "goods_receipt_items_good_movement_id_fk",
      columns: [table.goodMovementId],
      foreignColumns: [stockMovementsTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "goods_receipt_items_damaged_movement_id_fk",
      columns: [table.damagedMovementId],
      foreignColumns: [stockMovementsTable.id],
    }).onDelete("restrict"),
    check("goods_receipt_items_quantity_check", sql`${table.receivedQuantity} > 0 AND ${table.damagedQuantity} >= 0 AND ${table.damagedQuantity} <= ${table.receivedQuantity}`),
    check("goods_receipt_items_unit_cost_check", sql`${table.unitCost} >= 0`),
    check("goods_receipt_items_inspection_status_check", sql`${table.inspectionStatus} IN ('not_required', 'pending', 'passed', 'failed')`),
  ],
);

export const putawayTasksTable = pgTable(
  "putaway_tasks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    goodsReceiptItemId: uuid("goods_receipt_item_id").notNull(),
    stockCardId: uuid("stock_card_id").notNull(),
    sourceWarehouseId: uuid("source_warehouse_id").notNull(),
    sourceLocationId: uuid("source_location_id"),
    targetWarehouseId: uuid("target_warehouse_id"),
    targetLocationId: uuid("target_location_id"),
    quantity: numeric("quantity", { precision: 14, scale: 4, mode: "number" }).notNull(),
    status: text("status", { enum: ["pending", "completed", "cancelled"] }).notNull().default("pending"),
    movementId: uuid("movement_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("putaway_tasks_owner_receipt_item_idx").on(table.ownerId, table.goodsReceiptItemId),
    index("putaway_tasks_owner_status_idx").on(table.ownerId, table.status),
    foreignKey({
      name: "putaway_tasks_receipt_item_id_fk",
      columns: [table.goodsReceiptItemId],
      foreignColumns: [goodsReceiptItemsTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "putaway_tasks_stock_card_id_fk",
      columns: [table.stockCardId],
      foreignColumns: [stockCardsTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "putaway_tasks_source_warehouse_id_fk",
      columns: [table.sourceWarehouseId],
      foreignColumns: [warehousesTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "putaway_tasks_source_location_id_fk",
      columns: [table.sourceLocationId],
      foreignColumns: [stockLocationsTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "putaway_tasks_target_warehouse_id_fk",
      columns: [table.targetWarehouseId],
      foreignColumns: [warehousesTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "putaway_tasks_target_location_id_fk",
      columns: [table.targetLocationId],
      foreignColumns: [stockLocationsTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "putaway_tasks_movement_id_fk",
      columns: [table.movementId],
      foreignColumns: [stockMovementsTable.id],
    }).onDelete("restrict"),
    check("putaway_tasks_quantity_check", sql`${table.quantity} > 0`),
    check("putaway_tasks_status_check", sql`${table.status} IN ('pending', 'completed', 'cancelled')`),
  ],
);

export const insertPurchaseOrderSchema = createInsertSchema(purchaseOrdersTable).omit({ id: true, createdAt: true, updatedAt: true });
export const insertPurchaseOrderItemSchema = createInsertSchema(purchaseOrderItemsTable).omit({ id: true, createdAt: true });
export const insertPurchasingDepartmentSchema = createInsertSchema(purchasingDepartmentsTable).omit({ id: true, createdAt: true, updatedAt: true });
export const insertGoodsReceiptSchema = createInsertSchema(goodsReceiptsTable).omit({ id: true, createdAt: true });
export const insertGoodsReceiptItemSchema = createInsertSchema(goodsReceiptItemsTable).omit({ id: true, createdAt: true });
export const insertPutawayTaskSchema = createInsertSchema(putawayTasksTable).omit({ id: true, createdAt: true });

export type PurchasingDepartment = typeof purchasingDepartmentsTable.$inferSelect;
