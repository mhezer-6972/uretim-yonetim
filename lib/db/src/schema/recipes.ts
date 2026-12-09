import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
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
import { stockCardsTable } from "./stock";
import { operationDefinitionsTable, workCentersTable } from "./company-production";

export const recipesTable = pgTable(
  "recipes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    code: text("code").notNull(),
    name: text("name").notNull(),
    productName: text("product_name").notNull(),
    stockCardId: uuid("stock_card_id"),
    baseQuantity: numeric("base_quantity", {
      precision: 14,
      scale: 4,
      mode: "number",
    }).notNull(),
    unit: text("unit").notNull(),
    wastePercent: numeric("waste_percent", {
      precision: 7,
      scale: 4,
      mode: "number",
    }).notNull().default(0),
    operationCost: numeric("operation_cost", {
      precision: 14,
      scale: 4,
      mode: "number",
    }).notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("recipes_owner_code_idx").on(table.ownerId, table.code),
    uniqueIndex("recipes_owner_id_idx").on(table.ownerId, table.id),
    foreignKey({
      name: "recipes_stock_card_id_fk",
      columns: [table.stockCardId],
      foreignColumns: [stockCardsTable.id],
    }).onDelete("restrict"),
    check("recipes_code_nonblank_check", sql`length(trim(${table.code})) > 0`),
    check("recipes_name_nonblank_check", sql`length(trim(${table.name})) > 0`),
    check(
      "recipes_product_name_nonblank_check",
      sql`length(trim(${table.productName})) > 0`,
    ),
    check("recipes_unit_nonblank_check", sql`length(trim(${table.unit})) > 0`),
    check("recipes_base_quantity_positive_check", sql`${table.baseQuantity} > 0`),
    check(
      "recipes_waste_percent_range_check",
      sql`${table.wastePercent} >= 0 AND ${table.wastePercent} <= 100`,
    ),
    check("recipes_operation_cost_nonnegative_check", sql`${table.operationCost} >= 0`),
  ],
);

export const recipeComponentsTable = pgTable(
  "recipe_components",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    recipeId: uuid("recipe_id").notNull(),
    kind: text("kind", { enum: ["material", "subassembly"] }).notNull(),
    materialName: text("material_name"),
    childRecipeId: uuid("child_recipe_id"),
    stockCardId: uuid("stock_card_id"),
    quantityPerBatch: numeric("quantity_per_batch", {
      precision: 14,
      scale: 4,
      mode: "number",
    }).notNull(),
    unit: text("unit").notNull(),
    wastePercent: numeric("waste_percent", {
      precision: 7,
      scale: 4,
      mode: "number",
    }).notNull().default(0),
    unitCost: numeric("unit_cost", {
      precision: 14,
      scale: 4,
      mode: "number",
    }).notNull().default(0),
    position: integer("position").notNull().default(0),
  },
  (table) => [
    foreignKey({
      name: "recipe_components_recipe_id_fk",
      columns: [table.recipeId],
      foreignColumns: [recipesTable.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "recipe_components_child_id_fk",
      columns: [table.childRecipeId],
      foreignColumns: [recipesTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "recipe_components_stock_card_id_fk",
      columns: [table.stockCardId],
      foreignColumns: [stockCardsTable.id],
    }).onDelete("restrict"),
    uniqueIndex("recipe_components_recipe_position_idx").on(
      table.recipeId,
      table.position,
    ),
    check(
      "recipe_components_reference_check",
      sql`(${table.kind} = 'material' AND (${table.stockCardId} IS NOT NULL OR (${table.materialName} IS NOT NULL AND length(trim(${table.materialName})) > 0)) AND ${table.childRecipeId} IS NULL) OR (${table.kind} = 'subassembly' AND ${table.materialName} IS NULL AND ${table.childRecipeId} IS NOT NULL AND ${table.stockCardId} IS NULL)`,
    ),
    check(
      "recipe_components_quantity_positive_check",
      sql`${table.quantityPerBatch} > 0`,
    ),
    check(
      "recipe_components_unit_nonblank_check",
      sql`length(trim(${table.unit})) > 0`,
    ),
    check(
      "recipe_components_waste_percent_range_check",
      sql`${table.wastePercent} >= 0 AND ${table.wastePercent} <= 100`,
    ),
    check("recipe_components_unit_cost_nonnegative_check", sql`${table.unitCost} >= 0`),
    check("recipe_components_position_nonnegative_check", sql`${table.position} >= 0`),
  ],
);

export const recipeOperationsTable = pgTable(
  "recipe_operations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    recipeId: uuid("recipe_id").notNull(),
    sequence: integer("sequence").notNull(),
    name: text("name").notNull(),
    station: text("station"),
    workCenterId: uuid("work_center_id"),
    operationDefinitionId: uuid("operation_definition_id"),
    notes: text("notes"),
    setupMinutes: numeric("setup_minutes", {
      precision: 12,
      scale: 3,
      mode: "number",
    }).notNull().default(0),
    runMinutes: numeric("run_minutes", {
      precision: 12,
      scale: 3,
      mode: "number",
    }).notNull().default(0),
  },
  (table) => [
    foreignKey({
      name: "recipe_operations_recipe_id_fk",
      columns: [table.recipeId],
      foreignColumns: [recipesTable.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "recipe_operations_work_center_id_fk",
      columns: [table.workCenterId],
      foreignColumns: [workCentersTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "recipe_operations_operation_definition_id_fk",
      columns: [table.operationDefinitionId],
      foreignColumns: [operationDefinitionsTable.id],
    }).onDelete("restrict"),
    uniqueIndex("recipe_operations_recipe_sequence_idx").on(
      table.recipeId,
      table.sequence,
    ),
    check(
      "recipe_operations_sequence_nonnegative_check",
      sql`${table.sequence} >= 0`,
    ),
    check("recipe_operations_name_nonblank_check", sql`length(trim(${table.name})) > 0`),
    check("recipe_operations_setup_minutes_nonnegative_check", sql`${table.setupMinutes} >= 0`),
    check("recipe_operations_run_minutes_nonnegative_check", sql`${table.runMinutes} >= 0`),
  ],
);

export const insertRecipeSchema = createInsertSchema(recipesTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export const insertRecipeComponentSchema = createInsertSchema(
  recipeComponentsTable,
).omit({ id: true });
export const insertRecipeOperationSchema = createInsertSchema(
  recipeOperationsTable,
).omit({ id: true });

export type InsertRecipe = z.infer<typeof insertRecipeSchema>;
export type InsertRecipeComponent = z.infer<typeof insertRecipeComponentSchema>;
export type InsertRecipeOperation = z.infer<typeof insertRecipeOperationSchema>;
export type Recipe = typeof recipesTable.$inferSelect;
export type RecipeComponent = typeof recipeComponentsTable.$inferSelect;
export type RecipeOperation = typeof recipeOperationsTable.$inferSelect;