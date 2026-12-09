import { and, desc, eq, isNull, lte, or, sql } from "drizzle-orm";
import {
  activitiesTable,
  branchesTable,
  companiesTable,
  db,
  mailIntegrationSettingsTable,
  mailOrderImportsTable,
  ordersTable,
  stockCardsTable,
  workOrderStatusEventsTable,
  workOrdersTable,
} from "@workspace/db";
import { allocateLotNumber, allocateOrderNumber } from "./documentNumbers";
import {
  getGmailProfile,
  gmailRequest,
  isGmailAuthorizationError,
  type GmailMessage,
  type GmailMessagePayload,
} from "./gmail-client";
import { logger } from "./logger";
import { recordSystemOperation } from "./operation-history";
import {
  buildGmailSenderSearchQuery,
  isAuthorizedGmailSender,
  type AuthorizedMailSender,
} from "./gmail-sender-policy";
import { getCompanyMailSenders } from "./gmail-sender-storage";
import { simpleParser } from "mailparser";
import { createImapClient } from "./imap-client";
import { decryptImapPassword } from "./imap-credentials";

type ParsedMailOrder = {
  orderNumber?: string;
  branchName: string;
  customerName: string;
  productName: string;
  quantity: number;
  dueDate: string;
};

type GmailListResponse = {
  messages?: Array<{ id: string; threadId?: string }>;
  nextPageToken?: string;
};

function decodeBody(data: string | null | undefined): string {
  return data ? Buffer.from(data, "base64url").toString("utf8") : "";
}

function collectPlainText(payload: GmailMessagePayload | undefined): string {
  if (!payload) return "";
  if (payload.mimeType === "text/plain" && payload.body?.data) {
    return decodeBody(payload.body.data);
  }
  for (const part of payload.parts ?? []) {
    const text = collectPlainText(part);
    if (text) return text;
  }
  if (payload.mimeType === "text/html" && payload.body?.data) {
    return decodeBody(payload.body.data)
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|div|li|tr)>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/gi, " ")
      .replace(/&amp;/gi, "&")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">");
  }
  return "";
}

function normalizeDueDate(value: string): string | null {
  const trimmed = value.trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  const localized = /^(\d{1,2})[./](\d{1,2})[./](\d{4})$/.exec(trimmed);
  const date = iso
    ? `${iso[1]}-${iso[2]}-${iso[3]}`
    : localized
      ? `${localized[3]}-${localized[2]!.padStart(2, "0")}-${localized[1]!.padStart(2, "0")}`
      : null;
  if (!date) return null;
  const parsed = new Date(`${date}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date
    ? null
    : date;
}

function parseOrderObject(value: Record<string, unknown>): ParsedMailOrder | null {
  const branchName =
    value.branchName ?? value.branch ?? value.branchCode ?? value.şube ?? value.sube;
  const customerName =
    value.customerName ?? value.customer ?? value.müşteri ?? value.musteri;
  const productName =
    value.productName ?? value.product ?? value.ürün ?? value.urun;
  const quantityValue = value.quantity ?? value.miktar;
  const dueDateValue = value.dueDate ?? value.due_date ?? value.termin;
  const quantity = Number(quantityValue);
  if (
    typeof customerName !== "string" ||
    !customerName.trim() ||
    typeof branchName !== "string" ||
    !branchName.trim() ||
    typeof productName !== "string" ||
    !productName.trim() ||
    !Number.isSafeInteger(quantity) ||
    quantity < 1 ||
    typeof dueDateValue !== "string"
  ) {
    return null;
  }
  const dueDate = normalizeDueDate(dueDateValue);
  if (!dueDate) return null;
  const orderNumber =
    typeof value.orderNumber === "string"
      ? value.orderNumber.trim()
      : typeof value.order_number === "string"
        ? value.order_number.trim()
        : undefined;
  return {
    ...(orderNumber ? { orderNumber } : {}),
    branchName: branchName.trim().slice(0, 200),
    customerName: customerName.trim().slice(0, 200),
    productName: productName.trim().slice(0, 200),
    quantity,
    dueDate,
  };
}

export function parseMailOrder(text: string): ParsedMailOrder | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  try {
    const jsonValue: unknown = JSON.parse(trimmed);
    if (jsonValue && typeof jsonValue === "object" && !Array.isArray(jsonValue)) {
      const parsed = parseOrderObject(jsonValue as Record<string, unknown>);
      if (parsed) return parsed;
    }
  } catch {
    // Plain-text field format is supported below.
  }

  const values: Record<string, string> = {};
  const aliases: Record<string, string[]> = {
    orderNumber: ["order number", "order no", "sipariş no", "siparis no"],
    branchName: ["branch", "branch name", "branch code", "şube", "sube", "şube adı", "sube adi", "şube kodu", "sube kodu"],
    customerName: ["customer", "customer name", "müşteri", "musteri"],
    productName: ["product", "product name", "ürün", "urun"],
    quantity: ["quantity", "miktar", "adet"],
    dueDate: ["due date", "delivery date", "termin", "teslim tarihi"],
  };
  for (const line of trimmed.split(/\r?\n/)) {
    const match = /^\s*([^:：]+)\s*[:：]\s*(.*?)\s*$/.exec(line);
    if (!match?.[1] || !match[2]) continue;
    const label = match[1].trim().toLocaleLowerCase("tr-TR");
    for (const [key, names] of Object.entries(aliases)) {
      if (names.some((name) => label === name.toLocaleLowerCase("tr-TR"))) {
        values[key] = match[2];
        break;
      }
    }
  }
  return parseOrderObject(values);
}

function normalizeBranchLabel(value: string): string {
  return value.normalize("NFKC").trim().toLocaleLowerCase("tr-TR").replace(/\s+/g, " ");
}

async function findActiveOrderBranch(ownerId: string, branchLabel: string) {
  const [company] = await db
    .select({ id: companiesTable.id })
    .from(companiesTable)
    .where(eq(companiesTable.ownerId, ownerId))
    .limit(1);
  if (!company) return null;

  const branches = await db
    .select({
      id: branchesTable.id,
      companyId: branchesTable.companyId,
      code: branchesTable.code,
      name: branchesTable.name,
    })
    .from(branchesTable)
    .where(and(
      eq(branchesTable.ownerId, ownerId),
      eq(branchesTable.companyId, company.id),
      eq(branchesTable.status, "active"),
    ));
  const target = normalizeBranchLabel(branchLabel);
  const matching = branches.filter((branch) => [
    branch.code,
    branch.name,
    `${branch.code} · ${branch.name}`,
    `${branch.code} - ${branch.name}`,
  ].some((candidate) => normalizeBranchLabel(candidate) === target));
  return matching.length === 1 ? matching[0] : null;
}

function getHeader(message: GmailMessage, name: string): string | null {
  return (
    message.payload?.headers?.find(
      (header) => header.name?.toLowerCase() === name.toLowerCase(),
    )?.value ?? null
  );
}

function normalizeSenderAddress(value: string | null): string | null {
  if (!value) return null;
  const angleAddress = /<([^<>]+)>/.exec(value)?.[1];
  const candidate = (angleAddress ?? value).trim().toLowerCase();
  return /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(candidate)
    ? candidate
    : null;
}

function localDate(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Istanbul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

async function saveUnparsedMessage(
  ownerId: string,
  message: GmailMessage,
  senderEmail: string,
  subject: string | null,
  receivedAt: Date,
  issue = "Sipariş alanları okunamadı. Beklenen alanlar: şube, müşteri, ürün, miktar ve termin.",
): Promise<void> {
  await db.transaction(async (tx) => {
    const [attempt] = await tx.insert(mailOrderImportsTable).values({
      ownerId, gmailMessageId: message.id, senderEmail, subject, receivedAt,
      status: "invalid",
      issue,
    }).onConflictDoNothing().returning({ id: mailOrderImportsTable.id });
    if (attempt) await recordSystemOperation(tx, {
      ownerId, module: "settings", action: "process", recordId: attempt.id, statusCode: 422,
      details: "Sipariş e-postası okunamadı; içe aktarma için inceleme gerekiyor.",
    });
  });
}

async function processMessage(
  ownerId: string,
  settings: typeof mailIntegrationSettingsTable.$inferSelect,
  message: GmailMessage,
  profileEmail: string,
  authorizedSenders: AuthorizedMailSender[],
): Promise<void> {
  if (!message.id || !message.internalDate) return;
  const sourceName = settings.mailProvider === "imap" ? "IMAP" : "Gmail";
  const receivedAt = new Date(Number(message.internalDate));
  if (
    Number.isNaN(receivedAt.getTime()) ||
    !settings.enabledAt
  ) {
    return;
  }
  const senderEmail = normalizeSenderAddress(getHeader(message, "From"));
  if (
    !senderEmail ||
    !isAuthorizedGmailSender(
      senderEmail,
      receivedAt,
      settings.enabledAt,
      authorizedSenders,
    )
  ) {
    return;
  }
  const subject = getHeader(message, "Subject");
  const messageText = collectPlainText(message.payload);
  const parsed = parseMailOrder(messageText);
  if (!parsed) {
    const hasBranch = /^\s*(şube|sube|branch(?:\s+name|\s+code)?)\s*[:：]\s*\S/im.test(messageText);
    await saveUnparsedMessage(
      ownerId,
      message,
      senderEmail,
      subject,
      receivedAt,
      hasBranch
        ? "Sipariş alanları okunamadı. Şube, müşteri, ürün, miktar ve geçerli termin bilgilerini kontrol edin."
        : "Şube bilgisi zorunludur. E-postaya aktif şube kodunu veya adını 'Şube:' alanında ekleyin.",
    );
    return;
  }
  const branch = await findActiveOrderBranch(ownerId, parsed.branchName);
  if (!branch) {
    await saveUnparsedMessage(
      ownerId,
      message,
      senderEmail,
      subject,
      receivedAt,
      `“${parsed.branchName}” ile eşleşen aktif şube bulunamadı. Şube alanına aktif şubenin kodunu veya adını yazın.`,
    );
    return;
  }

  const notification = await db.transaction(async (tx) => {
    const [alreadyImported] = await tx
      .select({ id: mailOrderImportsTable.id })
      .from(mailOrderImportsTable)
      .where(
        and(
          eq(mailOrderImportsTable.ownerId, ownerId),
          eq(mailOrderImportsTable.gmailMessageId, message.id),
        ),
      )
      .limit(1);
    if (alreadyImported) return null;

    const matchingCards = await tx
      .select({
        id: stockCardsTable.id,
        name: stockCardsTable.name,
      })
      .from(stockCardsTable)
      .where(
        and(
          eq(stockCardsTable.ownerId, ownerId),
          sql`lower(${stockCardsTable.name}) = lower(${parsed.productName}) OR lower(${stockCardsTable.code}) = lower(${parsed.productName})`,
        ),
      )
      .limit(2);
    const stockCard = matchingCards.length === 1 ? matchingCards[0] : null;
    const orderNumber = await allocateOrderNumber(tx, ownerId);
    const [order] = await tx
      .insert(ordersTable)
      .values({
        ownerId,
        orderNumber,
        customerName: parsed.customerName,
        branchId: branch.id,
        stockCardId: stockCard?.id ?? null,
        productName: parsed.productName,
        quantity: parsed.quantity,
        dueDate: parsed.dueDate,
        status: settings.autopilotEnabled && stockCard ? "planned" : "new",
        priority: "normal",
        notes: `${sourceName} sipariş e-postası${parsed.orderNumber ? ` · kaynak no: ${parsed.orderNumber}` : ""}`,
      })
      .returning();
    if (!order) throw new Error("Incoming email order insert returned no row.");
    await recordSystemOperation(tx, {
      ownerId, module: "orders", action: "create", recordId: order.id,
      details: `${sourceName} sipariş e-postasından yeni sipariş oluşturuldu.`,
    });

    await tx.insert(activitiesTable).values({
      ownerId,
      entityType: "order",
      entityId: order.id,
      title: `${sourceName} üzerinden yeni sipariş alındı`,
      details: `${order.orderNumber} · ${order.customerName}`,
    });

    let status: "order_created" | "work_order_created" | "needs_review" =
      "order_created";
    let workOrderId: string | null = null;
    let issue: string | null = null;
    if (settings.autopilotEnabled) {
      if (!stockCard) {
        status = "needs_review";
        issue =
          matchingCards.length > 1
            ? "Ürün adı birden fazla stok kartıyla eşleşti; iş emri oluşturulmadı."
            : "Ürün adıyla eşleşen stok kartı bulunamadı; iş emri oluşturulmadı.";
      } else {
        const lotNumber = await allocateLotNumber(tx, ownerId);
        const [workOrder] = await tx
          .insert(workOrdersTable)
          .values({
            ownerId,
            companyId: branch.companyId,
            branchId: branch.id,
            workOrderNumber: `OTO-${order.orderNumber}`,
            lotNumber,
            orderId: order.id,
            recipeId: null,
            stockCardId: stockCard.id,
            productName: stockCard.name,
            quantity: parsed.quantity,
            plannedStart: localDate(),
            dueDate: parsed.dueDate,
            operatorEmployeeId: null,
          })
          .returning();
        if (!workOrder) throw new Error("Automatic work-order insert returned no row.");
        await recordSystemOperation(tx, {
          ownerId, module: "work_orders", action: "create", recordId: workOrder.id,
          details: "Otopilot siparişe bağlı iş emrini otomatik oluşturdu.",
        });
        workOrderId = workOrder.id;
        status = "work_order_created";
        await tx.insert(workOrderStatusEventsTable).values({
          ownerId,
          workOrderId: workOrder.id,
          fromStatus: null,
          toStatus: "planned",
          note: `${sourceName} sipariş entegrasyonu`,
        });
        await tx.insert(activitiesTable).values({
          ownerId,
          entityType: "work_order",
          entityId: workOrder.id,
          title: "Otopilot iş emri oluşturdu",
          details: `${workOrder.workOrderNumber} · ${workOrder.productName}`,
        });
      }
    } else if (!stockCard) {
      status = "needs_review";
      issue =
        matchingCards.length > 1
          ? "Ürün adı birden fazla stok kartıyla eşleşti."
          : "Ürün adıyla eşleşen stok kartı bulunamadı.";
    }

    await tx.insert(mailOrderImportsTable).values({
      ownerId,
      gmailMessageId: message.id,
      senderEmail,
      subject,
      receivedAt,
      status,
      orderId: order.id,
      workOrderId,
      issue,
    });
    return workOrderId
      ? {
          workOrderNumber: `OTO-${order.orderNumber}`,
          productName: workOrderId ? stockCard!.name : order.productName,
          quantity: parsed.quantity,
        }
      : null;
  });

  if (
    notification &&
    settings.notifyOnAutomaticWorkOrder &&
    settings.notificationEmail
  ) {
    try {
      const { sendGmailMessage } = await import("./gmail-client");
      await sendGmailMessage(
        settings,
        settings.notificationEmail,
        `Yeni iş emri oluşturuldu: ${notification.workOrderNumber}`,
        [
            `${sourceName} entegrasyonundan yeni bir iş emri oluşturuldu.`,
          `İş emri: ${notification.workOrderNumber}`,
          `Ürün: ${notification.productName}`,
          `Miktar: ${notification.quantity}`,
          "Operatör ataması yapılmadı; atama işlemi uygulamada size bırakıldı.",
        ].join("\n"),
      );
    } catch {
      logger.error("Automatic work-order email notification could not be sent.");
    }
  }
}

let pollInProgress = false;

async function pollCompanyInbox(
  settings: typeof mailIntegrationSettingsTable.$inferSelect,
): Promise<void> {
  if (settings.mailProvider === "imap") {
    if (
      !settings.mailEnabled ||
      !settings.enabledAt ||
      !settings.imapHost ||
      !settings.imapPort ||
      !settings.imapUsername ||
      !settings.imapPasswordCiphertext
    ) return;
    const client = createImapClient({
      host: settings.imapHost,
      port: settings.imapPort,
      username: settings.imapUsername,
      password: decryptImapPassword(settings.imapPasswordCiphertext),
      secure: settings.imapSecure,
    });
    try {
      await client.connect();
      const lock = await client.getMailboxLock("INBOX", { readOnly: true });
      try {
        const authorizedSenders = await getCompanyMailSenders(settings.ownerId);
        if (authorizedSenders.length === 0) return;
        const uidGroups = await Promise.all(
          authorizedSenders.map((sender) =>
            client.search(
              { since: settings.enabledAt!, from: sender.senderEmail },
              { uid: true },
            ),
          ),
        );
        const uids = [...new Set(uidGroups.flatMap((group) =>
          Array.isArray(group) ? group : [],
        ))].sort((left, right) => left - right);
        if (!uids || !uids.length) return;
        const mailbox = client.mailbox;
        const uidValidity = mailbox ? mailbox.uidValidity : 0n;
        for (const uid of uids) {
          const [existing] = await db
            .select({ id: mailOrderImportsTable.id })
            .from(mailOrderImportsTable)
            .where(
              and(
                eq(mailOrderImportsTable.ownerId, settings.ownerId),
                eq(
                  mailOrderImportsTable.gmailMessageId,
                  `imap:${uidValidity}:${uid}`,
                ),
              ),
            )
            .limit(1);
          if (existing) continue;
          const fetched = await client.fetchOne(
            String(uid),
            { uid: true, source: true, internalDate: true },
            { uid: true },
          );
          if (!fetched || !fetched.source) continue;
          const parsed = await simpleParser(fetched.source);
          const receivedAt =
            fetched.internalDate instanceof Date
              ? fetched.internalDate
              : fetched.internalDate
                ? new Date(fetched.internalDate)
                : parsed.date ?? new Date();
          if (receivedAt < settings.enabledAt) continue;
          const from = parsed.from?.text ?? "";
          const message: GmailMessage = {
            id: `imap:${uidValidity}:${uid}`,
            internalDate: String(receivedAt.getTime()),
            payload: {
              mimeType: "text/plain",
              headers: [
                { name: "From", value: from },
                { name: "Subject", value: parsed.subject ?? "" },
              ],
              body: {
                data: Buffer.from(parsed.text ?? "", "utf8").toString("base64url"),
              },
            },
          };
          await processMessage(
            settings.ownerId,
            settings,
            message,
            settings.imapEmail ?? settings.imapUsername,
            authorizedSenders,
          );
        }
      } finally {
        lock.release();
      }
    } finally {
      if (client.usable) await client.logout().catch(() => undefined);
    }
    return;
  }

  const refreshTokenCiphertext = settings.refreshTokenCiphertext;
  if (
    !settings.mailEnabled ||
    !settings.enabledAt ||
    !refreshTokenCiphertext ||
    settings.reauthorizationRequired
  ) {
    return;
  }

  const authorizedSenders = await getCompanyMailSenders(settings.ownerId);
  const senderSearchQuery = buildGmailSenderSearchQuery(
    settings.enabledAt,
    authorizedSenders,
  );
  if (!senderSearchQuery) return;

  const profile = await getGmailProfile(settings);
  if (!profile.emailAddress) {
    logger.error("Gmail order import paused because the mailbox profile is unavailable.");
    return;
  }
  if (
    profile.emailAddress.toLowerCase() !==
    settings.connectedEmail?.toLowerCase()
  ) {
    await db.transaction(async (tx) => {
      const [updated] = await tx.update(mailIntegrationSettingsTable)
        .set({ reauthorizationRequired: true, updatedAt: new Date() })
        .where(and(
          eq(mailIntegrationSettingsTable.ownerId, settings.ownerId),
          eq(
            mailIntegrationSettingsTable.refreshTokenCiphertext,
            refreshTokenCiphertext,
          ),
        ))
        .returning({ ownerId: mailIntegrationSettingsTable.ownerId });
      if (!updated) return;
      await recordSystemOperation(tx, {
        ownerId: settings.ownerId, module: "settings", action: "update", recordId: settings.ownerId,
        statusCode: 409, details: "Gmail hesap eşleşmesi değiştiği için içe aktarma durduruldu; yeniden yetkilendirme gerekiyor.",
      });
    });
    logger.error("Gmail order import paused because the mailbox identity changed.");
    return;
  }
  let pageToken: string | undefined;
  let pageCount = 0;
  let messagesFetched = 0;
  while (pageCount < 10 && messagesFetched < 25) {
    const params = new URLSearchParams({
      maxResults: "100",
      q: senderSearchQuery,
    });
    if (pageToken) params.set("pageToken", pageToken);
    const list = await gmailRequest<GmailListResponse>(
      settings,
      `/gmail/v1/users/me/messages?${params.toString()}`,
    );
    pageCount += 1;
    for (const summary of list.messages ?? []) {
      if (!summary.id) continue;
      const [existing] = await db
        .select({ id: mailOrderImportsTable.id })
        .from(mailOrderImportsTable)
        .where(
          and(
            eq(mailOrderImportsTable.ownerId, settings.ownerId),
            eq(mailOrderImportsTable.gmailMessageId, summary.id),
          ),
        )
        .limit(1);
      if (existing) continue;
      const message = await gmailRequest<GmailMessage>(
        settings,
        `/gmail/v1/users/me/messages/${encodeURIComponent(summary.id)}?format=full`,
      );
      await processMessage(
        settings.ownerId,
        settings,
        message,
        profile.emailAddress,
        authorizedSenders,
      );
      messagesFetched += 1;
      if (messagesFetched >= 25) break;
    }
    pageToken = list.nextPageToken;
    if (!pageToken) break;
  }
}

export async function pollGmailOrderInbox(): Promise<boolean> {
  if (pollInProgress) return false;
  pollInProgress = true;
  let succeeded = true;
  try {
    const settingsRows = await db
      .select()
      .from(mailIntegrationSettingsTable)
      .where(eq(mailIntegrationSettingsTable.mailEnabled, true));
    for (const settings of settingsRows) {
      try {
        const intervalMinutes = Math.max(
          10,
          Math.min(60, settings.pollIntervalMinutes ?? 10),
        );
        const now = new Date();
        const eligibleBefore = new Date(
          now.getTime() - intervalMinutes * 60_000,
        );
        const [claim] = await db
          .update(mailIntegrationSettingsTable)
          .set({ lastMailPollAt: now })
          .where(
            and(
              eq(mailIntegrationSettingsTable.ownerId, settings.ownerId),
              or(
                isNull(mailIntegrationSettingsTable.lastMailPollAt),
                lte(
                  mailIntegrationSettingsTable.lastMailPollAt,
                  eligibleBefore,
                ),
              ),
            ),
          )
          .returning({ ownerId: mailIntegrationSettingsTable.ownerId });
        if (!claim) continue;
        await pollCompanyInbox(settings);
      } catch (error) {
        succeeded = false;
        if (isGmailAuthorizationError(error)) {
          if (settings.refreshTokenCiphertext) {
            await db
              .update(mailIntegrationSettingsTable)
              .set({ reauthorizationRequired: true, updatedAt: new Date() })
              .where(and(
                eq(mailIntegrationSettingsTable.ownerId, settings.ownerId),
                eq(
                  mailIntegrationSettingsTable.refreshTokenCiphertext,
                  settings.refreshTokenCiphertext,
                ),
              ));
          }
          logger.warn("Order-email import paused; mailbox authorization needs renewal.");
        } else {
          logger.error("Order-email import failed for a company mailbox.");
        }
      }
    }
  } catch {
    succeeded = false;
    logger.error("Order-email import polling failed.");
  } finally {
    pollInProgress = false;
  }
  return succeeded;
}

export function startGmailOrderPoller(): void {
  if (process.env.MAIL_ORDER_IMPORT_SCHEDULER === "deployment") return;
  void pollGmailOrderInbox();
  const scheduleNextMinuteRun = () => {
    const millisecondsUntilNextMinute = 60_000 - (Date.now() % 60_000);
    const timer = setTimeout(() => {
      void pollGmailOrderInbox().finally(scheduleNextMinuteRun);
    }, millisecondsUntilNextMinute);
    timer.unref();
  };
  scheduleNextMinuteRun();
}

export async function listRecentMailImports(ownerId: string) {
  return db
    .select()
    .from(mailOrderImportsTable)
    .where(eq(mailOrderImportsTable.ownerId, ownerId))
    .orderBy(desc(mailOrderImportsTable.createdAt))
    .limit(10);
}
