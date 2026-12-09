import { randomUUID } from "node:crypto";
import { getDatabaseEnvironment } from "@workspace/db";
import { and, count, eq, inArray, like } from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  accountTransactionsTable,
  activitiesTable,
  db,
  inventoryBalancesTable,
  invoicesTable,
  invoiceLinesTable,
  invoiceShipmentAllocationsTable,
  mrpRecipeComponentsTable,
  mrpRecipeOperationsTable,
  mrpRecipesTable,
  mrpRunsTable,
  operationDefinitionsTable,
  ordersTable,
  productionStationsTable,
  recipeComponentsTable,
  recipeOperationsTable,
  recipesTable,
  shipmentItemsTable,
  shipmentsTable,
  stockCardsTable,
  stockCostInitializationsTable,
  stockCostLayersTable,
  stockCountItemsTable,
  stockCountsTable,
  stockMovementCostAllocationsTable,
  stockMovementsTable,
  stockWarehouseSettingsTable,
  workOrderCartonsTable,
  workOrderOperationsTable,
  workOrderStatusEventsTable,
  workOrdersTable,
} from "@workspace/db";
import {
  GetTestDataResetPreviewResponse,
  ResetTestDataBody,
  ResetTestDataResponse,
  SeedProductionTestDataBody,
  SeedProductionTestDataResponse,
} from "@workspace/api-zod";
import {
  hasExistingSyntheticTestData,
  mrpRecipeRows,
  stockRecipeRows,
  syntheticOperations,
  syntheticStockCards,
  syntheticTestStations,
} from "../lib/synthetic-test-data";
import { resolveProductionAccess } from "../lib/productionAccess";

const router: IRouter = Router();
const SEED_VERSION = "synthetic-v1";
const TOKEN_TTL_MS = 5 * 60 * 1000;

class SyntheticTestDataConflictError extends Error {}

const previewTokens = new Map<
  string,
  {
    ownerId: string;
    actorId: string;
    companyId: string | null;
    environment: "development" | "production";
    expiresAt: number;
    counts: Record<string, number>;
    inFlight: boolean;
  }
>();

function environmentName(): "development" | "production" {
  return getDatabaseEnvironment() === "test" ? "development" : "production";
}

async function requireOwner(
  req: Parameters<Parameters<IRouter["get"]>[1]>[0],
  res: Parameters<Parameters<IRouter["get"]>[1]>[1],
) {
  const access = await resolveProductionAccess(req, res);
  if (!access) return null;
  if (!access.isOwner) {
    res.status(403).json({ error: "Bu işlemi yalnızca şirket sahibi yapabilir." });
    return null;
  }
  return access;
}

async function countOwned(table: any, ownerId: string): Promise<number> {
  const [row] = await db
    .select({ total: count() })
    .from(table)
    .where(eq(table.ownerId, ownerId));
  return row?.total ?? 0;
}

async function getDeleteCounts(ownerId: string): Promise<Record<string, number>> {
  const [
    orders,
    workOrders,
    workOrderStatusEvents,
    workOrderOperations,
    workOrderCartons,
    activities,
    invoices,
    invoiceLines,
    accountTransactions,
    shipments,
    shipmentItems,
    stockCards,
    stockMovements,
    stockCostLayers,
    stockCostAllocations,
    stockCounts,
    stockCountItems,
    stockCostInitializations,
    stockWarehouseSettings,
    recipes,
    recipeComponents,
    recipeOperations,
    mrpRecipes,
    inventoryBalances,
    mrpRuns,
    operationDefinitions,
    mrpComponents,
    mrpOperations,
  ] = await Promise.all([
    countOwned(ordersTable, ownerId),
    countOwned(workOrdersTable, ownerId),
    countOwned(workOrderStatusEventsTable, ownerId),
    countOwned(workOrderOperationsTable, ownerId),
    countOwned(workOrderCartonsTable, ownerId),
    countOwned(activitiesTable, ownerId),
    countOwned(invoicesTable, ownerId),
    countOwned(invoiceLinesTable, ownerId),
    countOwned(accountTransactionsTable, ownerId),
    countOwned(shipmentsTable, ownerId),
    countOwned(shipmentItemsTable, ownerId),
    countOwned(stockCardsTable, ownerId),
    countOwned(stockMovementsTable, ownerId),
    countOwned(stockCostLayersTable, ownerId),
    countOwned(stockMovementCostAllocationsTable, ownerId),
    countOwned(stockCountsTable, ownerId),
    countOwned(stockCountItemsTable, ownerId),
    countOwned(stockCostInitializationsTable, ownerId),
    countOwned(stockWarehouseSettingsTable, ownerId),
    countOwned(recipesTable, ownerId),
    countOwned(recipeComponentsTable, ownerId),
    countOwned(recipeOperationsTable, ownerId),
    countOwned(mrpRecipesTable, ownerId),
    countOwned(inventoryBalancesTable, ownerId),
    countOwned(mrpRunsTable, ownerId),
    countOwned(operationDefinitionsTable, ownerId),
    db
      .select({ total: count() })
      .from(mrpRecipeComponentsTable)
      .innerJoin(mrpRecipesTable, eq(mrpRecipeComponentsTable.recipeId, mrpRecipesTable.id))
      .where(eq(mrpRecipesTable.ownerId, ownerId))
      .then(([row]) => row?.total ?? 0),
    db
      .select({ total: count() })
      .from(mrpRecipeOperationsTable)
      .innerJoin(mrpRecipesTable, eq(mrpRecipeOperationsTable.recipeId, mrpRecipesTable.id))
      .where(eq(mrpRecipesTable.ownerId, ownerId))
      .then(([row]) => row?.total ?? 0),
  ]);

  return {
    orders,
    workOrders,
    workOrderStatusEvents,
    workOrderOperations,
    workOrderCartons,
    activities,
    invoices,
    invoiceLines,
    accountTransactions,
    shipments,
    shipmentItems,
    stockCards,
    stockMovements,
    stockCostLayers,
    stockCostAllocations,
    stockCounts,
    stockCountItems,
    stockCostInitializations,
    stockWarehouseSettings,
    recipes,
    recipeComponents,
    recipeOperations,
    mrpRecipes,
    mrpComponents,
    mrpOperations,
    inventoryBalances,
    mrpRuns,
    operationDefinitions,
  };
}

function expectedTestDataCounts() {
  return {
    stockCards: 1200,
    operationDefinitions: 8,
    stockRecipes: 1100,
    stockRecipeComponents: 2200,
    stockRecipeOperations: 3200,
    mrpRecipes: 1100,
    mrpRecipeComponents: 2200,
    mrpRecipeOperations: 3200,
    stationsNeeded: syntheticTestStations.length,
    seedVersion: SEED_VERSION,
  };
}

async function deleteOwnerRecords(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  ownerId: string,
): Promise<void> {
  await tx.delete(activitiesTable).where(eq(activitiesTable.ownerId, ownerId));
  await tx.delete(invoiceShipmentAllocationsTable).where(eq(invoiceShipmentAllocationsTable.ownerId, ownerId));
  await tx.delete(invoiceLinesTable).where(eq(invoiceLinesTable.ownerId, ownerId));
  await tx.delete(accountTransactionsTable).where(eq(accountTransactionsTable.ownerId, ownerId));
  await tx.delete(invoicesTable).where(eq(invoicesTable.ownerId, ownerId));

  await tx.delete(shipmentItemsTable).where(eq(shipmentItemsTable.ownerId, ownerId));

  await tx.delete(stockMovementCostAllocationsTable)
    .where(eq(stockMovementCostAllocationsTable.ownerId, ownerId));
  await tx.update(stockCostLayersTable)
    .set({ sourceLayerId: null })
    .where(eq(stockCostLayersTable.ownerId, ownerId));
  await tx.delete(stockCostLayersTable).where(eq(stockCostLayersTable.ownerId, ownerId));
  await tx.delete(stockMovementsTable).where(eq(stockMovementsTable.ownerId, ownerId));
  await tx.delete(stockCountItemsTable).where(eq(stockCountItemsTable.ownerId, ownerId));
  await tx.delete(stockCountsTable).where(eq(stockCountsTable.ownerId, ownerId));
  await tx.delete(stockCostInitializationsTable)
    .where(eq(stockCostInitializationsTable.ownerId, ownerId));
  await tx.delete(stockWarehouseSettingsTable)
    .where(eq(stockWarehouseSettingsTable.ownerId, ownerId));
  await tx.delete(inventoryBalancesTable).where(eq(inventoryBalancesTable.ownerId, ownerId));
  await tx.delete(mrpRunsTable).where(eq(mrpRunsTable.ownerId, ownerId));

  await tx.delete(workOrdersTable).where(eq(workOrdersTable.ownerId, ownerId));
  await tx.delete(shipmentsTable).where(eq(shipmentsTable.ownerId, ownerId));
  await tx.delete(ordersTable).where(eq(ordersTable.ownerId, ownerId));

  await tx.delete(recipeComponentsTable).where(eq(recipeComponentsTable.ownerId, ownerId));
  await tx.delete(recipeOperationsTable).where(eq(recipeOperationsTable.ownerId, ownerId));
  await tx.delete(recipesTable).where(eq(recipesTable.ownerId, ownerId));
  await tx.delete(mrpRecipeComponentsTable).where(
    inArray(
      mrpRecipeComponentsTable.recipeId,
      tx.select({ id: mrpRecipesTable.id })
        .from(mrpRecipesTable)
        .where(eq(mrpRecipesTable.ownerId, ownerId)),
    ),
  );
  await tx.delete(mrpRecipeOperationsTable).where(
    inArray(
      mrpRecipeOperationsTable.recipeId,
      tx.select({ id: mrpRecipesTable.id })
        .from(mrpRecipesTable)
        .where(eq(mrpRecipesTable.ownerId, ownerId)),
    ),
  );
  await tx.delete(mrpRecipesTable).where(eq(mrpRecipesTable.ownerId, ownerId));

  await tx.delete(operationDefinitionsTable)
    .where(eq(operationDefinitionsTable.ownerId, ownerId));
  await tx.delete(stockCardsTable).where(eq(stockCardsTable.ownerId, ownerId));
}

function chunks<T>(items: T[], size = 400): T[][] {
  const result: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    result.push(items.slice(index, index + size));
  }
  return result;
}

export async function seedSyntheticTestData(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  ownerId: string,
  companyId: string,
): Promise<void> {
  const existingStations = await tx
    .select({ id: productionStationsTable.id, code: productionStationsTable.code })
    .from(productionStationsTable)
    .where(eq(productionStationsTable.ownerId, ownerId));
  const stationIds = new Map(existingStations.map((station) => [station.code, station.id]));
  const stationsToAdd = syntheticTestStations
    .filter((station) => !stationIds.has(station.code))
    .map((station) => ({
      ownerId,
      code: station.code,
      name: station.name,
      description: "Sentetik test rotaları için istasyon",
      active: true,
    }));
  for (const batch of chunks(stationsToAdd)) {
    const inserted = await tx.insert(productionStationsTable).values(batch)
      .returning({ id: productionStationsTable.id, code: productionStationsTable.code });
    for (const station of inserted) stationIds.set(station.code, station.id);
  }

  const existingDefinitions = await tx
    .select({
      id: operationDefinitionsTable.id,
      code: operationDefinitionsTable.code,
      name: operationDefinitionsTable.name,
    })
    .from(operationDefinitionsTable)
    .where(and(
      eq(operationDefinitionsTable.ownerId, ownerId),
      eq(operationDefinitionsTable.companyId, companyId),
    ));
  const existingDefinitionsByCode = new Map(
    existingDefinitions.map((operation) => [operation.code, operation]),
  );
  const definitionConflicts = syntheticOperations.filter((operation) => {
    const existing = existingDefinitionsByCode.get(operation.code);
    return existing !== undefined && existing.name !== operation.name;
  });
  if (definitionConflicts.length) {
    throw new SyntheticTestDataConflictError(
      `Operasyon kodu çakışıyor: ${definitionConflicts.map((operation) => operation.code).join(", ")}`,
    );
  }
  const operationIds = new Map(existingDefinitions.map((operation) => [operation.code, operation.id]));
  const definitionsToAdd = syntheticOperations.filter(
    (operation) => !existingDefinitionsByCode.has(operation.code),
  );
  for (const batch of chunks(definitionsToAdd)) {
    const inserted = await tx.insert(operationDefinitionsTable).values(
      batch.map((operation) => ({
        ownerId,
        companyId,
        code: operation.code,
        name: operation.name,
        unit: "adet",
        fixedCost: 0,
      })),
    ).returning({ id: operationDefinitionsTable.id, code: operationDefinitionsTable.code });
    for (const operation of inserted) operationIds.set(operation.code, operation.id);
  }

  const cardIds = new Map<string, string>();
  const cards = syntheticStockCards().map((card) => ({ ownerId, ...card }));
  for (const batch of chunks(cards)) {
    const inserted = await tx.insert(stockCardsTable).values(batch)
      .returning({ id: stockCardsTable.id, code: stockCardsTable.code });
    for (const card of inserted) cardIds.set(card.code, card.id);
  }

  const recipes = [
    ...Array.from({ length: 100 }, (_, offset) => {
      const index = offset + 1;
      return {
        ownerId,
        code: `TST-REC-YRM-${String(index).padStart(4, "0")}`,
        name: `TEST Yarı Mamul ${String(index).padStart(4, "0")}`,
        productName: `TEST Yarı Mamul ${String(index).padStart(4, "0")}`,
        stockCardId: cardIds.get(`TST-YRM-${String(index).padStart(4, "0")}`)!,
        baseQuantity: 1,
        unit: "ADET",
        wastePercent: 0,
        operationCost: 0,
      };
    }),
    ...Array.from({ length: 1000 }, (_, offset) => {
      const index = offset + 1;
      return {
        ownerId,
        code: `TST-REC-MAM-${String(index).padStart(4, "0")}`,
        name: `TEST Mamul ${String(index).padStart(4, "0")}`,
        productName: `TEST Mamul ${String(index).padStart(4, "0")}`,
        stockCardId: cardIds.get(`TST-MAM-${String(index).padStart(4, "0")}`)!,
        baseQuantity: 1,
        unit: "ADET",
        wastePercent: 0,
        operationCost: 0,
      };
    }),
  ];
  const recipeIds = new Map<string, string>();
  for (const batch of chunks(recipes)) {
    const inserted = await tx.insert(recipesTable).values(batch)
      .returning({ id: recipesTable.id, code: recipesTable.code });
    for (const recipe of inserted) recipeIds.set(recipe.code, recipe.id);
  }

  const stockRecipes = stockRecipeRows(ownerId, cardIds, recipeIds, operationIds);
  for (const batch of chunks(stockRecipes.components)) {
    await tx.insert(recipeComponentsTable).values(batch as never[]);
  }
  for (const batch of chunks(stockRecipes.operations)) {
    await tx.insert(recipeOperationsTable).values(batch as never[]);
  }

  const mrpRecipes = [
    ...Array.from({ length: 100 }, (_, offset) => {
      const index = offset + 1;
      const code = `TST-YRM-${String(index).padStart(4, "0")}`;
      return {
        ownerId,
        productName: `TEST Yarı Mamul ${String(index).padStart(4, "0")}`,
        stockCardId: cardIds.get(code)!,
      };
    }),
    ...Array.from({ length: 1000 }, (_, offset) => {
      const index = offset + 1;
      const code = `TST-MAM-${String(index).padStart(4, "0")}`;
      return {
        ownerId,
        productName: `TEST Mamul ${String(index).padStart(4, "0")}`,
        stockCardId: cardIds.get(code)!,
      };
    }),
  ];
  const mrpRecipeIds = new Map<string, string>();
  for (const batch of chunks(mrpRecipes)) {
    const inserted = await tx.insert(mrpRecipesTable).values(batch)
      .returning({ id: mrpRecipesTable.id, productName: mrpRecipesTable.productName });
    for (const recipe of inserted) {
      const code = recipe.productName.startsWith("TEST Yarı Mamul ")
        ? `TST-YRM-${recipe.productName.slice(-4)}`
        : `TST-MAM-${recipe.productName.slice(-4)}`;
      mrpRecipeIds.set(code, recipe.id);
    }
  }

  const mrp = mrpRecipeRows(mrpRecipeIds, cardIds, stationIds);
  for (const batch of chunks(mrp.components)) {
    await tx.insert(mrpRecipeComponentsTable).values(batch as never[]);
  }
  for (const batch of chunks(mrp.operations)) {
    await tx.insert(mrpRecipeOperationsTable).values(batch as never[]);
  }
}

router.post("/test-data/seed-production", async (req, res): Promise<void> => {
  const access = await requireOwner(req, res);
  if (!access) return;

  const parsedBody = SeedProductionTestDataBody.safeParse(req.body);
  if (!parsedBody.success) {
    res.status(400).json({ error: "Devam etmek için “TEST VERİSİNİ EKLE” yazın." });
    return;
  }
  if (environmentName() !== "production") {
    res.status(409).json({ error: "Bu işlem yalnızca yayımlanmış üretim uygulamasında çalışır." });
    return;
  }
  const companyId = access.companyId;
  if (!companyId) {
    res.status(409).json({ error: "Test verisini eklemek için önce şirket kurulumunu tamamlayın." });
    return;
  }

  try {
    await db.transaction(async (tx) => {
      const [stockCards, stockRecipes, mrpRecipes] = await Promise.all([
        tx.select({ total: count() }).from(stockCardsTable).where(and(
          eq(stockCardsTable.ownerId, access.ownerId),
          like(stockCardsTable.code, "TST-%"),
        )),
        tx.select({ total: count() }).from(recipesTable).where(and(
          eq(recipesTable.ownerId, access.ownerId),
          like(recipesTable.code, "TST-REC-%"),
        )),
        tx.select({ total: count() }).from(mrpRecipesTable).where(and(
          eq(mrpRecipesTable.ownerId, access.ownerId),
          like(mrpRecipesTable.productName, "TEST %"),
        )),
      ]);

      if (hasExistingSyntheticTestData({
        stockCards: stockCards[0]?.total ?? 0,
        stockRecipes: stockRecipes[0]?.total ?? 0,
        mrpRecipes: mrpRecipes[0]?.total ?? 0,
      })) {
        throw new SyntheticTestDataConflictError(
          "Test kodlu kayıtlar zaten var veya kısmen yüklenmiş. Güvenlik için hiçbir kayıt değiştirilmedi.",
        );
      }

      await seedSyntheticTestData(tx, access.ownerId, companyId);
    });

    res.json(SeedProductionTestDataResponse.parse({
      environment: "production",
      dataset: expectedTestDataCounts(),
      message:
        "Test ürünleri ve reçeteleri üretim veritabanına eklendi. Mevcut şirket, kullanıcı, istasyon ve iş merkezi kayıtları değiştirilmedi; aynı kod ve ada sahip operasyon tanımları yeniden kullanıldı.",
    }));
  } catch (error) {
    const isUniqueConflict =
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "23505";
    if (error instanceof SyntheticTestDataConflictError || isUniqueConflict) {
      req.log.warn({ err: error, ownerId: access.ownerId }, "Production test data import stopped to preserve existing records");
      res.status(409).json({
        error: error instanceof Error
          ? error.message
          : "Aynı kodla kayıt bulundu. Hiçbir kayıt değiştirilmedi.",
      });
      return;
    }
    req.log.error({ err: error, ownerId: access.ownerId }, "Production test data import failed; transaction rolled back");
    res.status(500).json({ error: "Test verisi eklenemedi. İşlem geri alındı; mevcut kayıtlar korundu." });
  }
});

router.get("/test-data/reset-preview", async (req, res): Promise<void> => {
  const access = await requireOwner(req, res);
  if (!access) return;
  try {
    const environment = environmentName();
    const counts = await getDeleteCounts(access.ownerId);
    const token = randomUUID();
    const expiresAt = Date.now() + TOKEN_TTL_MS;
    previewTokens.set(token, {
      ownerId: access.ownerId,
      actorId: access.actorId,
      companyId: access.companyId,
      environment,
      expiresAt,
      counts,
      inFlight: false,
    });
    while (previewTokens.size > 1000) {
      const oldestToken = previewTokens.keys().next().value;
      if (!oldestToken) break;
      previewTokens.delete(oldestToken);
    }
    for (const [key, value] of previewTokens) {
      if (value.expiresAt <= Date.now()) previewTokens.delete(key);
    }
    res.json(GetTestDataResetPreviewResponse.parse({
      environment,
      token,
      expiresAt: new Date(expiresAt).toISOString(),
      deleteCounts: counts,
      seedCounts: environment === "production" ? null : expectedTestDataCounts(),
      seedAvailable: environment !== "production" && access.companyId !== null,
      preserved: [
        "Şirket ve kullanıcı erişimleri",
        "Çalışanlar ve şubeler",
        "Cari kartları",
        "Depolar, iş merkezleri, vardiyalar ve mevcut istasyonlar",
        "Gmail bağlantısı, entegrasyonlar ve uygulama ayarları",
        "Daha önce işlenen Gmail e-posta kimlikleri (eski e-postaların yeniden sipariş oluşturmaması için)",
      ],
      warning:
        environment === "production"
          ? "Bu sıfırlama işlemi yalnızca mevcut şirket sahibinin kayıtlarını siler ve test verisi eklemez. Test paketini eklemek için aşağıdaki ayrı ekleme işlemini kullanın."
          : "Geliştirme veritabanındaki iş kayıtları ve stok geçmişi sıfırlanır; ardından sentetik test paketi aynı işlem içinde eklenir.",
    }));
  } catch (error) {
    req.log.error({ err: error }, "Test data reset preview failed");
    res.status(500).json({ error: "Silinecek kayıtlar hesaplanamadı." });
  }
});

router.post("/test-data/reset", async (req, res): Promise<void> => {
  const access = await requireOwner(req, res);
  if (!access) return;
  const parsedBody = ResetTestDataBody.safeParse(req.body);
  if (!parsedBody.success) {
    res.status(400).json({ error: "Sıfırlama isteği geçersiz." });
    return;
  }
  const { token, confirmation } = parsedBody.data;
  const preview = previewTokens.get(token);
  const environment = environmentName();
  const requiredConfirmation =
    environment === "production" ? "ÜRETİMİ TEMİZLE" : "TEST VERİSİYLE SIFIRLA";
  if (
    !preview ||
    preview.expiresAt <= Date.now() ||
    preview.ownerId !== access.ownerId ||
    preview.actorId !== access.actorId ||
    preview.companyId !== access.companyId ||
    preview.environment !== environment
  ) {
    if (preview?.expiresAt && preview.expiresAt <= Date.now()) previewTokens.delete(token);
    res.status(409).json({ error: "Önizleme süresi doldu. Yeni bir önizleme alın." });
    return;
  }
  if (preview.inFlight) {
    res.status(409).json({ error: "Bu sıfırlama isteği zaten işleniyor." });
    return;
  }
  if (confirmation !== requiredConfirmation) {
    res.status(400).json({ error: `Onay alanına “${requiredConfirmation}” yazın.` });
    return;
  }
  if (environment !== "production" && !access.companyId) {
    res.status(409).json({ error: "Test reçetelerini yüklemek için önce şirket kurulumu tamamlanmalıdır." });
    return;
  }

  preview.inFlight = true;
  try {
    const currentCounts = await getDeleteCounts(access.ownerId);
    if (JSON.stringify(currentCounts) !== JSON.stringify(preview.counts)) {
      preview.inFlight = false;
      previewTokens.delete(token);
      res.status(409).json({
        error: "Önizlemeden sonra kayıt sayısı değişti. İşlemi güvenli tutmak için yeni bir önizleme alın.",
      });
      return;
    }

    const response = ResetTestDataResponse.parse({
      environment,
      status: environment === "production" ? "cleared" : "reset_and_seeded",
      deleted: preview.counts,
      created: environment === "production" ? null : expectedTestDataCounts(),
      message:
        environment === "production"
          ? "Üretim veritabanı, oturum açan şirket sahibinin kapsamındaki kayıtlar için temizlendi. Test verisi eklenmedi."
          : "Geliştirme veritabanı temizlendi ve sentetik mamul, yarı mamul, hammadde, reçete ve operasyon verileri yüklendi.",
    });

    await db.transaction(async (tx) => {
      await deleteOwnerRecords(tx, access.ownerId);
      if (environment !== "production") {
        await seedSyntheticTestData(tx, access.ownerId, access.companyId!);
      }
    });
    previewTokens.delete(token);
    res.json(response);
  } catch (error) {
    preview.inFlight = false;
    req.log.error({ err: error }, "Test data reset failed; transaction rolled back");
    res.status(500).json({
      error: "Sıfırlama tamamlanamadı. İşlem geri alındı; yeni önizleme ile tekrar deneyin.",
    });
  }
});

export default router;
