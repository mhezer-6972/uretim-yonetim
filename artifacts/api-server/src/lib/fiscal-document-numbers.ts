import { and, eq, like } from "drizzle-orm";
import { db, fiscalDocumentCountersTable, invoicesTable, shipmentsTable } from "@workspace/db";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
export function formatFiscalNumber(series: "invoice" | "shipment", year: number, sequence: number): string {
  if (!Number.isInteger(year) || year < 1 || year > 9999 || !Number.isInteger(sequence) || sequence < 1 || sequence > 999999999)
    throw new Error("Yıllık belge numarası desteklenen sınırı aşıyor.");
  return `${series === "invoice" ? "FVS" : "IRS"}${String(year).padStart(4, "0")}${String(sequence).padStart(9, "0")}`;
}

export async function allocateFiscalNumber(tx: Transaction, ownerId: string, series: "invoice" | "shipment", date: string): Promise<string> {
  const year = Number(date.slice(0, 4));
  const prefix = formatFiscalNumber(series, year, 1).slice(0, 7);
  await tx.insert(fiscalDocumentCountersTable).values({ ownerId, series, year, lastSequence: 0 }).onConflictDoNothing();
  const [counter] = await tx.select().from(fiscalDocumentCountersTable)
    .where(and(eq(fiscalDocumentCountersTable.ownerId, ownerId), eq(fiscalDocumentCountersTable.series, series), eq(fiscalDocumentCountersTable.year, year)))
    .for("update");
  if (!counter) throw new Error("Belge numaratörü yüklenemedi.");
  const existing = series === "invoice"
    ? await tx.select({ number: invoicesTable.invoiceNumber }).from(invoicesTable).where(and(eq(invoicesTable.ownerId, ownerId), like(invoicesTable.invoiceNumber, `${prefix}%`)))
    : await tx.select({ number: shipmentsTable.shipmentNumber }).from(shipmentsTable).where(and(eq(shipmentsTable.ownerId, ownerId), like(shipmentsTable.shipmentNumber, `${prefix}%`)));
  let highest = counter.lastSequence;
  for (const row of existing) if (new RegExp(`^${prefix}\\d{9}$`).test(row.number)) highest = Math.max(highest, Number(row.number.slice(7)));
  const sequence = highest + 1;
  const number = formatFiscalNumber(series, year, sequence);
  await tx.update(fiscalDocumentCountersTable).set({ lastSequence: sequence })
    .where(and(eq(fiscalDocumentCountersTable.ownerId, ownerId), eq(fiscalDocumentCountersTable.series, series), eq(fiscalDocumentCountersTable.year, year)));
  return number;
}
