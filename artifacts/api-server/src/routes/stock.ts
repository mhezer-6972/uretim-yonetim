import { getDatabaseEnvironment } from "@workspace/db";
import { and, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  CreateStockCardBody,
  CreateStockCardResponse,
  CreateStockGroupBody,
  CreateStockGroupResponse,
  CreateWarehouseBody,
  CreateWarehouseResponse,
  DeleteStockWarehouseSettingParams,
  DeleteStockCardParams,
  DeleteStockGroupParams,
  DeleteWarehouseParams,
  GetStockCardParams,
  GetStockCardResponse,
  GetStockCardsQueryParams,
  GetStockCardsResponse,
  GenerateMissingStockCardBarcodesBody,
  GenerateMissingStockCardBarcodesResponse,
  GetStockWarehouseSettingsParams,
  GetStockWarehouseSettingsResponse,
  SeedStandardWarehouseRacksParams,
  SeedStandardWarehouseRacksResponse,
  GetWarehouseStockLocationsParams,
  GetWarehouseStockLocationsResponse,
  CreateStockLocationParams,
  CreateStockLocationBody,
  CreateStockLocationResponse,
  UpdateStockLocationParams,
  UpdateStockLocationBody,
  UpdateStockLocationResponse,
  DeleteStockLocationParams,
  GetStockGroupsQueryParams,
  GetStockGroupsResponse,
  GetWarehousesResponse,
  GetWarehousesQueryParams,
  UpdateStockCardBody,
  UpdateStockCardParams,
  UpdateStockCardResponse,
  UpdateStockGroupBody,
  UpdateStockGroupParams,
  UpdateStockGroupResponse,
  UpdateWarehouseBody,
  UpdateWarehouseParams,
  UpdateWarehouseResponse,
  UpsertStockWarehouseSettingBody,
  UpsertStockWarehouseSettingParams,
  UpsertStockWarehouseSettingResponse,
} from "@workspace/api-zod";
import {
  db,
  recipeComponentsTable,
  recipesTable,
  stockCardsTable,
  stockGroupsTable,
  stockWarehouseSettingsTable,
  stockLocationsTable,
  warehousesTable,
  workOrdersTable,
} from "@workspace/db";
import { requireUser } from "../lib/requireUser";
import { buildStandardWarehouseRacks, STANDARD_RACK_WAREHOUSES } from "../lib/standard-warehouse-racks";
import { planInternalStockCardBarcodes } from "../lib/stock-card-barcodes";
import {
  hasStockCardScannerSubstitution,
  normalizeStockCardSearchValue,
} from "../lib/stock-card-search";
import {
  requireProductionMenuPermission,
  requireProductionPermission,
  resolveProductionAccess,
} from "../lib/productionAccess";
import { resolveStockUnitCode } from "../lib/stock-units";
import { photoFile, requestPhotoUpload, validPhotoPath, verifyPhoto } from "../lib/stockPhotos";
import {
  isActiveCompanyBranch,
  resolveStockAccess,
  warehouseBranchFilter,
} from "../lib/stockBranchScope";

const router: IRouter = Router();
type CardInput = typeof stockCardsTable.$inferInsert;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function ownedPhotoCard(req: Parameters<Parameters<IRouter["get"]>[1]>[0], res: Parameters<Parameters<IRouter["get"]>[1]>[1]) {
  const userId = requireUser(req, res);
  if (!userId) return null;
  const id = String(req.params.id);
  if (!uuidPattern.test(id)) {
    res.status(400).json({ error: "Geçersiz stok kartı kimliği." });
    return null;
  }
  const [card] = await db.select().from(stockCardsTable).where(and(
    eq(stockCardsTable.id, id), eq(stockCardsTable.ownerId, userId),
  )).limit(1);
  if (!card) res.status(404).json({ error: "Stok kartı bulunamadı." });
  return card ?? null;
}

async function removeStoredPhoto(path: string | null, req: Parameters<Parameters<IRouter["get"]>[1]>[0]) {
  if (getDatabaseEnvironment() === "test") return;
  if (!path) return;
  try {
    await photoFile(path).delete({ ignoreNotFound: true });
  } catch (error) {
    req.log.warn({ err: error }, "Unable to remove replaced stock photo");
  }
}

function dbCode(error: unknown): string | null {
  return typeof error === "object" && error !== null && "code" in error &&
    typeof error.code === "string"
    ? error.code
    : null;
}

function publicRow<T extends { ownerId: string; createdAt: Date; updatedAt: Date }>(
  row: T,
) {
  const { ownerId: _ownerId, ...rest } = row;
  return {
    ...rest,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function publicCard(row: typeof stockCardsTable.$inferSelect) {
  return publicRow(row);
}

function dateValue(value: Date | string | null | undefined): string | null | undefined {
  if (value === undefined || value === null) return value;
  return value instanceof Date ? value.toISOString().slice(0, 10) : value;
}

async function validateCardGroups(
  ownerId: string,
  candidate: Partial<CardInput>,
): Promise<string | null> {
  const fields = [
    ["group1Id", 1],
    ["group2Id", 2],
    ["group3Id", 3],
    ["group4Id", 4],
    ["group5Id", 5],
  ] as const;
  for (const [field, level] of fields) {
    const id = candidate[field];
    if (!id) continue;
    const [group] = await db
      .select({ id: stockGroupsTable.id })
      .from(stockGroupsTable)
      .where(
        and(
          eq(stockGroupsTable.id, id),
          eq(stockGroupsTable.ownerId, ownerId),
          eq(stockGroupsTable.level, level),
        ),
      )
      .limit(1);
    if (!group) return `Stok grup ${level} seçimi bulunamadı veya yanlış seviyede.`;
  }
  return null;
}

function normalizeCardInput(
  input: Record<string, unknown>,
): Partial<CardInput> {
  const normalized: Record<string, unknown> = { ...input };
  for (const field of ["code", "name", "mainUnit"] as const) {
    if (typeof normalized[field] === "string") {
      normalized[field] = (normalized[field] as string).trim();
    }
  }
  for (const field of [
    "barcode",
    "oemReference",
    "compatibleBrandModel",
  ] as const) {
    if (typeof normalized[field] === "string") {
      normalized[field] = (normalized[field] as string).trim() || null;
    }
  }
  for (const field of ["purchasePriceDate", "salesPriceDate"] as const) {
    if (field in normalized) normalized[field] = dateValue(normalized[field] as Date | string | null);
  }
  return normalized as Partial<CardInput>;
}

function handleWriteError(error: unknown, res: Parameters<Parameters<IRouter["post"]>[1]>[1], next: Parameters<Parameters<IRouter["post"]>[1]>[2], message: string) {
  if (dbCode(error) === "23505") {
    res.status(409).json({ error: message });
    return;
  }
  if (dbCode(error) === "23503") {
    res.status(400).json({ error: "Bağlı kayıt bulunamadı veya başka bir kullanıcıya ait." });
    return;
  }
  next(error);
}

router.get("/stock-cards", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const query = GetStockCardsQueryParams.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ error: query.error.message });
    return;
  }
  const filters = [eq(stockCardsTable.ownerId, userId)];
  if (query.data.search?.trim()) {
    const searchValue = query.data.search.trim();
    const term = `%${searchValue}%`;
    const searchFilters = [
      ilike(stockCardsTable.code, term),
      ilike(stockCardsTable.name, term),
      ilike(stockCardsTable.barcode, term),
      ilike(stockCardsTable.oemReference, term),
    ];
    if (hasStockCardScannerSubstitution(searchValue)) {
      const normalizedTerm = `%${normalizeStockCardSearchValue(searchValue)}%`;
      const normalizedCode = sql`regexp_replace(upper(${stockCardsTable.code}), '[*‐‑‒–—−]', '-', 'g')`;
      const normalizedBarcode = sql`regexp_replace(upper(${stockCardsTable.barcode}), '[*‐‑‒–—−]', '-', 'g')`;
      searchFilters.push(
        ilike(normalizedCode, normalizedTerm),
        ilike(normalizedBarcode, normalizedTerm),
      );
    }
    filters.push(or(...searchFilters)!);
  }
  const rows = await db.select().from(stockCardsTable)
    .where(and(...filters)).orderBy(desc(stockCardsTable.createdAt));
  const body = rows.map(publicCard);
  GetStockCardsResponse.parse(body);
  res.json(body);
});

router.post("/stock-cards/generate-missing-barcodes", async (req, res, next): Promise<void> => {
  const access = await resolveProductionAccess(req, res);
  if (
    !access ||
    !requireProductionPermission(access, "admin", res) ||
    !requireProductionMenuPermission(access, "stock", "edit", res)
  ) return;

  const parsed = GenerateMissingStockCardBarcodesBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  if (!parsed.data.confirmed) {
    res.status(400).json({ error: "Barkod oluşturma işlemi için açık onay gereklidir." });
    return;
  }

  try {
    const result = await db.transaction(async (tx) => {
      const blankBarcode = sql`(${stockCardsTable.barcode} IS NULL OR btrim(${stockCardsTable.barcode}) = '')`;
      const cards = await tx.select({
        id: stockCardsTable.id,
        code: stockCardsTable.code,
        barcode: stockCardsTable.barcode,
      })
        .from(stockCardsTable)
        .where(eq(stockCardsTable.ownerId, access.ownerId));
      const { eligible, skippedCount } = planInternalStockCardBarcodes(cards);
      let updatedCount = 0;
      for (let offset = 0; offset < eligible.length; offset += 500) {
        const batch = eligible.slice(offset, offset + 500);
        const updated = await tx.update(stockCardsTable)
          .set({
            barcode: sql`${stockCardsTable.code}`,
            updatedAt: new Date(),
          })
          .where(and(
            eq(stockCardsTable.ownerId, access.ownerId),
            inArray(stockCardsTable.id, batch.map((card) => card.id)),
            blankBarcode,
          ))
          .returning({ id: stockCardsTable.id });
        updatedCount += updated.length;
      }
      return {
        updatedCount,
        skippedCount,
      };
    });

    const body = GenerateMissingStockCardBarcodesResponse.parse({
      environment: getDatabaseEnvironment(),
      ...result,
    });
    req.log.info({
      environment: body.environment,
      updatedCount: body.updatedCount,
      skippedCount: body.skippedCount,
    }, "Generated internal stock-card barcodes");
    res.json(body);
  } catch (error) {
    next(error);
  }
});

router.post("/stock-cards", async (req, res, next): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const parsed = CreateStockCardBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const values = normalizeCardInput(parsed.data);
  const mainUnit = await resolveStockUnitCode(userId, values.mainUnit!);
  if (!mainUnit) {
    res.status(400).json({ error: "Ana birim listede bulunamadı. Önce Ölçü birimleri bölümünden ekleyin." });
    return;
  }
  values.mainUnit = mainUnit;
  const groupError = await validateCardGroups(userId, values);
  if (groupError) {
    res.status(400).json({ error: groupError });
    return;
  }
  try {
    const [row] = await db.insert(stockCardsTable).values({
      ...values,
      ownerId: userId,
      code: values.code!,
      name: values.name!,
      mainUnit: values.mainUnit!,
      cartonQuantity: values.cartonQuantity!,
    }).returning();
    const body = publicCard(row!);
    CreateStockCardResponse.parse(body);
    res.status(201).json(body);
  } catch (error) {
    handleWriteError(error, res, next, "Bu stok kodu zaten kullanılıyor.");
  }
});

router.get("/stock-cards/:id", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const params = GetStockCardParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const [row] = await db.select().from(stockCardsTable).where(and(
    eq(stockCardsTable.id, params.data.id),
    eq(stockCardsTable.ownerId, userId),
  )).limit(1);
  if (!row) {
    res.status(404).json({ error: "Stok kartı bulunamadı." });
    return;
  }
  const body = publicCard(row);
  GetStockCardResponse.parse(body);
  res.json(body);
});

router.post("/stock-cards/:id/photo/upload-url", async (req, res, next): Promise<void> => {
  try {
    const card = await ownedPhotoCard(req, res);
    if (!card) return;
    res.json(await requestPhotoUpload(card.id));
  } catch (error) { next(error); }
});

router.put("/stock-cards/:id/photo", async (req, res, next): Promise<void> => {
  try {
    const card = await ownedPhotoCard(req, res);
    if (!card) return;
    const path = req.body?.objectPath;
    if (typeof path !== "string" || !validPhotoPath(card.id, path)) {
      res.status(400).json({ error: "Geçersiz fotoğraf yolu." });
      return;
    }
    try {
      await verifyPhoto(path);
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : "Fotoğraf doğrulanamadı." });
      return;
    }
    const [updated] = await db.update(stockCardsTable)
      .set({ photoPath: path, updatedAt: new Date() })
      .where(and(eq(stockCardsTable.id, card.id), eq(stockCardsTable.ownerId, card.ownerId)))
      .returning();
    if (!updated) { res.status(404).json({ error: "Stok kartı bulunamadı." }); return; }
    res.json(publicCard(updated));
    if (card.photoPath && card.photoPath !== path) await removeStoredPhoto(card.photoPath, req);
  } catch (error) { next(error); }
});

router.get("/stock-cards/:id/photo", async (req, res, next): Promise<void> => {
  try {
    const card = await ownedPhotoCard(req, res);
    if (!card) return;
    if (!card.photoPath) { res.status(404).json({ error: "Fotoğraf bulunamadı." }); return; }
    const file = photoFile(card.photoPath);
    const [metadata] = await file.getMetadata();
    res.setHeader("Content-Type", metadata.contentType || "application/octet-stream");
    res.setHeader("Cache-Control", "private, no-store");
    file.createReadStream().on("error", next).pipe(res);
  } catch (error) { next(error); }
});

router.delete("/stock-cards/:id/photo", async (req, res, next): Promise<void> => {
  try {
    const card = await ownedPhotoCard(req, res);
    if (!card) return;
    await db.update(stockCardsTable).set({ photoPath: null, updatedAt: new Date() })
      .where(and(eq(stockCardsTable.id, card.id), eq(stockCardsTable.ownerId, card.ownerId)));
    res.sendStatus(204);
    await removeStoredPhoto(card.photoPath, req);
  } catch (error) { next(error); }
});

router.patch("/stock-cards/:id", async (req, res, next): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const params = UpdateStockCardParams.safeParse(req.params);
  const parsed = UpdateStockCardBody.safeParse(req.body);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  if (Object.keys(parsed.data).length === 0) {
    res.status(400).json({ error: "Güncellenecek en az bir alan gönderin." });
    return;
  }
  const values = normalizeCardInput(parsed.data);
  const [existing] = await db.select().from(stockCardsTable).where(and(
    eq(stockCardsTable.id, params.data.id),
    eq(stockCardsTable.ownerId, userId),
  )).limit(1);
  if (!existing) {
    res.status(404).json({ error: "Stok kartı bulunamadı." });
    return;
  }
  if (values.mainUnit !== undefined && values.mainUnit !== existing.mainUnit) {
    const mainUnit = await resolveStockUnitCode(userId, values.mainUnit);
    if (!mainUnit) {
      res.status(400).json({ error: "Ana birim listede bulunamadı. Önce Ölçü birimleri bölümünden ekleyin." });
      return;
    }
    values.mainUnit = mainUnit;
  }
  const groupError = await validateCardGroups(userId, { ...existing, ...values });
  if (groupError) {
    res.status(400).json({ error: groupError });
    return;
  }
  try {
    const [row] = await db.update(stockCardsTable)
      .set({ ...values, updatedAt: new Date() })
      .where(and(eq(stockCardsTable.id, params.data.id), eq(stockCardsTable.ownerId, userId)))
      .returning();
    const body = publicCard(row!);
    UpdateStockCardResponse.parse(body);
    res.json(body);
  } catch (error) {
    handleWriteError(error, res, next, "Bu stok kodu zaten kullanılıyor.");
  }
});

router.delete("/stock-cards/:id", async (req, res, next): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const params = DeleteStockCardParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  try {
    const result = await db.transaction(async (tx) => {
       const [card] = await tx.select({ id: stockCardsTable.id, photoPath: stockCardsTable.photoPath }).from(stockCardsTable)
        .where(and(eq(stockCardsTable.id, params.data.id), eq(stockCardsTable.ownerId, userId))).limit(1);
      if (!card) return "missing" as const;
      const [recipeReference] = await tx.select({ id: recipesTable.id }).from(recipesTable)
        .where(and(eq(recipesTable.stockCardId, card.id), eq(recipesTable.ownerId, userId))).limit(1);
      const [componentReference] = await tx.select({ id: recipeComponentsTable.id }).from(recipeComponentsTable)
        .where(and(eq(recipeComponentsTable.stockCardId, card.id), eq(recipeComponentsTable.ownerId, userId))).limit(1);
      const [workOrderReference] = await tx.select({ id: workOrdersTable.id }).from(workOrdersTable)
        .where(and(eq(workOrdersTable.stockCardId, card.id), eq(workOrdersTable.ownerId, userId))).limit(1);
      const [warehouseSetting] = await tx.select({ id: stockWarehouseSettingsTable.id })
        .from(stockWarehouseSettingsTable)
        .where(and(eq(stockWarehouseSettingsTable.stockCardId, card.id), eq(stockWarehouseSettingsTable.ownerId, userId))).limit(1);
      if (recipeReference || componentReference || workOrderReference || warehouseSetting) return "referenced" as const;
      await tx.delete(stockCardsTable).where(and(eq(stockCardsTable.id, card.id), eq(stockCardsTable.ownerId, userId)));
       return card.photoPath;
    });
    if (result === "missing") {
      res.status(404).json({ error: "Stok kartı bulunamadı." });
      return;
    }
    if (result === "referenced") {
      res.status(409).json({ error: "Stok kartı reçete, iş emri veya depo ayarında kullanılıyor." });
      return;
    }
    res.sendStatus(204);
    await removeStoredPhoto(result, req);
  } catch (error) {
    handleWriteError(error, res, next, "Stok kartı kullanıldığı için silinemiyor.");
  }
});

router.get("/stock-groups", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const query = GetStockGroupsQueryParams.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ error: query.error.message });
    return;
  }
  const rows = await db.select().from(stockGroupsTable).where(and(
    eq(stockGroupsTable.ownerId, userId),
    eq(stockGroupsTable.level, query.data.level),
  )).orderBy(stockGroupsTable.code);
  const body = rows.map(publicRow);
  GetStockGroupsResponse.parse(body);
  res.json(body);
});

router.post("/stock-groups", async (req, res, next): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const parsed = CreateStockGroupBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  try {
    const [row] = await db.insert(stockGroupsTable).values({
      ...parsed.data,
      ownerId: userId,
      code: parsed.data.code.trim(),
      name: parsed.data.name.trim(),
      description: parsed.data.description?.trim() || null,
    }).returning();
    const body = publicRow(row!);
    CreateStockGroupResponse.parse(body);
    res.status(201).json(body);
  } catch (error) {
    handleWriteError(error, res, next, "Bu grup kodu aynı seviyede zaten kullanılıyor.");
  }
});

router.patch("/stock-groups/:id", async (req, res, next): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const params = UpdateStockGroupParams.safeParse(req.params);
  const parsed = UpdateStockGroupBody.safeParse(req.body);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  if (Object.keys(parsed.data).length === 0) {
    res.status(400).json({ error: "Güncellenecek en az bir alan gönderin." });
    return;
  }
  try {
    if (parsed.data.level !== undefined) {
      const [existing] = await db.select().from(stockGroupsTable).where(and(
        eq(stockGroupsTable.id, params.data.id),
        eq(stockGroupsTable.ownerId, userId),
      )).limit(1);
      if (existing && existing.level !== parsed.data.level) {
        const field = [
          stockCardsTable.group1Id,
          stockCardsTable.group2Id,
          stockCardsTable.group3Id,
          stockCardsTable.group4Id,
          stockCardsTable.group5Id,
        ][existing.level - 1]!;
        const [reference] = await db.select({ id: stockCardsTable.id })
          .from(stockCardsTable).where(and(
            eq(field, existing.id),
            eq(stockCardsTable.ownerId, userId),
          )).limit(1);
        if (reference) {
          res.status(409).json({ error: "Kullanılan stok grubunun seviyesi değiştirilemez." });
          return;
        }
      }
    }
    const [row] = await db.update(stockGroupsTable).set({
      ...parsed.data,
      ...(parsed.data.code !== undefined ? { code: parsed.data.code.trim() } : {}),
      ...(parsed.data.name !== undefined ? { name: parsed.data.name.trim() } : {}),
      ...(parsed.data.description !== undefined ? { description: parsed.data.description?.trim() || null } : {}),
      updatedAt: new Date(),
    }).where(and(eq(stockGroupsTable.id, params.data.id), eq(stockGroupsTable.ownerId, userId))).returning();
    if (!row) {
      res.status(404).json({ error: "Stok grubu bulunamadı." });
      return;
    }
    const body = publicRow(row);
    UpdateStockGroupResponse.parse(body);
    res.json(body);
  } catch (error) {
    handleWriteError(error, res, next, "Bu grup kodu aynı seviyede zaten kullanılıyor.");
  }
});

router.delete("/stock-groups/:id", async (req, res, next): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const params = DeleteStockGroupParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  try {
    const group = await db.transaction(async (tx) => {
      const [existing] = await tx.select().from(stockGroupsTable).where(and(
        eq(stockGroupsTable.id, params.data.id), eq(stockGroupsTable.ownerId, userId),
      )).limit(1);
      if (!existing) return "missing" as const;
      const field = [
        stockCardsTable.group1Id,
        stockCardsTable.group2Id,
        stockCardsTable.group3Id,
        stockCardsTable.group4Id,
        stockCardsTable.group5Id,
      ][existing.level - 1]!;
      const [ref] = await tx.select({ id: stockCardsTable.id }).from(stockCardsTable).where(and(
        eq(field, existing.id), eq(stockCardsTable.ownerId, userId),
      )).limit(1);
      if (ref) return "referenced" as const;
      await tx.delete(stockGroupsTable).where(and(eq(stockGroupsTable.id, existing.id), eq(stockGroupsTable.ownerId, userId)));
      return "deleted" as const;
    });
    if (group === "missing") {
      res.status(404).json({ error: "Stok grubu bulunamadı." });
      return;
    }
    if (group === "referenced") {
      res.status(409).json({ error: "Bu grup stok kartlarında kullanılıyor." });
      return;
    }
    res.sendStatus(204);
  } catch (error) {
    handleWriteError(error, res, next, "Bu grup stok kartlarında kullanılıyor.");
  }
});

router.get("/warehouses", async (req, res): Promise<void> => {
  const access = await resolveStockAccess(req, res, "read", "view");
  if (!access) return;
  const query = GetWarehousesQueryParams.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ error: query.error.message });
    return;
  }
  const branchFilter = warehouseBranchFilter(access, query.data.includeUnassigned);
  const rows = await db.select().from(warehousesTable)
    .where(and(
      eq(warehousesTable.ownerId, access.ownerId),
      ...(branchFilter ? [branchFilter] : []),
    ))
    .orderBy(warehousesTable.code);
  const body = rows.map(publicRow);
  GetWarehousesResponse.parse(body);
  res.json(body);
});

router.post("/warehouses", async (req, res, next): Promise<void> => {
  const access = await resolveStockAccess(req, res, "execute", "edit");
  if (!access) return;
  const parsed = CreateWarehouseBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const branchId = parsed.data.branchId === undefined ? access.branchId : parsed.data.branchId;
  if (
    (access.branchId && branchId !== access.branchId) ||
    (!access.isOwner && branchId !== access.branchId) ||
    !(await isActiveCompanyBranch(access, branchId ?? null))
  ) {
    res.status(403).json({ error: "Depo yalnızca erişiminiz olan etkin şubeye bağlanabilir." });
    return;
  }
  try {
    const [row] = await db.insert(warehousesTable).values({
      ...parsed.data,
      ownerId: access.ownerId,
      branchId,
      code: parsed.data.code.trim(),
      name: parsed.data.name.trim(),
      address: parsed.data.address?.trim() || null,
    }).returning();
    const body = publicRow(row!);
    CreateWarehouseResponse.parse(body);
    res.status(201).json(body);
  } catch (error) {
    handleWriteError(error, res, next, "Bu depo kodu zaten kullanılıyor.");
  }
});

router.patch("/warehouses/:id", async (req, res, next): Promise<void> => {
  const access = await resolveStockAccess(req, res, "execute", "edit");
  if (!access) return;
  const params = UpdateWarehouseParams.safeParse(req.params);
  const parsed = UpdateWarehouseBody.safeParse(req.body);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  if (Object.keys(parsed.data).length === 0) {
    res.status(400).json({ error: "Güncellenecek en az bir alan gönderin." });
    return;
  }
  const branchFilter = warehouseBranchFilter(access, true);
  const [existing] = await db.select({
    id: warehousesTable.id,
    branchId: warehousesTable.branchId,
  }).from(warehousesTable).where(and(
    eq(warehousesTable.id, params.data.id),
    eq(warehousesTable.ownerId, access.ownerId),
    ...(branchFilter ? [branchFilter] : []),
  )).limit(1);
  if (!existing) {
    res.status(404).json({ error: "Depo bulunamadı." });
    return;
  }
  const nextBranchId = parsed.data.branchId === undefined ? existing.branchId : parsed.data.branchId;
  const keepsExistingBranch = nextBranchId === existing.branchId;
  if (
    (access.branchId && nextBranchId !== access.branchId && !keepsExistingBranch) ||
    (!access.isOwner && nextBranchId !== access.branchId) ||
    (!keepsExistingBranch && !(await isActiveCompanyBranch(access, nextBranchId ?? null)))
  ) {
    res.status(403).json({ error: "Depo yalnızca erişiminiz olan etkin şubeye bağlanabilir." });
    return;
  }
  try {
    const [row] = await db.update(warehousesTable).set({
      ...parsed.data,
      branchId: nextBranchId,
      ...(parsed.data.code !== undefined ? { code: parsed.data.code.trim() } : {}),
      ...(parsed.data.name !== undefined ? { name: parsed.data.name.trim() } : {}),
      ...(parsed.data.address !== undefined ? { address: parsed.data.address?.trim() || null } : {}),
      updatedAt: new Date(),
    }).where(and(
      eq(warehousesTable.id, params.data.id),
      eq(warehousesTable.ownerId, access.ownerId),
      ...(branchFilter ? [branchFilter] : []),
    )).returning();
    if (!row) {
      res.status(404).json({ error: "Depo bulunamadı." });
      return;
    }
    const body = publicRow(row);
    UpdateWarehouseResponse.parse(body);
    res.json(body);
  } catch (error) {
    handleWriteError(error, res, next, "Bu depo kodu zaten kullanılıyor.");
  }
});

router.delete("/warehouses/:id", async (req, res, next): Promise<void> => {
  const access = await resolveStockAccess(req, res, "execute", "edit");
  if (!access) return;
  const params = DeleteWarehouseParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  try {
    const [row] = await db.delete(warehousesTable).where(and(
      eq(warehousesTable.id, params.data.id),
      eq(warehousesTable.ownerId, access.ownerId),
      ...(warehouseBranchFilter(access) ? [warehouseBranchFilter(access)!] : []),
    )).returning({ id: warehousesTable.id });
    if (!row) {
      res.status(404).json({ error: "Depo bulunamadı." });
      return;
    }
    res.sendStatus(204);
  } catch (error) {
    if (dbCode(error) === "23503") {
      res.status(409).json({ error: "Bu depoda stok kartı ayarları var. Önce ilgili ayarları kaldırın." });
      return;
    }
    next(error);
  }
});

router.get("/stock-cards/:id/warehouse-settings", async (req, res): Promise<void> => {
  const access = await resolveStockAccess(req, res, "read", "view");
  if (!access) return;
  const userId = access.ownerId;
  const params = GetStockWarehouseSettingsParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const [card] = await db.select({ id: stockCardsTable.id }).from(stockCardsTable)
    .where(and(eq(stockCardsTable.id, params.data.id), eq(stockCardsTable.ownerId, userId))).limit(1);
  if (!card) {
    res.status(404).json({ error: "Stok kartı bulunamadı." });
    return;
  }
  const branchFilter = warehouseBranchFilter(access);
  const scopedWarehouses = branchFilter
    ? await db.select({ id: warehousesTable.id }).from(warehousesTable).where(and(
      eq(warehousesTable.ownerId, userId),
      branchFilter,
    ))
    : null;
  if (scopedWarehouses && !scopedWarehouses.length) {
    res.json(GetStockWarehouseSettingsResponse.parse([]));
    return;
  }
  const rows = await db.select().from(stockWarehouseSettingsTable)
    .where(and(
      eq(stockWarehouseSettingsTable.ownerId, userId),
      eq(stockWarehouseSettingsTable.stockCardId, card.id),
      ...(scopedWarehouses ? [inArray(stockWarehouseSettingsTable.warehouseId, scopedWarehouses.map((item) => item.id))] : []),
    ))
    .orderBy(stockWarehouseSettingsTable.warehouseId);
  const body = rows.map(publicRow);
  GetStockWarehouseSettingsResponse.parse(body);
  res.json(body);
});

router.put("/stock-cards/:id/warehouse-settings/:warehouseId", async (req, res, next): Promise<void> => {
  const access = await resolveStockAccess(req, res, "execute", "edit");
  if (!access) return;
  const userId = access.ownerId;
  const params = UpsertStockWarehouseSettingParams.safeParse(req.params);
  const parsed = UpsertStockWarehouseSettingBody.safeParse(req.body);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const values = parsed.data;
  if (values.maximumQuantity != null && values.minimumQuantity > values.maximumQuantity) {
    res.status(400).json({ error: "Maksimum miktar minimum miktardan küçük olamaz." });
    return;
  }
  const locationCode = values.locationCode?.trim() || null;
  const [card] = await db.select({ id: stockCardsTable.id }).from(stockCardsTable)
    .where(and(eq(stockCardsTable.id, params.data.id), eq(stockCardsTable.ownerId, userId))).limit(1);
  const [warehouse] = await db.select({ id: warehousesTable.id }).from(warehousesTable)
    .where(and(
      eq(warehousesTable.id, params.data.warehouseId),
      eq(warehousesTable.ownerId, userId),
      ...(warehouseBranchFilter(access) ? [warehouseBranchFilter(access)!] : []),
    )).limit(1);
  if (!card || !warehouse) {
    res.status(404).json({ error: "Stok kartı veya depo bulunamadı." });
    return;
  }
  const defaultLocationId = values.defaultLocationId ?? null;
  if (defaultLocationId) {
    const [location] = await db.select({ id: stockLocationsTable.id })
      .from(stockLocationsTable)
      .where(and(
        eq(stockLocationsTable.id, defaultLocationId),
        eq(stockLocationsTable.ownerId, userId),
        eq(stockLocationsTable.warehouseId, warehouse.id),
        eq(stockLocationsTable.isActive, "active"),
      ))
      .limit(1);
    if (!location) {
      res.status(400).json({ error: "Varsayılan raf seçilen depoya ait, etkin bir raf olmalıdır." });
      return;
    }
  }
  try {
    const data = {
      minimumQuantity: values.minimumQuantity,
      reorderQuantity: values.reorderQuantity ?? null,
      maximumQuantity: values.maximumQuantity ?? null,
      locationCode,
      defaultLocationId,
    };
    const [row] = await db.insert(stockWarehouseSettingsTable).values({
      ownerId: userId,
      stockCardId: card.id,
      warehouseId: warehouse.id,
      ...data,
    }).onConflictDoUpdate({
      target: [
        stockWarehouseSettingsTable.ownerId,
        stockWarehouseSettingsTable.stockCardId,
        stockWarehouseSettingsTable.warehouseId,
      ],
      set: { ...data, updatedAt: new Date() },
    }).returning();
    const body = publicRow(row!);
    UpsertStockWarehouseSettingResponse.parse(body);
    res.json(body);
  } catch (error) {
    handleWriteError(error, res, next, "Bu stok ve depo için ayar zaten var.");
  }
});

router.delete("/stock-cards/:id/warehouse-settings/:warehouseId", async (req, res): Promise<void> => {
  const access = await resolveStockAccess(req, res, "execute", "edit");
  if (!access) return;
  const userId = access.ownerId;
  const params = DeleteStockWarehouseSettingParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const [row] = await db.delete(stockWarehouseSettingsTable).where(and(
    eq(stockWarehouseSettingsTable.ownerId, userId),
    eq(stockWarehouseSettingsTable.stockCardId, params.data.id),
    eq(stockWarehouseSettingsTable.warehouseId, params.data.warehouseId),
    ...(warehouseBranchFilter(access)
      ? [inArray(stockWarehouseSettingsTable.warehouseId, await db.select({ id: warehousesTable.id })
        .from(warehousesTable)
        .where(and(eq(warehousesTable.ownerId, userId), warehouseBranchFilter(access)!))
        .then((rows) => rows.map((item) => item.id)))]
      : []),
  )).returning({ id: stockWarehouseSettingsTable.id });
  if (!row) {
    res.status(404).json({ error: "Depo ayarı bulunamadı." });
    return;
  }
  res.sendStatus(204);
});

router.get("/warehouses/:id/locations", async (req, res): Promise<void> => {
  const access = await resolveStockAccess(req, res, "read", "view");
  if (!access) return;
  const params = GetWarehouseStockLocationsParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const [warehouse] = await db.select({ id: warehousesTable.id })
    .from(warehousesTable)
    .where(and(
      eq(warehousesTable.id, params.data.id),
      eq(warehousesTable.ownerId, access.ownerId),
      ...(warehouseBranchFilter(access) ? [warehouseBranchFilter(access)!] : []),
    ))
    .limit(1);
  if (!warehouse) {
    res.status(404).json({ error: "Depo bulunamadı." });
    return;
  }
  const rows = await db.select().from(stockLocationsTable)
    .where(and(
      eq(stockLocationsTable.ownerId, access.ownerId),
      eq(stockLocationsTable.warehouseId, warehouse.id),
    ))
    .orderBy(stockLocationsTable.code);
  const body = rows.map(publicRow);
  GetWarehouseStockLocationsResponse.parse(body);
  res.json(body);
});

router.post("/warehouses/:id/locations", async (req, res, next): Promise<void> => {
  const access = await resolveStockAccess(req, res, "execute", "edit");
  if (!access) return;
  const params = CreateStockLocationParams.safeParse(req.params);
  const parsed = CreateStockLocationBody.safeParse(req.body);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const [warehouse] = await db.select({ id: warehousesTable.id })
    .from(warehousesTable)
    .where(and(
      eq(warehousesTable.id, params.data.id),
      eq(warehousesTable.ownerId, access.ownerId),
      ...(warehouseBranchFilter(access) ? [warehouseBranchFilter(access)!] : []),
    ))
    .limit(1);
  if (!warehouse) {
    res.status(404).json({ error: "Depo bulunamadı." });
    return;
  }
  try {
    const [row] = await db.insert(stockLocationsTable).values({
      ownerId: access.ownerId,
      warehouseId: warehouse.id,
      code: parsed.data.code.trim(),
      name: parsed.data.name.trim(),
    }).returning();
    const body = publicRow(row!);
    CreateStockLocationResponse.parse(body);
    res.status(201).json(body);
  } catch (error) {
    handleWriteError(error, res, next, "Bu depo için aynı konum kodu zaten tanımlı.");
  }
});

router.post("/warehouses/:id/seed-standard-racks", async (req, res, next): Promise<void> => {
  const access = await resolveStockAccess(req, res, "execute", "edit");
  if (!access) return;
  const params = SeedStandardWarehouseRacksParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  try {
    const racks = buildStandardWarehouseRacks();
    const result = await db.transaction(async (tx) => {
      const [warehouse] = await tx.select({
        id: warehousesTable.id,
        code: warehousesTable.code,
        type: warehousesTable.type,
      })
        .from(warehousesTable)
        .where(and(
          eq(warehousesTable.id, params.data.id),
          eq(warehousesTable.ownerId, access.ownerId),
          ...(warehouseBranchFilter(access) ? [warehouseBranchFilter(access)!] : []),
        ))
        .for("update")
        .limit(1);

      if (!warehouse) return { kind: "not_found" as const };
      const warehousePlan = STANDARD_RACK_WAREHOUSES[warehouse.code as keyof typeof STANDARD_RACK_WAREHOUSES];
      if (!warehousePlan || warehouse.type !== warehousePlan.type) {
        return { kind: "wrong_warehouse" as const };
      }

      const existing = await tx.select({
        code: stockLocationsTable.code,
        name: stockLocationsTable.name,
        isActive: stockLocationsTable.isActive,
      })
        .from(stockLocationsTable)
        .where(and(
          eq(stockLocationsTable.ownerId, access.ownerId),
          eq(stockLocationsTable.warehouseId, warehouse.id),
        ));

      if (existing.length > 0) {
        const byCode = new Map(existing.map((location) => [location.code, location]));
        const complete = racks.every((rack) => {
          const location = byCode.get(rack.code);
          return location?.name === rack.name && location.isActive === "active";
        });
        if (complete) {
          return {
            kind: "complete" as const,
            totalCount: racks.length,
            warehouseCode: warehouse.code,
            warehouseName: warehousePlan.name,
          };
        }
        return { kind: "conflict" as const };
      }

      const created = await tx.insert(stockLocationsTable).values(racks.map((rack) => ({
        ownerId: access.ownerId,
        warehouseId: warehouse.id,
        code: rack.code,
        name: rack.name,
        isActive: "active" as const,
      }))).returning({ id: stockLocationsTable.id });

      return {
        kind: "created" as const,
        createdCount: created.length,
        totalCount: racks.length,
        warehouseCode: warehouse.code,
        warehouseName: warehousePlan.name,
      };
    });

    if (result.kind === "not_found") {
      res.status(404).json({ error: "Depo bulunamadı." });
      return;
    }
    if (result.kind === "wrong_warehouse") {
      res.status(409).json({ error: "Standart raf planı yalnız DP-EMN-01 Emanet Depo, DP-HUR Hurda Deposu ve DP-KAR Karantina Deposu için kullanılabilir; depo türü de koduyla eşleşmelidir." });
      return;
    }
    if (result.kind === "conflict") {
      res.status(409).json({ error: "Depoda mevcut raf kayıtları var. Mükerrer veya yarım aktarımı önlemek için hiçbir kayıt eklenmedi; mevcut rafları kontrol edin." });
      return;
    }

    const alreadyComplete = result.kind === "complete";
    const body = SeedStandardWarehouseRacksResponse.parse({
      createdCount: alreadyComplete ? 0 : result.createdCount,
      totalCount: result.totalCount,
      alreadyComplete,
      message: alreadyComplete
        ? `${result.warehouseCode} ${result.warehouseName} için standart 128 raf zaten mevcut; hiçbir kayıt değiştirilmedi.`
        : `${result.warehouseCode} ${result.warehouseName} için 128 raf oluşturuldu.`,
    });
    res.status(alreadyComplete ? 200 : 201).json(body);
  } catch (error) {
    if (dbCode(error) === "23505") {
      res.status(409).json({ error: "Raf kodları başka bir işlem tarafından oluşturuldu. Listeyi yenileyip mevcut rafları kontrol edin; hiçbir kayıt üzerine yazılmadı." });
      return;
    }
    next(error);
  }
});

router.patch("/stock-locations/:id", async (req, res, next): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const params = UpdateStockLocationParams.safeParse(req.params);
  const parsed = UpdateStockLocationBody.safeParse(req.body);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const update: Partial<typeof stockLocationsTable.$inferInsert> = {
    updatedAt: new Date(),
  };
  if (parsed.data.code !== undefined) update.code = parsed.data.code.trim();
  if (parsed.data.name !== undefined) update.name = parsed.data.name.trim();
  if (parsed.data.isActive !== undefined) update.isActive = parsed.data.isActive;
  try {
    if (parsed.data.isActive === "inactive") {
      const [preferredSetting] = await db.select({ id: stockWarehouseSettingsTable.id })
        .from(stockWarehouseSettingsTable)
        .where(and(
          eq(stockWarehouseSettingsTable.ownerId, userId),
          eq(stockWarehouseSettingsTable.defaultLocationId, params.data.id),
        ))
        .limit(1);
      if (preferredSetting) {
        res.status(409).json({ error: "Bu raf bazı stok kartlarında varsayılan seçilmiş. Önce stok kartı ayarından varsayılan rafı değiştirin." });
        return;
      }
    }
    const [row] = await db.update(stockLocationsTable)
      .set(update)
      .where(and(
        eq(stockLocationsTable.id, params.data.id),
        eq(stockLocationsTable.ownerId, userId),
      ))
      .returning();
    if (!row) {
      res.status(404).json({ error: "Depo konumu bulunamadı." });
      return;
    }
    const body = publicRow(row);
    UpdateStockLocationResponse.parse(body);
    res.json(body);
  } catch (error) {
    handleWriteError(error, res, next, "Bu depo için aynı konum kodu zaten tanımlı.");
  }
});

router.delete("/stock-locations/:id", async (req, res, next): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const params = DeleteStockLocationParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  try {
    const [row] = await db.delete(stockLocationsTable).where(and(
      eq(stockLocationsTable.id, params.data.id),
      eq(stockLocationsTable.ownerId, userId),
    )).returning({ id: stockLocationsTable.id });
    if (!row) {
      res.status(404).json({ error: "Depo konumu bulunamadı." });
      return;
    }
    res.sendStatus(204);
  } catch (error) {
    if (dbCode(error) === "23503") {
      res.status(409).json({ error: "Bu raf stok hareketlerinde veya stok kartı varsayılanlarında kullanılmış; silinemez. Pasifleştirin." });
      return;
    }
    next(error);
  }
});

export default router;