import { and, asc, eq, inArray } from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  CreateProductionShiftBody,
  CreateProductionShiftResponse,
  CreateProductionStationBody,
  CreateProductionStationResponse,
  CreateMrpRecipeBody,
  CreateMrpRecipeResponse,
  CreateStationCapacityBody,
  CreateStationCapacityResponse,
  DeleteInventoryBalanceParams,
  DeleteProductionShiftParams,
  DeleteProductionStationParams,
  DeleteMrpRecipeParams,
  DeleteStationCapacityParams,
  GetInventoryBalancesResponse,
  GetMrpRecipeParams,
  GetMrpRecipeResponse,
  GetProductionConfigurationResponse,
  GetMrpRecipesResponse,
  SaveInventoryBalanceBody,
  SaveInventoryBalanceResponse,
  UpdateProductionShiftBody,
  UpdateProductionShiftParams,
  UpdateProductionShiftResponse,
  UpdateProductionStationBody,
  UpdateProductionStationParams,
  UpdateProductionStationResponse,
  UpdateMrpRecipeBody,
  UpdateMrpRecipeParams,
  UpdateMrpRecipeResponse,
  UpdateStationCapacityBody,
  UpdateStationCapacityParams,
  UpdateStationCapacityResponse,
} from "@workspace/api-zod";
import {
  db,
  inventoryBalancesTable,
  productionShiftsTable,
  productionStationsTable,
  mrpRecipeComponentsTable,
  mrpRecipeOperationsTable,
  mrpRecipesTable,
  stockCardsTable,
  stationCapacitiesTable,
} from "@workspace/db";
import { requireUser } from "../lib/requireUser";

const router: IRouter = Router();

function normalize(value: string) {
  return value.trim().toLocaleLowerCase("tr-TR");
}

function normalizeShiftCode(value: string) {
  return value.trim().toLocaleUpperCase("tr-TR");
}

function isUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const value = error as { code?: string; cause?: { code?: string } };
  return value.code === "23505" || value.cause?.code === "23505";
}

function serializeBalance(
  balance: typeof inventoryBalancesTable.$inferSelect,
) {
  return { ...balance, updatedAt: balance.updatedAt.toISOString() };
}

async function listRecipes(ownerId: string) {
  const recipes = await db
    .select()
    .from(mrpRecipesTable)
    .where(eq(mrpRecipesTable.ownerId, ownerId))
    .orderBy(asc(mrpRecipesTable.productName));

  return Promise.all(
    recipes.map(async (recipe) => {
      const [components, operations] = await Promise.all([
        db
          .select()
          .from(mrpRecipeComponentsTable)
          .where(eq(mrpRecipeComponentsTable.recipeId, recipe.id))
          .orderBy(asc(mrpRecipeComponentsTable.materialName)),
        db
          .select({
            id: mrpRecipeOperationsTable.id,
            sequence: mrpRecipeOperationsTable.sequence,
            name: mrpRecipeOperationsTable.name,
            stationId: mrpRecipeOperationsTable.stationId,
            stationName: productionStationsTable.name,
            setupMinutes: mrpRecipeOperationsTable.setupMinutes,
            runMinutesPerUnit: mrpRecipeOperationsTable.runMinutesPerUnit,
            wageRateType: mrpRecipeOperationsTable.wageRateType,
          })
          .from(mrpRecipeOperationsTable)
          .innerJoin(
            productionStationsTable,
            eq(mrpRecipeOperationsTable.stationId, productionStationsTable.id),
          )
          .where(eq(mrpRecipeOperationsTable.recipeId, recipe.id))
          .orderBy(asc(mrpRecipeOperationsTable.sequence)),
      ]);

      return {
        id: recipe.id,
        productName: recipe.productName,
        stockCardId: recipe.stockCardId,
        components,
        operations,
        updatedAt: recipe.updatedAt.toISOString(),
      };
    }),
  );
}

async function validateMrpRecipeMappings(
  ownerId: string,
  input: {
    productName: string;
    stockCardId?: string | null;
    components: Array<{
      materialName: string;
      unit: string;
      stockCardId?: string | null;
      subassemblyRecipeId?: string | null;
    }>;
  },
  currentRecipeId?: string,
): Promise<string | null> {
  if (!input.stockCardId) return "MRP reçetesi için ürün stok kartı seçin.";
  const [productCard] = await db
    .select({
      id: stockCardsTable.id,
      name: stockCardsTable.name,
    })
    .from(stockCardsTable)
    .where(and(
      eq(stockCardsTable.id, input.stockCardId),
      eq(stockCardsTable.ownerId, ownerId),
    ))
    .limit(1);
  if (!productCard) return "Ürün stok kartı hesabınıza ait olmalıdır.";
  if (normalize(input.productName) !== normalize(productCard.name)) {
    return `Ürün adı bağlı stok kartındaki "${productCard.name}" adıyla aynı olmalıdır.`;
  }

  const mappings = await db
    .select({ id: mrpRecipesTable.id })
    .from(mrpRecipesTable)
    .where(and(
      eq(mrpRecipesTable.ownerId, ownerId),
      eq(mrpRecipesTable.stockCardId, input.stockCardId),
    ));
  if (mappings.some((mapping) => mapping.id !== currentRecipeId)) {
    return "Bu stok kartı başka bir MRP reçetesine bağlı.";
  }

  const materialCardIds = [...new Set(input.components
    .filter((component) => !component.subassemblyRecipeId && component.stockCardId)
    .map((component) => component.stockCardId!))];
  const materialCards = materialCardIds.length
    ? await db
        .select({
          id: stockCardsTable.id,
          name: stockCardsTable.name,
          mainUnit: stockCardsTable.mainUnit,
        })
        .from(stockCardsTable)
        .where(and(
          eq(stockCardsTable.ownerId, ownerId),
          inArray(stockCardsTable.id, materialCardIds),
        ))
    : [];
  const materialCardById = new Map(materialCards.map((card) => [card.id, card]));
  for (const component of input.components) {
    if (component.subassemblyRecipeId) {
      if (component.stockCardId) {
        return "Yarı mamül satırında stok kartı yerine alt MRP reçetesini seçin.";
      }
      continue;
    }
    if (!component.stockCardId) {
      return `"${component.materialName}" için bir stok kartı seçin; MRP gerçek stok hareketlerini bu karttan okur.`;
    }
    const card = materialCardById.get(component.stockCardId);
    if (!card) return `"${component.materialName}" stok kartı hesabınıza ait olmalıdır.`;
    if (normalize(component.materialName) !== normalize(card.name)) {
      return `Malzeme adı bağlı stok kartındaki "${card.name}" adıyla aynı olmalıdır.`;
    }
    if (normalize(component.unit) !== normalize(card.mainUnit)) {
      return `"${card.name}" birimi stok kartındaki "${card.mainUnit}" ana birimiyle aynı olmalıdır.`;
    }
  }

  const references = input.components
    .filter((component) => component.subassemblyRecipeId)
    .map((component) => component.subassemblyRecipeId!);
  if (!references.length) return null;
  if (currentRecipeId && references.includes(currentRecipeId)) {
    return "Bir reçete kendi içinde yarı mamül olarak kullanılamaz.";
  }

  const targets = await db
    .select({
      id: mrpRecipesTable.id,
      productName: mrpRecipesTable.productName,
      stockCardId: mrpRecipesTable.stockCardId,
    })
    .from(mrpRecipesTable)
    .where(and(
      eq(mrpRecipesTable.ownerId, ownerId),
      inArray(mrpRecipesTable.id, references),
    ));
  const targetById = new Map(targets.map((target) => [target.id, target]));
  if (targetById.size !== new Set(references).size) return "Alt reçete hesabınıza ait olmalıdır.";

  const cards = new Map<string, { name: string; mainUnit: string }>();
  for (const target of targetById.values()) {
    if (!target.stockCardId) {
      return `${target.productName} reçetesine bir stok kartı bağlayın; alt reçete olarak kullanılabilmesi için bu eşleştirme gereklidir.`;
    }
    const [card] = await db
      .select({ name: stockCardsTable.name, mainUnit: stockCardsTable.mainUnit })
      .from(stockCardsTable)
      .where(and(
        eq(stockCardsTable.id, target.stockCardId),
        eq(stockCardsTable.ownerId, ownerId),
      ))
      .limit(1);
    if (!card) return `${target.productName} reçetesinin stok kartı bulunamadı.`;
    cards.set(target.id, card);
  }

  for (const component of input.components) {
    const recipeId = component.subassemblyRecipeId;
    if (!recipeId) continue;
    const target = targetById.get(recipeId);
    if (!target) return "Alt reçete hesabınıza ait olmalıdır.";
    const card = cards.get(recipeId)!;
    if (normalize(component.materialName) !== normalize(target.productName)) {
      return `Yarı mamül malzeme adı "${target.productName}" olmalıdır.`;
    }
    if (normalize(component.unit) !== normalize(card.mainUnit)) {
      return `Yarı mamül birimi stok kartındaki "${card.mainUnit}" ana birimiyle aynı olmalıdır.`;
    }
  }

  if (currentRecipeId) {
    const ownerRecipes = await db
      .select({ id: mrpRecipesTable.id })
      .from(mrpRecipesTable)
      .where(eq(mrpRecipesTable.ownerId, ownerId));
    const ownerRecipeIds = ownerRecipes.map((recipe) => recipe.id);
    const existingComponents = await db
      .select({
        recipeId: mrpRecipeComponentsTable.recipeId,
        subassemblyRecipeId: mrpRecipeComponentsTable.subassemblyRecipeId,
      })
      .from(mrpRecipeComponentsTable)
      .where(ownerRecipeIds.length
        ? inArray(mrpRecipeComponentsTable.recipeId, ownerRecipeIds)
        : undefined);
    const graph = new Map<string, string[]>();
    for (const component of existingComponents) {
      if (!component.subassemblyRecipeId || component.recipeId === currentRecipeId) continue;
      const links = graph.get(component.recipeId) ?? [];
      links.push(component.subassemblyRecipeId);
      graph.set(component.recipeId, links);
    }
    graph.set(currentRecipeId, references);
    const active = new Set<string>();
    const complete = new Set<string>();
    const hasCycle = (recipeId: string): boolean => {
      if (active.has(recipeId)) return true;
      if (complete.has(recipeId)) return false;
      active.add(recipeId);
      for (const childId of graph.get(recipeId) ?? []) {
        if (hasCycle(childId)) return true;
      }
      active.delete(recipeId);
      complete.add(recipeId);
      return false;
    };
    if ([...graph.keys()].some((recipeId) => hasCycle(recipeId))) {
      return "Yarı mamül reçeteleri arasında döngü oluşamaz.";
    }
  }

  return null;
}

async function validateRecipeReferences(
  ownerId: string,
  operations: Array<{ stationId: string }>,
): Promise<string | null> {
  const stationIds = [...new Set(operations.map((operation) => operation.stationId))];
  const stations = stationIds.length
    ? await db
        .select({ id: productionStationsTable.id, active: productionStationsTable.active })
        .from(productionStationsTable)
        .where(
          and(
            eq(productionStationsTable.ownerId, ownerId),
            eq(productionStationsTable.active, true),
          ),
        )
    : [];
  const available = new Set(stations.map((station) => station.id));
  const missing = stationIds.find((stationId) => !available.has(stationId));
  return missing
    ? "Reçetedeki her operasyon için hesabınıza ait aktif bir istasyon seçin."
    : null;
}

function checkRecipeDuplicates(input: {
  components: Array<{ materialName: string; unit: string }>;
  operations: Array<{ sequence: number }>;
}): string | null {
  const componentKeys = input.components.map(
    (component) => `${normalize(component.materialName)}|${normalize(component.unit)}`,
  );
  if (new Set(componentKeys).size !== componentKeys.length) {
    return "Aynı malzeme ve birim reçeteye birden fazla kez eklenemez.";
  }
  const sequences = input.operations.map((operation) => operation.sequence);
  if (new Set(sequences).size !== sequences.length) {
    return "Operasyon sıra numaraları birbirinden farklı olmalıdır.";
  }
  return null;
}

function timeToMinutes(time: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

function validateShift(input: {
  startTime: string;
  endTime: string;
  breakMinutes: number;
  workingDays: string[];
}): string | null {
  const start = timeToMinutes(input.startTime);
  const end = timeToMinutes(input.endTime);
  if (start === null || end === null) return "Vardiya saatleri 00:00–23:59 biçiminde olmalıdır.";
  const duration = (end - start + 1440) % 1440 || 1440;
  if (input.breakMinutes >= duration) {
    return "Mola süresi vardiya süresinden kısa olmalıdır.";
  }
  if (!input.workingDays.length) return "En az bir çalışma günü seçin.";
  return null;
}

async function getCapacityRows(ownerId: string) {
  const rows = await db
    .select({
      id: stationCapacitiesTable.id,
      stationId: stationCapacitiesTable.stationId,
      shiftId: stationCapacitiesTable.shiftId,
      availableMinutesPerDay: stationCapacitiesTable.availableMinutesPerDay,
      stationName: productionStationsTable.name,
      shiftName: productionShiftsTable.name,
    })
    .from(stationCapacitiesTable)
    .innerJoin(
      productionStationsTable,
      eq(stationCapacitiesTable.stationId, productionStationsTable.id),
    )
    .innerJoin(
      productionShiftsTable,
      eq(stationCapacitiesTable.shiftId, productionShiftsTable.id),
    )
    .where(eq(stationCapacitiesTable.ownerId, ownerId))
    .orderBy(asc(productionStationsTable.name), asc(productionShiftsTable.name));

  return rows;
}

router.get("/mrp-recipes", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const recipes = await listRecipes(userId);
  res.json(GetMrpRecipesResponse.parse(recipes));
});

router.get("/mrp-recipes/:id", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const params = GetMrpRecipeParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const recipe = (await listRecipes(userId)).find((item) => item.id === params.data.id);
  if (!recipe) {
    res.status(404).json({ error: "Reçete bulunamadı." });
    return;
  }
  res.json(GetMrpRecipeResponse.parse(recipe));
});

router.post("/mrp-recipes", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const input = CreateMrpRecipeBody.safeParse(req.body);
  if (!input.success) {
    res.status(400).json({ error: input.error.message });
    return;
  }
  const duplicateIssue = checkRecipeDuplicates(input.data);
  const referenceIssue = await validateRecipeReferences(userId, input.data.operations);
  const mappingIssue = await validateMrpRecipeMappings(userId, input.data);
  if (duplicateIssue || referenceIssue || mappingIssue) {
    res.status(400).json({ error: duplicateIssue ?? referenceIssue ?? mappingIssue });
    return;
  }

  const productName = input.data.productName.trim();
  const existingProducts = await db
    .select({ productName: mrpRecipesTable.productName })
    .from(mrpRecipesTable)
    .where(eq(mrpRecipesTable.ownerId, userId));
  if (existingProducts.some((recipe) => normalize(recipe.productName) === normalize(productName))) {
    res.status(409).json({ error: "Bu ürün için zaten bir reçete var." });
    return;
  }

  const recipeId = await db.transaction(async (tx) => {
    const [recipe] = await tx
      .insert(mrpRecipesTable)
      .values({
        ownerId: userId,
        productName,
        stockCardId: input.data.stockCardId ?? null,
      })
      .returning({ id: mrpRecipesTable.id });
    await tx.insert(mrpRecipeComponentsTable).values(
      input.data.components.map((component) => ({
        recipeId: recipe.id,
        subassemblyRecipeId: component.subassemblyRecipeId ?? null,
        stockCardId: component.stockCardId ?? null,
        materialName: component.materialName.trim(),
        unit: component.unit.trim(),
        quantityPerUnit: component.quantityPerUnit,
        scrapPercent: component.scrapPercent,
      })),
    );
    await tx.insert(mrpRecipeOperationsTable).values(
      input.data.operations.map((operation) => ({
        recipeId: recipe.id,
        sequence: operation.sequence,
        name: operation.name.trim(),
        stationId: operation.stationId,
        setupMinutes: operation.setupMinutes,
        runMinutesPerUnit: operation.runMinutesPerUnit,
        wageRateType: operation.wageRateType,
      })),
    );
    return recipe.id;
  });

  const created = (await listRecipes(userId)).find((recipe) => recipe.id === recipeId);
  res.status(201).json(CreateMrpRecipeResponse.parse(created));
});

router.patch("/mrp-recipes/:id", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const params = UpdateMrpRecipeParams.safeParse(req.params);
  const input = UpdateMrpRecipeBody.safeParse(req.body);
  if (!params.success || !input.success) {
    const message = params.success
      ? input.success
        ? "Geçersiz istek."
        : input.error.message
      : params.error.message;
    res.status(400).json({ error: message });
    return;
  }
  const duplicateIssue = checkRecipeDuplicates(input.data);
  const referenceIssue = await validateRecipeReferences(userId, input.data.operations);
  const mappingIssue = await validateMrpRecipeMappings(
    userId,
    input.data,
    params.data.id,
  );
  if (duplicateIssue || referenceIssue || mappingIssue) {
    res.status(400).json({ error: duplicateIssue ?? referenceIssue ?? mappingIssue });
    return;
  }
  const [existing] = await db
    .select({ id: mrpRecipesTable.id })
    .from(mrpRecipesTable)
    .where(and(eq(mrpRecipesTable.id, params.data.id), eq(mrpRecipesTable.ownerId, userId)))
    .limit(1);
  if (!existing) {
    res.status(404).json({ error: "Reçete bulunamadı." });
    return;
  }
  const productName = input.data.productName.trim();
  const duplicateProduct = await db
    .select({ id: mrpRecipesTable.id, productName: mrpRecipesTable.productName })
    .from(mrpRecipesTable)
    .where(eq(mrpRecipesTable.ownerId, userId));
  if (
    duplicateProduct.some(
      (recipe) =>
        recipe.id !== existing.id &&
        normalize(recipe.productName) === normalize(productName),
    )
  ) {
    res.status(409).json({ error: "Bu ürün için zaten bir reçete var." });
    return;
  }

  await db.transaction(async (tx) => {
    await tx
      .update(mrpRecipesTable)
      .set({
        productName,
        stockCardId: input.data.stockCardId ?? null,
        updatedAt: new Date(),
      })
      .where(and(eq(mrpRecipesTable.id, existing.id), eq(mrpRecipesTable.ownerId, userId)));
    await tx.delete(mrpRecipeComponentsTable).where(eq(mrpRecipeComponentsTable.recipeId, existing.id));
    await tx.delete(mrpRecipeOperationsTable).where(eq(mrpRecipeOperationsTable.recipeId, existing.id));
    await tx.insert(mrpRecipeComponentsTable).values(
      input.data.components.map((component) => ({
        recipeId: existing.id,
        subassemblyRecipeId: component.subassemblyRecipeId ?? null,
        stockCardId: component.stockCardId ?? null,
        materialName: component.materialName.trim(),
        unit: component.unit.trim(),
        quantityPerUnit: component.quantityPerUnit,
        scrapPercent: component.scrapPercent,
      })),
    );
    await tx.insert(mrpRecipeOperationsTable).values(
      input.data.operations.map((operation) => ({
        recipeId: existing.id,
        sequence: operation.sequence,
        name: operation.name.trim(),
        stationId: operation.stationId,
        setupMinutes: operation.setupMinutes,
        runMinutesPerUnit: operation.runMinutesPerUnit,
        wageRateType: operation.wageRateType,
      })),
    );
  });

  const updated = (await listRecipes(userId)).find((recipe) => recipe.id === existing.id);
  res.json(UpdateMrpRecipeResponse.parse(updated));
});

router.delete("/mrp-recipes/:id", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const params = DeleteMrpRecipeParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const [usedAsSubassembly] = await db
    .select({ id: mrpRecipeComponentsTable.id })
    .from(mrpRecipeComponentsTable)
    .where(eq(mrpRecipeComponentsTable.subassemblyRecipeId, params.data.id))
    .limit(1);
  if (usedAsSubassembly) {
    res.status(409).json({ error: "Bu reçete başka bir ürünün yarı mamülü olarak kullanılıyor; önce o bağlantıyı kaldırın." });
    return;
  }
  const [deleted] = await db
    .delete(mrpRecipesTable)
    .where(and(eq(mrpRecipesTable.id, params.data.id), eq(mrpRecipesTable.ownerId, userId)))
    .returning({ id: mrpRecipesTable.id });
  if (!deleted) {
    res.status(404).json({ error: "Reçete bulunamadı." });
    return;
  }
  res.status(204).send();
});

router.get("/production-configuration", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const [stations, shifts, capacities] = await Promise.all([
    db
      .select()
      .from(productionStationsTable)
      .where(eq(productionStationsTable.ownerId, userId))
      .orderBy(asc(productionStationsTable.name)),
    db
      .select()
      .from(productionShiftsTable)
      .where(eq(productionShiftsTable.ownerId, userId))
      .orderBy(asc(productionShiftsTable.name)),
    getCapacityRows(userId),
  ]);
  res.json(GetProductionConfigurationResponse.parse({ stations, shifts, capacities }));
});

router.post("/production-stations", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const input = CreateProductionStationBody.safeParse(req.body);
  if (!input.success) {
    res.status(400).json({ error: input.error.message });
    return;
  }
  const stationRows = await db
    .select({ code: productionStationsTable.code })
    .from(productionStationsTable)
    .where(eq(productionStationsTable.ownerId, userId));
  if (stationRows.some((station) => normalize(station.code) === normalize(input.data.code))) {
    res.status(409).json({ error: "Bu istasyon kodu zaten kullanılıyor." });
    return;
  }
  const [station] = await db
    .insert(productionStationsTable)
    .values({
      ownerId: userId,
      code: input.data.code.trim(),
      name: input.data.name.trim(),
      description: input.data.description?.trim() || null,
      active: input.data.active,
    })
    .returning();
  res.status(201).json(CreateProductionStationResponse.parse(station));
});

router.patch("/production-stations/:id", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const params = UpdateProductionStationParams.safeParse(req.params);
  const input = UpdateProductionStationBody.safeParse(req.body);
  if (!params.success || !input.success) {
    const message = params.success
      ? input.success
        ? "Geçersiz istek."
        : input.error.message
      : params.error.message;
    res.status(400).json({ error: message });
    return;
  }
  const stationRows = await db
    .select({ id: productionStationsTable.id, code: productionStationsTable.code })
    .from(productionStationsTable)
    .where(eq(productionStationsTable.ownerId, userId));
  if (
    input.data.code !== undefined &&
    stationRows.some(
      (station) =>
        station.id !== params.data.id &&
        normalize(station.code) === normalize(input.data.code ?? ""),
    )
  ) {
    res.status(409).json({ error: "Bu istasyon kodu zaten kullanılıyor." });
    return;
  }
  const update: Partial<typeof productionStationsTable.$inferInsert> = { updatedAt: new Date() };
  if (input.data.code !== undefined) update.code = input.data.code.trim();
  if (input.data.name !== undefined) update.name = input.data.name.trim();
  if (input.data.description !== undefined) update.description = input.data.description?.trim() || null;
  if (input.data.active !== undefined) update.active = input.data.active;
  const [station] = await db
    .update(productionStationsTable)
    .set(update)
    .where(and(eq(productionStationsTable.id, params.data.id), eq(productionStationsTable.ownerId, userId)))
    .returning();
  if (!station) {
    res.status(404).json({ error: "İstasyon bulunamadı." });
    return;
  }
  res.json(UpdateProductionStationResponse.parse(station));
});

router.delete("/production-stations/:id", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const params = DeleteProductionStationParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const [referenced] = await db
    .select({ id: mrpRecipeOperationsTable.id })
    .from(mrpRecipeOperationsTable)
    .innerJoin(mrpRecipesTable, eq(mrpRecipeOperationsTable.recipeId, mrpRecipesTable.id))
    .where(and(eq(mrpRecipeOperationsTable.stationId, params.data.id), eq(mrpRecipesTable.ownerId, userId)))
    .limit(1);
  if (referenced) {
    res.status(409).json({ error: "Bu istasyon bir reçete operasyonunda kullanılıyor." });
    return;
  }
  const [capacityReference] = await db
    .select({ id: stationCapacitiesTable.id })
    .from(stationCapacitiesTable)
    .where(
      and(
        eq(stationCapacitiesTable.stationId, params.data.id),
        eq(stationCapacitiesTable.ownerId, userId),
      ),
    )
    .limit(1);
  if (capacityReference) {
    res.status(409).json({ error: "Bu istasyon bir kapasite tanımında kullanılıyor." });
    return;
  }
  const [deleted] = await db
    .delete(productionStationsTable)
    .where(and(eq(productionStationsTable.id, params.data.id), eq(productionStationsTable.ownerId, userId)))
    .returning({ id: productionStationsTable.id });
  if (!deleted) {
    res.status(404).json({ error: "İstasyon bulunamadı." });
    return;
  }
  res.status(204).send();
});

router.post("/production-shifts", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const input = CreateProductionShiftBody.safeParse(req.body);
  if (!input.success) {
    res.status(400).json({ error: input.error.message });
    return;
  }
  const code = normalizeShiftCode(input.data.code);
  const existingShifts = await db
    .select({ name: productionShiftsTable.name, code: productionShiftsTable.code })
    .from(productionShiftsTable)
    .where(eq(productionShiftsTable.ownerId, userId));
  if (existingShifts.some((shift) => normalize(shift.name) === normalize(input.data.name))) {
    res.status(409).json({ error: "Bu vardiya adı zaten kullanılıyor." });
    return;
  }
  if (existingShifts.some((shift) => shift.code === code)) {
    res.status(409).json({ error: "Bu vardiya kodu zaten kullanılıyor." });
    return;
  }
  const issue = validateShift(input.data);
  if (issue) {
    res.status(400).json({ error: issue });
    return;
  }
  try {
    const [shift] = await db
      .insert(productionShiftsTable)
      .values({ ownerId: userId, ...input.data, code, name: input.data.name.trim() })
      .returning();
    res.status(201).json(CreateProductionShiftResponse.parse(shift));
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    res.status(409).json({ error: "Bu vardiya adı veya kodu zaten kullanılıyor." });
  }
});

router.patch("/production-shifts/:id", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const params = UpdateProductionShiftParams.safeParse(req.params);
  const input = UpdateProductionShiftBody.safeParse(req.body);
  if (!params.success || !input.success) {
    const message = params.success
      ? input.success
        ? "Geçersiz istek."
        : input.error.message
      : params.error.message;
    res.status(400).json({ error: message });
    return;
  }
  const code = normalizeShiftCode(input.data.code);
  const existingShifts = await db
    .select({ id: productionShiftsTable.id, name: productionShiftsTable.name, code: productionShiftsTable.code })
    .from(productionShiftsTable)
    .where(eq(productionShiftsTable.ownerId, userId));
  if (
    existingShifts.some(
      (shift) =>
        shift.id !== params.data.id &&
        normalize(shift.name) === normalize(input.data.name),
    )
  ) {
    res.status(409).json({ error: "Bu vardiya adı zaten kullanılıyor." });
    return;
  }
  if (existingShifts.some((shift) => shift.id !== params.data.id && shift.code === code)) {
    res.status(409).json({ error: "Bu vardiya kodu zaten kullanılıyor." });
    return;
  }
  const issue = validateShift(input.data);
  if (issue) {
    res.status(400).json({ error: issue });
    return;
  }
  let shift: typeof productionShiftsTable.$inferSelect | undefined;
  try {
    [shift] = await db
      .update(productionShiftsTable)
      .set({ ...input.data, code, name: input.data.name.trim(), updatedAt: new Date() })
      .where(and(eq(productionShiftsTable.id, params.data.id), eq(productionShiftsTable.ownerId, userId)))
      .returning();
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    res.status(409).json({ error: "Bu vardiya adı veya kodu zaten kullanılıyor." });
    return;
  }
  if (!shift) {
    res.status(404).json({ error: "Vardiya bulunamadı." });
    return;
  }
  res.json(UpdateProductionShiftResponse.parse(shift));
});

router.delete("/production-shifts/:id", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const params = DeleteProductionShiftParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const [capacityReference] = await db
    .select({ id: stationCapacitiesTable.id })
    .from(stationCapacitiesTable)
    .where(
      and(
        eq(stationCapacitiesTable.shiftId, params.data.id),
        eq(stationCapacitiesTable.ownerId, userId),
      ),
    )
    .limit(1);
  if (capacityReference) {
    res.status(409).json({ error: "Bu vardiya bir kapasite tanımında kullanılıyor." });
    return;
  }
  const [deleted] = await db
    .delete(productionShiftsTable)
    .where(and(eq(productionShiftsTable.id, params.data.id), eq(productionShiftsTable.ownerId, userId)))
    .returning({ id: productionShiftsTable.id });
  if (!deleted) {
    res.status(404).json({ error: "Vardiya bulunamadı." });
    return;
  }
  res.status(204).send();
});

async function validateCapacityReferences(
  ownerId: string,
  stationId: string,
  shiftId: string,
): Promise<boolean> {
  const [station, shift] = await Promise.all([
    db
      .select({ id: productionStationsTable.id })
      .from(productionStationsTable)
      .where(and(eq(productionStationsTable.id, stationId), eq(productionStationsTable.ownerId, ownerId)))
      .limit(1),
    db
      .select({ id: productionShiftsTable.id })
      .from(productionShiftsTable)
      .where(and(eq(productionShiftsTable.id, shiftId), eq(productionShiftsTable.ownerId, ownerId)))
      .limit(1),
  ]);
  return Boolean(station[0] && shift[0]);
}

router.post("/station-capacities", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const input = CreateStationCapacityBody.safeParse(req.body);
  if (!input.success) {
    res.status(400).json({ error: input.error.message });
    return;
  }
  if (!(await validateCapacityReferences(userId, input.data.stationId, input.data.shiftId))) {
    res.status(400).json({ error: "İstasyon ve vardiya hesabınıza ait olmalıdır." });
    return;
  }
  const [existingCapacity] = await db
    .select({ id: stationCapacitiesTable.id })
    .from(stationCapacitiesTable)
    .where(
      and(
        eq(stationCapacitiesTable.ownerId, userId),
        eq(stationCapacitiesTable.stationId, input.data.stationId),
        eq(stationCapacitiesTable.shiftId, input.data.shiftId),
      ),
    )
    .limit(1);
  if (existingCapacity) {
    res.status(409).json({ error: "Bu istasyon ve vardiya için kapasite zaten tanımlı." });
    return;
  }
  const [capacity] = await db
    .insert(stationCapacitiesTable)
    .values({ ownerId: userId, ...input.data })
    .returning({ id: stationCapacitiesTable.id });
  const result = (await getCapacityRows(userId)).find((row) => row.id === capacity.id);
  res.status(201).json(CreateStationCapacityResponse.parse(result));
});

router.patch("/station-capacities/:id", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const params = UpdateStationCapacityParams.safeParse(req.params);
  const input = UpdateStationCapacityBody.safeParse(req.body);
  if (!params.success || !input.success) {
    const message = params.success
      ? input.success
        ? "Geçersiz istek."
        : input.error.message
      : params.error.message;
    res.status(400).json({ error: message });
    return;
  }
  const [capacity] = await db
    .update(stationCapacitiesTable)
    .set({ ...input.data, updatedAt: new Date() })
    .where(and(eq(stationCapacitiesTable.id, params.data.id), eq(stationCapacitiesTable.ownerId, userId)))
    .returning({ id: stationCapacitiesTable.id });
  if (!capacity) {
    res.status(404).json({ error: "Kapasite tanımı bulunamadı." });
    return;
  }
  const result = (await getCapacityRows(userId)).find((row) => row.id === capacity.id);
  res.json(UpdateStationCapacityResponse.parse(result));
});

router.delete("/station-capacities/:id", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const params = DeleteStationCapacityParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const [deleted] = await db
    .delete(stationCapacitiesTable)
    .where(and(eq(stationCapacitiesTable.id, params.data.id), eq(stationCapacitiesTable.ownerId, userId)))
    .returning({ id: stationCapacitiesTable.id });
  if (!deleted) {
    res.status(404).json({ error: "Kapasite tanımı bulunamadı." });
    return;
  }
  res.status(204).send();
});

router.get("/inventory-balances", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const balances = await db
    .select()
    .from(inventoryBalancesTable)
    .where(eq(inventoryBalancesTable.ownerId, userId))
    .orderBy(asc(inventoryBalancesTable.materialName), asc(inventoryBalancesTable.unit));
  res.json(GetInventoryBalancesResponse.parse(balances.map(serializeBalance)));
});

router.put("/inventory-balances", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const input = SaveInventoryBalanceBody.safeParse(req.body);
  if (!input.success) {
    res.status(400).json({ error: input.error.message });
    return;
  }
  const materialName = input.data.materialName.trim();
  const unit = input.data.unit.trim();
  const balanceRows = await db
    .select({
      id: inventoryBalancesTable.id,
      materialName: inventoryBalancesTable.materialName,
      unit: inventoryBalancesTable.unit,
    })
    .from(inventoryBalancesTable)
    .where(eq(inventoryBalancesTable.ownerId, userId));
  const match = balanceRows.find(
    (balance) =>
      normalize(balance.materialName) === normalize(materialName) &&
      normalize(balance.unit) === normalize(unit),
  );
  const [balance] = match
    ? await db
        .update(inventoryBalancesTable)
        .set({ materialName, unit, quantityOnHand: input.data.quantityOnHand, updatedAt: new Date() })
        .where(and(eq(inventoryBalancesTable.id, match.id), eq(inventoryBalancesTable.ownerId, userId)))
        .returning()
    : await db
        .insert(inventoryBalancesTable)
        .values({ ownerId: userId, materialName, unit, quantityOnHand: input.data.quantityOnHand })
        .returning();
  res.json(SaveInventoryBalanceResponse.parse(serializeBalance(balance)));
});

router.delete("/inventory-balances/:id", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const params = DeleteInventoryBalanceParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const [deleted] = await db
    .delete(inventoryBalancesTable)
    .where(and(eq(inventoryBalancesTable.id, params.data.id), eq(inventoryBalancesTable.ownerId, userId)))
    .returning({ id: inventoryBalancesTable.id });
  if (!deleted) {
    res.status(404).json({ error: "Stok bakiyesi bulunamadı." });
    return;
  }
  res.status(204).send();
});

export default router;