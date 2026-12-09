import { desc, eq, sql } from "drizzle-orm";
import {
  db,
  exchangeRateHistoryTable,
  exchangeRateSettingsTable,
  type ExchangeRateSettings,
} from "@workspace/db";
import type { TcmbExchangeRates } from "./tcmbExchangeRates";

export type ExchangeRateSettingsPatch = Partial<
  Pick<
    ExchangeRateSettings,
    | "autoUpdateEnabled"
    | "updateTime"
    | "defaultRateDirection"
    | "cronTokenHash"
    | "lastAttemptAt"
    | "lastAutoRefreshDate"
  >
>;

export type ExchangeRateBulletin = {
  rateDate: string;
  fetchedAt: string;
  rates: TcmbExchangeRates["rates"];
};

export interface ExchangeRateStore {
  getSettings(ownerId: string): Promise<ExchangeRateSettings | null>;
  ensureSettings(ownerId: string): Promise<ExchangeRateSettings>;
  updateSettings(
    ownerId: string,
    patch: ExchangeRateSettingsPatch,
  ): Promise<ExchangeRateSettings>;
  saveRates(rates: TcmbExchangeRates): Promise<void>;
  getHistory(limit?: number): Promise<ExchangeRateBulletin[]>;
  findSettingsByCronTokenHash(hash: string): Promise<ExchangeRateSettings | null>;
}

async function getOrCreateSettings(
  ownerId: string,
): Promise<ExchangeRateSettings> {
  const [current] = await db
    .select()
    .from(exchangeRateSettingsTable)
    .where(eq(exchangeRateSettingsTable.ownerId, ownerId))
    .limit(1);
  if (current) return current;

  const [created] = await db
    .insert(exchangeRateSettingsTable)
    .values({ ownerId })
    .onConflictDoNothing()
    .returning();
  if (created) return created;

  const [afterRace] = await db
    .select()
    .from(exchangeRateSettingsTable)
    .where(eq(exchangeRateSettingsTable.ownerId, ownerId))
    .limit(1);
  if (!afterRace) throw new Error("Exchange-rate settings could not be created.");
  return afterRace;
}

export const exchangeRateStore: ExchangeRateStore = {
  async getSettings(ownerId) {
    const [settings] = await db
      .select()
      .from(exchangeRateSettingsTable)
      .where(eq(exchangeRateSettingsTable.ownerId, ownerId))
      .limit(1);
    return settings ?? null;
  },

  ensureSettings: getOrCreateSettings,

  async updateSettings(ownerId, patch) {
    await getOrCreateSettings(ownerId);
    const [updated] = await db
      .update(exchangeRateSettingsTable)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(exchangeRateSettingsTable.ownerId, ownerId))
      .returning();
    if (!updated) throw new Error("Exchange-rate settings could not be updated.");
    return updated;
  },

  async saveRates(rates) {
    const fetchedAt = new Date(rates.fetchedAt);
    await db
      .insert(exchangeRateHistoryTable)
      .values(
        rates.rates.map((rate) => ({
          rateDate: rates.rateDate.slice(0, 10),
          currencyCode: rate.currencyCode,
          currencyName: rate.currencyName,
          unit: rate.unit,
          forexBuying: rate.forexBuying,
          forexSelling: rate.forexSelling,
          fetchedAt,
        })),
      )
      .onConflictDoUpdate({
        target: [
          exchangeRateHistoryTable.rateDate,
          exchangeRateHistoryTable.currencyCode,
        ],
        set: {
          currencyName: sql`excluded.currency_name`,
          unit: sql`excluded.unit`,
          forexBuying: sql`excluded.forex_buying`,
          forexSelling: sql`excluded.forex_selling`,
          fetchedAt: sql`excluded.fetched_at`,
        },
      });
  },

  async getHistory(limit = 15) {
    const rows = await db
      .select()
      .from(exchangeRateHistoryTable)
      .orderBy(desc(exchangeRateHistoryTable.rateDate), desc(exchangeRateHistoryTable.currencyCode))
      .limit(Math.max(1, Math.min(limit, 15)) * 2);
    const bulletins = new Map<string, ExchangeRateBulletin>();
    for (const row of rows) {
      const bulletin = bulletins.get(row.rateDate) ?? {
        rateDate: row.rateDate,
        fetchedAt: row.fetchedAt.toISOString(),
        rates: [],
      };
      if (row.fetchedAt.toISOString() > bulletin.fetchedAt) {
        bulletin.fetchedAt = row.fetchedAt.toISOString();
      }
      bulletin.rates.push({
        currencyCode: row.currencyCode,
        currencyName: row.currencyName,
        unit: row.unit,
        forexBuying: row.forexBuying,
        forexSelling: row.forexSelling,
      });
      bulletins.set(row.rateDate, bulletin);
    }
    return [...bulletins.values()].slice(0, Math.max(1, Math.min(limit, 15)));
  },

  async findSettingsByCronTokenHash(hash) {
    const [settings] = await db
      .select()
      .from(exchangeRateSettingsTable)
      .where(eq(exchangeRateSettingsTable.cronTokenHash, hash))
      .limit(1);
    return settings ?? null;
  },
};