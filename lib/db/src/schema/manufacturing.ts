import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import {
  boolean,
  date,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { stockCardsTable } from "./stock";

export const productionStationsTable = pgTable(
  "production_stations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    code: text("code").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    active: boolean("active").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("production_stations_owner_code_idx").on(
      table.ownerId,
      table.code,
    ),
  ],
);

export const productionShiftsTable = pgTable(
  "production_shifts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    code: text("code"),
    name: text("name").notNull(),
    startTime: text("start_time").notNull(),
    endTime: text("end_time").notNull(),
    breakMinutes: integer("break_minutes").notNull().default(0),
    workingDays: text("working_days").array().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("production_shifts_owner_code_idx").on(
      table.ownerId,
      table.code,
    ),
    uniqueIndex("production_shifts_owner_name_idx").on(
      table.ownerId,
      table.name,
    ),
  ],
);

export const mrpRecipesTable = pgTable(
  "product_recipes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    productName: text("product_name").notNull(),
    stockCardId: uuid("stock_card_id").references(() => stockCardsTable.id, {
      onDelete: "restrict",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("product_recipes_owner_product_idx").on(
      table.ownerId,
      table.productName,
    ),
  ],
);

export const mrpRecipeComponentsTable = pgTable(
  "mrp_recipe_components",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    recipeId: uuid("recipe_id")
      .notNull()
      .references(() => mrpRecipesTable.id, { onDelete: "cascade" }),
    subassemblyRecipeId: uuid("subassembly_recipe_id").references(
      () => mrpRecipesTable.id,
      { onDelete: "restrict" },
    ),
    stockCardId: uuid("stock_card_id").references(() => stockCardsTable.id, {
      onDelete: "restrict",
    }),
    materialName: text("material_name").notNull(),
    unit: text("unit").notNull(),
    quantityPerUnit: numeric("quantity_per_unit", {
      precision: 14,
      scale: 4,
      mode: "number",
    }).notNull(),
    scrapPercent: numeric("scrap_percent", {
      precision: 7,
      scale: 3,
      mode: "number",
    }).notNull(),
  },
  (table) => [
    uniqueIndex("mrp_recipe_components_recipe_material_unit_idx").on(
      table.recipeId,
      table.materialName,
      table.unit,
    ),
  ],
);

export const mrpRecipeOperationsTable = pgTable(
  "mrp_recipe_operations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    recipeId: uuid("recipe_id")
      .notNull()
      .references(() => mrpRecipesTable.id, { onDelete: "cascade" }),
    sequence: integer("sequence").notNull(),
    name: text("name").notNull(),
    stationId: uuid("station_id")
      .notNull()
      .references(() => productionStationsTable.id, { onDelete: "restrict" }),
    setupMinutes: integer("setup_minutes").notNull().default(0),
    runMinutesPerUnit: numeric("run_minutes_per_unit", {
      precision: 12,
      scale: 4,
      mode: "number",
    }).notNull(),
    wageRateType: text("wage_rate_type", {
      enum: ["normal", "extra_time", "overtime"],
    })
      .notNull()
      .default("normal"),
  },
  (table) => [
    uniqueIndex("mrp_recipe_operations_recipe_sequence_idx").on(
      table.recipeId,
      table.sequence,
    ),
  ],
);

export const stationCapacitiesTable = pgTable(
  "station_capacities",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    stationId: uuid("station_id")
      .notNull()
      .references(() => productionStationsTable.id, { onDelete: "cascade" }),
    shiftId: uuid("shift_id")
      .notNull()
      .references(() => productionShiftsTable.id, { onDelete: "cascade" }),
    availableMinutesPerDay: integer("available_minutes_per_day").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("station_capacities_owner_station_shift_idx").on(
      table.ownerId,
      table.stationId,
      table.shiftId,
    ),
  ],
);

export const inventoryBalancesTable = pgTable(
  "inventory_balances",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    materialName: text("material_name").notNull(),
    unit: text("unit").notNull(),
    quantityOnHand: numeric("quantity_on_hand", {
      precision: 16,
      scale: 4,
      mode: "number",
    }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("inventory_balances_owner_material_unit_idx").on(
      table.ownerId,
      table.materialName,
      table.unit,
    ),
  ],
);

export const mrpRunsTable = pgTable("mrp_runs", {
  id: uuid("id").primaryKey().defaultRandom(),
  ownerId: text("owner_id").notNull(),
  orderIds: jsonb("order_ids").$type<string[]>().notNull(),
  planningStart: date("planning_start", { mode: "string" }).notNull(),
  planningEnd: date("planning_end", { mode: "string" }).notNull(),
  result: jsonb("result").$type<Record<string, unknown>>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const insertProductionStationSchema = createInsertSchema(
  productionStationsTable,
).omit({ id: true, createdAt: true, updatedAt: true });
export const insertProductionShiftSchema = createInsertSchema(
  productionShiftsTable,
).omit({ id: true, createdAt: true, updatedAt: true });
export const insertMrpRecipeSchema = createInsertSchema(mrpRecipesTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export const insertMrpRecipeComponentSchema = createInsertSchema(
  mrpRecipeComponentsTable,
).omit({ id: true });
export const insertMrpRecipeOperationSchema = createInsertSchema(
  mrpRecipeOperationsTable,
).omit({ id: true });
export const insertStationCapacitySchema = createInsertSchema(
  stationCapacitiesTable,
).omit({ id: true, createdAt: true, updatedAt: true });
export const insertInventoryBalanceSchema = createInsertSchema(
  inventoryBalancesTable,
).omit({ id: true, updatedAt: true });
export const insertMrpRunSchema = createInsertSchema(mrpRunsTable).omit({
  id: true,
  createdAt: true,
});

export type InsertProductionStation = z.infer<
  typeof insertProductionStationSchema
>;
export type ProductionStation = typeof productionStationsTable.$inferSelect;
export type InsertProductionShift = z.infer<typeof insertProductionShiftSchema>;
export type ProductionShift = typeof productionShiftsTable.$inferSelect;
export type InsertMrpRecipe = z.infer<typeof insertMrpRecipeSchema>;
export type InsertMrpRecipeComponent = z.infer<
  typeof insertMrpRecipeComponentSchema
>;
export type InsertMrpRecipeOperation = z.infer<
  typeof insertMrpRecipeOperationSchema
>;
export type MrpRecipe = typeof mrpRecipesTable.$inferSelect;
export type MrpRecipeComponent = typeof mrpRecipeComponentsTable.$inferSelect;
export type MrpRecipeOperation = typeof mrpRecipeOperationsTable.$inferSelect;
export type StationCapacity = typeof stationCapacitiesTable.$inferSelect;
export type InventoryBalance = typeof inventoryBalancesTable.$inferSelect;
export type MrpRun = typeof mrpRunsTable.$inferSelect;