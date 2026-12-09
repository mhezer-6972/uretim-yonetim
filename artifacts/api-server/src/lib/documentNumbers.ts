import { and, eq, like } from "drizzle-orm";
import {
  db,
  documentNumberSettingsTable,
  ordersTable,
  workOrdersTable,
} from "@workspace/db";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

export async function lockDocumentNumberSettings(
  tx: Transaction,
  ownerId: string,
) {
  const currentDate = today();
  await tx
    .insert(documentNumberSettingsTable)
    .values({
      ownerId,
      orderPeriodStart: currentDate,
      orderStartingSequence: 1,
      lotPeriodStart: currentDate,
      lotStartingSequence: 1,
    })
    .onConflictDoNothing({ target: documentNumberSettingsTable.ownerId });

  const [settings] = await tx
    .select()
    .from(documentNumberSettingsTable)
    .where(eq(documentNumberSettingsTable.ownerId, ownerId))
    .limit(1)
    .for("update");
  if (!settings) throw new Error("Belge numarası ayarları yüklenemedi.");
  return settings;
}

function formatNumber(periodStart: string, sequence: number): string {
  return `${periodStart.replaceAll("-", "")}-${String(sequence).padStart(4, "0")}`;
}

async function nextSequence(
  tx: Transaction,
  ownerId: string,
  periodStart: string,
  startingSequence: number,
  series: "order" | "lot",
): Promise<string> {
  const prefix = periodStart.replaceAll("-", "");
  const existing = series === "order"
    ? await tx
        .select({ number: ordersTable.orderNumber })
        .from(ordersTable)
        .where(and(
          eq(ordersTable.ownerId, ownerId),
          like(ordersTable.orderNumber, `${prefix}-%`),
        ))
    : await tx
        .select({ number: workOrdersTable.lotNumber })
        .from(workOrdersTable)
        .where(and(
          eq(workOrdersTable.ownerId, ownerId),
          like(workOrdersTable.lotNumber, `${prefix}-%`),
        ));

  let highestSequence = startingSequence - 1;
  const numberPattern = new RegExp(`^${prefix}-(\\d+)$`);
  for (const row of existing) {
    const match = row.number?.match(numberPattern);
    if (match) highestSequence = Math.max(highestSequence, Number(match[1]));
  }
  return formatNumber(periodStart, highestSequence + 1);
}

export async function allocateOrderNumber(
  tx: Transaction,
  ownerId: string,
): Promise<string> {
  const settings = await lockDocumentNumberSettings(tx, ownerId);
  return nextSequence(
    tx,
    ownerId,
    settings.orderPeriodStart,
    settings.orderStartingSequence,
    "order",
  );
}

export async function allocateLotNumber(
  tx: Transaction,
  ownerId: string,
): Promise<string> {
  const settings = await lockDocumentNumberSettings(tx, ownerId);
  return nextSequence(
    tx,
    ownerId,
    settings.lotPeriodStart,
    settings.lotStartingSequence,
    "lot",
  );
}