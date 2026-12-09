import { sql } from "drizzle-orm";
import {
  check,
  date,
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
import { z } from "zod/v4";
import { stockCardsTable, warehousesTable } from "./stock";
import { shipmentsTable } from "./shipments";
import { stockLocationsTable } from "./stock-locations";
import { accountingResponsibilityCentersTable } from "./general-ledger";

export const stockCountsTable = pgTable(
  "stock_counts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    warehouseId: uuid("warehouse_id").notNull(),
    locationId: uuid("location_id"),
    countDate: date("count_date", { mode: "string" }).notNull(),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    postedAt: timestamp("posted_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: "stock_counts_warehouse_id_fk",
      columns: [table.warehouseId],
      foreignColumns: [warehousesTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "stock_counts_location_id_fk",
      columns: [table.locationId],
      foreignColumns: [stockLocationsTable.id],
    }).onDelete("restrict"),
    index("stock_counts_owner_warehouse_created_idx").on(table.ownerId, table.warehouseId, table.createdAt),
    check("stock_counts_notes_nonblank_check", sql`${table.notes} IS NULL OR length(trim(${table.notes})) > 0`),
  ],
);

export const stockCountItemsTable = pgTable(
  "stock_count_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    stockCountId: uuid("stock_count_id").notNull(),
    stockCardId: uuid("stock_card_id").notNull(),
    systemQuantity: numeric("system_quantity", { precision: 14, scale: 4, mode: "number" }).notNull(),
    countedQuantity: numeric("counted_quantity", { precision: 14, scale: 4, mode: "number" }).notNull(),
    variance: numeric("variance", { precision: 14, scale: 4, mode: "number" }).notNull(),
    traceAllocations: jsonb("trace_allocations").$type<Array<{ identifier: string; quantity: number }>>().notNull().default(sql`'[]'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("stock_count_items_owner_count_card_idx").on(
      table.ownerId,
      table.stockCountId,
      table.stockCardId,
    ),
    foreignKey({
      name: "stock_count_items_count_id_fk",
      columns: [table.stockCountId],
      foreignColumns: [stockCountsTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "stock_count_items_card_id_fk",
      columns: [table.stockCardId],
      foreignColumns: [stockCardsTable.id],
    }).onDelete("restrict"),
    check("stock_count_items_system_nonnegative_check", sql`${table.systemQuantity} >= 0`),
    check("stock_count_items_counted_nonnegative_check", sql`${table.countedQuantity} >= 0`),
    check(
      "stock_count_items_variance_check",
      sql`${table.variance} = ${table.countedQuantity} - ${table.systemQuantity}`,
    ),
  ],
);

export const stockMovementsTable = pgTable(
  "stock_movements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    stockCardId: uuid("stock_card_id").notNull(),
    movementType: text("movement_type", {
      enum: ["receipt", "issue", "transfer", "count_adjustment"],
    }).notNull(),
    // For receipt this is the destination; for issue and transfer it is the source.
    warehouseId: uuid("warehouse_id").notNull(),
    targetWarehouseId: uuid("target_warehouse_id"),
    // Null means the physical shelf is not assigned yet. Existing movements
    // stay null and therefore remain visible as "rafı belirlenmemiş" stock.
    locationId: uuid("location_id"),
    targetLocationId: uuid("target_location_id"),
    // Positive for receipts, issues and transfers; signed only for count adjustments.
    quantity: numeric("quantity", { precision: 14, scale: 4, mode: "number" }).notNull(),
    movementDate: date("movement_date", { mode: "string" }).notNull(),
    notes: text("notes"),
    stockCountId: uuid("stock_count_id"),
    shipmentId: uuid("shipment_id"),
    receiptSource: text("receipt_source", {
      enum: ["purchase_invoice", "production", "manual", "count_surplus"],
    }),
    responsibilityCenterId: uuid("responsibility_center_id"),
    sourceReference: text("source_reference"),
    unitCost: numeric("unit_cost", { precision: 14, scale: 4, mode: "number" }),
    totalCost: numeric("total_cost", { precision: 24, scale: 4, mode: "number" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: "stock_movements_card_id_fk",
      columns: [table.stockCardId],
      foreignColumns: [stockCardsTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "stock_movements_warehouse_id_fk",
      columns: [table.warehouseId],
      foreignColumns: [warehousesTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "stock_movements_target_warehouse_id_fk",
      columns: [table.targetWarehouseId],
      foreignColumns: [warehousesTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "stock_movements_location_id_fk",
      columns: [table.locationId],
      foreignColumns: [stockLocationsTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "stock_movements_target_location_id_fk",
      columns: [table.targetLocationId],
      foreignColumns: [stockLocationsTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "stock_movements_count_id_fk",
      columns: [table.stockCountId],
      foreignColumns: [stockCountsTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "stock_movements_shipment_id_fk",
      columns: [table.shipmentId],
      foreignColumns: [shipmentsTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "stock_movements_responsibility_center_id_fk",
      columns: [table.responsibilityCenterId],
      foreignColumns: [accountingResponsibilityCentersTable.id],
    }).onDelete("restrict"),
    index("stock_movements_owner_created_idx").on(table.ownerId, table.createdAt),
    index("stock_movements_owner_card_created_idx").on(table.ownerId, table.stockCardId, table.createdAt),
    index("stock_movements_owner_warehouse_created_idx").on(table.ownerId, table.warehouseId, table.createdAt),
    index("stock_movements_owner_shipment_idx").on(table.ownerId, table.shipmentId),
    check("stock_movements_quantity_nonzero_check", sql`${table.quantity} <> 0`),
    check(
      "stock_movements_shape_check",
      sql`(
        (${table.movementType} IN ('receipt', 'issue') AND ${table.quantity} > 0 AND ${table.targetWarehouseId} IS NULL AND ${table.targetLocationId} IS NULL AND ${table.stockCountId} IS NULL)
        OR (${table.movementType} = 'transfer' AND ${table.quantity} > 0 AND ${table.targetWarehouseId} IS NOT NULL AND (${table.targetWarehouseId} <> ${table.warehouseId} OR (${table.targetWarehouseId} = ${table.warehouseId} AND ${table.locationId} IS DISTINCT FROM ${table.targetLocationId})) AND ${table.stockCountId} IS NULL)
        OR (${table.movementType} = 'count_adjustment' AND ${table.targetWarehouseId} IS NULL AND ${table.targetLocationId} IS NULL AND ${table.stockCountId} IS NOT NULL)
      ) AND (${table.movementType} = 'issue' OR ${table.shipmentId} IS NULL)`,
    ),
    check("stock_movements_notes_nonblank_check", sql`${table.notes} IS NULL OR length(trim(${table.notes})) > 0`),
  ],
);

export const stockCostInitializationsTable = pgTable(
  "stock_cost_initializations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    stockCardId: uuid("stock_card_id").notNull(),
    warehouseId: uuid("warehouse_id").notNull(),
    openingQuantity: numeric("opening_quantity", { precision: 14, scale: 4, mode: "number" }).notNull(),
    openingUnitCost: numeric("opening_unit_cost", { precision: 14, scale: 4, mode: "number" }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("stock_cost_initializations_owner_card_warehouse_idx").on(
      table.ownerId,
      table.stockCardId,
      table.warehouseId,
    ),
    foreignKey({
      name: "stock_cost_initializations_card_id_fk",
      columns: [table.stockCardId],
      foreignColumns: [stockCardsTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "stock_cost_initializations_warehouse_id_fk",
      columns: [table.warehouseId],
      foreignColumns: [warehousesTable.id],
    }).onDelete("restrict"),
    check("stock_cost_initializations_quantity_nonnegative_check", sql`${table.openingQuantity} >= 0`),
    check("stock_cost_initializations_unit_cost_nonnegative_check", sql`${table.openingUnitCost} >= 0`),
  ],
);

export const stockCostLayersTable = pgTable(
  "stock_cost_layers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    stockCardId: uuid("stock_card_id").notNull(),
    warehouseId: uuid("warehouse_id").notNull(),
    sourceMovementId: uuid("source_movement_id"),
    sourceLayerId: uuid("source_layer_id"),
    layerType: text("layer_type", {
      enum: ["opening", "receipt", "count_surplus", "transfer"],
    }).notNull(),
    originalQuantity: numeric("original_quantity", { precision: 14, scale: 4, mode: "number" }).notNull(),
    remainingQuantity: numeric("remaining_quantity", { precision: 14, scale: 4, mode: "number" }).notNull(),
    unitCost: numeric("unit_cost", { precision: 14, scale: 4, mode: "number" }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("stock_cost_layers_owner_card_warehouse_fifo_idx").on(
      table.ownerId,
      table.stockCardId,
      table.warehouseId,
      table.createdAt,
      table.id,
    ),
    uniqueIndex("stock_cost_layers_opening_unique_idx")
      .on(table.ownerId, table.stockCardId, table.warehouseId)
      .where(sql`${table.layerType} = 'opening'`),
    foreignKey({
      name: "stock_cost_layers_card_id_fk",
      columns: [table.stockCardId],
      foreignColumns: [stockCardsTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "stock_cost_layers_warehouse_id_fk",
      columns: [table.warehouseId],
      foreignColumns: [warehousesTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "stock_cost_layers_movement_id_fk",
      columns: [table.sourceMovementId],
      foreignColumns: [stockMovementsTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "stock_cost_layers_source_layer_id_fk",
      columns: [table.sourceLayerId],
      foreignColumns: [table.id],
    }).onDelete("restrict"),
    check("stock_cost_layers_original_quantity_nonnegative_check", sql`${table.originalQuantity} >= 0`),
    check(
      "stock_cost_layers_remaining_quantity_check",
      sql`${table.remainingQuantity} >= 0 AND ${table.remainingQuantity} <= ${table.originalQuantity}`,
    ),
    check("stock_cost_layers_unit_cost_nonnegative_check", sql`${table.unitCost} >= 0`),
  ],
);

export const stockMovementCostAllocationsTable = pgTable(
  "stock_movement_cost_allocations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    movementId: uuid("movement_id").notNull(),
    costLayerId: uuid("cost_layer_id").notNull(),
    quantity: numeric("quantity", { precision: 14, scale: 4, mode: "number" }).notNull(),
    unitCost: numeric("unit_cost", { precision: 14, scale: 4, mode: "number" }).notNull(),
    totalCost: numeric("total_cost", { precision: 24, scale: 4, mode: "number" }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("stock_movement_cost_allocations_owner_movement_layer_idx").on(
      table.ownerId,
      table.movementId,
      table.costLayerId,
    ),
    foreignKey({
      name: "stock_movement_cost_allocations_movement_id_fk",
      columns: [table.movementId],
      foreignColumns: [stockMovementsTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "stock_movement_cost_allocations_layer_id_fk",
      columns: [table.costLayerId],
      foreignColumns: [stockCostLayersTable.id],
    }).onDelete("restrict"),
    check("stock_movement_cost_allocations_quantity_positive_check", sql`${table.quantity} > 0`),
    check("stock_movement_cost_allocations_cost_nonnegative_check", sql`${table.unitCost} >= 0 AND ${table.totalCost} >= 0`),
  ],
);

export const insertStockCountSchema = createInsertSchema(stockCountsTable).omit({
  id: true,
  createdAt: true,
  postedAt: true,
});
export const insertStockCountItemSchema = createInsertSchema(stockCountItemsTable).omit({
  id: true,
  createdAt: true,
});
export const insertStockMovementSchema = createInsertSchema(stockMovementsTable).omit({
  id: true,
  createdAt: true,
});
export const insertStockCostInitializationSchema = createInsertSchema(stockCostInitializationsTable).omit({
  id: true,
  createdAt: true,
});
export const insertStockCostLayerSchema = createInsertSchema(stockCostLayersTable).omit({
  id: true,
  createdAt: true,
});
export const insertStockMovementCostAllocationSchema = createInsertSchema(stockMovementCostAllocationsTable).omit({
  id: true,
  createdAt: true,
});

export type InsertStockCount = z.infer<typeof insertStockCountSchema>;
export type InsertStockCountItem = z.infer<typeof insertStockCountItemSchema>;
export type InsertStockMovement = z.infer<typeof insertStockMovementSchema>;
export type InsertStockCostInitialization = z.infer<typeof insertStockCostInitializationSchema>;
export type InsertStockCostLayer = z.infer<typeof insertStockCostLayerSchema>;
export type InsertStockMovementCostAllocation = z.infer<typeof insertStockMovementCostAllocationSchema>;
export type StockCount = typeof stockCountsTable.$inferSelect;
export type StockCountItem = typeof stockCountItemsTable.$inferSelect;
export type StockMovement = typeof stockMovementsTable.$inferSelect;
export type StockCostInitialization = typeof stockCostInitializationsTable.$inferSelect;
export type StockCostLayer = typeof stockCostLayersTable.$inferSelect;
export type StockMovementCostAllocation = typeof stockMovementCostAllocationsTable.$inferSelect;