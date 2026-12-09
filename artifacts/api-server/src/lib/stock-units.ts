import { and, eq } from "drizzle-orm";
import { db, stockUnitsTable } from "@workspace/db";

export const DEFAULT_STOCK_UNITS = [
  { code: "ADET", description: "Adet" },
  { code: "KG", description: "Kilogram" },
  { code: "GR", description: "Gram" },
  { code: "LT", description: "Litre" },
  { code: "ML", description: "Mililitre" },
  { code: "MT", description: "Metre" },
  { code: "CM", description: "Santimetre" },
  { code: "M2", description: "Metrekare" },
  { code: "M3", description: "Metreküp" },
  { code: "KUTU", description: "Kutu" },
  { code: "KOLİ", description: "Koli" },
  { code: "PAKET", description: "Paket" },
  { code: "TAKIM", description: "Takım" },
  { code: "ÇİFT", description: "Çift" },
  { code: "RULO", description: "Rulo" },
] as const;

export function normalizeStockUnitCode(value: string): string {
  return value.trim().toLocaleUpperCase("tr-TR");
}

export async function resolveStockUnitCode(ownerId: string, value: string): Promise<string | null> {
  const code = normalizeStockUnitCode(value);
  if (!code) return null;
  const builtIn = DEFAULT_STOCK_UNITS.find((unit) => unit.code === code);
  if (builtIn) return builtIn.code;
  const [custom] = await db
    .select({ code: stockUnitsTable.code })
    .from(stockUnitsTable)
    .where(and(eq(stockUnitsTable.ownerId, ownerId), eq(stockUnitsTable.code, code)))
    .limit(1);
  return custom?.code ?? null;
}