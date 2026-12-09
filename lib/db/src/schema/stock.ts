import { sql } from "drizzle-orm";
import {
  check,
  date,
  foreignKey,
  index,
  integer,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { branchesTable } from "./company-production";

export const stockGroupsTable = pgTable(
  "stock_groups",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    level: integer("level").notNull(),
    code: text("code").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("stock_groups_owner_level_code_idx").on(table.ownerId, table.level, table.code),
    uniqueIndex("stock_groups_owner_id_idx").on(table.ownerId, table.id),
    check("stock_groups_level_range_check", sql`${table.level} BETWEEN 1 AND 5`),
    check("stock_groups_code_nonblank_check", sql`length(trim(${table.code})) > 0`),
    check("stock_groups_name_nonblank_check", sql`length(trim(${table.name})) > 0`),
  ],
);

export const stockCardsTable = pgTable(
  "stock_cards",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    code: text("code").notNull(),
    name: text("name").notNull(),
    barcode: text("barcode"),
    mainUnit: text("main_unit").notNull(),
    oemReference: text("oem_reference"),
    photoPath: text("photo_path"),
    productKind: text("product_kind", { enum: ["raw_material", "semi_finished", "finished", "consumable"] }),
    trackingMode: text("tracking_mode", { enum: ["none", "lot", "serial"] }),
    group1Id: uuid("group1_id"),
    group2Id: uuid("group2_id"),
    group3Id: uuid("group3_id"),
    group4Id: uuid("group4_id"),
    group5Id: uuid("group5_id"),
    compatibleBrandModel: text("compatible_brand_model"),
    minimumQuantity: numeric("minimum_quantity", { precision: 14, scale: 4, mode: "number" }).notNull().default(0),
    purchasePrice: numeric("purchase_price", { precision: 14, scale: 4, mode: "number" }).notNull().default(0),
    purchasePriceDate: date("purchase_price_date", { mode: "string" }),
    salesPrice: numeric("sales_price", { precision: 14, scale: 4, mode: "number" }).notNull().default(0),
    salesPriceDate: date("sales_price_date", { mode: "string" }),
    vatRate: numeric("vat_rate", { precision: 5, scale: 2, mode: "number" }).notNull().default(0),
    cartonQuantity: integer("carton_quantity").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("stock_cards_owner_code_idx").on(table.ownerId, table.code),
    uniqueIndex("stock_cards_owner_id_idx").on(table.ownerId, table.id),
    foreignKey({ name: "stock_cards_group1_id_fk", columns: [table.group1Id], foreignColumns: [stockGroupsTable.id] }).onDelete("restrict"),
    foreignKey({ name: "stock_cards_group2_id_fk", columns: [table.group2Id], foreignColumns: [stockGroupsTable.id] }).onDelete("restrict"),
    foreignKey({ name: "stock_cards_group3_id_fk", columns: [table.group3Id], foreignColumns: [stockGroupsTable.id] }).onDelete("restrict"),
    foreignKey({ name: "stock_cards_group4_id_fk", columns: [table.group4Id], foreignColumns: [stockGroupsTable.id] }).onDelete("restrict"),
    foreignKey({ name: "stock_cards_group5_id_fk", columns: [table.group5Id], foreignColumns: [stockGroupsTable.id] }).onDelete("restrict"),
    check("stock_cards_code_nonblank_check", sql`length(trim(${table.code})) > 0`),
    check("stock_cards_product_kind_check", sql`${table.productKind} IS NULL OR ${table.productKind} IN ('raw_material', 'semi_finished', 'finished', 'consumable')`),
    check("stock_cards_tracking_mode_check", sql`${table.trackingMode} IS NULL OR ${table.trackingMode} IN ('none', 'lot', 'serial')`),
    check("stock_cards_name_nonblank_check", sql`length(trim(${table.name})) > 0`),
    check("stock_cards_main_unit_nonblank_check", sql`length(trim(${table.mainUnit})) > 0`),
    check("stock_cards_minimum_quantity_nonnegative_check", sql`${table.minimumQuantity} >= 0`),
    check("stock_cards_purchase_price_nonnegative_check", sql`${table.purchasePrice} >= 0`),
    check("stock_cards_sales_price_nonnegative_check", sql`${table.salesPrice} >= 0`),
    check("stock_cards_vat_rate_range_check", sql`${table.vatRate} BETWEEN 0 AND 100`),
    check("stock_cards_carton_quantity_positive_check", sql`${table.cartonQuantity} > 0`),
  ],
);

export const warehousesTable = pgTable(
  "warehouses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    branchId: uuid("branch_id"),
    code: text("code").notNull(),
    name: text("name").notNull(),
    address: text("address"),
    type: text("type", { enum: ["normal", "consignment", "quarantine", "scrap"] }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("warehouses_owner_code_idx").on(table.ownerId, table.code),
    uniqueIndex("warehouses_owner_id_idx").on(table.ownerId, table.id),
    index("warehouses_owner_branch_idx").on(table.ownerId, table.branchId),
    foreignKey({
      name: "warehouses_branch_id_fk",
      columns: [table.branchId],
      foreignColumns: [branchesTable.id],
    }).onDelete("restrict"),
    check("warehouses_code_nonblank_check", sql`length(trim(${table.code})) > 0`),
    check("warehouses_name_nonblank_check", sql`length(trim(${table.name})) > 0`),
  ],
);

export const insertStockCardSchema = createInsertSchema(stockCardsTable).omit({ id: true, createdAt: true, updatedAt: true });
export const insertStockGroupSchema = createInsertSchema(stockGroupsTable).omit({ id: true, createdAt: true, updatedAt: true });
export const insertWarehouseSchema = createInsertSchema(warehousesTable).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertStockCard = z.infer<typeof insertStockCardSchema>;
export type InsertStockGroup = z.infer<typeof insertStockGroupSchema>;
export type InsertWarehouse = z.infer<typeof insertWarehouseSchema>;
export type StockCard = typeof stockCardsTable.$inferSelect;
export type StockGroup = typeof stockGroupsTable.$inferSelect;
export type Warehouse = typeof warehousesTable.$inferSelect;