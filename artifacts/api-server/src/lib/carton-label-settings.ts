import { and, eq, inArray } from "drizzle-orm";
import {
  cartonLabelSettingsTable,
  db,
  workOrderCartonsTable,
} from "@workspace/db";
import {
  ean13FromPrefix,
  incrementEan13Prefix,
} from "./carton-ean13";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export const DEFAULT_CARTON_LABEL_SETTINGS = {
  template: "system" as const,
  ean13StartingNumber: "550034260000",
  customerSetting: true,
};

export async function lockCartonLabelSettings(
  tx: Transaction,
  ownerId: string,
) {
  await tx
    .insert(cartonLabelSettingsTable)
    .values({ ownerId })
    .onConflictDoNothing({ target: cartonLabelSettingsTable.ownerId });

  const [settings] = await tx
    .select()
    .from(cartonLabelSettingsTable)
    .where(eq(cartonLabelSettingsTable.ownerId, ownerId))
    .limit(1)
    .for("update");

  if (!settings) throw new Error("Koli etiketi ayarları kilitlenemedi.");
  return settings;
}

export async function allocateCartonEan13(
  tx: Transaction,
  ownerId: string,
  settings: Awaited<ReturnType<typeof lockCartonLabelSettings>>,
  count: number,
): Promise<string[] | null> {
  if (!Number.isInteger(count) || count < 1) return [];

  let cursor = settings.ean13NextNumber;
  const allocated: string[] = [];

  while (allocated.length < count) {
    if (!cursor) return null;
    const prefixes: string[] = [];
    let candidate: string | null = cursor;
    while (prefixes.length < count - allocated.length && candidate) {
      prefixes.push(candidate);
      candidate = incrementEan13Prefix(candidate);
    }
    const values = prefixes.map(ean13FromPrefix);
    const existing = values.length
      ? await tx
          .select({ ean13: workOrderCartonsTable.ean13 })
          .from(workOrderCartonsTable)
          .where(and(
            eq(workOrderCartonsTable.ownerId, ownerId),
            inArray(workOrderCartonsTable.ean13, values),
          ))
      : [];
    const occupied = new Set(existing.flatMap((row) => row.ean13 ? [row.ean13] : []));

    for (const value of values) {
      if (!occupied.has(value) && allocated.length < count) {
        allocated.push(value);
      }
    }
    cursor = candidate;
  }

  await tx
    .update(cartonLabelSettingsTable)
    .set({ ean13NextNumber: cursor, updatedAt: new Date() })
    .where(eq(cartonLabelSettingsTable.ownerId, ownerId));

  return allocated;
}
