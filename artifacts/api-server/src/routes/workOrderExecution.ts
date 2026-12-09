import { and, asc, desc, eq, inArray, isNull, or, type SQL } from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  AddWorkOrderOperationBody,
  AddWorkOrderOperationParams,
  AddWorkOrderOperationResponse,
  CreateWorkOrderCartonBatchBody,
  CreateWorkOrderCartonBatchParams,
  CreateWorkOrderCartonBatchResponse,
  CreateWorkOrderStockReceiptBody,
  CreateWorkOrderStockReceiptParams,
  CreateWorkOrderStockReceiptResponse,
  CreateWorkOrderScrapRecordBody,
  CreateWorkOrderScrapRecordParams,
  CreateWorkOrderScrapRecordResponse,
  DeleteWorkOrderOperationParams,
  GetWorkOrderExecutionParams,
  GetWorkOrderExecutionResponse,
  GetWorkOrderCostBreakdownParams,
  GetWorkOrderCostBreakdownResponse,
  GetWorkOrderScrapRecordsParams,
  GetWorkOrderScrapRecordsResponse,
  TransitionWorkOrderStatusBody,
  TransitionWorkOrderStatusParams,
  TransitionWorkOrderStatusResponse,
  UpdateWorkOrderOperationBody,
  UpdateWorkOrderOperationParams,
  UpdateWorkOrderOperationResponse,
  ReplaceWorkOrderQualityCheckpointsBody,
  ReplaceWorkOrderQualityCheckpointsParams,
  ReplaceWorkOrderQualityCheckpointsResponse,
  ReplaceWorkOrderCartonBody,
  ReplaceWorkOrderCartonParams,
  ReplaceWorkOrderCartonResponse,
  VoidWorkOrderCartonBody,
  VoidWorkOrderCartonParams,
  type WorkOrderStockReceipt,
} from "@workspace/api-zod";
import type {
  WorkOrderExecution,
  WorkOrderOperation,
  WorkOrderOperationStatus,
  WorkOrderStatus,
  WorkOrderQualityCheckpoint,
} from "@workspace/api-zod";
import {
  activitiesTable,
  db,
  shipmentItemsTable,
  workOrderCartonsTable,
  workOrderScrapRecordsTable,
  workOrderOperationsTable,
  workOrderStatusEventsTable,
  workOrdersTable,
  stockCardsTable,
  stockLocationsTable,
  stockMovementsTable,
  qualityControlPlansTable,
  qualityInspectionsTable,
  qualityHoldsTable,
  workOrderQualityCheckpointsTable,
  warehousesTable,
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
import { cartonReplacementDecision } from "../lib/work-order-carton-mutation-policy";
import { calculateWorkOrderCost } from "../lib/workOrderCosting";
import {
  addStockCostLayer,
  ensureStockCostInitialized,
  LegacyNegativeStockError,
  roundStockCost,
} from "../lib/stockFifo";
import { workOrderStockReceiptReference } from "../lib/workOrderStockReceipt";
import { recordStockTraceAllocations, StockTraceConflictError } from "../lib/stock-trace-allocations";
import { selectRequiredFinalQualityPlan } from "../lib/requiredFinalQualityPlan";
import {
  canScheduleProcessCheckpointAtOperation,
  checkpointsBlockingOperationTransition,
  checkpointsBlockingWorkOrderCompletion,
} from "../lib/qualityCheckpointPolicy";
import {
  legacyQualityInspectionSelection,
  withOptionalGoodsReceiptItemColumn,
} from "../lib/qualityInspectionCompatibility";
import {
  allocateCartonEan13,
  lockCartonLabelSettings,
} from "../lib/carton-label-settings";

const router: IRouter = Router();
type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function latestCheckpointInspections(
  checkpointIds: string[],
  ownerId: string,
) {
  if (!checkpointIds.length) return new Map<string, {
    id: string;
    inspectionNumber: string;
    status: "passed" | "failed";
  }>();
  const rows = await db.select({
    id: qualityInspectionsTable.id,
    checkpointId: qualityInspectionsTable.checkpointId,
    inspectionNumber: qualityInspectionsTable.inspectionNumber,
    status: qualityInspectionsTable.status,
    createdAt: qualityInspectionsTable.createdAt,
  }).from(qualityInspectionsTable).where(and(
    eq(qualityInspectionsTable.ownerId, ownerId),
    inArray(qualityInspectionsTable.checkpointId, checkpointIds),
  )).orderBy(desc(qualityInspectionsTable.createdAt));
  const latest = new Map<string, {
    id: string;
    inspectionNumber: string;
    status: "passed" | "failed";
  }>();
  for (const row of rows) {
    if (row.checkpointId && !latest.has(row.checkpointId)) {
      latest.set(row.checkpointId, {
        id: row.id,
        inspectionNumber: row.inspectionNumber,
        status: row.status,
      });
    }
  }
  return latest;
}

function serializeQualityCheckpoint(
  checkpoint: typeof workOrderQualityCheckpointsTable.$inferSelect,
  latest?: { id: string; inspectionNumber: string; status: "passed" | "failed" },
): WorkOrderQualityCheckpoint {
  return {
    id: checkpoint.id,
    workOrderId: checkpoint.workOrderId,
    sequence: checkpoint.sequence,
    kind: checkpoint.kind,
    planId: checkpoint.planId,
    operationId: checkpoint.operationId,
    label: checkpoint.label,
    status: latest?.status ?? "pending",
    latestInspectionId: latest?.id ?? null,
    latestInspectionNumber: latest?.inspectionNumber ?? null,
    createdAt: checkpoint.createdAt,
    updatedAt: checkpoint.updatedAt,
  };
}

async function checkpointHasPassed(
  tx: Transaction,
  ownerId: string,
  checkpointId: string,
): Promise<boolean> {
  const [inspection] = await tx.select({ status: qualityInspectionsTable.status })
    .from(qualityInspectionsTable)
    .where(and(
      eq(qualityInspectionsTable.ownerId, ownerId),
      eq(qualityInspectionsTable.checkpointId, checkpointId),
    ))
    .orderBy(desc(qualityInspectionsTable.createdAt))
    .limit(1);
  return inspection?.status === "passed";
}

function movementDateInIstanbul(): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Europe/Istanbul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function serializeStockReceipt(
  receipt: {
    stockMovementId: string;
    warehouseId: string;
    warehouseName: string;
    locationId: string | null;
    locationCode: string | null;
    locationName: string | null;
    quantity: number;
  },
): WorkOrderStockReceipt {
  return {
    ...receipt,
    locationName: receipt.locationName ?? "Rafı belirlenmemiş",
  };
}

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

async function validateOperationCatalogLinks(
  tx: Transaction,
  ownerId: string,
  workOrderCompanyId: string | null,
  workCenterId: string | null,
  operationDefinitionId: string | null,
): Promise<"valid" | "missing" | "mismatch"> {
  let relatedCompanyId = workOrderCompanyId;
  if (workCenterId) {
    const [workCenter] = await tx
      .select({ companyId: workCentersTable.companyId })
      .from(workCentersTable)
      .where(and(
        eq(workCentersTable.id, workCenterId),
        eq(workCentersTable.ownerId, ownerId),
      ))
      .limit(1);
    if (!workCenter) return "missing";
    const [workCenterCompany] = await tx
      .select({ id: companiesTable.id })
      .from(companiesTable)
      .where(and(
        eq(companiesTable.id, workCenter.companyId),
        eq(companiesTable.ownerId, ownerId),
      ))
      .limit(1);
    if (!workCenterCompany) return "missing";
    if (relatedCompanyId && relatedCompanyId !== workCenter.companyId) {
      return "mismatch";
    }
    relatedCompanyId ??= workCenter.companyId;
  }
  if (operationDefinitionId) {
    const [definition] = await tx
      .select({ companyId: operationDefinitionsTable.companyId })
      .from(operationDefinitionsTable)
      .where(and(
        eq(operationDefinitionsTable.id, operationDefinitionId),
        eq(operationDefinitionsTable.ownerId, ownerId),
      ))
      .limit(1);
    if (!definition) return "missing";
    const [definitionCompany] = await tx
      .select({ id: companiesTable.id })
      .from(companiesTable)
      .where(and(
        eq(companiesTable.id, definition.companyId),
        eq(companiesTable.ownerId, ownerId),
      ))
      .limit(1);
    if (!definitionCompany) return "missing";
    if (relatedCompanyId && relatedCompanyId !== definition.companyId) {
      return "mismatch";
    }
  }
  return "valid";
}

const allowedStatusTransitions: Record<WorkOrderStatus, WorkOrderStatus[]> = {
  planned: ["in_progress", "cancelled"],
  in_progress: ["paused", "completed", "cancelled"],
  paused: ["in_progress", "cancelled"],
  completed: [],
  cancelled: [],
};

export function canTransitionWorkOrder(
  fromStatus: WorkOrderStatus,
  toStatus: WorkOrderStatus,
): boolean {
  return allowedStatusTransitions[fromStatus].includes(toStatus);
}

function canTransitionOperation(
  fromStatus: WorkOrderOperationStatus,
  toStatus: WorkOrderOperationStatus,
): boolean {
  if (fromStatus === "pending") {
    return toStatus === "in_progress" || toStatus === "skipped";
  }
  if (fromStatus === "in_progress") {
    return toStatus === "completed" || toStatus === "skipped";
  }
  return false;
}

async function lockOwnedWorkOrder(
  tx: Transaction,
  workOrderId: string,
  access: ProductionAccess,
) {
  const [workOrder] = await tx
    .select()
    .from(workOrdersTable)
    .where(
      and(
        eq(workOrdersTable.id, workOrderId),
        ...workOrderScope(access),
      ),
    )
    .limit(1)
    .for("update");

  return workOrder ?? null;
}

export async function refreshWorkOrderProgress(
  tx: Transaction,
  workOrderId: string,
  ownerId: string,
): Promise<{ operationCount: number; progress: number | null }> {
  const operations = await tx
    .select({ status: workOrderOperationsTable.status })
    .from(workOrderOperationsTable)
    .where(
      and(
        eq(workOrderOperationsTable.workOrderId, workOrderId),
        eq(workOrderOperationsTable.ownerId, ownerId),
      ),
    );

  if (operations.length === 0) {
    return { operationCount: 0, progress: null };
  }

  const completedCount = operations.filter(
    (operation) =>
      operation.status === "completed" || operation.status === "skipped",
  ).length;
  const progress = Math.round((completedCount / operations.length) * 100);

  await tx
    .update(workOrdersTable)
    .set({ progress, updatedAt: new Date() })
    .where(
      and(
        eq(workOrdersTable.id, workOrderId),
        eq(workOrdersTable.ownerId, ownerId),
      ),
    );

  return { operationCount: operations.length, progress };
}

function serializeStatusEvent(event: typeof workOrderStatusEventsTable.$inferSelect) {
  const { ownerId: _ownerId, workOrderId: _workOrderId, ...publicEvent } = event;
  return {
    ...publicEvent,
    occurredAt: event.occurredAt,
  };
}

function serializeOperation(
  operation: typeof workOrderOperationsTable.$inferSelect,
): WorkOrderOperation {
  const {
    ownerId: _ownerId,
    workOrderId: _workOrderId,
    ...publicOperation
  } = operation;
  return {
    ...publicOperation,
    startedAt: operation.startedAt,
    finishedAt: operation.finishedAt,
  };
}

function serializeCarton(
  carton: typeof workOrderCartonsTable.$inferSelect,
  isShipped = false,
) {
  const {
    ownerId: _ownerId,
    workOrderId: _workOrderId,
    voidedById: _voidedById,
    ...publicCarton
  } = carton;
  return {
    ...publicCarton,
    createdAt: carton.createdAt,
    voidedAt: carton.voidedAt,
    isShipped,
  };
}

function nonblank(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function roundQuantity(value: number): number {
  return Math.round((value + Number.EPSILON) * 10_000) / 10_000;
}

function productionTraceAllocations(
  trackingMode: string | null,
  lotNumber: string | null,
  workOrderNumber: string,
  quantity: number,
  serialOffset: number,
): Array<{ identifier: string; quantity: number }> {
  if (trackingMode === "lot") {
    return quantity > 0
      ? [{ identifier: lotNumber?.trim() || `WO-${workOrderNumber}`, quantity }]
      : [];
  }
  if (trackingMode === "serial") {
    if (!Number.isInteger(quantity)) {
      throw new StockTraceConflictError("Seri takibi açık mamulde üretim girişi tam sayı olmalıdır.");
    }
    return Array.from({ length: quantity }, (_, index) => ({
      identifier: `WO-${workOrderNumber}-S${String(serialOffset + index + 1).padStart(6, "0")}`,
      quantity: 1,
    }));
  }
  return [];
}

router.put(
  "/work-orders/:id/quality-checkpoints",
  async (req, res, next): Promise<void> => {
    const access = await resolveProductionAccess(req, res);
    if (!access || !requireProductionPermission(access, "plan", res) ||
      !requireProductionMenuPermission(access, "operations", "edit", res)) return;
    const params = ReplaceWorkOrderQualityCheckpointsParams.safeParse(req.params);
    const input = ReplaceWorkOrderQualityCheckpointsBody.safeParse(req.body);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    if (!input.success) {
      res.status(400).json({ error: input.error.message });
      return;
    }
    try {
      const result = await db.transaction(async (tx) => {
        const workOrder = await lockOwnedWorkOrder(tx, params.data.id, access);
        if (!workOrder) return { kind: "work-order-missing" as const };
        if (workOrder.status !== "planned" && workOrder.status !== "in_progress") {
          return { kind: "work-order-not-editable" as const };
        }

        const existing = await tx.select({
          id: workOrderQualityCheckpointsTable.id,
          kind: workOrderQualityCheckpointsTable.kind,
          planId: workOrderQualityCheckpointsTable.planId,
          operationId: workOrderQualityCheckpointsTable.operationId,
        })
          .from(workOrderQualityCheckpointsTable)
          .where(and(
            eq(workOrderQualityCheckpointsTable.ownerId, access.ownerId),
            eq(workOrderQualityCheckpointsTable.workOrderId, workOrder.id),
          ));
        if (existing.length) {
          const existingIds = existing.map((checkpoint) => checkpoint.id);
          const [inspection] = await tx.select({ id: qualityInspectionsTable.id })
            .from(qualityInspectionsTable)
            .where(and(
              eq(qualityInspectionsTable.ownerId, access.ownerId),
              inArray(qualityInspectionsTable.checkpointId, existingIds),
            ))
            .limit(1);
          if (inspection) return { kind: "inspection-already-recorded" as const };
        }

        const checkpointInputs = input.data.checkpoints;
        const firstSamples = checkpointInputs.filter((checkpoint) => checkpoint.kind === "first_sample");
        const finals = checkpointInputs.filter((checkpoint) => checkpoint.kind === "final");
        if (firstSamples.length > 1 || finals.length > 1) {
          return { kind: "duplicate-checkpoint-kind" as const };
        }
        if (checkpointInputs.some((checkpoint, index) =>
          (checkpoint.kind === "first_sample" && index !== 0) ||
          (checkpoint.kind === "final" && index !== checkpointInputs.length - 1),
        )) return { kind: "invalid-checkpoint-order" as const };

        const operationIds = [...new Set(checkpointInputs.flatMap((checkpoint) =>
          checkpoint.operationId ? [checkpoint.operationId] : [],
        ))];
        const operations = await tx.select({
          id: workOrderOperationsTable.id,
          sequence: workOrderOperationsTable.sequence,
          status: workOrderOperationsTable.status,
        }).from(workOrderOperationsTable).where(and(
          eq(workOrderOperationsTable.ownerId, access.ownerId),
          eq(workOrderOperationsTable.workOrderId, workOrder.id),
        ));
        const operationById = new Map(operations.map((operation) => [operation.id, operation]));
        if (operationIds.some((operationId) => !operationById.has(operationId))) {
          return { kind: "operation-mismatch" as const };
        }
        const firstOperation = operations.slice().sort((left, right) => left.sequence - right.sequence)[0];
        if (firstSamples.length && firstSamples[0]!.operationId !== firstOperation?.id) {
          return { kind: "first-sample-operation-mismatch" as const };
        }

        const planIds = [...new Set(checkpointInputs.map((checkpoint) => checkpoint.planId))];
        const plans = planIds.length
          ? await tx.select({
              id: qualityControlPlansTable.id,
              stage: qualityControlPlansTable.stage,
              stockCardId: qualityControlPlansTable.stockCardId,
              isActive: qualityControlPlansTable.isActive,
            }).from(qualityControlPlansTable).where(and(
              eq(qualityControlPlansTable.ownerId, access.ownerId),
              inArray(qualityControlPlansTable.id, planIds),
            ))
          : [];
        if (plans.length !== planIds.length) return { kind: "plan-mismatch" as const };
        const planById = new Map(plans.map((plan) => [plan.id, plan]));
        for (const checkpoint of checkpointInputs) {
          const plan = planById.get(checkpoint.planId);
          const expectedStage = checkpoint.kind === "final" ? "final" : "process";
          if (!plan?.isActive || plan.stage !== expectedStage ||
            (plan.stockCardId && plan.stockCardId !== workOrder.stockCardId)) {
            return { kind: "plan-mismatch" as const };
          }
          if ((checkpoint.kind === "final") !== (checkpoint.operationId === null)) {
            return { kind: "operation-mismatch" as const };
          }
          const alreadyScheduled = existing.some((item) =>
            item.kind === checkpoint.kind &&
            item.planId === checkpoint.planId &&
            item.operationId === checkpoint.operationId,
          );
          if (checkpoint.kind === "process" && !alreadyScheduled &&
            !canScheduleProcessCheckpointAtOperation(operations, checkpoint.operationId!)) {
            return { kind: "checkpoint-stage-already-advanced" as const };
          }
        }

        if (existing.length) {
          await tx.delete(workOrderQualityCheckpointsTable).where(and(
            eq(workOrderQualityCheckpointsTable.ownerId, access.ownerId),
            eq(workOrderQualityCheckpointsTable.workOrderId, workOrder.id),
          ));
        }
        const inserted = checkpointInputs.length
          ? await tx.insert(workOrderQualityCheckpointsTable).values(checkpointInputs.map((checkpoint, index) => ({
              ownerId: access.ownerId,
              workOrderId: workOrder.id,
              sequence: index + 1,
              kind: checkpoint.kind,
              planId: checkpoint.planId,
              operationId: checkpoint.operationId,
              label: checkpoint.label.trim(),
            }))).returning()
          : [];
        return { kind: "saved" as const, checkpoints: inserted };
      });

      if (result.kind === "work-order-missing") {
        res.status(404).json({ error: "İş emri bulunamadı." });
        return;
      }
      const errors: Record<string, string> = {
        "work-order-not-editable": "Kontrol sırası yalnızca planlanmış veya üretimi devam eden iş emirlerinde düzenlenebilir.",
        "inspection-already-recorded": "Kontrol sonucu kaydedilmiş iş emrinin kontrol sırası değiştirilemez.",
        "duplicate-checkpoint-kind": "Bir iş emrinde en fazla bir ilk numune ve bir final kontrolü tanımlanabilir.",
        "invalid-checkpoint-order": "İlk numune ilk sırada, final kontrol son sırada olmalıdır.",
        "operation-mismatch": "Kontrol noktası seçilen iş emrindeki geçerli operasyonla eşleşmiyor.",
        "first-sample-operation-mismatch": "İlk numune ilk üretim operasyonuna bağlanmalıdır.",
        "checkpoint-stage-already-advanced": "Bu operasyonun ardından gelen bir aşama başlamış. Kontrol planını geriye dönük bağlamak yerine kalite sırasını ilerlememiş bir aşamadan tanımlayın.",
        "plan-mismatch": "Kontrol planı etkin olmalı, aşaması kontrol noktasıyla ve ürünü iş emriyle eşleşmelidir.",
      };
      if (result.kind !== "saved") {
        res.status(result.kind === "plan-mismatch" || result.kind.includes("mismatch") ? 400 : 409)
          .json({ error: errors[result.kind] ?? "Kontrol sırası kaydedilemedi." });
        return;
      }
      res.json(ReplaceWorkOrderQualityCheckpointsResponse.parse(
        result.checkpoints.map((checkpoint) => serializeQualityCheckpoint(checkpoint)),
      ));
    } catch (error) {
      next(error);
    }
  },
);

router.get("/work-orders/:id/execution", async (req, res): Promise<void> => {
  const access = await resolveProductionAccess(req, res);
  if (!access || !requireProductionPermission(access, "read", res) || !requireAnyProductionMenuPermission(access, ["workOrders", "operations"], "view", res)) return;
  const userId = access.ownerId;

  const params = GetWorkOrderExecutionParams.safeParse(req.params);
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

  const [events, operations, allCartons, productionReceiptRows] = await Promise.all([
    db
      .select()
      .from(workOrderStatusEventsTable)
      .where(
        and(
          eq(workOrderStatusEventsTable.workOrderId, params.data.id),
          eq(workOrderStatusEventsTable.ownerId, userId),
        ),
      )
      .orderBy(asc(workOrderStatusEventsTable.occurredAt)),
    db
      .select()
      .from(workOrderOperationsTable)
      .where(
        and(
          eq(workOrderOperationsTable.workOrderId, params.data.id),
          eq(workOrderOperationsTable.ownerId, userId),
        ),
      )
      .orderBy(asc(workOrderOperationsTable.sequence)),
    db
      .select()
      .from(workOrderCartonsTable)
      .where(
        and(
          eq(workOrderCartonsTable.workOrderId, params.data.id),
          eq(workOrderCartonsTable.ownerId, userId),
        ),
      )
      .orderBy(asc(workOrderCartonsTable.cartonNumber)),
    db
      .select({
        stockMovementId: stockMovementsTable.id,
        warehouseId: stockMovementsTable.warehouseId,
        warehouseName: warehousesTable.name,
        warehouseType: warehousesTable.type,
        locationId: stockMovementsTable.locationId,
        locationCode: stockLocationsTable.code,
        locationName: stockLocationsTable.name,
        quantity: stockMovementsTable.quantity,
      })
      .from(stockMovementsTable)
      .innerJoin(
        warehousesTable,
        eq(stockMovementsTable.warehouseId, warehousesTable.id),
      )
      .leftJoin(
        stockLocationsTable,
        eq(stockMovementsTable.locationId, stockLocationsTable.id),
      )
      .where(and(
        eq(stockMovementsTable.ownerId, userId),
        eq(warehousesTable.ownerId, userId),
        ...(access.branchId ? [eq(warehousesTable.branchId, access.branchId)] : []),
        eq(
          stockMovementsTable.sourceReference,
          workOrderStockReceiptReference(workOrder.id),
        ),
        eq(stockMovementsTable.movementType, "receipt"),
        eq(stockMovementsTable.receiptSource, "production"),
      ))
      .orderBy(asc(stockMovementsTable.createdAt)),
  ]);

  const checkpointRows = await db.select().from(workOrderQualityCheckpointsTable).where(and(
    eq(workOrderQualityCheckpointsTable.ownerId, userId),
    eq(workOrderQualityCheckpointsTable.workOrderId, workOrder.id),
  )).orderBy(asc(workOrderQualityCheckpointsTable.sequence));
  const latestByCheckpoint = await latestCheckpointInspections(
    checkpointRows.map((checkpoint) => checkpoint.id),
    userId,
  );
  const qualityCheckpoints = checkpointRows.map((checkpoint) =>
    serializeQualityCheckpoint(checkpoint, latestByCheckpoint.get(checkpoint.id)),
  );
  const finalCheckpoints = qualityCheckpoints.filter((checkpoint) => checkpoint.kind === "final");

  const finalPlans = workOrder.stockCardId
    ? await db.select({
        id: qualityControlPlansTable.id,
        stage: qualityControlPlansTable.stage,
        stockCardId: qualityControlPlansTable.stockCardId,
        isActive: qualityControlPlansTable.isActive,
      }).from(qualityControlPlansTable).where(and(
        eq(qualityControlPlansTable.ownerId, userId),
        eq(qualityControlPlansTable.stage, "final"),
        eq(qualityControlPlansTable.isActive, true),
        or(
          eq(qualityControlPlansTable.stockCardId, workOrder.stockCardId),
          isNull(qualityControlPlansTable.stockCardId),
        ),
      ))
    : [];
  const requiredPlan = workOrder.stockCardId
    ? selectRequiredFinalQualityPlan(finalPlans, workOrder.stockCardId)
    : { kind: "none" as const };
  const qualityGateRequired = requiredPlan.kind !== "none" || finalCheckpoints.length > 0;
  const finalInspections = finalCheckpoints.length
    ? await db.select().from(qualityInspectionsTable).where(and(
        eq(qualityInspectionsTable.ownerId, userId),
        eq(qualityInspectionsTable.workOrderId, workOrder.id),
        inArray(qualityInspectionsTable.checkpointId, finalCheckpoints.map((checkpoint) => checkpoint.id)),
      )).orderBy(desc(qualityInspectionsTable.createdAt))
    : qualityGateRequired
    ? await withOptionalGoodsReceiptItemColumn(async (useLegacySelection) => {
        if (useLegacySelection) {
          return db.select(legacyQualityInspectionSelection).from(qualityInspectionsTable).where(and(
            eq(qualityInspectionsTable.ownerId, userId),
            eq(qualityInspectionsTable.workOrderId, workOrder.id),
            eq(qualityInspectionsTable.stage, "final"),
            ...(requiredPlan.kind === "selected" ? [eq(qualityInspectionsTable.planId, requiredPlan.plan.id)] : []),
          )).orderBy(desc(qualityInspectionsTable.createdAt));
        }
        return db.select().from(qualityInspectionsTable).where(and(
          eq(qualityInspectionsTable.ownerId, userId),
          eq(qualityInspectionsTable.workOrderId, workOrder.id),
          eq(qualityInspectionsTable.stage, "final"),
          ...(requiredPlan.kind === "selected" ? [eq(qualityInspectionsTable.planId, requiredPlan.plan.id)] : []),
        )).orderBy(desc(qualityInspectionsTable.createdAt));
      })
    : [];
  const matchingInspectionIds = finalInspections.map((inspection) => inspection.id);
  const activeQualityHolds = matchingInspectionIds.length
    ? await db.select({ quantity: qualityHoldsTable.quantity })
        .from(qualityHoldsTable)
        .where(and(
          eq(qualityHoldsTable.ownerId, userId),
          eq(qualityHoldsTable.status, "active"),
          inArray(qualityHoldsTable.inspectionId, matchingInspectionIds),
        ))
    : [];
  const qualityHeldQuantity = Math.round((
    activeQualityHolds.reduce((sum, hold) => sum + hold.quantity, 0) + Number.EPSILON
  ) * 10_000) / 10_000;
  const approvedFinalOutput = finalInspections.reduce(
    (sum, inspection) => sum + Number(inspection.acceptedQuantity),
    0,
  );
  const latestFinalStatus = finalInspections[0]?.status;
  const qualityGateStatus = finalCheckpoints.length
    ? finalCheckpoints[0]?.status ?? "pending"
    : !qualityGateRequired
    ? "not_required"
    : latestFinalStatus === "failed" && qualityHeldQuantity === 0 && approvedFinalOutput > 0
      ? "passed"
      : latestFinalStatus ?? "pending";
  const primaryReceipt = productionReceiptRows.find(
    (row) => row.warehouseType !== "quarantine" && row.warehouseType !== "scrap",
  ) ?? productionReceiptRows[0];

  const shipmentLinks = allCartons.length
    ? await db
        .select({ cartonId: shipmentItemsTable.cartonId })
        .from(shipmentItemsTable)
        .where(
          and(
            eq(shipmentItemsTable.ownerId, userId),
            inArray(
              shipmentItemsTable.cartonId,
              allCartons.map((carton) => carton.id),
            ),
          ),
        )
    : [];
  const shippedCartonIds = new Set(
    shipmentLinks.flatMap((item) => item.cartonId ? [item.cartonId] : []),
  );
  const cartons = allCartons.filter((carton) => carton.voidedAt === null);
  const voidedCartons = allCartons.filter((carton) => carton.voidedAt !== null);
  const packedQuantity = cartons.reduce(
    (total, carton) => total + carton.quantity,
    0,
  );
  const scrapRows = await db.select({ quantity: workOrderScrapRecordsTable.quantity })
    .from(workOrderScrapRecordsTable)
    .where(and(
      eq(workOrderScrapRecordsTable.ownerId, userId),
      eq(workOrderScrapRecordsTable.workOrderId, workOrder.id),
    ));
  const scrapQuantity = scrapRows.reduce((total, row) => total + Number(row.quantity), 0);
  const execution: WorkOrderExecution = {
    statusEvents: events.map(serializeStatusEvent),
    operations: operations.map(serializeOperation),
    qualityCheckpoints,
    cartons: cartons.map((carton) =>
      serializeCarton(carton, shippedCartonIds.has(carton.id)),
    ),
    voidedCartons: voidedCartons.map((carton) =>
      serializeCarton(carton, shippedCartonIds.has(carton.id)),
    ),
    cartonCount: cartons.length,
    packedQuantity,
    remainingQuantity: Math.max(0, workOrder.quantity - packedQuantity - scrapQuantity),
    scrapQuantity: Math.round((scrapQuantity + Number.EPSILON) * 10_000) / 10_000,
    productionReceipt: primaryReceipt
      ? serializeStockReceipt({
          stockMovementId: primaryReceipt.stockMovementId,
          warehouseId: primaryReceipt.warehouseId,
          warehouseName: primaryReceipt.warehouseName,
          locationId: primaryReceipt.locationId,
          locationCode: primaryReceipt.locationCode,
          locationName: primaryReceipt.locationName,
          quantity: primaryReceipt.quantity,
        })
      : null,
    qualityGateRequired,
    qualityGateStatus,
    qualityHeldQuantity,
    productionReceiptRecorded: productionReceiptRows.length > 0,
  };

  res.json(GetWorkOrderExecutionResponse.parse(execution));
});

router.get("/work-orders/:id/cost", async (req, res): Promise<void> => {
  const access = await resolveProductionAccess(req, res);
  if (!access || !requireProductionPermission(access, "read", res) ||
      !requireAnyProductionMenuPermission(access, ["workOrders", "operations"], "view", res)) return;
  if (!access.isOwner) {
    res.status(403).json({ error: "Üretim maliyeti ayrıntısını yalnızca firma sahibi görüntüleyebilir." });
    return;
  }
  const params = GetWorkOrderCostBreakdownParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const [workOrder] = await db.select({ id: workOrdersTable.id })
    .from(workOrdersTable)
    .where(and(
      eq(workOrdersTable.id, params.data.id),
      ...workOrderScope(access),
    ))
    .limit(1);
  if (!workOrder) {
    res.status(404).json({ error: "İş emri bulunamadı." });
    return;
  }
  const cost = await db.transaction((tx) =>
    calculateWorkOrderCost(tx, access.ownerId, workOrder.id),
  );
  res.json(GetWorkOrderCostBreakdownResponse.parse(cost));
});

router.get("/work-orders/:id/scrap-records", async (req, res): Promise<void> => {
  const access = await resolveProductionAccess(req, res);
  if (!access || !requireProductionPermission(access, "read", res) ||
      !requireAnyProductionMenuPermission(access, ["workOrders", "operations"], "view", res)) return;
  const params = GetWorkOrderScrapRecordsParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const [workOrder] = await db.select({ id: workOrdersTable.id })
    .from(workOrdersTable)
    .where(and(
      eq(workOrdersTable.id, params.data.id),
      eq(workOrdersTable.ownerId, access.ownerId),
    ))
    .limit(1);
  if (!workOrder) {
    res.status(404).json({ error: "İş emri bulunamadı." });
    return;
  }
  const items = await db.select({
    id: workOrderScrapRecordsTable.id,
    operationId: workOrderScrapRecordsTable.operationId,
    quantity: workOrderScrapRecordsTable.quantity,
    reason: workOrderScrapRecordsTable.reason,
    createdAt: workOrderScrapRecordsTable.createdAt,
  }).from(workOrderScrapRecordsTable)
    .where(and(
      eq(workOrderScrapRecordsTable.ownerId, access.ownerId),
      eq(workOrderScrapRecordsTable.workOrderId, workOrder.id),
    ))
    .orderBy(desc(workOrderScrapRecordsTable.createdAt));
  res.json(GetWorkOrderScrapRecordsResponse.parse({
    items,
    totalQuantity: items.reduce((sum, item) => sum + Number(item.quantity), 0),
  }));
});

router.post("/work-orders/:id/scrap-records", async (req, res): Promise<void> => {
  const access = await resolveProductionAccess(req, res);
  if (!access || !requireProductionPermission(access, "execute", res) ||
      !requireProductionMenuPermission(access, "operations", "edit", res)) return;
  const params = CreateWorkOrderScrapRecordParams.safeParse(req.params);
  const body = CreateWorkOrderScrapRecordBody.safeParse(req.body);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  if (!body.success) {
    res.status(400).json({ error: body.error.message });
    return;
  }
  const result = await db.transaction(async (tx) => {
    const [workOrder] = await tx.select().from(workOrdersTable).where(and(
      eq(workOrdersTable.id, params.data.id),
      eq(workOrdersTable.ownerId, access.ownerId),
    )).limit(1).for("update");
    if (!workOrder) return { kind: "missing" as const };
    if (workOrder.status !== "in_progress" && workOrder.status !== "paused") {
      return { kind: "not-active" as const };
    }
    const [receipt] = await tx.select({ id: stockMovementsTable.id }).from(stockMovementsTable).where(and(
      eq(stockMovementsTable.ownerId, access.ownerId),
      eq(stockMovementsTable.sourceReference, workOrderStockReceiptReference(workOrder.id)),
      eq(stockMovementsTable.receiptSource, "production"),
      eq(stockMovementsTable.movementType, "receipt"),
    )).limit(1);
    if (receipt) return { kind: "already-received" as const };
    if (body.data.operationId) {
      const [operation] = await tx.select({ id: workOrderOperationsTable.id })
        .from(workOrderOperationsTable)
        .where(and(
          eq(workOrderOperationsTable.id, body.data.operationId),
          eq(workOrderOperationsTable.ownerId, access.ownerId),
          eq(workOrderOperationsTable.workOrderId, workOrder.id),
        ))
        .limit(1);
      if (!operation) return { kind: "operation-missing" as const };
    }
    const [cartons, scrapRows] = await Promise.all([
      tx.select({ quantity: workOrderCartonsTable.quantity }).from(workOrderCartonsTable).where(and(
        eq(workOrderCartonsTable.ownerId, access.ownerId),
        eq(workOrderCartonsTable.workOrderId, workOrder.id),
        isNull(workOrderCartonsTable.voidedAt),
      )),
      tx.select({ quantity: workOrderScrapRecordsTable.quantity }).from(workOrderScrapRecordsTable).where(and(
        eq(workOrderScrapRecordsTable.ownerId, access.ownerId),
        eq(workOrderScrapRecordsTable.workOrderId, workOrder.id),
      )),
    ]);
    const packed = cartons.reduce((sum, row) => sum + Number(row.quantity), 0);
    const scrapped = scrapRows.reduce((sum, row) => sum + Number(row.quantity), 0);
    const available = Math.max(0, workOrder.quantity - packed - scrapped);
    if (body.data.quantity > available) return { kind: "quantity-exceeds" as const, available };
    const [record] = await tx.insert(workOrderScrapRecordsTable).values({
      ownerId: access.ownerId,
      workOrderId: workOrder.id,
      operationId: body.data.operationId ?? null,
      quantity: body.data.quantity,
      reason: body.data.reason.trim(),
    }).returning();
    if (!record) throw new Error("Fire kaydı oluşturulamadı.");
    await tx.insert(activitiesTable).values({
      ownerId: access.ownerId,
      entityType: "work_order",
      entityId: workOrder.id,
      title: "Üretim firesi kaydedildi",
      details: `${workOrder.workOrderNumber} · ${record.quantity} adet · ${record.reason}`,
    });
    return { kind: "created" as const, record };
  });
  if (result.kind === "missing") {
    res.status(404).json({ error: "İş emri bulunamadı." });
    return;
  }
  if (result.kind === "not-active" || result.kind === "already-received") {
    res.status(409).json({ error: result.kind === "not-active" ? "Fire yalnız devam eden veya duraklatılmış iş emrinde kaydedilebilir." : "Stoğa aktarılmış iş emrine fire eklenemez." });
    return;
  }
  if (result.kind === "operation-missing") {
    res.status(404).json({ error: "Seçilen operasyon bu iş emrine ait değil." });
    return;
  }
  if (result.kind === "quantity-exceeds") {
    res.status(409).json({ error: `Fire miktarı paketlenen üretimle birlikte iş emri miktarını aşamaz. Kalan miktar: ${result.available}.` });
    return;
  }
  res.status(201).json(CreateWorkOrderScrapRecordResponse.parse({
    id: result.record.id,
    operationId: result.record.operationId,
    quantity: Number(result.record.quantity),
    reason: result.record.reason,
    createdAt: result.record.createdAt,
  }));
});

router.post(
  "/work-orders/:id/stock-receipt",
  async (req, res, next): Promise<void> => {
    const access = await resolveProductionAccess(req, res);
    if (!access) return;
    if (!access.isOwner) {
      res.status(403).json({
        error: "Tamamlanan üretimi stoğa alma işlemini yalnızca firma sahibi yapabilir.",
      });
      return;
    }

    const params = CreateWorkOrderStockReceiptParams.safeParse(req.params);
    const input = CreateWorkOrderStockReceiptBody.safeParse(req.body);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    if (!input.success) {
      res.status(400).json({ error: input.error.message });
      return;
    }

    try {
      const result = await db.transaction(async (tx) => {
        const workOrder = await lockOwnedWorkOrder(
          tx,
          params.data.id,
          access,
        );
        if (!workOrder) return { kind: "missing" as const };
        if (workOrder.status !== "completed") {
          return { kind: "not-completed" as const };
        }

        const sourceReference = workOrderStockReceiptReference(workOrder.id);
        const existingReceipts = await tx
          .select({
            stockMovementId: stockMovementsTable.id,
            warehouseId: stockMovementsTable.warehouseId,
            warehouseName: warehousesTable.name,
            warehouseType: warehousesTable.type,
            locationId: stockMovementsTable.locationId,
            locationCode: stockLocationsTable.code,
            locationName: stockLocationsTable.name,
            quantity: stockMovementsTable.quantity,
          })
          .from(stockMovementsTable)
          .innerJoin(
            warehousesTable,
            eq(stockMovementsTable.warehouseId, warehousesTable.id),
          )
          .leftJoin(
            stockLocationsTable,
            eq(stockMovementsTable.locationId, stockLocationsTable.id),
          )
          .where(and(
            eq(stockMovementsTable.ownerId, access.ownerId),
            eq(warehousesTable.ownerId, access.ownerId),
            ...(access.branchId ? [eq(warehousesTable.branchId, access.branchId)] : []),
            eq(stockMovementsTable.sourceReference, sourceReference),
            eq(stockMovementsTable.movementType, "receipt"),
            eq(stockMovementsTable.receiptSource, "production"),
          ))
          .orderBy(asc(stockMovementsTable.createdAt));
        const existingReceipt = existingReceipts.find(
          (row) => row.warehouseType !== "quarantine" && row.warehouseType !== "scrap",
        ) ?? existingReceipts[0];
        if (existingReceipt) {
          return {
            kind: "existing" as const,
            receipt: serializeStockReceipt(existingReceipt),
          };
        }

        if (!workOrder.stockCardId) {
          return { kind: "stock-card-unlinked" as const };
        }
        const [stockCard] = await tx
          .select()
          .from(stockCardsTable)
          .where(and(
            eq(stockCardsTable.id, workOrder.stockCardId),
            eq(stockCardsTable.ownerId, access.ownerId),
          ))
          .limit(1)
          .for("update");
        if (!stockCard) return { kind: "stock-card-missing" as const };
        const finalPlans = await tx.select({
          id: qualityControlPlansTable.id,
          stage: qualityControlPlansTable.stage,
          stockCardId: qualityControlPlansTable.stockCardId,
          isActive: qualityControlPlansTable.isActive,
        }).from(qualityControlPlansTable).where(and(
          eq(qualityControlPlansTable.ownerId, access.ownerId),
          eq(qualityControlPlansTable.stage, "final"),
          eq(qualityControlPlansTable.isActive, true),
          or(
            eq(qualityControlPlansTable.stockCardId, stockCard.id),
            isNull(qualityControlPlansTable.stockCardId),
          ),
        ));
        const [finalCheckpoint] = await tx.select().from(workOrderQualityCheckpointsTable).where(and(
          eq(workOrderQualityCheckpointsTable.ownerId, access.ownerId),
          eq(workOrderQualityCheckpointsTable.workOrderId, workOrder.id),
          eq(workOrderQualityCheckpointsTable.kind, "final"),
        )).orderBy(asc(workOrderQualityCheckpointsTable.sequence)).limit(1);
        const requiredPlan = finalCheckpoint
          ? { kind: "selected" as const, plan: { id: finalCheckpoint.planId } }
          : selectRequiredFinalQualityPlan(finalPlans, stockCard.id);
        if (requiredPlan.kind === "ambiguous") return { kind: "final-plan-ambiguous" as const };

        const [warehouse] = await tx
          .select({ id: warehousesTable.id, name: warehousesTable.name, type: warehousesTable.type })
          .from(warehousesTable)
          .where(and(
            eq(warehousesTable.id, input.data.warehouseId),
            eq(warehousesTable.ownerId, access.ownerId),
            ...(access.branchId ? [eq(warehousesTable.branchId, access.branchId)] : []),
          ))
          .limit(1)
          .for("update");
        if (!warehouse) return { kind: "warehouse-missing" as const };
        let location: { id: string; code: string; name: string } | null = null;
        if (input.data.locationId) {
          const [foundLocation] = await tx
            .select({
              id: stockLocationsTable.id,
              code: stockLocationsTable.code,
              name: stockLocationsTable.name,
            })
            .from(stockLocationsTable)
            .where(and(
              eq(stockLocationsTable.id, input.data.locationId),
              eq(stockLocationsTable.ownerId, access.ownerId),
              eq(stockLocationsTable.warehouseId, warehouse.id),
              eq(stockLocationsTable.isActive, "active"),
            ))
            .limit(1);
          if (!foundLocation) return { kind: "location-invalid" as const };
          location = foundLocation;
        }

        const activeCartons = await tx
          .select({ quantity: workOrderCartonsTable.quantity })
          .from(workOrderCartonsTable)
          .where(and(
            eq(workOrderCartonsTable.workOrderId, workOrder.id),
            eq(workOrderCartonsTable.ownerId, access.ownerId),
            isNull(workOrderCartonsTable.voidedAt),
          ));
        const packedQuantity = activeCartons.reduce(
          (total, carton) => total + carton.quantity,
          0,
        );
        if (packedQuantity <= 0) {
          return { kind: "no-packed-quantity" as const };
        }
        if (packedQuantity > workOrder.quantity) {
          return { kind: "packed-over-plan" as const };
        }

        let acceptedQuantity = packedQuantity;
        let rejectedQuantity = 0;
        let quarantineWarehouse: { id: string; name: string; type: string } | null = null;
        let quarantineLocation: { id: string; code: string; name: string } | null = null;
        let finalInspection: typeof qualityInspectionsTable.$inferSelect | null = null;
        if (requiredPlan.kind === "selected") {
          if (warehouse.type === "quarantine" || warehouse.type === "scrap") {
            return { kind: "final-normal-warehouse-required" as const };
          }
          const [inspection] = finalCheckpoint
            ? await tx.select().from(qualityInspectionsTable).where(and(
                eq(qualityInspectionsTable.ownerId, access.ownerId),
                eq(qualityInspectionsTable.workOrderId, workOrder.id),
                eq(qualityInspectionsTable.checkpointId, finalCheckpoint.id),
                eq(qualityInspectionsTable.planId, requiredPlan.plan.id),
                eq(qualityInspectionsTable.stage, "final"),
                isNull(qualityInspectionsTable.reinspectionOfId),
              )).orderBy(desc(qualityInspectionsTable.createdAt)).limit(1)
            : await withOptionalGoodsReceiptItemColumn(async (useLegacySelection) => {
                if (useLegacySelection) {
                  return tx.select(legacyQualityInspectionSelection).from(qualityInspectionsTable).where(and(
                    eq(qualityInspectionsTable.ownerId, access.ownerId),
                    eq(qualityInspectionsTable.workOrderId, workOrder.id),
                    eq(qualityInspectionsTable.planId, requiredPlan.plan.id),
                    eq(qualityInspectionsTable.stage, "final"),
                    isNull(qualityInspectionsTable.reinspectionOfId),
                  )).orderBy(desc(qualityInspectionsTable.createdAt)).limit(1);
                }
                return tx.select().from(qualityInspectionsTable).where(and(
                  eq(qualityInspectionsTable.ownerId, access.ownerId),
                  eq(qualityInspectionsTable.workOrderId, workOrder.id),
                  eq(qualityInspectionsTable.planId, requiredPlan.plan.id),
                  eq(qualityInspectionsTable.stage, "final"),
                  isNull(qualityInspectionsTable.reinspectionOfId),
                )).orderBy(desc(qualityInspectionsTable.createdAt)).limit(1);
              });
          if (!inspection) return { kind: "final-inspection-required" as const };
          if (roundQuantity(inspection.quantity) !== roundQuantity(packedQuantity)) {
            return { kind: "final-inspection-quantity-or-destination-mismatch" as const };
          }
          acceptedQuantity = roundQuantity(inspection.acceptedQuantity);
          rejectedQuantity = roundQuantity(inspection.rejectedQuantity);
          if (roundQuantity(acceptedQuantity + rejectedQuantity) !== roundQuantity(packedQuantity)) {
            return { kind: "final-inspection-quantity-or-destination-mismatch" as const };
          }
          finalInspection = inspection;
          if (rejectedQuantity > 0) {
            if (!inspection.quarantineWarehouseId) return { kind: "final-quarantine-required" as const };
            const [foundQuarantine] = await tx.select({
              id: warehousesTable.id,
              name: warehousesTable.name,
              type: warehousesTable.type,
            }).from(warehousesTable).where(and(
              eq(warehousesTable.id, inspection.quarantineWarehouseId),
              eq(warehousesTable.ownerId, access.ownerId),
              ...(access.branchId ? [eq(warehousesTable.branchId, access.branchId)] : []),
            )).limit(1).for("update");
            if (!foundQuarantine || foundQuarantine.type !== "quarantine") {
              return { kind: "final-quarantine-required" as const };
            }
            quarantineWarehouse = foundQuarantine;
            if (inspection.quarantineLocationId) {
              const [foundQuarantineLocation] = await tx.select({
                id: stockLocationsTable.id,
                code: stockLocationsTable.code,
                name: stockLocationsTable.name,
              }).from(stockLocationsTable).where(and(
                eq(stockLocationsTable.id, inspection.quarantineLocationId),
                eq(stockLocationsTable.ownerId, access.ownerId),
                eq(stockLocationsTable.warehouseId, foundQuarantine.id),
                eq(stockLocationsTable.isActive, "active"),
              )).limit(1);
              if (!foundQuarantineLocation) return { kind: "final-quarantine-location-invalid" as const };
              quarantineLocation = foundQuarantineLocation;
            }
          }
        }

        const costBreakdown = await calculateWorkOrderCost(tx, access.ownerId, workOrder.id);
        if (costBreakdown.status !== "ready" || costBreakdown.unitCost === null) {
          return {
            kind: "cost-incomplete" as const,
            details: costBreakdown.missingPrerequisites,
          };
        }
        acceptedQuantity = costBreakdown.outputQuantity;
        rejectedQuantity = 0;
        const unitCost = roundStockCost(costBreakdown.unitCost);
        const receiptRows: Array<{
          movement: typeof stockMovementsTable.$inferSelect;
          warehouseId: string;
          warehouseName: string;
          locationId: string | null;
          locationCode: string | null;
          locationName: string | null;
          quantity: number;
        }> = [];
        const destinations = [
          ...(acceptedQuantity > 0 ? [{
            warehouseId: warehouse.id,
            warehouseName: warehouse.name,
            locationId: location?.id ?? null,
            locationCode: location?.code ?? null,
            locationName: location?.name ?? null,
            quantity: acceptedQuantity,
            label: "kabul edilen üretim girişi",
          }] : []),
          ...(rejectedQuantity > 0 && quarantineWarehouse ? [{
            warehouseId: quarantineWarehouse.id,
            warehouseName: quarantineWarehouse.name,
            locationId: quarantineLocation?.id ?? null,
            locationCode: quarantineLocation?.code ?? null,
            locationName: quarantineLocation?.name ?? null,
            quantity: rejectedQuantity,
            label: "kalite karantina girişi",
          }] : []),
        ];
        let serialOffset = 0;
        for (const destination of destinations) {
          await ensureStockCostInitialized(tx, access.ownerId, stockCard, destination.warehouseId);
          const [movement] = await tx.insert(stockMovementsTable).values({
            ownerId: access.ownerId,
            stockCardId: stockCard.id,
            movementType: "receipt",
            warehouseId: destination.warehouseId,
            targetWarehouseId: null,
            locationId: destination.locationId,
            quantity: destination.quantity,
            movementDate: movementDateInIstanbul(),
            notes: `İş emri ${workOrder.workOrderNumber} ${destination.label}`,
            stockCountId: null,
            shipmentId: null,
            receiptSource: "production",
            sourceReference,
            unitCost,
            totalCost: roundStockCost(destination.quantity * unitCost),
          }).returning();
          if (!movement) throw new Error("Üretim stok girişi oluşturulamadı.");
          const traceAllocations = productionTraceAllocations(
            stockCard.trackingMode,
            workOrder.lotNumber,
            workOrder.workOrderNumber,
            destination.quantity,
            serialOffset,
          );
          if (stockCard.trackingMode === "serial") serialOffset += destination.quantity;
          await recordStockTraceAllocations(tx, {
            ownerId: access.ownerId,
            stockCardId: stockCard.id,
            movement,
            allocations: traceAllocations,
          });
          receiptRows.push({ movement, ...destination });
          await addStockCostLayer(tx, {
            ownerId: access.ownerId,
            stockCardId: stockCard.id,
            warehouseId: destination.warehouseId,
            movementId: movement.id,
            layerType: "receipt",
            quantity: destination.quantity,
            unitCost,
          });
        }
        if (rejectedQuantity > 0 && finalInspection && quarantineWarehouse) {
          await tx.insert(qualityHoldsTable).values({
            ownerId: access.ownerId,
            branchId: workOrder.branchId,
            inspectionId: finalInspection.id,
            stockCardId: stockCard.id,
            sourceWarehouseId: warehouse.id,
            sourceLocationId: location?.id ?? null,
            quarantineWarehouseId: quarantineWarehouse.id,
            quarantineLocationId: quarantineLocation?.id ?? null,
            quantity: rejectedQuantity,
            status: "active",
            quarantineMovementId: receiptRows.find((row) => row.warehouseId === quarantineWarehouse!.id)!.movement.id,
          });
        }
        await tx
          .update(workOrdersTable)
          .set({ updatedAt: new Date() })
          .where(and(
            eq(workOrdersTable.id, workOrder.id),
            eq(workOrdersTable.ownerId, access.ownerId),
          ));
        await tx.insert(activitiesTable).values({
          ownerId: access.ownerId,
          entityType: "work_order",
          entityId: workOrder.id,
          title: rejectedQuantity > 0 ? "Üretim kalite kontrolüne göre depoya alındı" : "Tamamlanan üretim depoya alındı",
          details: `${workOrder.workOrderNumber} · Kabul: ${acceptedQuantity} ${stockCard.mainUnit}${location ? ` · ${warehouse.name} · ${location.code}` : ` · ${warehouse.name}`}${rejectedQuantity > 0 ? ` · Karantina: ${rejectedQuantity} ${stockCard.mainUnit} · ${quarantineWarehouse?.name ?? ""}` : ""}`,
        });

        const primaryRow = receiptRows.find((row) => row.warehouseId === warehouse.id) ?? receiptRows[0];
        if (!primaryRow) throw new Error("Üretim stok hareketi oluşturulamadı.");
        return {
          kind: "created" as const,
          receipt: serializeStockReceipt({
            stockMovementId: primaryRow.movement.id,
            warehouseId: primaryRow.warehouseId,
            warehouseName: primaryRow.warehouseName,
            locationId: primaryRow.locationId,
            locationCode: primaryRow.locationCode,
            locationName: primaryRow.locationName,
            quantity: primaryRow.quantity,
          }),
        };
      });

      if (result.kind === "missing") {
        res.status(404).json({ error: "İş emri bulunamadı." });
        return;
      }
      if (result.kind === "not-completed") {
        res.status(409).json({
          error: "İş emri tamamlanmadan üretim stoğa alınamaz.",
        });
        return;
      }
      if (result.kind === "stock-card-unlinked") {
        res.status(409).json({
          error: "İş emri mamul stok kartına bağlı değil.",
        });
        return;
      }
      if (result.kind === "stock-card-missing") {
        res.status(404).json({ error: "İş emrine bağlı stok kartı bulunamadı." });
        return;
      }
      if (result.kind === "final-plan-ambiguous") {
        res.status(409).json({ error: "Bu ürün için birden fazla etkin Final kontrol planı var. Tek bir planı etkin bırakın." });
        return;
      }
      if (result.kind === "final-inspection-required") {
        res.status(409).json({ error: "Bu mamul için normal stoğa girişten önce iş emrine bağlı Final kalite kontrolünü tamamlayın." });
        return;
      }
      if (result.kind === "final-normal-warehouse-required") {
        res.status(409).json({ error: "Kabul edilen mamul miktarı karantina veya hurda deposuna değil, normal/emanet depoya alınmalıdır." });
        return;
      }
      if (result.kind === "final-inspection-quantity-or-destination-mismatch") {
        res.status(409).json({ error: "Final kontrol miktarı paketlenmiş iş emri miktarıyla aynı olmalıdır." });
        return;
      }
      if (result.kind === "final-quarantine-required") {
        res.status(409).json({ error: "Reddedilen miktar için geçerli bir karantina deposu seçilmemiş. Kalite kontrol kaydını düzeltin." });
        return;
      }
      if (result.kind === "final-quarantine-location-invalid") {
        res.status(409).json({ error: "Kalite kontrol kaydındaki karantina rafı artık etkin değil veya bu depoya ait değil." });
        return;
      }
      if (result.kind === "cost-incomplete") {
        res.status(409).json({
          error: "Üretim maliyeti ve kalite onayı tamamlanmadan mamul stoğa aktarılamaz.",
          missingPrerequisites: result.details,
        });
        return;
      }
      if (result.kind === "warehouse-missing") {
        res.status(404).json({ error: "Seçilen depo bulunamadı." });
        return;
      }
      if (result.kind === "location-invalid") {
        res.status(400).json({ error: "Seçilen mamul giriş rafı bulunamadı, etkin değil veya seçilen depoya ait değil." });
        return;
      }
      if (result.kind === "no-packed-quantity") {
        res.status(409).json({
          error: "Stoka almak için iş emrinde en az bir aktif koli bulunmalıdır.",
        });
        return;
      }
      if (result.kind === "packed-over-plan") {
        res.status(409).json({
          error: "Aktif koli miktarı iş emrinin planlanan miktarını aşıyor.",
        });
        return;
      }

      res
        .status(result.kind === "existing" ? 200 : 201)
        .json(CreateWorkOrderStockReceiptResponse.parse(result.receipt));
    } catch (error) {
      if (error instanceof LegacyNegativeStockError || error instanceof StockTraceConflictError) {
        res.status(409).json({ error: error.message });
        return;
      }
      next(error);
    }
  },
);

router.post("/work-orders/:id/status", async (req, res, next): Promise<void> => {
  const access = await resolveProductionAccess(req, res);
  if (!access || !requireProductionPermission(access, "execute", res) || !requireProductionMenuPermission(access, "operations", "edit", res)) return;
  const userId = access.ownerId;

  const params = TransitionWorkOrderStatusParams.safeParse(req.params);
  const input = TransitionWorkOrderStatusBody.safeParse(req.body);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  if (!input.success) {
    res.status(400).json({ error: input.error.message });
    return;
  }

  const note = input.data.note === undefined ? null : nonblank(input.data.note);
  if (input.data.note !== undefined && !note) {
    res.status(400).json({ error: "Durum notu boş olamaz." });
    return;
  }

  try {
    const result = await db.transaction(async (tx) => {
      const workOrder = await lockOwnedWorkOrder(
        tx,
        params.data.id,
        access,
      );
      if (!workOrder) return { kind: "missing" as const };
      if (!canTransitionWorkOrder(workOrder.status, input.data.status)) {
        return { kind: "conflict" as const };
      }

      if (input.data.status === "completed") {
        const operations = await tx
          .select({ status: workOrderOperationsTable.status })
          .from(workOrderOperationsTable)
          .where(
            and(
              eq(workOrderOperationsTable.workOrderId, workOrder.id),
              eq(workOrderOperationsTable.ownerId, userId),
            ),
          );
        if (
          operations.some(
            (operation) =>
              operation.status !== "completed" && operation.status !== "skipped",
          )
        ) {
          return { kind: "operations_pending" as const };
        }
        const productionCheckpoints = checkpointsBlockingWorkOrderCompletion(await tx.select()
          .from(workOrderQualityCheckpointsTable)
          .where(and(
            eq(workOrderQualityCheckpointsTable.ownerId, userId),
            eq(workOrderQualityCheckpointsTable.workOrderId, workOrder.id),
          )));
        for (const checkpoint of productionCheckpoints) {
          if (!(await checkpointHasPassed(tx, userId, checkpoint.id))) {
            return { kind: "quality-checkpoint-pending" as const };
          }
        }
      }

      const [event] = await tx
        .insert(workOrderStatusEventsTable)
        .values({
          ownerId: userId,
          workOrderId: workOrder.id,
          fromStatus: workOrder.status,
          toStatus: input.data.status,
          note,
        })
        .returning();
      await tx
        .update(workOrdersTable)
        .set({
          status: input.data.status,
          progress:
            input.data.status === "completed" ? 100 : workOrder.progress,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(workOrdersTable.id, workOrder.id),
            eq(workOrdersTable.ownerId, userId),
          ),
        );
      await tx.insert(activitiesTable).values({
        ownerId: userId,
        entityType: "work_order",
        entityId: workOrder.id,
        title: "İş emri durumu değişti",
        details: `${workOrder.workOrderNumber} · ${input.data.status.replaceAll("_", " ")}`,
      });

      return { kind: "created" as const, event };
    });

    if (result.kind === "missing") {
      res.status(404).json({ error: "İş emri bulunamadı." });
      return;
    }
    if (result.kind === "operations_pending") {
      res.status(409).json({
        error: "İş emri tamamlanamaz; tüm operasyonlar tamamlanmalı veya atlanmalı.",
      });
      return;
    }
    if (result.kind === "quality-checkpoint-pending") {
      res.status(409).json({
        error: "İş emri tamamlanmadan önce ilk numune ve tüm proses kontrol noktaları kalite tarafından onaylanmalıdır.",
      });
      return;
    }
    if (result.kind === "conflict") {
      res.status(409).json({
        error: "Bu iş emri için izin verilen bir durum geçişi değil.",
      });
      return;
    }

    res
      .status(201)
      .json(
        TransitionWorkOrderStatusResponse.parse(
          serializeStatusEvent(result.event),
        ),
      );
  } catch (error) {
    next(error);
  }
});

router.post(
  "/work-orders/:id/operations",
  async (req, res, next): Promise<void> => {
    const access = await resolveProductionAccess(req, res);
    if (!access || !requireProductionPermission(access, "execute", res) || !requireProductionMenuPermission(access, "operations", "edit", res)) return;
    const userId = access.ownerId;

    const params = AddWorkOrderOperationParams.safeParse(req.params);
    const input = AddWorkOrderOperationBody.safeParse(req.body);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    if (!input.success) {
      res.status(400).json({ error: input.error.message });
      return;
    }
    const name = nonblank(input.data.name);
    if (!name) {
      res.status(400).json({ error: "Operasyon adı boş olamaz." });
      return;
    }

    try {
      const result = await db.transaction(async (tx) => {
        const workOrder = await lockOwnedWorkOrder(
          tx,
          params.data.id,
          access,
        );
        if (!workOrder) return { kind: "missing" as const };
        if (
          workOrder.status === "completed" ||
          workOrder.status === "cancelled"
        ) {
          return { kind: "conflict" as const };
        }
        const identities = await validateOperationCatalogLinks(
          tx,
          userId,
          workOrder.companyId,
          input.data.workCenterId ?? null,
          input.data.operationDefinitionId ?? null,
        );
        if (identities === "missing") return { kind: "identity-missing" as const };
        if (identities === "mismatch") return { kind: "identity-mismatch" as const };

        const [lastOperation] = await tx
          .select({ sequence: workOrderOperationsTable.sequence })
          .from(workOrderOperationsTable)
          .where(
            and(
              eq(workOrderOperationsTable.workOrderId, workOrder.id),
              eq(workOrderOperationsTable.ownerId, userId),
            ),
          )
          .orderBy(desc(workOrderOperationsTable.sequence))
          .limit(1);

        const [operation] = await tx
          .insert(workOrderOperationsTable)
          .values({
            ownerId: userId,
            workOrderId: workOrder.id,
            sequence: (lastOperation?.sequence ?? -1) + 1,
            name: name!,
            station: nonblank(input.data.station),
            workCenterId: input.data.workCenterId ?? null,
            operationDefinitionId: input.data.operationDefinitionId ?? null,
            notes: nonblank(input.data.notes),
            plannedMinutes: input.data.plannedMinutes,
          })
          .returning();

        await refreshWorkOrderProgress(tx, workOrder.id, userId);
        return { kind: "created" as const, operation };
      });

      if (result.kind === "missing") {
        res.status(404).json({ error: "İş emri bulunamadı." });
        return;
      }
      if (result.kind === "conflict") {
        res.status(409).json({
          error: "Tamamlanmış veya iptal edilmiş iş emrine operasyon eklenemez.",
        });
        return;
      }
      if (result.kind === "identity-missing") {
        res.status(404).json({ error: "Bağlı iş merkezi veya operasyon tanımı bulunamadı." });
        return;
      }
      if (result.kind === "identity-mismatch") {
        res.status(400).json({ error: "İş merkezi ve operasyon tanımı iş emriyle aynı firmaya bağlı olmalıdır." });
        return;
      }
      res
        .status(201)
        .json(
          AddWorkOrderOperationResponse.parse(
            serializeOperation(result.operation),
          ),
        );
    } catch (error) {
      next(error);
    }
  },
);

router.patch(
  "/work-orders/:id/operations/:operationId",
  async (req, res, next): Promise<void> => {
    const access = await resolveProductionAccess(req, res);
    if (!access || !requireProductionPermission(access, "execute", res) || !requireProductionMenuPermission(access, "operations", "edit", res)) return;
    const userId = access.ownerId;

    const params = UpdateWorkOrderOperationParams.safeParse(req.params);
    const input = UpdateWorkOrderOperationBody.safeParse(req.body);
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
    const name =
      input.data.name === undefined ? undefined : nonblank(input.data.name);
    if (input.data.name !== undefined && !name) {
      res.status(400).json({ error: "Operasyon adı boş olamaz." });
      return;
    }

    try {
      const result = await db.transaction(async (tx) => {
        const workOrder = await lockOwnedWorkOrder(
          tx,
          params.data.id,
          access,
        );
        if (!workOrder) return { kind: "work-order-missing" as const };

        const [operation] = await tx
          .select()
          .from(workOrderOperationsTable)
          .where(
            and(
              eq(workOrderOperationsTable.id, params.data.operationId),
              eq(workOrderOperationsTable.workOrderId, workOrder.id),
              eq(workOrderOperationsTable.ownerId, userId),
            ),
          )
          .limit(1)
          .for("update");
        if (!operation) return { kind: "operation-missing" as const };
        if (
          workOrder.status === "completed" ||
          workOrder.status === "cancelled" ||
          operation.status === "completed" ||
          operation.status === "skipped"
        ) {
          return { kind: "conflict" as const };
        }
        const identities = await validateOperationCatalogLinks(
          tx,
          userId,
          workOrder.companyId,
          input.data.workCenterId === undefined
            ? operation.workCenterId
            : (input.data.workCenterId ?? null),
          input.data.operationDefinitionId === undefined
            ? operation.operationDefinitionId
            : (input.data.operationDefinitionId ?? null),
        );
        if (identities === "missing") return { kind: "identity-missing" as const };
        if (identities === "mismatch") return { kind: "identity-mismatch" as const };
        if (
          input.data.status !== undefined &&
          input.data.status !== operation.status
        ) {
          if (workOrder.status !== "in_progress") {
            return { kind: "work-order-not-running" as const };
          }
          if (!canTransitionOperation(operation.status, input.data.status)) {
            return { kind: "operation-transition" as const };
          }
          if (input.data.status === "in_progress" || input.data.status === "skipped") {
            const [allOperations, checkpoints] = await Promise.all([
              tx.select({
                id: workOrderOperationsTable.id,
                sequence: workOrderOperationsTable.sequence,
              }).from(workOrderOperationsTable).where(and(
                eq(workOrderOperationsTable.ownerId, userId),
                eq(workOrderOperationsTable.workOrderId, workOrder.id),
              )),
              tx.select().from(workOrderQualityCheckpointsTable).where(and(
                eq(workOrderQualityCheckpointsTable.ownerId, userId),
                eq(workOrderQualityCheckpointsTable.workOrderId, workOrder.id),
              )),
            ]);
            const blockingCheckpoints = checkpointsBlockingOperationTransition(
              checkpoints,
              allOperations,
              operation.id,
              input.data.status,
            );
            for (const checkpoint of blockingCheckpoints) {
              if (!(await checkpointHasPassed(tx, userId, checkpoint.id))) {
                return { kind: "quality-checkpoint-pending" as const };
              }
            }
          }
        }

        const update: Partial<typeof workOrderOperationsTable.$inferInsert> = {};
        if (input.data.name !== undefined) update.name = name!;
        if (input.data.station !== undefined) {
          update.station = nonblank(input.data.station);
        }
        if (input.data.workCenterId !== undefined) {
          update.workCenterId = input.data.workCenterId ?? null;
        }
        if (input.data.operationDefinitionId !== undefined) {
          update.operationDefinitionId = input.data.operationDefinitionId ?? null;
        }
        if (input.data.notes !== undefined) {
          update.notes = nonblank(input.data.notes);
        }
        if (input.data.plannedMinutes !== undefined) {
          update.plannedMinutes = input.data.plannedMinutes;
        }
        if (
          input.data.status !== undefined &&
          input.data.status !== operation.status
        ) {
          update.status = input.data.status;
          if (input.data.status === "in_progress") {
            update.startedAt = new Date();
            update.finishedAt = null;
          } else if (
            input.data.status === "completed" ||
            input.data.status === "skipped"
          ) {
            update.startedAt = operation.startedAt;
            update.finishedAt = new Date();
          }
        }

        const [updated] = await tx
          .update(workOrderOperationsTable)
          .set(update)
          .where(
            and(
              eq(workOrderOperationsTable.id, operation.id),
              eq(workOrderOperationsTable.workOrderId, workOrder.id),
              eq(workOrderOperationsTable.ownerId, userId),
            ),
          )
          .returning();
        await refreshWorkOrderProgress(tx, workOrder.id, userId);
        return { kind: "updated" as const, operation: updated };
      });

      if (result.kind === "work-order-missing") {
        res.status(404).json({ error: "İş emri bulunamadı." });
        return;
      }
      if (result.kind === "operation-missing") {
        res.status(404).json({ error: "Operasyon bulunamadı." });
        return;
      }
      if (result.kind === "work-order-not-running") {
        res.status(409).json({
          error: "Operasyon durumu yalnızca üretimdeki iş emrinde değiştirilebilir.",
        });
        return;
      }
      if (result.kind === "operation-transition") {
        res.status(409).json({
          error: "Operasyon yalnızca bekliyor → üretimde → tamamlandı veya atlandı akışında ilerler.",
        });
        return;
      }
      if (result.kind === "quality-checkpoint-pending") {
        res.status(409).json({
          error: "İlgili kalite kontrol noktası onaylanmadan bu operasyon başlatılamaz veya atlanamaz.",
        });
        return;
      }
      if (result.kind === "conflict") {
        res.status(409).json({
          error: "Tamamlanan/atlanan operasyonlar ve kapalı iş emirleri değiştirilemez.",
        });
        return;
      }
      if (result.kind === "identity-missing") {
        res.status(404).json({ error: "Bağlı iş merkezi veya operasyon tanımı bulunamadı." });
        return;
      }
      if (result.kind === "identity-mismatch") {
        res.status(400).json({ error: "İş merkezi ve operasyon tanımı iş emriyle aynı firmaya bağlı olmalıdır." });
        return;
      }
      res.json(
        UpdateWorkOrderOperationResponse.parse(
          serializeOperation(result.operation),
        ),
      );
    } catch (error) {
      next(error);
    }
  },
);

router.delete(
  "/work-orders/:id/operations/:operationId",
  async (req, res, next): Promise<void> => {
    const access = await resolveProductionAccess(req, res);
    if (!access || !requireProductionPermission(access, "execute", res) || !requireProductionMenuPermission(access, "operations", "edit", res)) return;
    const userId = access.ownerId;

    const params = DeleteWorkOrderOperationParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }

    try {
      const result = await db.transaction(async (tx) => {
        const workOrder = await lockOwnedWorkOrder(
          tx,
          params.data.id,
          access,
        );
        if (!workOrder) return { kind: "work-order-missing" as const };
        if (
          workOrder.status === "completed" ||
          workOrder.status === "cancelled"
        ) {
          return { kind: "conflict" as const };
        }

        const [operation] = await tx
          .select()
          .from(workOrderOperationsTable)
          .where(
            and(
              eq(workOrderOperationsTable.id, params.data.operationId),
              eq(workOrderOperationsTable.workOrderId, workOrder.id),
              eq(workOrderOperationsTable.ownerId, userId),
            ),
          )
          .limit(1)
          .for("update");
        if (!operation) return { kind: "operation-missing" as const };
        if (operation.status !== "pending") {
          return { kind: "conflict" as const };
        }

        await tx
          .delete(workOrderOperationsTable)
          .where(
            and(
              eq(workOrderOperationsTable.id, operation.id),
              eq(workOrderOperationsTable.workOrderId, workOrder.id),
              eq(workOrderOperationsTable.ownerId, userId),
            ),
          );
        await refreshWorkOrderProgress(tx, workOrder.id, userId);
        return { kind: "deleted" as const };
      });

      if (result.kind === "work-order-missing") {
        res.status(404).json({ error: "İş emri bulunamadı." });
        return;
      }
      if (result.kind === "operation-missing") {
        res.status(404).json({ error: "Operasyon bulunamadı." });
        return;
      }
      if (result.kind === "conflict") {
        res.status(409).json({
          error: "Yalnızca bekleyen operasyonlar silinebilir.",
        });
        return;
      }
      res.sendStatus(204);
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/work-orders/:id/cartons/batch",
  async (req, res, next): Promise<void> => {
    const access = await resolveProductionAccess(req, res);
    if (!access || !requireProductionPermission(access, "execute", res) || !requireProductionMenuPermission(access, "operations", "edit", res)) return;
    const userId = access.ownerId;

    const params = CreateWorkOrderCartonBatchParams.safeParse(req.params);
    const input = CreateWorkOrderCartonBatchBody.safeParse(req.body);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    if (!input.success) {
      res.status(400).json({ error: input.error.message });
      return;
    }

    try {
      const result = await db.transaction(async (tx) => {
        const workOrder = await lockOwnedWorkOrder(
          tx,
          params.data.id,
          access,
        );
        if (!workOrder) return { kind: "missing" as const };
        if (workOrder.status === "cancelled") {
          return { kind: "cancelled" as const };
        }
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
        if (productionReceipt) {
          return { kind: "already-stocked" as const };
        }
        let quantityPerCarton = input.data.quantityPerCarton;
        if (workOrder.stockCardId) {
          const [card] = await tx.select({
            cartonQuantity: stockCardsTable.cartonQuantity,
          }).from(stockCardsTable).where(and(
            eq(stockCardsTable.id, workOrder.stockCardId),
            eq(stockCardsTable.ownerId, userId),
          )).limit(1);
          if (!card) return { kind: "stock-card-missing" as const };
          if (card.cartonQuantity != null) {
            if (
              quantityPerCarton !== undefined &&
              quantityPerCarton > card.cartonQuantity
            ) {
              return { kind: "carton-size-mismatch" as const };
            }
            quantityPerCarton ??= card.cartonQuantity;
          }
        }
        if (quantityPerCarton === undefined) {
          return { kind: "carton-size-required" as const };
        }

        const existingCartons = await tx
          .select({ quantity: workOrderCartonsTable.quantity })
          .from(workOrderCartonsTable)
          .where(
            and(
              eq(workOrderCartonsTable.workOrderId, workOrder.id),
              eq(workOrderCartonsTable.ownerId, userId),
              isNull(workOrderCartonsTable.voidedAt),
            ),
          );
        const packedQuantity = existingCartons.reduce(
          (total, carton) => total + carton.quantity,
          0,
        );
        const scrapRows = await tx.select({ quantity: workOrderScrapRecordsTable.quantity })
          .from(workOrderScrapRecordsTable)
          .where(and(
            eq(workOrderScrapRecordsTable.ownerId, userId),
            eq(workOrderScrapRecordsTable.workOrderId, workOrder.id),
          ));
        const scrapQuantity = scrapRows.reduce((total, row) => total + Number(row.quantity), 0);
        const remainingQuantity = Math.max(
          0,
          workOrder.quantity - packedQuantity - scrapQuantity,
        );
        if (remainingQuantity === 0) {
          return { kind: "no-remaining" as const };
        }

        const quantityToPack =
          input.data.quantityToPack ?? remainingQuantity;
        if (quantityToPack > remainingQuantity) {
          return { kind: "over-quantity" as const };
        }
        const cartonCount = Math.ceil(
          quantityToPack / quantityPerCarton,
        );
        if (cartonCount > 500) {
          return { kind: "too-many-cartons" as const };
        }

        const labelSettings = await lockCartonLabelSettings(tx, userId);
        const ean13Values = await allocateCartonEan13(
          tx,
          userId,
          labelSettings,
          cartonCount,
        );
        if (!ean13Values) return { kind: "ean13-exhausted" as const };

        const [lastCarton] = await tx
          .select({ cartonNumber: workOrderCartonsTable.cartonNumber })
          .from(workOrderCartonsTable)
          .where(
            and(
              eq(workOrderCartonsTable.workOrderId, workOrder.id),
              eq(workOrderCartonsTable.ownerId, userId),
            ),
          )
          .orderBy(desc(workOrderCartonsTable.cartonNumber))
          .limit(1);

        const cartonsToCreate = [];
        let leftToPack = quantityToPack;
        for (let index = 0; index < cartonCount; index += 1) {
          const quantity = Math.min(
            quantityPerCarton,
            leftToPack,
          );
          cartonsToCreate.push({
            ownerId: userId,
            workOrderId: workOrder.id,
            cartonNumber: (lastCarton?.cartonNumber ?? 0) + index + 1,
            quantity,
            ean13: ean13Values[index],
          });
          leftToPack -= quantity;
        }

        const cartons = await tx
          .insert(workOrderCartonsTable)
          .values(cartonsToCreate)
          .returning();
        await tx
          .update(workOrdersTable)
          .set({ updatedAt: new Date() })
          .where(
            and(
              eq(workOrdersTable.id, workOrder.id),
              eq(workOrdersTable.ownerId, userId),
            ),
          );
        return { kind: "created" as const, cartons };
      });

      if (result.kind === "missing") {
        res.status(404).json({ error: "İş emri bulunamadı." });
        return;
      }
      if (result.kind === "cancelled") {
        res.status(409).json({
          error: "İptal edilmiş iş emri için koli oluşturulamaz.",
        });
        return;
      }
      if (result.kind === "already-stocked") {
        res.status(409).json({
          error: "Üretim stoğa alındıktan sonra bu iş emrine koli eklenemez.",
        });
        return;
      }
      if (result.kind === "stock-card-missing") {
        res.status(404).json({ error: "İş emrine bağlı stok kartı bulunamadı." });
        return;
      }
      if (result.kind === "carton-size-mismatch") {
        res.status(409).json({ error: "Koli başına miktar, bağlı stok kartının kapasitesini aşamaz." });
        return;
      }
      if (result.kind === "carton-size-required") {
        res.status(400).json({ error: "Geçerli bir koli başına miktar ve kapasite gereklidir." });
        return;
      }
      if (result.kind === "no-remaining") {
        res.status(409).json({
          error: "İş emrinin paketlenecek kalan miktarı yok.",
        });
        return;
      }
      if (result.kind === "over-quantity") {
        res.status(409).json({
          error: "Koli miktarı iş emrinin kalan miktarını aşamaz.",
        });
        return;
      }
      if (result.kind === "too-many-cartons") {
        res.status(400).json({
          error: "Tek istekte en fazla 500 koli oluşturulabilir.",
        });
        return;
      }
      if (result.kind === "ean13-exhausted") {
        res.status(409).json({
          error: "EAN-13 numara aralığı tükendi. Etiket ayarlarında yeni bir başlangıç numarası belirleyin.",
        });
        return;
      }
      res
        .status(201)
        .json(
          CreateWorkOrderCartonBatchResponse.parse(
            result.cartons.map((carton) => serializeCarton(carton)),
          ),
        );
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/work-orders/:id/cartons/:cartonId/void",
  async (req, res, next): Promise<void> => {
    const access = await resolveProductionAccess(req, res);
    if (!access || !requireProductionPermission(access, "execute", res) || !requireProductionMenuPermission(access, "operations", "edit", res)) return;
    const userId = access.ownerId;

    const params = VoidWorkOrderCartonParams.safeParse(req.params);
    const input = VoidWorkOrderCartonBody.safeParse(req.body);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    if (!input.success || input.data.reason.trim().length < 3) {
      res.status(400).json({
        error: input.success
          ? "İptal nedeni en az 3 karakter olmalı."
          : input.error.message,
      });
      return;
    }

    try {
      const result = await db.transaction(async (tx) => {
        const workOrder = await lockOwnedWorkOrder(
          tx,
          params.data.id,
          access,
        );
        if (!workOrder) return { kind: "work-order-missing" as const };
        if (
          workOrder.status === "completed" ||
          workOrder.status === "cancelled"
        ) {
          return { kind: "closed" as const };
        }

        const [carton] = await tx
          .select()
          .from(workOrderCartonsTable)
          .where(
            and(
              eq(workOrderCartonsTable.id, params.data.cartonId),
              eq(workOrderCartonsTable.workOrderId, workOrder.id),
              eq(workOrderCartonsTable.ownerId, userId),
              isNull(workOrderCartonsTable.voidedAt),
            ),
          )
          .limit(1)
          .for("update");
        if (!carton) return { kind: "carton-missing" as const };

        const [shipmentLink] = await tx
          .select({ id: shipmentItemsTable.id })
          .from(shipmentItemsTable)
          .where(
            and(
              eq(shipmentItemsTable.ownerId, userId),
              eq(shipmentItemsTable.cartonId, carton.id),
            ),
          )
          .limit(1);
        if (shipmentLink) return { kind: "shipped" as const };

        await tx
          .update(workOrderCartonsTable)
          .set({
            voidedAt: new Date(),
            voidReason: input.data.reason.trim(),
            voidedById: access.actorId,
            voidedByName: access.actorName,
          })
          .where(
            and(
              eq(workOrderCartonsTable.id, carton.id),
              eq(workOrderCartonsTable.workOrderId, workOrder.id),
              eq(workOrderCartonsTable.ownerId, userId),
              isNull(workOrderCartonsTable.voidedAt),
            ),
          );
        await tx
          .update(workOrdersTable)
          .set({ updatedAt: new Date() })
          .where(
            and(
              eq(workOrdersTable.id, workOrder.id),
              eq(workOrdersTable.ownerId, userId),
            ),
          );
        return { kind: "voided" as const };
      });

      if (result.kind === "work-order-missing") {
        res.status(404).json({ error: "İş emri bulunamadı." });
        return;
      }
      if (result.kind === "carton-missing") {
        res.status(404).json({ error: "Aktif koli kaydı bulunamadı." });
        return;
      }
      if (result.kind === "shipped") {
        res.status(409).json({
          error: "Sevkiyata bağlanmış koli etiketi iptal edilemez.",
        });
        return;
      }
      if (result.kind === "closed") {
        res.status(409).json({
          error: "Tamamlanmış veya iptal edilmiş iş emrindeki koli değiştirilemez.",
        });
        return;
      }
      res.sendStatus(204);
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/work-orders/:id/cartons/:cartonId/replace",
  async (req, res, next): Promise<void> => {
    const access = await resolveProductionAccess(req, res);
    if (!access || !requireProductionPermission(access, "execute", res) || !requireProductionMenuPermission(access, "operations", "edit", res)) return;
    const userId = access.ownerId;

    const params = ReplaceWorkOrderCartonParams.safeParse(req.params);
    const input = ReplaceWorkOrderCartonBody.safeParse(req.body);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    if (!input.success || input.data.reason.trim().length < 3) {
      res.status(400).json({
        error: input.success
          ? "Düzeltme nedeni en az 3 karakter olmalı."
          : input.error.message,
      });
      return;
    }

    try {
      const result = await db.transaction(async (tx) => {
        const workOrder = await lockOwnedWorkOrder(
          tx,
          params.data.id,
          access,
        );
        if (!workOrder) return { kind: "work-order-missing" as const };
        if (
          workOrder.status === "completed" ||
          workOrder.status === "cancelled"
        ) {
          return { kind: "closed" as const };
        }

        const [carton] = await tx
          .select()
          .from(workOrderCartonsTable)
          .where(
            and(
              eq(workOrderCartonsTable.id, params.data.cartonId),
              eq(workOrderCartonsTable.workOrderId, workOrder.id),
              eq(workOrderCartonsTable.ownerId, userId),
              isNull(workOrderCartonsTable.voidedAt),
            ),
          )
          .limit(1)
          .for("update");
        if (!carton) return { kind: "carton-missing" as const };

        const [shipmentLink] = await tx
          .select({ id: shipmentItemsTable.id })
          .from(shipmentItemsTable)
          .where(
            and(
              eq(shipmentItemsTable.ownerId, userId),
              eq(shipmentItemsTable.cartonId, carton.id),
            ),
          )
          .limit(1);
        const replacementDecision = cartonReplacementDecision({
          hasShipmentLink: Boolean(shipmentLink),
          sameQuantity: input.data.quantity === carton.quantity,
        });
        if (replacementDecision === "shipped") return { kind: "shipped" as const };
        if (replacementDecision === "unchanged") {
          return { kind: "unchanged" as const };
        }

        const activeCartons = await tx
          .select({
            id: workOrderCartonsTable.id,
            quantity: workOrderCartonsTable.quantity,
          })
          .from(workOrderCartonsTable)
          .where(
            and(
              eq(workOrderCartonsTable.workOrderId, workOrder.id),
              eq(workOrderCartonsTable.ownerId, userId),
              isNull(workOrderCartonsTable.voidedAt),
            ),
          );
        const packedWithoutCarton = activeCartons.reduce(
          (total, activeCarton) =>
            total + (activeCarton.id === carton.id ? 0 : activeCarton.quantity),
          0,
        );
        const maximumQuantity = workOrder.quantity - packedWithoutCarton;
        if (input.data.quantity > maximumQuantity) {
          return { kind: "over-quantity" as const, maximumQuantity };
        }

        const [lastCarton] = await tx
          .select({ cartonNumber: workOrderCartonsTable.cartonNumber })
          .from(workOrderCartonsTable)
          .where(
            and(
              eq(workOrderCartonsTable.workOrderId, workOrder.id),
              eq(workOrderCartonsTable.ownerId, userId),
            ),
          )
          .orderBy(desc(workOrderCartonsTable.cartonNumber))
          .limit(1);
        const replacementCartonNumber =
          (lastCarton?.cartonNumber ?? 0) + 1;
        const labelSettings = await lockCartonLabelSettings(tx, userId);
        const [ean13] = await allocateCartonEan13(
          tx,
          userId,
          labelSettings,
          1,
        ) ?? [];
        if (!ean13) return { kind: "ean13-exhausted" as const };
        const now = new Date();

        const [replacement] = await tx
          .insert(workOrderCartonsTable)
          .values({
            ownerId: userId,
            workOrderId: workOrder.id,
            cartonNumber: replacementCartonNumber,
            quantity: input.data.quantity,
            ean13,
          })
          .returning();
        await tx
          .update(workOrderCartonsTable)
          .set({
            voidedAt: now,
            voidReason: input.data.reason.trim(),
            voidedById: access.actorId,
            voidedByName: access.actorName,
            replacementCartonNumber,
          })
          .where(
            and(
              eq(workOrderCartonsTable.id, carton.id),
              eq(workOrderCartonsTable.workOrderId, workOrder.id),
              eq(workOrderCartonsTable.ownerId, userId),
              isNull(workOrderCartonsTable.voidedAt),
            ),
          );
        await tx
          .update(workOrdersTable)
          .set({ updatedAt: now })
          .where(
            and(
              eq(workOrdersTable.id, workOrder.id),
              eq(workOrdersTable.ownerId, userId),
            ),
          );
        return { kind: "replaced" as const, carton: replacement };
      });

      if (result.kind === "work-order-missing") {
        res.status(404).json({ error: "İş emri bulunamadı." });
        return;
      }
      if (result.kind === "carton-missing") {
        res.status(404).json({ error: "Aktif koli kaydı bulunamadı." });
        return;
      }
      if (
        result.kind === "closed" ||
        result.kind === "shipped" ||
        result.kind === "unchanged" ||
        result.kind === "over-quantity" ||
        result.kind === "ean13-exhausted"
      ) {
        const error =
          result.kind === "closed"
            ? "Tamamlanmış veya iptal edilmiş iş emrindeki koli değiştirilemez."
            : result.kind === "shipped"
              ? "Sevkiyata bağlanmış koli düzeltilemez."
              : result.kind === "unchanged"
                ? "Miktar değişmedi. Aynı etiketi yeniden yazdırabilirsiniz."
                : result.kind === "over-quantity"
                  ? `Yeni koli miktarı iş emrinin kalan miktarını aşamaz (en fazla ${result.maximumQuantity}).`
                  : "EAN-13 numara aralığı tükendi. Etiket ayarlarında yeni bir başlangıç numarası belirleyin.";
        res.status(409).json({ error });
        return;
      }
      res
        .status(201)
        .json(ReplaceWorkOrderCartonResponse.parse(serializeCarton(result.carton)));
    } catch (error) {
      next(error);
    }
  },
);

export default router;