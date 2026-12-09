import { and, count, desc, eq } from "drizzle-orm";
import { sql } from "drizzle-orm";
import {
  accountingChartAccountsTable,
  accountingPostingEventsTable,
  accountingPostingRuleLinesTable,
  accountingPostingRulesTable,
  accountingVoucherLinesTable,
  accountingVouchersTable,
  db,
  getDatabaseEnvironment,
  invoicesTable,
} from "@workspace/db";
import { logger } from "./logger";

const SALES_INVOICE_EVENT = "sales_invoice_issued";
const SOURCE_TYPE = "invoice";

type PostingOutcome =
  | { status: "posted" | "draft" | "needs_mapping"; message: string }
  | { status: "skipped"; message: string };

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function invoiceAmount(
  basis: string,
  invoice: typeof invoicesTable.$inferSelect,
): number | null {
  if (basis === "invoice_net") return roundMoney(Number(invoice.subtotal));
  if (basis === "invoice_tax") return roundMoney(Number(invoice.taxAmount));
  if (basis === "invoice_gross") return roundMoney(Number(invoice.totalAmount));
  return null;
}

async function nextVoucherNumber(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  ownerId: string,
  year: number,
): Promise<string> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`${ownerId}:accounting-voucher:${year}`}, 0))`);
  const prefix = `MUH-${year}-`;
  const [sequence] = await tx.select({ total: count() })
    .from(accountingVouchersTable)
    .where(and(
      eq(accountingVouchersTable.ownerId, ownerId),
      sql`${accountingVouchersTable.voucherNumber} LIKE ${`${prefix}%`}`,
    ));
  return `${prefix}${String(Number(sequence?.total ?? 0) + 1).padStart(6, "0")}`;
}

export async function postIssuedInvoiceToAccounting(
  ownerId: string,
  invoiceId: string,
): Promise<PostingOutcome> {
  // Live accounting tables are intentionally not read until separately approved
  // and migrated. The operational invoice flow must remain independent of that.
  if (getDatabaseEnvironment() !== "test") {
    return { status: "skipped", message: "Muhasebe otomatik kaydı yalnız Test şemasında etkin." };
  }

  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`${ownerId}:accounting-invoice:${invoiceId}`}, 0))`);
    const [invoice] = await tx.select().from(invoicesTable).where(and(
      eq(invoicesTable.id, invoiceId),
      eq(invoicesTable.ownerId, ownerId),
      eq(invoicesTable.status, "issued"),
    )).limit(1);
    if (!invoice) {
      return { status: "skipped", message: "Düzenlenmiş fatura bulunamadı." } as const;
    }

    const [existingEvent] = await tx.select().from(accountingPostingEventsTable).where(and(
      eq(accountingPostingEventsTable.ownerId, ownerId),
      eq(accountingPostingEventsTable.sourceType, SOURCE_TYPE),
      eq(accountingPostingEventsTable.sourceId, invoice.id),
      eq(accountingPostingEventsTable.eventType, SALES_INVOICE_EVENT),
    )).limit(1).for("update");
    if (existingEvent?.status === "posted") {
      return { status: "posted", message: existingEvent.message ?? "Fatura daha önce muhasebeleştirildi." } as const;
    }
    if (existingEvent?.status === "draft") {
      return { status: "draft", message: existingEvent.message ?? "Muhasebe fişi taslak durumda." } as const;
    }

    const [rule] = await tx.select().from(accountingPostingRulesTable).where(and(
      eq(accountingPostingRulesTable.ownerId, ownerId),
      eq(accountingPostingRulesTable.eventType, SALES_INVOICE_EVENT),
      eq(accountingPostingRulesTable.active, true),
    )).limit(1).for("share");
    if (!rule) {
      const message = "Satış faturası için etkin muhasebe kayıt kuralı tanımlı değil.";
      if (existingEvent) {
        await tx.update(accountingPostingEventsTable).set({
          status: "needs_mapping",
          message,
          branchId: invoice.branchId,
        })
          .where(eq(accountingPostingEventsTable.id, existingEvent.id));
      } else {
        await tx.insert(accountingPostingEventsTable).values({
          ownerId,
          branchId: invoice.branchId,
          sourceType: SOURCE_TYPE,
          sourceId: invoice.id,
          eventType: SALES_INVOICE_EVENT,
          status: "needs_mapping",
          message,
        });
      }
      return { status: "needs_mapping", message } as const;
    }

    const ruleLines = await tx.select().from(accountingPostingRuleLinesTable).where(and(
      eq(accountingPostingRuleLinesTable.ownerId, ownerId),
      eq(accountingPostingRuleLinesTable.ruleId, rule.id),
    )).orderBy(accountingPostingRuleLinesTable.lineNumber);
    const accountIds = [...new Set(ruleLines.map((line) => line.chartAccountId))];
    const activeAccounts = accountIds.length
      ? await tx.select({ id: accountingChartAccountsTable.id }).from(accountingChartAccountsTable).where(and(
        eq(accountingChartAccountsTable.ownerId, ownerId),
        eq(accountingChartAccountsTable.active, true),
      ))
      : [];
    const activeAccountIds = new Set(activeAccounts.map((account) => account.id));
    const missingBasis = ruleLines.some((line) => invoiceAmount(line.amountBasis, invoice) === null);
    const invalidAccount = accountIds.some((id) => !activeAccountIds.has(id));
    const lines = ruleLines.flatMap((line) => {
      const amount = invoiceAmount(line.amountBasis, invoice);
      if (amount === null || amount <= 0) return [];
      return [{
        chartAccountId: line.chartAccountId,
        description: line.description,
        debit: line.direction === "debit" ? amount : 0,
        credit: line.direction === "credit" ? amount : 0,
      }];
    });
    const debitTotal = roundMoney(lines.reduce((sum, line) => sum + line.debit, 0));
    const creditTotal = roundMoney(lines.reduce((sum, line) => sum + line.credit, 0));
    const balanced = lines.length >= 2 && debitTotal > 0 && debitTotal === creditTotal &&
      lines.every((line) => (line.debit > 0) !== (line.credit > 0));

    if (missingBasis || invalidAccount || !balanced) {
      const message = missingBasis
        ? "Kayıt kuralında bu fatura olayı için desteklenmeyen tutar türü var."
        : invalidAccount
          ? "Kayıt kuralındaki muhasebe hesabı pasif veya bu şirkete ait değil."
          : "Kayıt kuralı bu faturada dengeli fiş üretmedi; hesap eşlemesini gözden geçirin.";
      if (existingEvent) {
        await tx.update(accountingPostingEventsTable).set({
          status: "needs_mapping",
          message,
          branchId: invoice.branchId,
        })
          .where(eq(accountingPostingEventsTable.id, existingEvent.id));
      } else {
        await tx.insert(accountingPostingEventsTable).values({
          ownerId,
          branchId: invoice.branchId,
          sourceType: SOURCE_TYPE,
          sourceId: invoice.id,
          eventType: SALES_INVOICE_EVENT,
          status: "needs_mapping",
          message,
        });
      }
      return { status: "needs_mapping", message } as const;
    }

    const invoiceYear = Number(invoice.invoiceDate.slice(0, 4));
    const voucherNumber = await nextVoucherNumber(tx, ownerId, invoiceYear);
    const status = rule.autoPost ? "posted" : "draft";
    const message = rule.autoPost
      ? "Kayıt kuralı eşleşti; dengeli muhasebe fişi otomatik kesinleştirildi."
      : "Kayıt kuralı eşleşti; muhasebe fişi inceleme için taslak oluşturuldu.";
    const [voucher] = await tx.insert(accountingVouchersTable).values({
      ownerId,
      branchId: invoice.branchId,
      voucherNumber,
      voucherType: "automatic",
      status,
      voucherDate: invoice.invoiceDate,
      description: `Fatura ${invoice.invoiceNumber} muhasebe kaydı`,
      currencyCode: "TRY",
      sourceType: SOURCE_TYPE,
      sourceId: invoice.id,
      debitTotal,
      creditTotal,
      postedAt: rule.autoPost ? new Date() : null,
    }).returning();
    await tx.insert(accountingVoucherLinesTable).values(lines.map((line, index) => ({
      ownerId,
      voucherId: voucher.id,
      lineNumber: index + 1,
      chartAccountId: line.chartAccountId,
      businessPartnerId: invoice.accountId,
      description: line.description,
      debit: line.debit,
      credit: line.credit,
    })));

    if (existingEvent) {
      await tx.update(accountingPostingEventsTable).set({
        status,
        voucherId: voucher.id,
        message,
        branchId: invoice.branchId,
      }).where(eq(accountingPostingEventsTable.id, existingEvent.id));
    } else {
      await tx.insert(accountingPostingEventsTable).values({
        ownerId,
        branchId: invoice.branchId,
        sourceType: SOURCE_TYPE,
        sourceId: invoice.id,
        eventType: SALES_INVOICE_EVENT,
        status,
        voucherId: voucher.id,
        message,
      });
    }
    return { status, message } as const;
  });
}

export async function retryUnmappedInvoiceAccounting(ownerId: string): Promise<void> {
  if (getDatabaseEnvironment() !== "test") return;
  let pending: Array<{ sourceId: string }>;
  try {
    pending = await db.select({ sourceId: accountingPostingEventsTable.sourceId })
      .from(accountingPostingEventsTable)
      .where(and(
        eq(accountingPostingEventsTable.ownerId, ownerId),
        eq(accountingPostingEventsTable.sourceType, SOURCE_TYPE),
        eq(accountingPostingEventsTable.eventType, SALES_INVOICE_EVENT),
        eq(accountingPostingEventsTable.status, "needs_mapping"),
      ))
      .orderBy(desc(accountingPostingEventsTable.createdAt))
      .limit(100);
  } catch (error) {
    logger.warn({ error, ownerId }, "Could not load pending invoice accounting events");
    return;
  }
  for (const event of pending) {
    try {
      await postIssuedInvoiceToAccounting(ownerId, event.sourceId);
    } catch (error) {
      logger.warn({ error, ownerId }, "Could not retry pending invoice accounting event");
    }
  }
}
