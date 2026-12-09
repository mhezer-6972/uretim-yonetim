import { and, desc, eq, ilike, inArray, ne, or, sql } from "drizzle-orm";
import { Router, type IRouter } from "express";
import { invoiceOutstanding } from "../lib/invoice-outstanding";
import { getAccountCodeSuggestion, isSupplierCompatibleAccountType, validateAccountCodes } from "../lib/account-codes";
import {
  AccountMovement,
  CreateAccountBody,
  CreateAccountMovementBody,
  CreateAccountMovementResponse,
  CreateAccountResponse,
  DeleteAccountParams,
  GetAccountMovementsParams,
  GetAccountMovementsResponse,
  GetAccountParams,
  GetAccountResponse,
  GetAccountCodeSuggestionQueryParams,
  GetAccountCodeSuggestionResponse,
  GetAccountsQueryParams,
  GetAccountsResponse,
  UpdateAccountBody,
  UpdateAccountParams,
  UpdateAccountResponse,
} from "@workspace/api-zod";
import {
  accountTransactionsTable,
  businessPartnersTable,
  db,
  exchangeRateSettingsTable,
  invoicesTable,
  ordersTable,
  purchaseOrdersTable,
  shipmentsTable,
} from "@workspace/db";
import { requireUser } from "../lib/requireUser";
import { getAccountingBranchId, requireAccountingBranchForCreate } from "../lib/accounting-branch-scope";

const router: IRouter = Router();

function dateOnly(value: Date | string): string {
  return value instanceof Date ? value.toISOString().slice(0, 10) : value.slice(0, 10);
}

function textOrNull(value: string | null | undefined): string | null {
  return value?.trim() || null;
}

function isAccountCodeConflict(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const pgError = error as { code?: unknown; constraint?: unknown };
  return pgError.code === "23505" && [
    "business_partners_owner_code_unique_idx",
    "business_partners_owner_accounting_code_unique_idx",
    "business_partners_owner_warehouse_code_unique_idx",
  ].includes(String(pgError.constraint));
}

function balanceDelta(
  accountType: "customer" | "supplier" | "subcontractor",
  transactionType: "charge" | "payment" | "adjustment",
  amount: number,
): number {
  if (transactionType === "adjustment") return amount;
  const customerDirection = transactionType === "charge" ? 1 : -1;
  return accountType === "customer"
    ? customerDirection * amount
    : -customerDirection * amount;
}

function serializeAccount(
  account: typeof businessPartnersTable.$inferSelect,
  currentBalance: number,
) {
  return {
    ...account,
    currentBalance: Math.round((currentBalance + Number.EPSILON) * 10_000) / 10_000,
    createdAt: account.createdAt.toISOString(),
    updatedAt: account.updatedAt.toISOString(),
  };
}

function serializeMovement(
  movement: typeof accountTransactionsTable.$inferSelect,
  accountType: "customer" | "supplier" | "subcontractor",
): AccountMovement {
  return {
    id: movement.id,
    accountId: movement.accountId,
    branchId: movement.branchId,
    transactionType: movement.transactionType,
    amount: movement.amount,
    balanceDelta: balanceDelta(
      accountType,
      movement.transactionType,
      movement.amount,
    ),
    description: movement.description,
    invoiceId: movement.invoiceId,
    movementDate: new Date(`${dateOnly(movement.movementDate)}T00:00:00.000Z`),
    createdAt: movement.createdAt,
  };
}

async function getAccountBalances(ownerId: string, accountIds: string[], branchId: string | null = null) {
  if (!accountIds.length) return new Map<string, number>();
  const [accounts, movements] = await Promise.all([
    db
      .select({ id: businessPartnersTable.id, type: businessPartnersTable.type })
      .from(businessPartnersTable)
      .where(and(
        eq(businessPartnersTable.ownerId, ownerId),
        inArray(businessPartnersTable.id, accountIds),
      )),
    db
      .select()
      .from(accountTransactionsTable)
      .where(and(
        eq(accountTransactionsTable.ownerId, ownerId),
        inArray(accountTransactionsTable.accountId, accountIds),
        ...(branchId ? [eq(accountTransactionsTable.branchId, branchId)] : []),
      )),
  ]);
  const typeById = new Map(accounts.map((account) => [account.id, account.type]));
  const balances = new Map<string, number>();
  for (const movement of movements) {
    const type = typeById.get(movement.accountId);
    if (!type) continue;
    balances.set(
      movement.accountId,
      (balances.get(movement.accountId) ?? 0) +
        balanceDelta(type, movement.transactionType, movement.amount),
    );
  }
  return balances;
}

router.get("/accounts", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const query = GetAccountsQueryParams.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ error: query.error.message });
    return;
  }
  const filters = [eq(businessPartnersTable.ownerId, userId)];
  if (query.data.type === "supplier" && query.data.includeSubcontractors) {
    filters.push(inArray(businessPartnersTable.type, ["supplier", "subcontractor"]));
  } else if (query.data.type) {
    filters.push(eq(businessPartnersTable.type, query.data.type));
  }
  if (query.data.search?.trim()) {
    const term = `%${query.data.search.trim()}%`;
    filters.push(or(
      ilike(businessPartnersTable.code, term),
      ilike(businessPartnersTable.accountingCode, term),
      ilike(businessPartnersTable.warehouseCode, term),
      ilike(businessPartnersTable.name, term),
      ilike(businessPartnersTable.email, term),
      ilike(businessPartnersTable.phone, term),
      ilike(businessPartnersTable.taxNumber, term),
    )!);
  }
  const accounts = await db
    .select()
    .from(businessPartnersTable)
    .where(and(...filters))
    .orderBy(businessPartnersTable.name);
  const balances = await getAccountBalances(userId, accounts.map((item) => item.id), getAccountingBranchId(res));
  res.json(GetAccountsResponse.parse(
    accounts.map((item) => serializeAccount(item, balances.get(item.id) ?? 0)),
  ));
});

router.get("/accounts/code-suggestion", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const query = GetAccountCodeSuggestionQueryParams.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ error: query.error.message });
    return;
  }
  const rows = await db
    .select({
      accountingCode: businessPartnersTable.accountingCode,
      warehouseCode: businessPartnersTable.warehouseCode,
    })
    .from(businessPartnersTable)
    .where(and(
      eq(businessPartnersTable.ownerId, userId),
        inArray(
          businessPartnersTable.type,
          query.data.type === "customer" ? ["customer"] : ["supplier", "subcontractor"],
        ),
    ));
  res.json(GetAccountCodeSuggestionResponse.parse(
    getAccountCodeSuggestion(query.data.type, rows),
  ));
});

router.post("/accounts", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const input = CreateAccountBody.safeParse(req.body);
  if (!input.success) {
    res.status(400).json({ error: input.error.message });
    return;
  }
  const [rateSettings] = await db
    .select({ defaultRateDirection: exchangeRateSettingsTable.defaultRateDirection })
    .from(exchangeRateSettingsTable)
    .where(eq(exchangeRateSettingsTable.ownerId, userId))
    .limit(1);
  const code = textOrNull(input.data.code);
  const accountingCode = textOrNull(input.data.accountingCode);
  const warehouseCode = textOrNull(input.data.warehouseCode);
  const codeValidation = validateAccountCodes(
    input.data.type,
    accountingCode,
    warehouseCode,
  );
  if (codeValidation) {
    res.status(400).json({ error: codeValidation });
    return;
  }
  if (code) {
    const [existingCode] = await db
      .select({ id: businessPartnersTable.id })
      .from(businessPartnersTable)
      .where(and(
        eq(businessPartnersTable.ownerId, userId),
        sql`lower(${businessPartnersTable.code}) = lower(${code})`,
      ))
      .limit(1);
    if (existingCode) {
      res.status(409).json({ error: "Bu cari kodu başka bir cari tarafından kullanılıyor." });
      return;
    }
  }

  let account: typeof businessPartnersTable.$inferSelect | undefined;
  try {
    [account] = await db.transaction(async (tx) => {
      const codeGroup = isSupplierCompatibleAccountType(input.data.type) ? "supplier-compatible" : "customer";
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`${userId}:account-codes:${codeGroup}`}, 0))`);
      const existingCodes = await tx
        .select({
          accountingCode: businessPartnersTable.accountingCode,
          warehouseCode: businessPartnersTable.warehouseCode,
        })
        .from(businessPartnersTable)
        .where(and(
          eq(businessPartnersTable.ownerId, userId),
          inArray(
            businessPartnersTable.type,
            input.data.type === "customer" ? ["customer"] : ["supplier", "subcontractor"],
          ),
        ));
      const suggestion = getAccountCodeSuggestion(input.data.type, existingCodes);
      const [created] = await tx
        .insert(businessPartnersTable)
        .values({
          ownerId: userId,
          type: input.data.type,
          code,
          accountingCode: accountingCode ?? suggestion.accountingCode,
          warehouseCode: warehouseCode ?? suggestion.warehouseCode,
          name: input.data.name.trim(),
          email: textOrNull(input.data.email),
          phone: textOrNull(input.data.phone),
          taxNumber: textOrNull(input.data.taxNumber),
          taxOffice: textOrNull(input.data.taxOffice),
          address: textOrNull(input.data.address),
          notes: textOrNull(input.data.notes),
          exchangeRateDirection:
            input.data.exchangeRateDirection ??
            rateSettings?.defaultRateDirection ??
            "selling",
          active: input.data.active ?? true,
        })
        .returning();
      return [created];
    });
  } catch (error) {
    if (isAccountCodeConflict(error)) {
      res.status(409).json({ error: "Cari kodlarından biri başka bir cari tarafından kullanılıyor." });
      return;
    }
    throw error;
  }
  res.status(201).json(CreateAccountResponse.parse(serializeAccount(account!, 0)));
});

router.get("/accounts/:id", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const params = GetAccountParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const [account] = await db
    .select()
    .from(businessPartnersTable)
    .where(and(
      eq(businessPartnersTable.id, params.data.id),
      eq(businessPartnersTable.ownerId, userId),
    ))
    .limit(1);
  if (!account) {
    res.status(404).json({ error: "Cari hesap bulunamadı." });
    return;
  }
  const balances = await getAccountBalances(userId, [account.id], getAccountingBranchId(res));
  res.json(GetAccountResponse.parse(
    serializeAccount(account, balances.get(account.id) ?? 0),
  ));
});

router.patch("/accounts/:id", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const params = UpdateAccountParams.safeParse(req.params);
  const input = UpdateAccountBody.safeParse(req.body);
  if (!params.success || !input.success) {
    res.status(400).json({ error: params.error?.message ?? input.error?.message });
    return;
  }
  const [existing] = await db
    .select()
    .from(businessPartnersTable)
    .where(and(
      eq(businessPartnersTable.id, params.data.id),
      eq(businessPartnersTable.ownerId, userId),
    ))
    .limit(1);
  if (!existing) {
    res.status(404).json({ error: "Cari hesap bulunamadı." });
    return;
  }
  if (input.data.type && input.data.type !== existing.type) {
    const [orderRef] = await db
      .select({ id: ordersTable.id })
      .from(ordersTable)
      .where(and(
        eq(ordersTable.ownerId, userId),
        eq(ordersTable.customerAccountId, existing.id),
      ))
      .limit(1);
    const [invoiceRef] = await db
      .select({ id: invoicesTable.id })
      .from(invoicesTable)
      .where(and(
        eq(invoicesTable.ownerId, userId),
        eq(invoicesTable.accountId, existing.id),
      ))
      .limit(1);
    const [movementRef] = await db
      .select({ id: accountTransactionsTable.id })
      .from(accountTransactionsTable)
      .where(and(
        eq(accountTransactionsTable.ownerId, userId),
        eq(accountTransactionsTable.accountId, existing.id),
      ))
      .limit(1);
    if (orderRef || invoiceRef || movementRef) {
      res.status(409).json({ error: "Hareketi olan cari hesabın türü değiştirilemez." });
      return;
    }
  }
  const update: Partial<typeof businessPartnersTable.$inferInsert> = {
    updatedAt: new Date(),
  };
  const nextType = input.data.type ?? existing.type;
  const nextAccountingCode = input.data.accountingCode !== undefined
    ? textOrNull(input.data.accountingCode)
    : existing.accountingCode;
  const nextWarehouseCode = input.data.warehouseCode !== undefined
    ? textOrNull(input.data.warehouseCode)
    : existing.warehouseCode;
  const codeValidation = validateAccountCodes(
    nextType,
    nextAccountingCode,
    nextWarehouseCode,
  );
  if (codeValidation) {
    res.status(400).json({ error: codeValidation });
    return;
  }
  if (input.data.type !== undefined) update.type = input.data.type;
  if (input.data.code !== undefined) {
    const code = textOrNull(input.data.code);
    if (code) {
      const [existingCode] = await db
        .select({ id: businessPartnersTable.id })
        .from(businessPartnersTable)
        .where(and(
          eq(businessPartnersTable.ownerId, userId),
          ne(businessPartnersTable.id, params.data.id),
          sql`lower(${businessPartnersTable.code}) = lower(${code})`,
        ))
        .limit(1);
      if (existingCode) {
        res.status(409).json({ error: "Bu cari kodu başka bir cari tarafından kullanılıyor." });
        return;
      }
    }
    update.code = code;
  }
  if (input.data.accountingCode !== undefined) {
    update.accountingCode = nextAccountingCode;
  }
  if (input.data.warehouseCode !== undefined) {
    update.warehouseCode = nextWarehouseCode;
  }
  if (input.data.name !== undefined) update.name = input.data.name.trim();
  if (input.data.email !== undefined) update.email = textOrNull(input.data.email);
  if (input.data.phone !== undefined) update.phone = textOrNull(input.data.phone);
  if (input.data.taxNumber !== undefined) update.taxNumber = textOrNull(input.data.taxNumber);
  if (input.data.taxOffice !== undefined) update.taxOffice = textOrNull(input.data.taxOffice);
  if (input.data.address !== undefined) update.address = textOrNull(input.data.address);
  if (input.data.notes !== undefined) update.notes = textOrNull(input.data.notes);
  if (input.data.exchangeRateDirection !== undefined) {
    update.exchangeRateDirection = input.data.exchangeRateDirection;
  }
  if (input.data.active !== undefined) update.active = input.data.active;
  let account: typeof businessPartnersTable.$inferSelect | undefined;
  try {
    [account] = await db
      .update(businessPartnersTable)
      .set(update)
      .where(and(
        eq(businessPartnersTable.id, params.data.id),
        eq(businessPartnersTable.ownerId, userId),
      ))
      .returning();
  } catch (error) {
    if (isAccountCodeConflict(error)) {
      res.status(409).json({ error: "Cari kodlarından biri başka bir cari tarafından kullanılıyor." });
      return;
    }
    throw error;
  }
  const balances = await getAccountBalances(userId, [account!.id], getAccountingBranchId(res));
  res.json(UpdateAccountResponse.parse(
    serializeAccount(account!, balances.get(account!.id) ?? 0),
  ));
});

router.delete("/accounts/:id", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const params = DeleteAccountParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const [account] = await db
    .select({ id: businessPartnersTable.id })
    .from(businessPartnersTable)
    .where(and(
      eq(businessPartnersTable.id, params.data.id),
      eq(businessPartnersTable.ownerId, userId),
    ))
    .limit(1);
  if (!account) {
    res.status(404).json({ error: "Cari hesap bulunamadı." });
    return;
  }
  const [orderRef] = await db
    .select({ id: ordersTable.id })
    .from(ordersTable)
    .where(and(
      eq(ordersTable.ownerId, userId),
      eq(ordersTable.customerAccountId, account.id),
    ))
    .limit(1);
  const [shipmentRef] = await db
    .select({ id: shipmentsTable.id })
    .from(shipmentsTable)
    .where(and(
      eq(shipmentsTable.ownerId, userId),
      eq(shipmentsTable.customerAccountId, account.id),
    ))
    .limit(1);
  const [purchaseOrderRef] = await db
    .select({ id: purchaseOrdersTable.id })
    .from(purchaseOrdersTable)
    .where(and(
      eq(purchaseOrdersTable.ownerId, userId),
      eq(purchaseOrdersTable.supplierId, account.id),
    ))
    .limit(1);
  const [invoiceRef] = await db
    .select({ id: invoicesTable.id })
    .from(invoicesTable)
    .where(and(
      eq(invoicesTable.ownerId, userId),
      eq(invoicesTable.accountId, account.id),
    ))
    .limit(1);
  const [movementRef] = await db
    .select({ id: accountTransactionsTable.id })
    .from(accountTransactionsTable)
    .where(and(
      eq(accountTransactionsTable.ownerId, userId),
      eq(accountTransactionsTable.accountId, account.id),
    ))
    .limit(1);
  if (purchaseOrderRef) {
    res.status(409).json({
      error: "Bu tedarikçi satın alma siparişlerinde kullanılıyor; geçmiş kayıtları korumak için silinemez. Cari kartını Düzenle bölümünden pasifleştirin.",
    });
    return;
  }
  if (orderRef || shipmentRef || invoiceRef || movementRef) {
    res.status(409).json({
      error: "Bu cari hesap sipariş, sevkiyat, fatura veya cari hareket geçmişinde kullanılıyor; geçmiş kayıtları korumak için silinemez. Cari kartını Düzenle bölümünden pasifleştirin.",
    });
    return;
  }
  try {
    await db
      .delete(businessPartnersTable)
      .where(and(
        eq(businessPartnersTable.id, account.id),
        eq(businessPartnersTable.ownerId, userId),
      ));
  } catch (error) {
    const pgError = error && typeof error === "object"
      ? error as { code?: unknown }
      : undefined;
    if (pgError?.code === "23503") {
      res.status(409).json({
        error: "Bu cari hesap geçmiş kayıtlarda kullanılıyor ve silinemez. Kayıt geçmişini korumak için cari kartını Düzenle bölümünden pasifleştirin.",
      });
      return;
    }
    throw error;
  }
  res.sendStatus(204);
});

router.get("/accounts/:id/movements", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const params = GetAccountMovementsParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const [account] = await db
    .select({ id: businessPartnersTable.id, type: businessPartnersTable.type })
    .from(businessPartnersTable)
    .where(and(
      eq(businessPartnersTable.id, params.data.id),
      eq(businessPartnersTable.ownerId, userId),
    ))
    .limit(1);
  if (!account) {
    res.status(404).json({ error: "Cari hesap bulunamadı." });
    return;
  }
  const branchId = getAccountingBranchId(res);
  const movementFilters = [
    eq(accountTransactionsTable.ownerId, userId),
    eq(accountTransactionsTable.accountId, account.id),
  ];
  if (branchId) movementFilters.push(eq(accountTransactionsTable.branchId, branchId));
  const movements = await db
    .select()
    .from(accountTransactionsTable)
    .where(and(...movementFilters))
    .orderBy(desc(accountTransactionsTable.movementDate), desc(accountTransactionsTable.createdAt));
  res.json(GetAccountMovementsResponse.parse(
    movements.map((item) => serializeMovement(item, account.type)),
  ));
});

router.post("/accounts/:id/movements", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const params = GetAccountMovementsParams.safeParse(req.params);
  const input = CreateAccountMovementBody.safeParse(req.body);
  if (!params.success || !input.success) {
    res.status(400).json({ error: params.error?.message ?? input.error?.message });
    return;
  }
  const selectedBranchId = getAccountingBranchId(res);
  const manualBranchId = input.data.invoiceId
    ? null
    : await requireAccountingBranchForCreate(userId, res);
  if (!input.data.invoiceId && manualBranchId === undefined) return;
  let movementBranchId = manualBranchId ?? null;
  const movement = await db.transaction(async (tx) => {
    const [account] = await tx
      .select()
      .from(businessPartnersTable)
      .where(and(
        eq(businessPartnersTable.id, params.data.id),
        eq(businessPartnersTable.ownerId, userId),
      ))
      .limit(1);
    if (!account) return { error: "account-not-found" as const };
    const invoiceId = input.data.invoiceId ?? null;
    if (invoiceId) {
      if (input.data.transactionType !== "payment") {
        return { error: "invoice-payment-only" as const };
      }
      const [invoice] = await tx
        .select()
        .from(invoicesTable)
        .where(and(
          eq(invoicesTable.id, invoiceId),
          eq(invoicesTable.ownerId, userId),
          eq(invoicesTable.accountId, account.id),
        ))
        .limit(1)
        .for("update");
      if (!invoice) return { error: "invoice-not-found" as const };
      if (selectedBranchId && invoice.branchId !== selectedBranchId) {
        return { error: "invoice-branch-mismatch" as const };
      }
      movementBranchId = invoice.branchId;
      if (invoice.status !== "issued") return { error: "invoice-not-payable" as const };
      const linkedMovements = await tx
        .select()
        .from(accountTransactionsTable)
        .where(and(
          eq(accountTransactionsTable.ownerId, userId),
          eq(accountTransactionsTable.invoiceId, invoice.id),
        ));
      const currentDue = invoiceOutstanding(linkedMovements.map(
        item => balanceDelta(account.type, item.transactionType, item.amount),
      ));
      if (input.data.amount > currentDue + 0.0001) {
        return { error: "payment-exceeds-due" as const };
      }
    }
    const dateValue = input.data.movementDate;
    const [created] = await tx
      .insert(accountTransactionsTable)
      .values({
        ownerId: userId,
        branchId: movementBranchId,
        accountId: account.id,
        invoiceId,
        transactionType: input.data.transactionType,
        amount: input.data.amount,
        description: input.data.description.trim(),
        movementDate: dateOnly(dateValue),
      })
      .returning();
    return { accountType: account.type, movement: created! };
  });
  if ("error" in movement) {
    if (movement.error === "account-not-found" || movement.error === "invoice-not-found") {
      res.status(404).json({ error: "Cari hesap veya fatura bulunamadı." });
      return;
    }
    const message = movement.error === "payment-exceeds-due"
      ? "Tahsilat, faturanın kalan tutarını aşamaz."
      : movement.error === "invoice-not-payable"
        ? "Yalnızca kesilmiş ve henüz ödenmemiş faturaya tahsilat girilebilir."
        : movement.error === "invoice-branch-mismatch"
          ? "Fatura seçili şubeye ait değil. Şubesi atanmamış eski faturalar için Tüm şubeler görünümünü kullanın."
        : "Faturaya bağlı hareket yalnızca tahsilat olabilir.";
    res.status(409).json({ error: message });
    return;
  }
  res.status(201).json(CreateAccountMovementResponse.parse(
    serializeMovement(movement.movement, movement.accountType),
  ));
});

export default router;