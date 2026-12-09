import {
  and,
  asc,
  desc,
  eq,
  ilike,
  isNull,
  or,
  type SQL,
} from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  CreateWorkOrderBody,
  CreateWorkOrderResponse,
  DeleteWorkOrderParams,
  GetWorkOrderParams,
  GetWorkOrderResponse,
  GetWorkOrdersQueryParams,
  GetWorkOrdersResponse,
  UpdateWorkOrderBody,
  UpdateWorkOrderParams,
  UpdateWorkOrderResponse,
} from "@workspace/api-zod";
import {
  activitiesTable,
  db,
  ordersTable,
  recipesTable,
  recipeOperationsTable,
  stockCardsTable,
  workOrderCartonsTable,
  workOrderOperationsTable,
  workOrderStatusEventsTable,
  workOrdersTable,
  employeesTable,
  stockMovementsTable,
  branchesTable,
  companiesTable,
  operationDefinitionsTable,
  workCentersTable,
} from "@workspace/db";
import {
  requireAnyProductionMenuPermission,
  requireProductionMenuPermission,
  requireProductionPermission,
  resolveProductionAccess,
  type ProductionAccess,
} from "../lib/productionAccess";
import {
  canTransitionWorkOrder,
  refreshWorkOrderProgress,
} from "./workOrderExecution";
import { allocateLotNumber } from "../lib/documentNumbers";
import { workOrderStockReceiptReference } from "../lib/workOrderStockReceipt";

const router: IRouter = Router();
type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

function workOrderScope(access: ProductionAccess): SQL[] {
  const filters: SQL[] = [eq(workOrdersTable.ownerId, access.ownerId)];
  if (!access.isOwner || access.branchId) {
    if (access.companyId) filters.push(eq(workOrdersTable.companyId, access.companyId));
  }
  if (access.branchId) {
    filters.push(
      eq(workOrdersTable.branchId, access.branchId),
    );
  }
  return filters;
}

async function validateOperatorAssignment(
  tx: Transaction,
  ownerId: string,
  employeeId: string | null,
  companyId: string | null,
  branchId: string | null,
): Promise<"valid" | "missing" | "mismatch"> {
  if (!employeeId) return "valid";
  const [employee] = await tx
    .select({
      id: employeesTable.id,
      companyId: employeesTable.companyId,
      branchId: employeesTable.branchId,
      role: employeesTable.role,
      status: employeesTable.status,
    })
    .from(employeesTable)
    .where(
      and(
        eq(employeesTable.id, employeeId),
        eq(employeesTable.ownerId, ownerId),
      ),
    )
    .limit(1);
  if (!employee || employee.status !== "active" || employee.role !== "operator") {
    return "missing";
  }
  if (
    (companyId !== null && employee.companyId !== companyId) ||
    (branchId !== null &&
      employee.branchId !== null &&
      employee.branchId !== branchId)
  ) {
    return "mismatch";
  }
  return "valid";
}

type WorkOrderIdentityResult =
  | { kind: "valid"; companyId: string | null }
  | { kind: "missing" }
  | { kind: "mismatch" };

async function validateWorkOrderIdentity(
  tx: Transaction,
  ownerId: string,
  companyId: string | null,
  branchId: string | null,
  workCenterId: string | null,
): Promise<WorkOrderIdentityResult> {
  let resolvedCompanyId = companyId;
  if (companyId) {
    const [company] = await tx
      .select({ id: companiesTable.id })
      .from(companiesTable)
      .where(and(eq(companiesTable.id, companyId), eq(companiesTable.ownerId, ownerId)))
      .limit(1);
    if (!company) return { kind: "missing" };
  }

  if (branchId) {
    const [branch] = await tx
      .select({ companyId: branchesTable.companyId })
      .from(branchesTable)
      .where(and(eq(branchesTable.id, branchId), eq(branchesTable.ownerId, ownerId)))
      .limit(1);
    if (!branch) return { kind: "missing" };
    const [branchCompany] = await tx
      .select({ id: companiesTable.id })
      .from(companiesTable)
      .where(and(
        eq(companiesTable.id, branch.companyId),
        eq(companiesTable.ownerId, ownerId),
      ))
      .limit(1);
    if (!branchCompany) return { kind: "missing" };
    if (resolvedCompanyId && resolvedCompanyId !== branch.companyId) {
      return { kind: "mismatch" };
    }
    resolvedCompanyId ??= branch.companyId;
  }

  if (workCenterId) {
    const [workCenter] = await tx
      .select({ companyId: workCentersTable.companyId })
      .from(workCentersTable)
      .where(and(
        eq(workCentersTable.id, workCenterId),
        eq(workCentersTable.ownerId, ownerId),
      ))
      .limit(1);
    if (!workCenter) return { kind: "missing" };
    const [workCenterCompany] = await tx
      .select({ id: companiesTable.id })
      .from(companiesTable)
      .where(and(
        eq(companiesTable.id, workCenter.companyId),
        eq(companiesTable.ownerId, ownerId),
      ))
      .limit(1);
    if (!workCenterCompany) return { kind: "missing" };
    if (resolvedCompanyId && resolvedCompanyId !== workCenter.companyId) {
      return { kind: "mismatch" };
    }
    resolvedCompanyId ??= workCenter.companyId;
  }

  return { kind: "valid", companyId: resolvedCompanyId };
}

async function validateRecipeOperationLinks(
  tx: Transaction,
  ownerId: string,
  companyId: string | null,
  operations: Array<{
    workCenterId: string | null;
    operationDefinitionId: string | null;
  }>,
): Promise<"valid" | "missing" | "mismatch"> {
  for (const operation of operations) {
    let operationCompanyId = companyId;
    if (operation.workCenterId) {
      const [workCenter] = await tx
        .select({ companyId: workCentersTable.companyId })
        .from(workCentersTable)
        .where(and(
          eq(workCentersTable.id, operation.workCenterId),
          eq(workCentersTable.ownerId, ownerId),
        ))
        .limit(1);
      if (!workCenter) return "missing";
      const [company] = await tx
        .select({ id: companiesTable.id })
        .from(companiesTable)
        .where(and(
          eq(companiesTable.id, workCenter.companyId),
          eq(companiesTable.ownerId, ownerId),
        ))
        .limit(1);
      if (!company) return "missing";
      if (operationCompanyId && operationCompanyId !== workCenter.companyId) {
        return "mismatch";
      }
      operationCompanyId ??= workCenter.companyId;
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
      if (!definition) return "missing";
      const [company] = await tx
        .select({ id: companiesTable.id })
        .from(companiesTable)
        .where(and(
          eq(companiesTable.id, definition.companyId),
          eq(companiesTable.ownerId, ownerId),
        ))
        .limit(1);
      if (!company) return "missing";
      if (operationCompanyId && operationCompanyId !== definition.companyId) {
        return "mismatch";
      }
    }
  }
  return "valid";
}

function serializeWorkOrder(
  workOrder: typeof workOrdersTable.$inferSelect,
  orderNumber: string | null,
  recipeCode: string | null,
  stockCode: string | null,
  cartonQuantity: number | null,
) {
  const { ownerId: _ownerId, ...publicWorkOrder } = workOrder;
  return {
    ...publicWorkOrder,
    orderNumber,
    recipeCode,
    stockCode,
    cartonQuantity,
    createdAt: workOrder.createdAt.toISOString(),
    updatedAt: workOrder.updatedAt.toISOString(),
  };
}

async function getOrderNumber(
  orderId: string | null,
  ownerId: string,
): Promise<string | null> {
  if (!orderId) return null;
  const [order] = await db
    .select({ orderNumber: ordersTable.orderNumber })
    .from(ordersTable)
    .where(and(eq(ordersTable.id, orderId), eq(ordersTable.ownerId, ownerId)))
    .limit(1);
  return order?.orderNumber ?? null;
}

async function getRecipeCode(
  recipeId: string | null,
  ownerId: string,
): Promise<string | null> {
  if (!recipeId) return null;
  const [recipe] = await db
    .select({ code: recipesTable.code })
    .from(recipesTable)
    .where(
      and(eq(recipesTable.id, recipeId), eq(recipesTable.ownerId, ownerId)),
    )
    .limit(1);
  return recipe?.code ?? null;
}

async function getStockCardDetails(stockCardId: string | null, ownerId: string) {
  if (!stockCardId) return { stockCode: null, cartonQuantity: null };
  const [card] = await db.select({
    stockCode: stockCardsTable.code,
    cartonQuantity: stockCardsTable.cartonQuantity,
  }).from(stockCardsTable).where(and(
    eq(stockCardsTable.id, stockCardId),
    eq(stockCardsTable.ownerId, ownerId),
  )).limit(1);
  if (!card) throw new Error("İş emrine bağlı stok kartı yüklenemedi.");
  return card;
}

router.get("/work-orders", async (req, res): Promise<void> => {
  const access = await resolveProductionAccess(req, res);
  if (!access || !requireProductionPermission(access, "read", res) || !requireAnyProductionMenuPermission(access, ["workOrders", "operations"], "view", res)) return;
  const userId = access.ownerId;

  const query = GetWorkOrdersQueryParams.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ error: query.error.message });
    return;
  }

  const filters = workOrderScope(access);
  if (query.data.status) {
    filters.push(eq(workOrdersTable.status, query.data.status));
  }
  if (query.data.search?.trim()) {
    const term = `%${query.data.search.trim()}%`;
    filters.push(
      or(
        ilike(workOrdersTable.workOrderNumber, term),
        ilike(workOrdersTable.lotNumber, term),
        ilike(workOrdersTable.productName, term),
        ilike(workOrdersTable.station, term),
      )!,
    );
  }

  const rows = await db
    .select({
      workOrder: workOrdersTable,
      orderNumber: ordersTable.orderNumber,
      recipeCode: recipesTable.code,
      stockCode: stockCardsTable.code,
      cartonQuantity: stockCardsTable.cartonQuantity,
    })
    .from(workOrdersTable)
    .leftJoin(
      ordersTable,
      and(
        eq(ordersTable.id, workOrdersTable.orderId),
        eq(ordersTable.ownerId, userId),
      ),
    )
    .leftJoin(
      recipesTable,
      and(
        eq(recipesTable.id, workOrdersTable.recipeId),
        eq(recipesTable.ownerId, userId),
      ),
    )
    .leftJoin(
      stockCardsTable,
      and(
        eq(stockCardsTable.id, workOrdersTable.stockCardId),
        eq(stockCardsTable.ownerId, userId),
      ),
    )
    .where(and(...filters))
    .orderBy(desc(workOrdersTable.createdAt));

  res.json(
    GetWorkOrdersResponse.parse(
      rows.map(({ workOrder, orderNumber, recipeCode, stockCode, cartonQuantity }) =>
        serializeWorkOrder(workOrder, orderNumber, recipeCode, stockCode, cartonQuantity),
      ),
    ),
  );
});

router.post("/work-orders", async (req, res): Promise<void> => {
  const access = await resolveProductionAccess(req, res);
  if (!access || !requireProductionPermission(access, "plan", res) || !requireProductionMenuPermission(access, "workOrders", "edit", res)) return;
  const userId = access.ownerId;

  const input = CreateWorkOrderBody.safeParse(req.body);
  if (!input.success) {
    res.status(400).json({ error: input.error.message });
    return;
  }
  if (
    ((!access.isOwner || access.branchId !== null) &&
      ((input.data.companyId !== undefined && input.data.companyId !== access.companyId) ||
        (input.data.branchId !== undefined && input.data.branchId !== access.branchId)))
  ) {
    res.status(403).json({ error: "İş emri seçili veya atanmış olduğunuz şubeye bağlanabilir." });
    return;
  }

  const result = await db.transaction(async (tx) => {
    let linkedOrder: { orderNumber: string; branchId: string | null } | null = null;
    if (input.data.orderId) {
      const [order] = await tx
        .select({
          orderNumber: ordersTable.orderNumber,
          branchId: ordersTable.branchId,
        })
        .from(ordersTable)
        .where(and(
          eq(ordersTable.id, input.data.orderId),
          eq(ordersTable.ownerId, userId),
        ))
        .limit(1);
      if (!order) return { kind: "order-missing" as const };
      linkedOrder = order;
      if (
        order.branchId &&
        ((access.branchId && access.branchId !== order.branchId) ||
          (input.data.branchId && input.data.branchId !== order.branchId))
      ) {
        return { kind: "order-branch-mismatch" as const };
      }
    }
    const resolvedBranchId =
      linkedOrder?.branchId ??
      access.branchId ??
      (access.isOwner ? input.data.branchId ?? null : null);

    const identity = await validateWorkOrderIdentity(
      tx,
      userId,
      access.branchId
        ? access.companyId
        : access.isOwner
          ? input.data.companyId ?? null
          : access.companyId,
      resolvedBranchId,
      input.data.workCenterId ?? null,
    );
    if (identity.kind === "missing") return { kind: "identity-missing" as const };
    if (identity.kind === "mismatch") return { kind: "identity-mismatch" as const };
    const operatorAssignment = await validateOperatorAssignment(
      tx,
      userId,
      input.data.operatorEmployeeId ?? null,
      identity.companyId,
      resolvedBranchId,
    );
    if (operatorAssignment === "missing") return { kind: "operator-missing" as const };
    if (operatorAssignment === "mismatch") return { kind: "operator-mismatch" as const };

    const orderNumber = linkedOrder?.orderNumber ?? null;

    let recipeCode: string | null = null;
    let recipeOperations: Array<typeof recipeOperationsTable.$inferSelect> = [];
    let recipeStockCardId: string | null = null;
    if (input.data.recipeId) {
      const [recipe] = await tx
        .select({ code: recipesTable.code, stockCardId: recipesTable.stockCardId })
        .from(recipesTable)
        .where(
          and(
            eq(recipesTable.id, input.data.recipeId),
            eq(recipesTable.ownerId, userId),
          ),
        )
        .limit(1)
        .for("update");
      if (!recipe) return { kind: "recipe-missing" as const };
      recipeCode = recipe.code;
      recipeStockCardId = recipe.stockCardId;
      if (recipeStockCardId && input.data.stockCardId !== recipeStockCardId) {
        return { kind: "stock-card-mismatch" as const };
      }
      recipeOperations = await tx
        .select()
        .from(recipeOperationsTable)
        .where(
          and(
            eq(recipeOperationsTable.recipeId, input.data.recipeId),
            eq(recipeOperationsTable.ownerId, userId),
          ),
        )
        .orderBy(asc(recipeOperationsTable.sequence));
      const operationLinks = await validateRecipeOperationLinks(
        tx,
        userId,
        identity.companyId,
        recipeOperations,
      );
      if (operationLinks !== "valid") {
        return {
          kind: operationLinks === "missing"
            ? "identity-missing" as const
            : "identity-mismatch" as const,
        };
      }
    }

    const stockCardId = input.data.stockCardId;
    let productName = input.data.productName?.trim() ?? "";
    let stockCode: string | null = null;
    let cartonQuantity: number | null = null;
    if (stockCardId) {
      const [card] = await tx.select({
        id: stockCardsTable.id,
        name: stockCardsTable.name,
        code: stockCardsTable.code,
        cartonQuantity: stockCardsTable.cartonQuantity,
      }).from(stockCardsTable).where(and(
        eq(stockCardsTable.id, stockCardId),
        eq(stockCardsTable.ownerId, userId),
      )).limit(1);
      if (!card) return { kind: "stock-card-missing" as const };
      productName = card.name;
      stockCode = card.code;
      cartonQuantity = card.cartonQuantity;
    }

    const lotNumber = await allocateLotNumber(tx, userId);
    const [created] = await tx
      .insert(workOrdersTable)
      .values({
        ownerId: userId,
        workOrderNumber: input.data.workOrderNumber.trim(),
        lotNumber,
        orderId: input.data.orderId ?? null,
        recipeId: input.data.recipeId ?? null,
        stockCardId,
        companyId: identity.companyId,
        branchId: resolvedBranchId,
        workCenterId: input.data.workCenterId ?? null,
        operatorEmployeeId: input.data.operatorEmployeeId ?? null,
        productName,
        quantity: input.data.quantity,
        plannedStart: input.data.plannedStart.toISOString().slice(0, 10),
        dueDate: input.data.dueDate.toISOString().slice(0, 10),
        station: input.data.station?.trim() || null,
      })
      .returning();
    if (!created) throw new Error("Oluşturulan iş emri kaydedilemedi.");

    await tx.insert(workOrderStatusEventsTable).values({
      ownerId: userId,
      workOrderId: created.id,
      fromStatus: null,
      toStatus: created.status,
      note: null,
    });

    if (recipeOperations.length > 0) {
      await tx.insert(workOrderOperationsTable).values(
        recipeOperations.map((operation) => ({
          ownerId: userId,
          workOrderId: created.id,
          sequence: operation.sequence,
          name: operation.name,
          station: operation.station,
          workCenterId: operation.workCenterId,
          operationDefinitionId: operation.operationDefinitionId,
          notes: operation.notes,
          status: "pending" as const,
          plannedMinutes: operation.setupMinutes + operation.runMinutes,
        })),
      );
    }

    await tx.insert(activitiesTable).values({
      ownerId: userId,
      entityType: "work_order",
      entityId: created.id,
      title: "Yeni iş emri oluşturuldu",
      details: `${created.workOrderNumber} · ${created.productName}`,
    });

    return {
      kind: "created" as const,
      workOrder: created,
      orderNumber,
      recipeCode,
      stockCode,
      cartonQuantity,
    };
  });

  if (result.kind === "order-missing") {
    res.status(404).json({ error: "Bağlı sipariş bulunamadı." });
    return;
  }
  if (result.kind === "order-branch-mismatch") {
    res.status(400).json({ error: "İş emri, bağlı olduğu siparişin şube kapsamını devralmalıdır." });
    return;
  }
  if (result.kind === "recipe-missing") {
    res.status(404).json({ error: "Bağlı reçete bulunamadı." });
    return;
  }
  if (result.kind === "stock-card-missing") {
    res.status(404).json({ error: "Bağlı stok kartı bulunamadı." });
    return;
  }
  if (result.kind === "stock-card-mismatch") {
    res.status(400).json({ error: "İş emri stok kartı, reçetenin bağlı bitmiş ürün kartıyla eşleşmelidir." });
    return;
  }
  if (result.kind === "identity-missing") {
    res.status(404).json({ error: "Bağlı firma, şube veya iş merkezi bulunamadı." });
    return;
  }
  if (result.kind === "identity-mismatch") {
    res.status(400).json({ error: "Firma, şube, iş merkezi ve operasyon bağlantıları aynı firmaya bağlı olmalıdır." });
    return;
  }
  if (result.kind === "operator-missing") {
    res.status(404).json({ error: "Aktif operatör çalışanı bulunamadı." });
    return;
  }
  if (result.kind === "operator-mismatch") {
    res.status(400).json({ error: "Operatör, iş emrinin firma veya şube kapsamıyla eşleşmelidir." });
    return;
  }

  res
    .status(201)
    .json(
      CreateWorkOrderResponse.parse(
        serializeWorkOrder(result.workOrder!, result.orderNumber ?? null, result.recipeCode ?? null, result.stockCode ?? null, result.cartonQuantity ?? null),
      ),
    );
});

router.get("/work-orders/:id", async (req, res): Promise<void> => {
  const access = await resolveProductionAccess(req, res);
  if (!access || !requireProductionPermission(access, "read", res) || !requireAnyProductionMenuPermission(access, ["workOrders", "operations"], "view", res)) return;
  const userId = access.ownerId;

  const params = GetWorkOrderParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const [workOrder] = await db
    .select()
    .from(workOrdersTable)
    .where(
      and(eq(workOrdersTable.id, params.data.id), ...workOrderScope(access)),
    )
    .limit(1);

  if (!workOrder) {
    res.status(404).json({ error: "İş emri bulunamadı." });
    return;
  }

  const stockDetails = await getStockCardDetails(workOrder.stockCardId, userId);
  res.json(GetWorkOrderResponse.parse(serializeWorkOrder(
    workOrder,
    await getOrderNumber(workOrder.orderId, userId),
    await getRecipeCode(workOrder.recipeId, userId),
    stockDetails.stockCode,
    stockDetails.cartonQuantity,
  )));
});

router.patch("/work-orders/:id", async (req, res): Promise<void> => {
  const access = await resolveProductionAccess(req, res);
  if (!access) return;
  const userId = access.ownerId;

  const params = UpdateWorkOrderParams.safeParse(req.params);
  const input = UpdateWorkOrderBody.safeParse(req.body);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  if (!input.success) {
    res.status(400).json({ error: input.error.message });
    return;
  }
  const hasPlanningFields = Object.keys(input.data).some(
    (field) => field !== "status" && field !== "progress",
  );
  if (hasPlanningFields && (!requireProductionPermission(access, "plan", res) || !requireProductionMenuPermission(access, "workOrders", "edit", res))) return;
  if (
    (input.data.status !== undefined || input.data.progress !== undefined) &&
    (!requireProductionPermission(access, "execute", res) || !requireProductionMenuPermission(access, "operations", "edit", res))
  ) return;
  if (!hasPlanningFields && input.data.status === undefined && input.data.progress === undefined) {
    res.status(400).json({ error: "En az bir alan güncellenmelidir." });
    return;
  }
  if (
    ((!access.isOwner || access.branchId !== null) &&
      ((input.data.companyId !== undefined && input.data.companyId !== access.companyId) ||
        (input.data.branchId !== undefined && input.data.branchId !== access.branchId)))
  ) {
    res.status(403).json({ error: "İş emri seçili veya atanmış olduğunuz şubeye bağlı kalmalıdır." });
    return;
  }
  const nextOrderId =
    input.data.orderId === undefined
      ? undefined
      : (input.data.orderId ?? null);
  if (nextOrderId) {
    const orderNumber = await getOrderNumber(nextOrderId, userId);
    if (!orderNumber) {
      res.status(404).json({ error: "Bağlı sipariş bulunamadı." });
      return;
    }
  }

  const result = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(workOrdersTable)
      .where(
        and(
          eq(workOrdersTable.id, params.data.id),
          ...workOrderScope(access),
        ),
      )
      .limit(1)
      .for("update");
    if (!existing) return { kind: "missing" as const };

    if (
      input.data.status !== undefined &&
      !canTransitionWorkOrder(existing.status, input.data.status)
    ) {
      return { kind: "status-conflict" as const };
    }

    const currentOperations = await tx
      .select()
      .from(workOrderOperationsTable)
      .where(
        and(
          eq(workOrderOperationsTable.workOrderId, existing.id),
          eq(workOrderOperationsTable.ownerId, userId),
        ),
      );

    const nextCompanyId =
      input.data.companyId === undefined
        ? existing.companyId
        : (input.data.companyId ?? null);
    const nextBranchId =
      input.data.branchId === undefined
        ? existing.branchId
        : (input.data.branchId ?? null);
    const nextWorkCenterId =
      input.data.workCenterId === undefined
        ? existing.workCenterId
        : (input.data.workCenterId ?? null);
    const identity = await validateWorkOrderIdentity(
      tx,
      userId,
      nextCompanyId,
      nextBranchId,
      nextWorkCenterId,
    );
    if (identity.kind !== "valid") {
      return {
        kind: identity.kind === "missing"
          ? "identity-missing" as const
          : "identity-mismatch" as const,
      };
    }
    const nextOperatorEmployeeId =
      input.data.operatorEmployeeId === undefined
        ? existing.operatorEmployeeId
        : (input.data.operatorEmployeeId ?? null);
    const operatorAssignment = await validateOperatorAssignment(
      tx,
      userId,
      nextOperatorEmployeeId,
      identity.companyId,
      nextBranchId,
    );
    if (operatorAssignment === "missing") return { kind: "operator-missing" as const };
    if (operatorAssignment === "mismatch") return { kind: "operator-mismatch" as const };

    if (input.data.quantity !== undefined) {
      const activeCartons = await tx
        .select({ quantity: workOrderCartonsTable.quantity })
        .from(workOrderCartonsTable)
        .where(
          and(
            eq(workOrderCartonsTable.workOrderId, existing.id),
            eq(workOrderCartonsTable.ownerId, userId),
            isNull(workOrderCartonsTable.voidedAt),
          ),
        );
      const packedQuantity = activeCartons.reduce(
        (total, carton) => total + carton.quantity,
        0,
      );
      if (input.data.quantity < packedQuantity) {
        return { kind: "quantity-conflict" as const };
      }
    }

    const recipeId =
      input.data.recipeId === undefined
        ? existing.recipeId
        : (input.data.recipeId ?? null);
    const recipeChanged = recipeId !== existing.recipeId;
    let recipeStockCardId: string | null = null;
    let recipeCode: string | null = null;
    let recipeOperations: Array<typeof recipeOperationsTable.$inferSelect> = [];

    if (recipeId) {
      const [recipe] = await tx
        .select({ code: recipesTable.code, stockCardId: recipesTable.stockCardId })
        .from(recipesTable)
        .where(
          and(eq(recipesTable.id, recipeId), eq(recipesTable.ownerId, userId)),
        )
        .limit(1)
        .for("update");
      if (!recipe) return { kind: "recipe-missing" as const };
      recipeCode = recipe.code;
      recipeStockCardId = recipe.stockCardId;
      if (recipeChanged) {
        recipeOperations = await tx
          .select()
          .from(recipeOperationsTable)
          .where(
            and(
              eq(recipeOperationsTable.recipeId, recipeId),
              eq(recipeOperationsTable.ownerId, userId),
            ),
          )
          .orderBy(asc(recipeOperationsTable.sequence));
      }
    }
    const operationLinks = await validateRecipeOperationLinks(
      tx,
      userId,
      identity.companyId,
      recipeChanged ? recipeOperations : currentOperations,
    );
    if (operationLinks !== "valid") {
      return {
        kind: operationLinks === "missing"
          ? "identity-missing" as const
          : "identity-mismatch" as const,
      };
    }

    let stockCardId = input.data.stockCardId === undefined
      ? existing.stockCardId
      : (input.data.stockCardId ?? null);
    const stockCardMismatch =
      recipeStockCardId !== null &&
      input.data.stockCardId !== undefined &&
      stockCardId !== recipeStockCardId;
    if (recipeStockCardId && input.data.stockCardId === undefined) {
      stockCardId = recipeStockCardId;
    } else if (
      recipeChanged &&
      input.data.stockCardId === undefined
    ) {
      stockCardId = null;
    }
    if (recipeChanged || stockCardId !== existing.stockCardId) {
      const [existingCarton] = await tx
        .select({ id: workOrderCartonsTable.id })
        .from(workOrderCartonsTable)
        .where(
          and(
            eq(workOrderCartonsTable.workOrderId, existing.id),
            eq(workOrderCartonsTable.ownerId, userId),
          ),
        )
        .limit(1);
      const hasOperationProgress = currentOperations.some(
        (operation) =>
          operation.status !== "pending" ||
          operation.startedAt !== null ||
          operation.finishedAt !== null,
      );
      if (
        existing.status !== "planned" ||
        existing.progress > 0 ||
        hasOperationProgress ||
        existingCarton
      ) {
        return { kind: "execution-link-conflict" as const };
      }
    }
    if (stockCardMismatch) {
      return { kind: "stock-card-mismatch" as const };
    }

    let linkedCard: { id: string; name: string; code: string; cartonQuantity: number } | null = null;
    if (stockCardId) {
      const [card] = await tx.select({
        id: stockCardsTable.id,
        name: stockCardsTable.name,
        code: stockCardsTable.code,
        cartonQuantity: stockCardsTable.cartonQuantity,
      }).from(stockCardsTable).where(and(
        eq(stockCardsTable.id, stockCardId),
        eq(stockCardsTable.ownerId, userId),
      )).limit(1);
      if (!card) return { kind: "stock-card-missing" as const };
      linkedCard = card;
    }

    const resultingOperations = recipeChanged
      ? recipeOperations.map((operation) => ({
          status: "pending" as const,
        }))
      : currentOperations;
    if (
      input.data.status === "completed" &&
      resultingOperations.some(
        (operation) =>
          operation.status !== "completed" && operation.status !== "skipped",
      )
    ) {
      return { kind: "operations-pending" as const };
    }

    const update: Partial<typeof workOrdersTable.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (input.data.workOrderNumber !== undefined) {
      update.workOrderNumber = input.data.workOrderNumber.trim();
    }
    if (input.data.operatorEmployeeId !== undefined) {
      update.operatorEmployeeId = input.data.operatorEmployeeId ?? null;
    }
    if (input.data.orderId !== undefined) {
      update.orderId = input.data.orderId ?? null;
    }
    if (input.data.recipeId !== undefined) {
      update.recipeId = recipeId;
    }
    if (
      input.data.companyId !== undefined ||
      input.data.branchId !== undefined ||
      input.data.workCenterId !== undefined ||
      identity.companyId !== existing.companyId
    ) {
      update.companyId = identity.companyId;
      update.branchId = nextBranchId;
      update.workCenterId = nextWorkCenterId;
    }
    if (
      input.data.stockCardId !== undefined ||
      recipeChanged ||
      stockCardId !== existing.stockCardId
    ) {
      update.stockCardId = stockCardId;
    }
    if (linkedCard) {
      update.productName = linkedCard.name;
    } else if (input.data.productName !== undefined) {
      update.productName = input.data.productName.trim();
    }
    if (input.data.quantity !== undefined) {
      update.quantity = input.data.quantity;
    }
    if (input.data.plannedStart !== undefined) {
      update.plannedStart =
        input.data.plannedStart instanceof Date
          ? input.data.plannedStart.toISOString().slice(0, 10)
          : input.data.plannedStart;
    }
    if (input.data.dueDate !== undefined) {
      update.dueDate =
        input.data.dueDate instanceof Date
          ? input.data.dueDate.toISOString().slice(0, 10)
          : input.data.dueDate;
    }
    if (input.data.status !== undefined) update.status = input.data.status;
    if (
      input.data.status === "completed" ||
      (input.data.progress !== undefined && resultingOperations.length === 0)
    ) {
      update.progress =
        input.data.status === "completed" ? 100 : input.data.progress!;
    }
    if (input.data.station !== undefined) {
      update.station = input.data.station?.trim() || null;
    }

    await tx
      .update(workOrdersTable)
      .set(update)
      .where(
        and(eq(workOrdersTable.id, existing.id), ...workOrderScope(access)),
      );

    if (recipeChanged) {
      await tx.delete(workOrderOperationsTable).where(and(
        eq(workOrderOperationsTable.workOrderId, existing.id),
        eq(workOrderOperationsTable.ownerId, userId),
      ));
    }
    if (recipeChanged && recipeOperations.length > 0) {
      await tx.insert(workOrderOperationsTable).values(
        recipeOperations.map((operation) => ({
          ownerId: userId,
          workOrderId: existing.id,
          sequence: operation.sequence,
          name: operation.name,
          station: operation.station,
          workCenterId: operation.workCenterId,
          operationDefinitionId: operation.operationDefinitionId,
          notes: operation.notes,
          status: "pending" as const,
          plannedMinutes: operation.setupMinutes + operation.runMinutes,
        })),
      );
    }

    if (input.data.status !== undefined) {
      await tx.insert(workOrderStatusEventsTable).values({
        ownerId: userId,
        workOrderId: existing.id,
        fromStatus: existing.status,
        toStatus: input.data.status,
        note: null,
      });
    }

    if (resultingOperations.length > 0) {
      await refreshWorkOrderProgress(tx, existing.id, userId);
    }

    const [updated] = await tx
      .select()
      .from(workOrdersTable)
      .where(
        and(eq(workOrdersTable.id, existing.id), ...workOrderScope(access)),
      )
      .limit(1);
    if (!updated) return { kind: "missing" as const };

    await tx.insert(activitiesTable).values({
      ownerId: userId,
      entityType: "work_order",
      entityId: updated.id,
      title: "İş emri güncellendi",
      details: `${updated.workOrderNumber} · ${updated.status.replaceAll("_", " ")}`,
    });

    return {
      kind: "updated" as const,
      workOrder: updated!,
      recipeCode,
      stockCode: linkedCard?.code ?? null,
      cartonQuantity: linkedCard?.cartonQuantity ?? null,
    };
  });

  if (result.kind === "missing") {
    res.status(404).json({ error: "İş emri bulunamadı." });
    return;
  }
  if (result.kind === "recipe-missing") {
    res.status(404).json({ error: "Bağlı reçete bulunamadı." });
    return;
  }
  if (result.kind === "stock-card-missing") {
    res.status(404).json({ error: "Bağlı stok kartı bulunamadı." });
    return;
  }
  if (result.kind === "stock-card-mismatch") {
    res.status(400).json({ error: "İş emri stok kartı, reçetenin bağlı bitmiş ürün kartıyla eşleşmelidir." });
    return;
  }
  if (result.kind === "identity-missing") {
    res.status(404).json({ error: "Bağlı firma, şube veya iş merkezi bulunamadı." });
    return;
  }
  if (result.kind === "identity-mismatch") {
    res.status(400).json({ error: "Firma, şube, iş merkezi ve operasyon bağlantıları aynı firmaya bağlı olmalıdır." });
    return;
  }
  if (result.kind === "operator-missing") {
    res.status(404).json({ error: "Aktif operatör çalışanı bulunamadı." });
    return;
  }
  if (result.kind === "operator-mismatch") {
    res.status(400).json({ error: "Operatör, iş emrinin firma veya şube kapsamıyla eşleşmelidir." });
    return;
  }
  if (result.kind === "execution-link-conflict") {
    res.status(409).json({
      error: "Stok kartı veya reçete, koli kaydı, operasyon ilerlemesi ya da üretim başladıktan sonra değiştirilemez.",
    });
    return;
  }
  if (result.kind === "quantity-conflict") {
    res.status(409).json({
      error: "İş emri miktarı, mevcut koli miktarının altına düşürülemez.",
    });
    return;
  }
  if (result.kind === "operations-pending") {
    res.status(409).json({
      error: "İş emri tamamlanamaz; tüm operasyonlar tamamlanmalı veya atlanmalı.",
    });
    return;
  }
  if (result.kind === "status-conflict") {
    res.status(409).json({
      error: "Bu iş emri için izin verilen bir durum geçişi değil.",
    });
    return;
  }

  res.json(
    UpdateWorkOrderResponse.parse(
      serializeWorkOrder(
        result.workOrder!,
        await getOrderNumber(result.workOrder!.orderId, userId),
        await getRecipeCode(result.workOrder!.recipeId, userId) ??
          result.recipeCode ?? null,
        result.stockCode ?? null,
        result.cartonQuantity ?? null,
      ),
    ),
  );
});

router.delete("/work-orders/:id", async (req, res): Promise<void> => {
  const access = await resolveProductionAccess(req, res);
  if (!access || !requireProductionPermission(access, "plan", res) || !requireProductionMenuPermission(access, "workOrders", "edit", res)) return;
  const userId = access.ownerId;

  const params = DeleteWorkOrderParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const result = await db.transaction(async (tx) => {
    const [workOrder] = await tx
      .select()
      .from(workOrdersTable)
      .where(
        and(eq(workOrdersTable.id, params.data.id), ...workOrderScope(access)),
      )
      .limit(1)
      .for("update");
    if (!workOrder) return { kind: "missing" as const };

    const [productionReceipt] = await tx
      .select({ id: stockMovementsTable.id })
      .from(stockMovementsTable)
      .where(and(
        eq(stockMovementsTable.ownerId, userId),
        eq(
          stockMovementsTable.sourceReference,
          workOrderStockReceiptReference(workOrder.id),
        ),
        eq(stockMovementsTable.movementType, "receipt"),
        eq(stockMovementsTable.receiptSource, "production"),
      ))
      .limit(1);
    if (productionReceipt) return { kind: "stocked" as const };

    const [deleted] = await tx
      .delete(workOrdersTable)
      .where(
        and(eq(workOrdersTable.id, workOrder.id), ...workOrderScope(access)),
      )
      .returning();
    if (!deleted) return { kind: "missing" as const };

    await tx.insert(activitiesTable).values({
      ownerId: userId,
      entityType: "work_order",
      entityId: deleted.id,
      title: "İş emri silindi",
      details: `${deleted.workOrderNumber} · ${deleted.productName}`,
    });
    return { kind: "deleted" as const };
  });

  if (result.kind === "missing") {
    res.status(404).json({ error: "İş emri bulunamadı." });
    return;
  }
  if (result.kind === "stocked") {
    res.status(409).json({
      error: "Depoya alınmış üretimin stok ve iş emri geçmişi korunmalıdır; bu iş emri silinemez.",
    });
    return;
  }

  res.sendStatus(204);
});

export default router;