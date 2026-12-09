import { createInsertSchema } from "drizzle-zod";
import {
  boolean,
  date,
  index,
  integer,
  numeric,
  pgEnum,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { z } from "zod/v4";

export const exchangeRateDirectionEnum = pgEnum("exchange_rate_direction", [
  "buying",
  "selling",
]);
export const exchangeRateCurrencyEnum = pgEnum("exchange_rate_currency", [
  "USD",
  "EUR",
]);

export const exchangeRateSettingsTable = pgTable(
  "exchange_rate_settings",
  {
    ownerId: text("owner_id").primaryKey(),
    autoUpdateEnabled: boolean("auto_update_enabled").notNull().default(true),
    updateTime: text("update_time").notNull().default("15:45"),
    defaultRateDirection: exchangeRateDirectionEnum("default_rate_direction")
      .notNull()
      .default("selling"),
    cronTokenHash: text("cron_token_hash"),
    lastAttemptAt: timestamp("last_attempt_at", { withTimezone: true }),
    lastAutoRefreshDate: date("last_auto_refresh_date", { mode: "string" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("exchange_rate_settings_cron_token_hash_idx").on(
      table.cronTokenHash,
    ),
  ],
);

export const exchangeRateHistoryTable = pgTable(
  "exchange_rate_history",
  {
    id: serial("id").primaryKey(),
    rateDate: date("rate_date", { mode: "string" }).notNull(),
    currencyCode: exchangeRateCurrencyEnum("currency_code").notNull(),
    currencyName: text("currency_name").notNull(),
    unit: integer("unit").notNull(),
    forexBuying: numeric("forex_buying", {
      precision: 16,
      scale: 6,
      mode: "number",
    }).notNull(),
    forexSelling: numeric("forex_selling", {
      precision: 16,
      scale: 6,
      mode: "number",
    }).notNull(),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    uniqueIndex("exchange_rate_history_date_currency_idx").on(
      table.rateDate,
      table.currencyCode,
    ),
    index("exchange_rate_history_rate_date_idx").on(table.rateDate),
  ],
);

export const insertExchangeRateSettingsSchema = createInsertSchema(
  exchangeRateSettingsTable,
);
export const insertExchangeRateHistorySchema = createInsertSchema(
  exchangeRateHistoryTable,
).omit({ id: true });

export type ExchangeRateSettings =
  typeof exchangeRateSettingsTable.$inferSelect;
export type InsertExchangeRateSettings = z.infer<
  typeof insertExchangeRateSettingsSchema
>;
export type ExchangeRateHistory = typeof exchangeRateHistoryTable.$inferSelect;
export type InsertExchangeRateHistory = z.infer<
  typeof insertExchangeRateHistorySchema
>;