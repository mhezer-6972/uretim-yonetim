import {
  and,
  asc,
  count,
  desc,
  eq,
  ilike,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  CreateRecipeBody,
  CreateRecipeResponse,
  DeleteRecipeParams,
  GetRecipeParams,
  GetRecipeResponse,
  GetRecipesQueryParams,
  GetRecipesResponse,
  GetRecipeTreeParams,
  GetRecipeTreeResponse,
  UpdateRecipeBody,
  UpdateRecipeParams,
  UpdateRecipeResponse,
} from "@workspace/api-zod";
import type {
  RecipeComponentInput,
  RecipeComponentUpdateInput,
  RecipeInput,
  RecipeOperationInput,
  RecipeSummary,
  RecipeTreeComponent,
  RecipeUpdate,
} from "@workspace/api-zod";
import {
  db,
  recipeComponentsTable,
  recipeOperationsTable,
  recipesTable,
  stockCardsTable,
  workOrdersTable,
  companiesTable,
  operationDefinitionsTable,
  workCentersTable,
} from "@workspace/db";
import {
  requireProductionPermission,
  resolveProductionAccess,
} from "../lib/productionAccess";
import { introducesRecipeCycle } from "../lib/recipe-graph";

const router: IRouter = Router();

type NormalizedComponent = {
  kind: "material" | "subassembly";
  materialName: string | null;
  childRecipeId: string | null;
  stockCardId: string | null;
  quantityPerBatch: number;
  unit: string;
  wastePercent: number;
  unitCost: number;
};

class RecipeInputError extends Error {}
class RecipeReferenceConflict extends Error {}
type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

function requireRecipeOwner(
  isOwnerOrCompanyAdmin: boolean,
  res: Parameters<Parameters<IRouter["post"]>[1]>[1],
): boolean {
  // Recipes are shared by the company. Only the owner and the explicitly
  // full-access employee role can change definitions used across branches.
  if (isOwnerOrCompanyAdmin) return true;
  res.status(403).json({
    error: "Reçeteler şirket genelinde paylaşıldığından yalnızca firma sahibi veya Yönetici tarafından değiştirilebilir.",
  });
  return false;
}

function getDatabaseErrorCode(error: unknown): string | null {
  if (typeof error !== "object" || error === null || !("code" in error)) {
    return null;
  }
  return typeof error.code === "string" ? error.code : null;
}

function handleRecipeWriteError(
  error: unknown,
  res: Parameters<Parameters<IRouter["post"]>[1]>[1],
  next: Parameters<Parameters<IRouter["post"]>[1]>[2],
  conflictMessage: string,
): void {
  if (error instanceof RecipeInputError) {
    res.status(400).json({ error: error.message });
    return;
  }
  if (error instanceof RecipeReferenceConflict) {
    res.status(409).json({ error: error.message });
    return;
  }

  const code = getDatabaseErrorCode(error);
  if (code === "23505") {
    res.status(409).json({ error: conflictMessage });
    return;
  }
  if (code === "23503") {
    res.status(400).json({ error: "Bağlı alt reçete bulunamadı." });
    return;
  }

  next(error);
}

function nonblank(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

async function normalizeComponents(
  components: Array<RecipeComponentInput | RecipeComponentUpdateInput>,
  ownerId: string,
  requireStockCards: boolean,
): Promise<NormalizedComponent[]> {
  return Promise.all(components.map(async (component, index) => {
    const materialName =
      component.kind === "material" && "materialName" in component
        ? nonblank(component.materialName)
        : null;
    const childRecipeId =
      component.kind === "subassembly"
        ? nonblank(component.childRecipeId)
        : null;
    const stockCardId =
      component.kind === "material"
        ? nonblank(component.stockCardId)
        : null;
    const unit = nonblank(component.unit);
    if (requireStockCards && component.kind === "material" && !stockCardId) {
      throw new RecipeInputError(
        `Bileşen ${index + 1}: yeni reçetelerde malzeme stok kartı zorunludur.`,
      );
    }

    if (!unit && !stockCardId) {
      throw new RecipeInputError(`Bileşen ${index + 1}: birim boş olamaz.`);
    }

    if (
      component.kind === "material" &&
      (materialName || stockCardId) &&
      !childRecipeId
    ) {
      let resolvedName = materialName;
      let resolvedUnit = unit;
      if (stockCardId) {
        const [card] = await db.select({
          id: stockCardsTable.id,
          name: stockCardsTable.name,
          mainUnit: stockCardsTable.mainUnit,
        }).from(stockCardsTable).where(and(
          eq(stockCardsTable.id, stockCardId),
          eq(stockCardsTable.ownerId, ownerId),
        )).limit(1);
        if (!card) {
          throw new RecipeInputError("Bağlı stok kartı bulunamadı veya bu kullanıcıya ait değil.");
        }
        resolvedName = card.name;
        resolvedUnit = card.mainUnit;
      }
      return {
        kind: "material",
        materialName: resolvedName,
        childRecipeId: null,
        stockCardId,
        quantityPerBatch: component.quantityPerBatch,
        unit: resolvedUnit!,
        wastePercent: component.wastePercent,
        unitCost: component.unitCost,
      };
    }

    if (
      component.kind === "subassembly" &&
      !materialName &&
      !stockCardId &&
      childRecipeId
    ) {
      return {
        kind: "subassembly",
        materialName: null,
        childRecipeId,
        stockCardId: null,
        quantityPerBatch: component.quantityPerBatch,
        unit: unit!,
        wastePercent: component.wastePercent,
        unitCost: component.unitCost,
      };
    }

    throw new RecipeInputError(
      `Bileşen ${index + 1}: ham madde için yalnızca bir malzeme adı, alt reçete için yalnızca bir alt reçete seçilmelidir.`,
    );
  }));
}

function normalizeOperations(
  operations: RecipeOperationInput[],
): Array<{
  name: string;
  station: string | null;
  workCenterId: string | null;
  operationDefinitionId: string | null;
  notes: string | null;
  setupMinutes: number;
  runMinutes: number;
}> {
  return operations.map((operation, index) => {
    const name = nonblank(operation.name);
    if (!name) {
      throw new RecipeInputError(
        `Operasyon ${index + 1}: ad boş olamaz.`,
      );
    }

    return {
      name,
      station: nonblank(operation.station),
      workCenterId: nonblank(operation.workCenterId),
      operationDefinitionId: nonblank(operation.operationDefinitionId),
      notes: operation.notes?.trim() || null,
      setupMinutes: operation.setupMinutes,
      runMinutes: operation.runMinutes,
    };
  });
}

async function validateOperationCatalogLinks(
  tx: Transaction,
  ownerId: string,
  operations: Array<{
    workCenterId: string | null;
    operationDefinitionId: string | null;
  }>,
  companyId: string | null = null,
): Promise<void> {
  for (const [index, operation] of operations.entries()) {
    let relatedCompanyId = companyId;
    if (operation.workCenterId) {
      const [workCenter] = await tx
        .select({ companyId: workCentersTable.companyId })
        .from(workCentersTable)
        .where(and(
          eq(workCentersTable.id, operation.workCenterId),
          eq(workCentersTable.ownerId, ownerId),
        ))
        .limit(1);
      if (!workCenter) {
        throw new RecipeInputError(
          `Operasyon ${index + 1}: bağlı iş merkezi bulunamadı veya bu kullanıcıya ait değil.`,
        );
      }
      const [workCenterCompany] = await tx
        .select({ id: companiesTable.id })
        .from(companiesTable)
        .where(and(
          eq(companiesTable.id, workCenter.companyId),
          eq(companiesTable.ownerId, ownerId),
        ))
        .limit(1);
      if (!workCenterCompany) {
        throw new RecipeInputError(
          `Operasyon ${index + 1}: iş merkezinin firması bulunamadı veya bu kullanıcıya ait değil.`,
        );
      }
      if (relatedCompanyId && relatedCompanyId !== workCenter.companyId) {
        throw new RecipeInputError(
          `Operasyon ${index + 1}: iş merkezi reçetenin firmasıyla eşleşmiyor.`,
        );
      }
      relatedCompanyId ??= workCenter.companyId;
    }
    if (operation.operationDefinitionId) {
      const [definition] = await tx
        .select({ companyId: operationDefinitionsTable.companyId })
        .from(operationDefinitionsTable)
        .where(and(
          eq(operationDefinitionsTable.id, operation.operationDefinitionId),
          eq(operationDefinitionsTable.ownerId, ownerId),
        ))
        .limit(1);
      if (!definition) {
        throw new RecipeInputError(
          `Operasyon ${index + 1}: operasyon tanımı bulunamadı veya bu kullanıcıya ait değil.`,
        );
      }
      const [definitionCompany] = await tx
        .select({ id: companiesTable.id })
        .from(companiesTable)
        .where(and(
          eq(companiesTable.id, definition.companyId),
          eq(companiesTable.ownerId, ownerId),
        ))
        .limit(1);
      if (!definitionCompany) {
        throw new RecipeInputError(
          `Operasyon ${index + 1}: operasyon tanımının firması bulunamadı veya bu kullanıcıya ait değil.`,
        );
      }
      if (relatedCompanyId && relatedCompanyId !== definition.companyId) {
        throw new RecipeInputError(
          `Operasyon ${index + 1}: operasyon tanımı farklı bir firmaya ait.`,
        );
      }
    }
  }
}

function normalizeRecipeScalars(
  input: RecipeInput | RecipeUpdate,
): Partial<typeof recipesTable.$inferInsert> {
  const normalized: Partial<typeof recipesTable.$inferInsert> = {};

  for (const field of ["code", "name", "productName", "unit"] as const) {
    const value = input[field];
    if (value === undefined) continue;
    const trimmed = nonblank(value);
    if (!trimmed) {
      throw new RecipeInputError(
        `${field === "code" ? "Reçete kodu" : field === "name" ? "Reçete adı" : field === "productName" ? "Ürün adı" : "Birim"} boş olamaz.`,
      );
    }
    normalized[field] = trimmed;
  }
  if (input.stockCardId !== undefined) {
    normalized.stockCardId = input.stockCardId ?? null;
  }

  for (const field of [
    "baseQuantity",
    "wastePercent",
    "operationCost",
  ] as const) {
    const value = input[field];
    if (value !== undefined) normalized[field] = value;
  }

  return normalized;
}

async function normalizeRecipeInput(input: RecipeInput, ownerId: string) {
  const scalars = normalizeRecipeScalars(input);
  const components = await normalizeComponents(input.components, ownerId, true);
  const operations = normalizeOperations(input.operations);

  return { scalars, components, operations };
}

function serializeSummary(
  recipe: typeof recipesTable.$inferSelect,
  componentCount: number,
  operationCount: number,
): Omit<RecipeSummary, "createdAt" | "updatedAt"> & {
  createdAt: string;
  updatedAt: string;
} {
  const { ownerId: _ownerId, ...publicRecipe } = recipe;
  return {
    ...publicRecipe,
    createdAt: recipe.createdAt.toISOString(),
    updatedAt: recipe.updatedAt.toISOString(),
    componentCount,
    operationCount,
  };
}

async function loadRecipeDetail(
  recipeId: string,
  ownerId: string,
) {
  const [recipe] = await db
    .select()
    .from(recipesTable)
    .where(and(eq(recipesTable.id, recipeId), eq(recipesTable.ownerId, ownerId)))
    .limit(1);

  if (!recipe) return null;

  const [componentRows, operations] = await Promise.all([
    db
      .select({
        component: recipeComponentsTable,
        childRecipeCode: recipesTable.code,
        childRecipeProductName: recipesTable.productName,
      })
      .from(recipeComponentsTable)
      .leftJoin(
        recipesTable,
        and(
          eq(recipesTable.id, recipeComponentsTable.childRecipeId),
          eq(recipesTable.ownerId, ownerId),
        ),
      )
      .where(
        and(
          eq(recipeComponentsTable.recipeId, recipeId),
          eq(recipeComponentsTable.ownerId, ownerId),
        ),
      )
      .orderBy(asc(recipeComponentsTable.position)),
    db
      .select()
      .from(recipeOperationsTable)
      .where(
        and(
          eq(recipeOperationsTable.recipeId, recipeId),
          eq(recipeOperationsTable.ownerId, ownerId),
        ),
      )
      .orderBy(asc(recipeOperationsTable.sequence)),
  ]);

  const components = componentRows.map(
    ({ component, childRecipeCode, childRecipeProductName }) => {
      const { ownerId: _componentOwnerId, ...publicComponent } = component;
      return {
        ...publicComponent,
        childRecipeCode: childRecipeCode ?? null,
        childRecipeProductName: childRecipeProductName ?? null,
      };
    },
  );
  const publicOperations = operations.map((operation) => {
    const { ownerId: _operationOwnerId, ...publicOperation } = operation;
    return publicOperation;
  });

  return {
    ...serializeSummary(recipe, components.length, publicOperations.length),
    components,
    operations: publicOperations,
  };
}

async function getOwnerRecipeGraph(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  ownerId: string,
) {
  const [recipes, edges] = await Promise.all([
    tx
      .select({ id: recipesTable.id })
      .from(recipesTable)
      .where(eq(recipesTable.ownerId, ownerId)),
    tx
      .select({
        recipeId: recipeComponentsTable.recipeId,
        childRecipeId: recipeComponentsTable.childRecipeId,
      })
      .from(recipeComponentsTable)
      .where(eq(recipeComponentsTable.ownerId, ownerId)),
  ]);

  return {
    recipeIds: new Set(recipes.map((recipe) => recipe.id)),
    edges,
  };
}

function validateChildReferences(
  recipeIds: Set<string>,
  components: NormalizedComponent[],
  rootRecipeId: string,
  edges: Array<{ recipeId: string; childRecipeId: string | null }>,
): void {
  const childRecipeIds = components.flatMap((component) =>
    component.childRecipeId ? [component.childRecipeId] : [],
  );
  const missingChildId = childRecipeIds.find(
    (childRecipeId) => !recipeIds.has(childRecipeId),
  );
  if (missingChildId) {
    throw new RecipeInputError(
      "Bağlı alt reçete bulunamadı veya bu kullanıcıya ait değil.",
    );
  }

  if (
    introducesRecipeCycle(rootRecipeId, edges, childRecipeIds)
  ) {
    throw new RecipeInputError(
      "Reçete bileşenleri doğrudan veya dolaylı döngü oluşturamaz.",
    );
  }
}

async function acquireOwnerRecipeLock(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  ownerId: string,
): Promise<void> {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtextextended(${ownerId}, 0))`,
  );
}

async function replaceComponents(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  recipeId: string,
  ownerId: string,
  components: NormalizedComponent[],
): Promise<void> {
  await tx
    .delete(recipeComponentsTable)
    .where(
      and(
        eq(recipeComponentsTable.recipeId, recipeId),
        eq(recipeComponentsTable.ownerId, ownerId),
      ),
    );
  if (components.length === 0) return;

  await tx.insert(recipeComponentsTable).values(
    components.map((component, position) => ({
      ...component,
      ownerId,
      recipeId,
      position,
    })),
  );
}

async function replaceOperations(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  recipeId: string,
  ownerId: string,
  operations: ReturnType<typeof normalizeOperations>,
): Promise<void> {
  await tx
    .delete(recipeOperationsTable)
    .where(
      and(
        eq(recipeOperationsTable.recipeId, recipeId),
        eq(recipeOperationsTable.ownerId, ownerId),
      ),
    );
  if (operations.length === 0) return;

  await tx.insert(recipeOperationsTable).values(
    operations.map((operation, sequence) => ({
      ...operation,
      ownerId,
      recipeId,
      sequence,
    })),
  );
}

router.get("/recipes", async (req, res): Promise<void> => {
  const access = await resolveProductionAccess(req, res);
  if (!access || !requireProductionPermission(access, "read", res)) return;
  const userId = access.ownerId;

  const query = GetRecipesQueryParams.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ error: query.error.message });
    return;
  }

  // Recipes are owner/company-wide definitions: they have no branch identity.
  // Expose these definitions to staff for planning, but scope every query to
  // the resolved owner so no other tenant's catalog is visible.
  const filters: SQL[] = [eq(recipesTable.ownerId, userId)];
  if (query.data.search?.trim()) {
    const term = `%${query.data.search.trim()}%`;
    filters.push(
      or(
        ilike(recipesTable.code, term),
        ilike(recipesTable.name, term),
        ilike(recipesTable.productName, term),
      )!,
    );
  }

  const recipes = await db
    .select()
    .from(recipesTable)
    .where(and(...filters))
    .orderBy(desc(recipesTable.createdAt));
  const [componentCounts, operationCounts] = await Promise.all([
    db
      .select({
        recipeId: recipeComponentsTable.recipeId,
        count: count(),
      })
      .from(recipeComponentsTable)
      .where(eq(recipeComponentsTable.ownerId, userId))
      .groupBy(recipeComponentsTable.recipeId),
    db
      .select({
        recipeId: recipeOperationsTable.recipeId,
        count: count(),
      })
      .from(recipeOperationsTable)
      .where(eq(recipeOperationsTable.ownerId, userId))
      .groupBy(recipeOperationsTable.recipeId),
  ]);
  const componentCountByRecipe = new Map(
    componentCounts.map((row) => [row.recipeId, row.count]),
  );
  const operationCountByRecipe = new Map(
    operationCounts.map((row) => [row.recipeId, row.count]),
  );

  res.json(
    GetRecipesResponse.parse(
      recipes.map((recipe) =>
        serializeSummary(
          recipe,
          componentCountByRecipe.get(recipe.id) ?? 0,
          operationCountByRecipe.get(recipe.id) ?? 0,
        ),
      ),
    ),
  );
});

router.post("/recipes", async (req, res, next): Promise<void> => {
  const access = await resolveProductionAccess(req, res);
  if (!access || !requireProductionPermission(access, "plan", res)) return;
  if (!requireRecipeOwner(access.isOwner || access.role === "admin", res)) return;
  const userId = access.ownerId;

  const input = CreateRecipeBody.safeParse(req.body);
  if (!input.success) {
    res.status(400).json({ error: input.error.message });
    return;
  }

  try {
    const normalized = await normalizeRecipeInput(input.data, userId);
    const created = await db.transaction(async (tx) => {
      await acquireOwnerRecipeLock(tx, userId);
      if (!normalized.scalars.stockCardId) {
        throw new RecipeInputError("Yeni reçete için bitmiş ürün stok kartı zorunludur.");
      }
      if (normalized.scalars.stockCardId) {
        const [card] = await tx.select({ name: stockCardsTable.name }).from(stockCardsTable)
          .where(and(
            eq(stockCardsTable.id, normalized.scalars.stockCardId),
            eq(stockCardsTable.ownerId, userId),
          )).limit(1);
        if (!card) throw new RecipeInputError("Bağlı ürün stok kartı bulunamadı veya bu kullanıcıya ait değil.");
        normalized.scalars.productName = card.name;
      }
      if (!normalized.scalars.productName) {
        throw new RecipeInputError("Bağlı ürün stok kartı seçilmediyse ürün adı zorunludur.");
      }
      const [recipe] = await tx
        .insert(recipesTable)
        .values({
          ...normalized.scalars,
          ownerId: userId,
          code: normalized.scalars.code!,
          name: normalized.scalars.name!,
          productName: normalized.scalars.productName!,
          baseQuantity: normalized.scalars.baseQuantity!,
          unit: normalized.scalars.unit!,
          wastePercent: normalized.scalars.wastePercent!,
          operationCost: normalized.scalars.operationCost!,
        })
        .returning();
      if (!recipe) throw new Error("Oluşturulan reçete kaydedilemedi.");
      const graph = await getOwnerRecipeGraph(tx, userId);
      validateChildReferences(
        graph.recipeIds,
        normalized.components,
        recipe.id,
        graph.edges,
      );
      await validateOperationCatalogLinks(
        tx,
        userId,
        normalized.operations,
        access.companyId,
      );
      await replaceComponents(
        tx,
        recipe.id,
        userId,
        normalized.components,
      );
      await replaceOperations(
        tx,
        recipe.id,
        userId,
        normalized.operations,
      );
      return recipe;
    });

    const detail = await loadRecipeDetail(created.id, userId);
    if (!detail) {
      res.status(500).json({ error: "Oluşturulan reçete yüklenemedi." });
      return;
    }
    res.status(201).json(CreateRecipeResponse.parse(detail));
  } catch (error) {
    handleRecipeWriteError(
      error,
      res,
      next,
      "Bu reçete kodu zaten kullanılıyor.",
    );
  }
});

router.get("/recipes/:id/tree", async (req, res): Promise<void> => {
  const access = await resolveProductionAccess(req, res);
  if (!access || !requireProductionPermission(access, "read", res)) return;
  const userId = access.ownerId;

  const params = GetRecipeTreeParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const [root] = await db
    .select()
    .from(recipesTable)
    .where(
      and(
        eq(recipesTable.id, params.data.id),
        eq(recipesTable.ownerId, userId),
      ),
    )
    .limit(1);
  if (!root) {
    res.status(404).json({ error: "Reçete bulunamadı." });
    return;
  }
  const [recipes, components] = await Promise.all([
    db
      .select({
        id: recipesTable.id,
        code: recipesTable.code,
        productName: recipesTable.productName,
        baseQuantity: recipesTable.baseQuantity,
      })
      .from(recipesTable)
      .where(eq(recipesTable.ownerId, userId)),
    db
      .select()
      .from(recipeComponentsTable)
      .where(eq(recipeComponentsTable.ownerId, userId))
      .orderBy(asc(recipeComponentsTable.position)),
  ]);
  const recipeById = new Map(recipes.map((recipe) => [recipe.id, recipe]));
  const componentsByRecipe = new Map<
    string,
    (typeof components)[number][]
  >();
  for (const component of components) {
    const rows = componentsByRecipe.get(component.recipeId) ?? [];
    rows.push(component);
    componentsByRecipe.set(component.recipeId, rows);
  }

  const tree: RecipeTreeComponent[] = [];
  const stack: Array<{
    recipeId: string;
    depth: number;
    path: Set<string>;
    nextIndex: number;
  }> = [
    { recipeId: root.id, depth: 0, path: new Set([root.id]), nextIndex: 0 },
  ];
  while (stack.length > 0) {
    const frame = stack[stack.length - 1]!;
    const rows = componentsByRecipe.get(frame.recipeId) ?? [];
    if (frame.nextIndex >= rows.length) {
      stack.pop();
      continue;
    }

    const component = rows[frame.nextIndex++]!;
    const parent = recipeById.get(component.recipeId);
    if (!parent) {
      res.status(409).json({ error: "Reçete ağacında eksik üst reçete var." });
      return;
    }

    const child = component.childRecipeId
      ? recipeById.get(component.childRecipeId)
      : undefined;
    if (component.childRecipeId && !child) {
      res.status(409).json({ error: "Reçete ağacında eksik alt reçete var." });
      return;
    }

    const {
      ownerId: _ownerId,
      recipeId: _recipeId,
      position: _position,
      quantityPerBatch: _quantityPerBatch,
      ...publicComponent
    } = component;
    tree.push({
      ...publicComponent,
      depth: frame.depth,
      parentRecipeId: parent.id,
      parentRecipeCode: parent.code,
      parentProductName: parent.productName,
      parentBaseQuantity: parent.baseQuantity,
      childRecipeCode: child?.code ?? null,
      childRecipeProductName: child?.productName ?? null,
      quantityPerParentBatch: component.quantityPerBatch,
    });

    if (child) {
      if (frame.path.has(child.id)) {
        res.status(409).json({
          error: "Reçete ağacında döngü tespit edildi; reçete bağlantılarını kontrol edin.",
        });
        return;
      }
      stack.push({
        recipeId: child.id,
        depth: frame.depth + 1,
        path: new Set([...frame.path, child.id]),
        nextIndex: 0,
      });
    }
  }

  res.json(GetRecipeTreeResponse.parse(tree));
});

router.get("/recipes/:id", async (req, res): Promise<void> => {
  const access = await resolveProductionAccess(req, res);
  if (!access || !requireProductionPermission(access, "read", res)) return;
  const userId = access.ownerId;

  const params = GetRecipeParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const detail = await loadRecipeDetail(params.data.id, userId);
  if (!detail) {
    res.status(404).json({ error: "Reçete bulunamadı." });
    return;
  }
  res.json(GetRecipeResponse.parse(detail));
});

router.patch("/recipes/:id", async (req, res, next): Promise<void> => {
  const access = await resolveProductionAccess(req, res);
  if (!access || !requireProductionPermission(access, "plan", res)) return;
  if (!requireRecipeOwner(access.isOwner || access.role === "admin", res)) return;
  const userId = access.ownerId;

  const params = UpdateRecipeParams.safeParse(req.params);
  const input = UpdateRecipeBody.safeParse(req.body);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  if (!input.success) {
    res.status(400).json({ error: input.error.message });
    return;
  }
  if (Object.keys(input.data).length === 0) {
    res.status(400).json({ error: "Güncellenecek en az bir alan gönderin." });
    return;
  }

  try {
    const scalarUpdates = normalizeRecipeScalars(input.data);
    const components =
      input.data.components === undefined
        ? undefined
        : await normalizeComponents(input.data.components, userId, false);
    const operations =
      input.data.operations === undefined
        ? undefined
        : normalizeOperations(input.data.operations);

    const result = await db.transaction(async (tx) => {
      if (components !== undefined) {
        await acquireOwnerRecipeLock(tx, userId);
      }

      const [existing] = await tx
        .select({ id: recipesTable.id, stockCardId: recipesTable.stockCardId })
        .from(recipesTable)
        .where(
          and(
            eq(recipesTable.id, params.data.id),
            eq(recipesTable.ownerId, userId),
          ),
        )
        .limit(1)
        .for("update");
      if (!existing) return false;

      if (
        scalarUpdates.stockCardId !== undefined &&
        scalarUpdates.stockCardId !== existing.stockCardId
      ) {
        const [workOrderReference] = await tx
          .select({ id: workOrdersTable.id })
          .from(workOrdersTable)
          .where(
            and(
              eq(workOrdersTable.recipeId, existing.id),
              eq(workOrdersTable.ownerId, userId),
            ),
          )
          .limit(1);
        if (workOrderReference) {
          throw new RecipeReferenceConflict(
            "İş emrinde kullanılan reçetenin bitmiş ürün stok kartı değiştirilemez.",
          );
        }
      }

      if (scalarUpdates.stockCardId) {
        const [card] = await tx.select({ name: stockCardsTable.name }).from(stockCardsTable)
          .where(and(
            eq(stockCardsTable.id, scalarUpdates.stockCardId),
            eq(stockCardsTable.ownerId, userId),
          )).limit(1);
        if (!card) throw new RecipeInputError("Bağlı ürün stok kartı bulunamadı veya bu kullanıcıya ait değil.");
        scalarUpdates.productName = card.name;
      }

      if (components !== undefined) {
        const graph = await getOwnerRecipeGraph(tx, userId);
        validateChildReferences(
          graph.recipeIds,
          components,
          params.data.id,
          graph.edges,
        );
      }
      if (operations !== undefined) {
        await validateOperationCatalogLinks(tx, userId, operations, access.companyId);
      }

      await tx
        .update(recipesTable)
        .set({ ...scalarUpdates, updatedAt: new Date() })
        .where(
          and(
            eq(recipesTable.id, params.data.id),
            eq(recipesTable.ownerId, userId),
          ),
        );

      if (components !== undefined) {
        await replaceComponents(tx, params.data.id, userId, components);
      }
      if (operations !== undefined) {
        await replaceOperations(tx, params.data.id, userId, operations);
      }
      return true;
    });

    if (!result) {
      res.status(404).json({ error: "Reçete bulunamadı." });
      return;
    }
    const detail = await loadRecipeDetail(params.data.id, userId);
    if (!detail) {
      res.status(404).json({ error: "Reçete bulunamadı." });
      return;
    }
    res.json(UpdateRecipeResponse.parse(detail));
  } catch (error) {
    handleRecipeWriteError(
      error,
      res,
      next,
      "Bu reçete kodu zaten kullanılıyor.",
    );
  }
});

router.delete("/recipes/:id", async (req, res, next): Promise<void> => {
  const access = await resolveProductionAccess(req, res);
  if (!access || !requireProductionPermission(access, "plan", res)) return;
  if (!requireRecipeOwner(access.isOwner || access.role === "admin", res)) return;
  const userId = access.ownerId;

  const params = DeleteRecipeParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  try {
    const deleted = await db.transaction(async (tx) => {
      await acquireOwnerRecipeLock(tx, userId);
      const [recipe] = await tx
        .select({ id: recipesTable.id })
        .from(recipesTable)
        .where(
          and(
            eq(recipesTable.id, params.data.id),
            eq(recipesTable.ownerId, userId),
          ),
        )
        .limit(1);
      if (!recipe) return "missing" as const;

      const [reference] = await tx
        .select({ id: recipeComponentsTable.id })
        .from(recipeComponentsTable)
        .where(
          and(
            eq(recipeComponentsTable.childRecipeId, params.data.id),
            eq(recipeComponentsTable.ownerId, userId),
          ),
        )
        .limit(1);
      if (reference) return "referenced" as const;

      const [workOrderReference] = await tx
        .select({ id: workOrdersTable.id })
        .from(workOrdersTable)
        .where(
          and(
            eq(workOrdersTable.recipeId, params.data.id),
            eq(workOrdersTable.ownerId, userId),
          ),
        )
        .limit(1);
      if (workOrderReference) return "work-order-referenced" as const;

      await tx
        .delete(recipesTable)
        .where(
          and(
            eq(recipesTable.id, params.data.id),
            eq(recipesTable.ownerId, userId),
          ),
        );
      return "deleted" as const;
    });

    if (deleted === "missing") {
      res.status(404).json({ error: "Reçete bulunamadı." });
      return;
    }
    if (deleted === "referenced") {
      res.status(409).json({
        error: "Bu reçete başka bir reçetede alt reçete olarak kullanılıyor.",
      });
      return;
    }
    if (deleted === "work-order-referenced") {
      res.status(409).json({
        error: "Bu reçete iş emirlerinde kullanılıyor; önce iş emirlerinden bağlantısını kaldırın.",
      });
      return;
    }
    res.status(204).send();
  } catch (error) {
    if (getDatabaseErrorCode(error) === "23503") {
      res.status(409).json({
        error: "Bu reçete başka bir reçete veya iş emrinde kullanılıyor.",
      });
      return;
    }
    next(error);
  }
});

export default router;