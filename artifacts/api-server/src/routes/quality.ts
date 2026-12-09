import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, gte, inArray, isNull, ne, or } from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  CreateQualityControlPlanBody,
  CreateQualityControlPlanResponse,
  CreateQualityInspectionBody,
  CreateQualityInspectionResponse,
  GetQualityWorkspaceResponse,
  ScrapQualityHoldBody,
  ScrapQualityHoldResponse,
  UpdateQualityControlPlanBody,
  UpdateQualityControlPlanResponse,
  UpdateQualityNonconformityBody,
  UpdateQualityNonconformityResponse,
  type QualityControlPlanDetails as ApiQualityControlPlanDetails,
} from "@workspace/api-zod";
import {
  db,
  employeesTable,
  goodsReceiptItemsTable,
  goodsReceiptsTable,
  qualityControlPlansTable,
  workOrderQualityCheckpointsTable,
  qualityHoldsTable,
  qualityInspectionsTable,
  qualityNonconformitiesTable,
  stockCardsTable,
  stockLocationsTable,
  stockMovementsTable,
  putawayTasksTable,
  warehousesTable,
  workOrderOperationsTable,
  workOrderCartonsTable,
  workOrdersTable,
  type QualityControlPlanDetails as DbQualityControlPlanDetails,
} from "@workspace/db";
import {
  requireProductionMenuPermission,
  requireProductionPermission,
  resolveProductionAccess,
} from "../lib/productionAccess";
import { transferQualityStock } from "../lib/qualityStockTransfer";
import { getQualityReinspectionDisposition } from "../lib/qualityReinspection";
import { workOrderStockReceiptReference } from "../lib/workOrderStockReceipt";
import { createQualityApprovedWorkOrderReceipt } from "../lib/workOrderProductionReceipt";
import { selectRequiredFinalQualityPlan } from "../lib/requiredFinalQualityPlan";
import { criteriaForCheckpointOperation } from "../lib/qualityCheckpointPolicy";
import {
  recordStockTraceAllocations,
  StockTraceConflictError,
} from "../lib/stock-trace-allocations";
import {
  legacyQualityInspectionSelection,
  withOptionalGoodsReceiptItemColumn,
} from "../lib/qualityInspectionCompatibility";

const router: IRouter = Router();
type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

function dateOnly(value: Date | string): string {
  return value instanceof Date ? value.toISOString().slice(0, 10) : value.slice(0, 10);
}

function roundQuantity(value: number): number {
  return Math.round((value + Number.EPSILON) * 10_000) / 10_000;
}

function takeReceiptTraceAllocations(
  allocations: Array<{ identifier: string; quantity: number; disposition: "usable" | "damaged" }>,
  quantity: number,
): Array<{ identifier: string; quantity: number }> {
  let remaining = roundQuantity(quantity);
  const selected: Array<{ identifier: string; quantity: number }> = [];
  for (const allocation of allocations.filter((item) => item.disposition === "usable")) {
    if (remaining <= 0) break;
    const amount = roundQuantity(Math.min(allocation.quantity, remaining));
    if (amount > 0) selected.push({ identifier: allocation.identifier, quantity: amount });
    remaining = roundQuantity(remaining - amount);
  }
  if (remaining > 0) throw new StockTraceConflictError("Kabul edilen miktar için lot/seri dağılımı bulunamadı.");
  return selected;
}

function workOrderTraceAllocations(
  trackingMode: string | null,
  lotNumber: string | null,
  workOrderNumber: string,
  quantity: number,
  serialOffset: number,
): Array<{ identifier: string; quantity: number }> {
  if (trackingMode === "lot") {
    return quantity > 0 ? [{ identifier: lotNumber?.trim() || `WO-${workOrderNumber}`, quantity }] : [];
  }
  if (trackingMode === "serial") {
    if (!Number.isInteger(quantity)) {
      throw new StockTraceConflictError("Seri takibi açık mamulde Final kalite girişi tam sayı olmalıdır.");
    }
    return Array.from({ length: quantity }, (_, index) => ({
      identifier: `WO-${workOrderNumber}-S${String(serialOffset + index + 1).padStart(6, "0")}`,
      quantity: 1,
    }));
  }
  return [];
}

function cleanNullable(value: string | null | undefined): string | null {
  const cleaned = value?.trim();
  return cleaned ? cleaned : null;
}

function normalizeCriteria(
  criteria: Array<{
    name: string;
    method: "visual" | "measurement" | "functional" | "document";
    unit: string | null;
    targetValue: string | null;
    lowerLimit: number | null;
    upperLimit: number | null;
    required: boolean;
    processNumber?: string | null;
    processName?: string | null;
    machineEquipment?: string | null;
    characteristicNumber?: string | null;
    characteristicType?: "product" | "process" | null;
    specialCharacteristicClass?: string | null;
    specificationTolerance?: string | null;
    evaluationTechnique?: string | null;
    sampleQuantity?: number | null;
    sampleFrequency?: string | null;
    controlMethod?: string | null;
    reactionPlan?: string | null;
  }>,
) {
  return criteria.map((criterion) => ({
    ...criterion,
    id: randomUUID(),
    name: criterion.name.trim(),
    unit: cleanNullable(criterion.unit),
    targetValue: cleanNullable(criterion.targetValue),
    processNumber: cleanNullable(criterion.processNumber),
    processName: cleanNullable(criterion.processName),
    machineEquipment: cleanNullable(criterion.machineEquipment),
    characteristicNumber: cleanNullable(criterion.characteristicNumber),
    specialCharacteristicClass: cleanNullable(criterion.specialCharacteristicClass),
    specificationTolerance: cleanNullable(criterion.specificationTolerance),
    evaluationTechnique: cleanNullable(criterion.evaluationTechnique),
    sampleFrequency: cleanNullable(criterion.sampleFrequency),
    controlMethod: cleanNullable(criterion.controlMethod),
    reactionPlan: cleanNullable(criterion.reactionPlan),
  }));
}

function normalizePlanDetails(details: ApiQualityControlPlanDetails): DbQualityControlPlanDetails {
  return {
    ...details,
    planNumber: cleanNullable(details.planNumber),
    companyName: cleanNullable(details.companyName),
    partRevision: cleanNullable(details.partRevision),
    responsibleName: cleanNullable(details.responsibleName),
    responsibleContact: cleanNullable(details.responsibleContact),
    approvedBy: cleanNullable(details.approvedBy),
    approvedByContact: cleanNullable(details.approvedByContact),
    originalDate: details.originalDate ? dateOnly(details.originalDate) : null,
    revisionDate: details.revisionDate ? dateOnly(details.revisionDate) : null,
    approvalDate: details.approvalDate ? dateOnly(details.approvalDate) : null,
  };
}

function serializePlanDateFields<T extends { details: ApiQualityControlPlanDetails | null }>(plan: T) {
  if (!plan.details) return plan;
  return {
    ...plan,
    details: {
      ...plan.details,
      originalDate: plan.details.originalDate ? dateOnly(plan.details.originalDate) : null,
      revisionDate: plan.details.revisionDate ? dateOnly(plan.details.revisionDate) : null,
      approvalDate: plan.details.approvalDate ? dateOnly(plan.details.approvalDate) : null,
    },
  };
}

function checkCriterionLimits(
  criteria: Array<{ lowerLimit: number | null; upperLimit: number | null }>,
): string | null {
  if (criteria.some((criterion) =>
    criterion.lowerLimit !== null &&
    criterion.upperLimit !== null &&
    criterion.lowerLimit > criterion.upperLimit,
  )) {
    return "Alt sınır üst sınırdan büyük olamaz.";
  }
  return null;
}

async function validatePlanCard(ownerId: string, stockCardId: string | null) {
  if (!stockCardId) return true;
  const [card] = await db.select({ id: stockCardsTable.id }).from(stockCardsTable).where(and(
    eq(stockCardsTable.id, stockCardId),
    eq(stockCardsTable.ownerId, ownerId),
  )).limit(1);
  return Boolean(card);
}

function reportDateWindow() {
  const now = new Date();
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  start.setUTCMonth(start.getUTCMonth() - 11);
  return dateOnly(start);
}

async function validateWarehouseLocation(
  tx: Transaction,
  ownerId: string,
  warehouseId: string | null,
  locationId: string | null,
) {
  if (!warehouseId) return { kind: "missing-warehouse" as const };
  const [warehouse] = await tx.select({
    id: warehousesTable.id,
    type: warehousesTable.type,
  }).from(warehousesTable).where(and(
    eq(warehousesTable.id, warehouseId),
    eq(warehousesTable.ownerId, ownerId),
  )).limit(1);
  if (!warehouse) return { kind: "not-found" as const };

  if (locationId) {
    const [location] = await tx.select({
      id: stockLocationsTable.id,
      warehouseId: stockLocationsTable.warehouseId,
      isActive: stockLocationsTable.isActive,
    }).from(stockLocationsTable).where(and(
      eq(stockLocationsTable.id, locationId),
      eq(stockLocationsTable.ownerId, ownerId),
    )).limit(1);
    if (!location || location.warehouseId !== warehouseId || location.isActive !== "active") {
      return { kind: "invalid-location" as const };
    }
  }
  return { kind: "ok" as const, warehouse };
}

function mapTransferError(
  result: Awaited<ReturnType<typeof transferQualityStock>>,
): { status: number; error: string } | null {
  if (result.kind === "ok") return null;
  if (result.kind === "insufficient") {
    return { status: 409, error: `Seçilen rafta yeterli stok yok. Kullanılabilir miktar: ${result.available}.` };
  }
  if (result.kind === "same-location") {
    return { status: 400, error: "Karantina hedefi kaynak depo ve raftan farklı olmalıdır." };
  }
  return { status: 404, error: "Stok kartı veya depo bulunamadı." };
}

router.get("/quality/workspace", async (req, res, next): Promise<void> => {
  try {
    const access = await resolveProductionAccess(req, res);
    if (
      !access ||
      !requireProductionMenuPermission(access, "quality", "view", res) ||
      !requireProductionPermission(access, "read", res)
    ) return;

    const branchFilter = access.branchId
      ? eq(qualityInspectionsTable.branchId, access.branchId)
      : undefined;
    const plans = await db.select().from(qualityControlPlansTable)
      .where(eq(qualityControlPlansTable.ownerId, access.ownerId))
      .orderBy(desc(qualityControlPlansTable.updatedAt));
    const inspectionFilters = [eq(qualityInspectionsTable.ownerId, access.ownerId)];
    if (branchFilter) inspectionFilters.push(branchFilter);
    const [inspections, nonconformities, activeHolds, resolvedHolds] = await Promise.all([
      withOptionalGoodsReceiptItemColumn(async (useLegacySelection) => {
        if (useLegacySelection) {
          return db.select(legacyQualityInspectionSelection).from(qualityInspectionsTable)
            .where(and(...inspectionFilters))
            .orderBy(desc(qualityInspectionsTable.inspectionDate), desc(qualityInspectionsTable.createdAt))
            .limit(250);
        }
        return db.select().from(qualityInspectionsTable)
          .where(and(...inspectionFilters))
          .orderBy(desc(qualityInspectionsTable.inspectionDate), desc(qualityInspectionsTable.createdAt))
          .limit(250);
      }),
      db.select().from(qualityNonconformitiesTable)
        .where(and(
          eq(qualityNonconformitiesTable.ownerId, access.ownerId),
          ...(access.branchId ? [eq(qualityNonconformitiesTable.branchId, access.branchId)] : []),
        ))
        .orderBy(desc(qualityNonconformitiesTable.updatedAt))
        .limit(300),
      db.select().from(qualityHoldsTable)
        .where(and(
          eq(qualityHoldsTable.ownerId, access.ownerId),
          eq(qualityHoldsTable.status, "active"),
          ...(access.branchId ? [eq(qualityHoldsTable.branchId, access.branchId)] : []),
        ))
        .orderBy(desc(qualityHoldsTable.createdAt)),
      db.select().from(qualityHoldsTable)
        .where(and(
          eq(qualityHoldsTable.ownerId, access.ownerId),
          ne(qualityHoldsTable.status, "active"),
          ...(access.branchId ? [eq(qualityHoldsTable.branchId, access.branchId)] : []),
        ))
        .orderBy(desc(qualityHoldsTable.createdAt))
        .limit(100),
    ]);
    const [stockCards, warehouses, locations, workOrders, employees, workOrderOperations, qualityCheckpoints] = await Promise.all([
      db.select({
        id: stockCardsTable.id,
        code: stockCardsTable.code,
        name: stockCardsTable.name,
        mainUnit: stockCardsTable.mainUnit,
        trackingMode: stockCardsTable.trackingMode,
      }).from(stockCardsTable).where(eq(stockCardsTable.ownerId, access.ownerId))
        .orderBy(stockCardsTable.code),
      db.select({
        id: warehousesTable.id,
        code: warehousesTable.code,
        name: warehousesTable.name,
        type: warehousesTable.type,
      }).from(warehousesTable).where(eq(warehousesTable.ownerId, access.ownerId))
        .orderBy(warehousesTable.code),
      db.select({
        id: stockLocationsTable.id,
        warehouseId: stockLocationsTable.warehouseId,
        code: stockLocationsTable.code,
        name: stockLocationsTable.name,
      }).from(stockLocationsTable).where(and(
        eq(stockLocationsTable.ownerId, access.ownerId),
        eq(stockLocationsTable.isActive, "active"),
      )).orderBy(stockLocationsTable.code),
      db.select({
        id: workOrdersTable.id,
        workOrderNumber: workOrdersTable.workOrderNumber,
        lotNumber: workOrdersTable.lotNumber,
        productName: workOrdersTable.productName,
        status: workOrdersTable.status,
        branchId: workOrdersTable.branchId,
        stockCardId: workOrdersTable.stockCardId,
      }).from(workOrdersTable).where(and(
        eq(workOrdersTable.ownerId, access.ownerId),
        ...(access.branchId ? [eq(workOrdersTable.branchId, access.branchId)] : []),
      )).orderBy(desc(workOrdersTable.createdAt)).limit(250),
      access.companyId
        ? db.select({
            id: employeesTable.id,
            name: employeesTable.name,
            surname: employeesTable.surname,
          }).from(employeesTable).where(and(
            eq(employeesTable.ownerId, access.ownerId),
            eq(employeesTable.companyId, access.companyId),
            eq(employeesTable.status, "active"),
            ...(access.branchId ? [eq(employeesTable.branchId, access.branchId)] : []),
          )).orderBy(employeesTable.name, employeesTable.surname)
        : Promise.resolve([]),
      db.select({
        id: workOrderOperationsTable.id,
        workOrderId: workOrderOperationsTable.workOrderId,
        sequence: workOrderOperationsTable.sequence,
        name: workOrderOperationsTable.name,
        status: workOrderOperationsTable.status,
      }).from(workOrderOperationsTable).innerJoin(
        workOrdersTable,
        eq(workOrderOperationsTable.workOrderId, workOrdersTable.id),
      ).where(and(
        eq(workOrderOperationsTable.ownerId, access.ownerId),
        eq(workOrdersTable.ownerId, access.ownerId),
        ...(access.branchId ? [eq(workOrdersTable.branchId, access.branchId)] : []),
      )).orderBy(asc(workOrderOperationsTable.sequence)),
      db.select({ checkpoint: workOrderQualityCheckpointsTable }).from(workOrderQualityCheckpointsTable).innerJoin(
        workOrdersTable,
        eq(workOrderQualityCheckpointsTable.workOrderId, workOrdersTable.id),
      ).where(and(
        eq(workOrderQualityCheckpointsTable.ownerId, access.ownerId),
        eq(workOrdersTable.ownerId, access.ownerId),
        ...(access.branchId ? [eq(workOrdersTable.branchId, access.branchId)] : []),
      )).orderBy(asc(workOrderQualityCheckpointsTable.sequence)),
    ]);

    const checkpointRows = qualityCheckpoints.map((row) => row.checkpoint);
    const latestCheckpointInspections = checkpointRows.length
      ? await db.select({
          id: qualityInspectionsTable.id,
          checkpointId: qualityInspectionsTable.checkpointId,
          inspectionNumber: qualityInspectionsTable.inspectionNumber,
          status: qualityInspectionsTable.status,
          createdAt: qualityInspectionsTable.createdAt,
        }).from(qualityInspectionsTable).where(and(
          eq(qualityInspectionsTable.ownerId, access.ownerId),
          inArray(qualityInspectionsTable.checkpointId, checkpointRows.map((row) => row.id)),
        )).orderBy(desc(qualityInspectionsTable.createdAt))
      : [];
    const latestByCheckpoint = new Map<string, (typeof latestCheckpointInspections)[number]>();
    for (const inspection of latestCheckpointInspections) {
      if (inspection.checkpointId && !latestByCheckpoint.has(inspection.checkpointId)) {
        latestByCheckpoint.set(inspection.checkpointId, inspection);
      }
    }
    const qualityCheckpointOutput = checkpointRows.map((checkpoint) => {
      const latest = latestByCheckpoint.get(checkpoint.id);
      return {
        ...checkpoint,
        status: latest?.status ?? "pending",
        latestInspectionId: latest?.id ?? null,
        latestInspectionNumber: latest?.inspectionNumber ?? null,
        createdAt: checkpoint.createdAt,
        updatedAt: checkpoint.updatedAt,
      };
    });

    const reportInspections = await withOptionalGoodsReceiptItemColumn(async (useLegacySelection) => {
      if (useLegacySelection) {
        return db.select(legacyQualityInspectionSelection).from(qualityInspectionsTable).where(and(
          ...inspectionFilters,
          gte(qualityInspectionsTable.inspectionDate, reportDateWindow()),
        )).orderBy(qualityInspectionsTable.inspectionDate);
      }
      return db.select().from(qualityInspectionsTable).where(and(
        ...inspectionFilters,
        gte(qualityInspectionsTable.inspectionDate, reportDateWindow()),
      )).orderBy(qualityInspectionsTable.inspectionDate);
    });
    const inspectionById = new Map(inspections.map((inspection) => [inspection.id, inspection]));
    const planById = new Map(plans.map((plan) => [plan.id, plan]));
    const stockCardById = new Map(stockCards.map((card) => [card.id, card]));
    const warehouseById = new Map(warehouses.map((warehouse) => [warehouse.id, warehouse]));
    const locationById = new Map(locations.map((location) => [location.id, location]));
    const nonconformityOutput = nonconformities.map((record) => ({
      ...record,
      dueDate: record.dueDate ? dateOnly(record.dueDate) : null,
      inspectionNumber: inspectionById.get(record.inspectionId)?.inspectionNumber ?? "—",
    }));
    const allHolds = [...activeHolds, ...resolvedHolds];
    const holdOutput = allHolds.map((hold) => ({
      id: hold.id,
      branchId: hold.branchId,
      inspectionId: hold.inspectionId,
      inspectionNumber: inspectionById.get(hold.inspectionId)?.inspectionNumber ?? "—",
      stockCardId: hold.stockCardId,
      stockCode: stockCardById.get(hold.stockCardId)?.code ?? "—",
      stockName: stockCardById.get(hold.stockCardId)?.name ?? "Bilinmeyen stok",
      sourceWarehouseId: hold.sourceWarehouseId,
      sourceWarehouseName: warehouseById.get(hold.sourceWarehouseId)?.name ?? "Bilinmeyen depo",
      sourceLocationId: hold.sourceLocationId,
      sourceLocationName: hold.sourceLocationId ? locationById.get(hold.sourceLocationId)?.name ?? null : null,
      quarantineWarehouseId: hold.quarantineWarehouseId,
      quarantineWarehouseName: warehouseById.get(hold.quarantineWarehouseId)?.name ?? "Bilinmeyen depo",
      quarantineLocationId: hold.quarantineLocationId,
      quarantineLocationName: hold.quarantineLocationId ? locationById.get(hold.quarantineLocationId)?.name ?? null : null,
      quantity: hold.quantity,
      status: hold.status,
      createdAt: hold.createdAt.toISOString(),
      resolvedAt: hold.resolvedAt?.toISOString() ?? null,
      resolutionReason: hold.resolutionReason,
    }));

    const monthKeys: string[] = [];
    const monthCounts = new Map<string, { inspected: number; passed: number; failed: number }>();
    const monthStart = new Date(`${reportDateWindow()}T00:00:00.000Z`);
    for (let offset = 0; offset < 12; offset += 1) {
      const date = new Date(monthStart);
      date.setUTCMonth(date.getUTCMonth() + offset);
      const key = date.toISOString().slice(0, 7);
      monthKeys.push(key);
      monthCounts.set(key, { inspected: 0, passed: 0, failed: 0 });
    }
    const supplierCounts = new Map<string, { inspections: number; checkedQuantity: number; rejectedQuantity: number }>();
    const defectCounts = new Map<string, number>();
    const measurementSeries = new Map<string, {
      criterionId: string;
      criterionName: string;
      unit: string | null;
      lowerLimit: number | null;
      upperLimit: number | null;
      points: Array<{ inspectionDate: string; value: number }>;
    }>();
    for (const inspection of reportInspections) {
      const month = monthCounts.get(inspection.inspectionDate.slice(0, 7));
      if (month) {
        month.inspected += 1;
        if (inspection.status === "passed") month.passed += 1;
        else month.failed += 1;
      }
      if (inspection.stage === "incoming" && inspection.supplierName) {
        const supplier = supplierCounts.get(inspection.supplierName) ?? {
          inspections: 0, checkedQuantity: 0, rejectedQuantity: 0,
        };
        supplier.inspections += 1;
        supplier.checkedQuantity += inspection.quantity;
        supplier.rejectedQuantity += inspection.rejectedQuantity;
        supplierCounts.set(inspection.supplierName, supplier);
      }
      const plan = planById.get(inspection.planId);
      const criteriaById = new Map(plan?.criteria.map((criterion) => [criterion.id, criterion]) ?? []);
      for (const result of inspection.results) {
        if (result.outcome === "fail") {
          defectCounts.set(result.criterionName, (defectCounts.get(result.criterionName) ?? 0) + 1);
        }
        const criterion = criteriaById.get(result.criterionId);
        const measured = result.measuredValue?.trim();
        if (!criterion || criterion.method !== "measurement" || !measured) continue;
        const value = Number(measured.replace(",", "."));
        if (!Number.isFinite(value)) continue;
        const series = measurementSeries.get(criterion.id) ?? {
          criterionId: criterion.id,
          criterionName: criterion.name,
          unit: criterion.unit,
          lowerLimit: criterion.lowerLimit,
          upperLimit: criterion.upperLimit,
          points: [],
        };
        series.points.push({ inspectionDate: inspection.inspectionDate, value });
        measurementSeries.set(criterion.id, series);
      }
    }
    const totalInspections = reportInspections.length;
    const passedInspections = reportInspections.filter((inspection) => inspection.status === "passed").length;
    const workspace = {
      controlPlans: plans,
      inspections: inspections.map((inspection) => ({
        ...inspection,
        inspectionDate: dateOnly(inspection.inspectionDate),
      })),
      nonconformities: nonconformityOutput,
      holds: holdOutput,
      stockCards,
      workOrders,
      workOrderOperations: workOrderOperations.map((row) => row),
      qualityCheckpoints: qualityCheckpointOutput,
      warehouses,
      locations,
      employees: employees.map((employee) => ({
        id: employee.id,
        name: `${employee.name} ${employee.surname}`.trim(),
      })),
      summary: {
        inspectionsThisMonth: reportInspections.filter((inspection) =>
          inspection.inspectionDate.slice(0, 7) === new Date().toISOString().slice(0, 7),
        ).length,
        passRate: totalInspections ? roundQuantity((passedInspections / totalInspections) * 100) : 0,
        openNonconformities: nonconformities.filter((record) => record.status !== "closed").length,
        activeHeldQuantity: roundQuantity(activeHolds.reduce((sum, hold) => sum + hold.quantity, 0)),
      },
      reports: {
        monthlyTrend: monthKeys.map((month) => ({ month, ...monthCounts.get(month)! })),
        supplierPerformance: [...supplierCounts.entries()].map(([supplierName, values]) => ({
          supplierName,
          ...values,
          rejectionRate: values.checkedQuantity
            ? roundQuantity((values.rejectedQuantity / values.checkedQuantity) * 100)
            : 0,
        })).sort((a, b) => b.rejectionRate - a.rejectionRate),
        defectsByCriterion: [...defectCounts.entries()]
          .map(([criterionName, failures]) => ({ criterionName, failures }))
          .sort((a, b) => b.failures - a.failures),
        measurementSeries: [...measurementSeries.values()].map((series) => ({
          ...series,
          points: series.points.slice(-100),
        })),
      },
    };
    const response = GetQualityWorkspaceResponse.parse(workspace);
    res.json({
      ...response,
      controlPlans: response.controlPlans.map(serializePlanDateFields),
    });
  } catch (error) {
    next(error);
  }
});

router.post("/quality/control-plans", async (req, res, next): Promise<void> => {
  const access = await resolveProductionAccess(req, res);
  if (
    !access ||
    !requireProductionMenuPermission(access, "quality", "edit", res) ||
    !requireProductionPermission(access, "plan", res)
  ) return;
  const parsed = CreateQualityControlPlanBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const body = parsed.data;
  const limitsError = checkCriterionLimits(body.criteria);
  if (limitsError) {
    res.status(400).json({ error: limitsError });
    return;
  }
  if (!(await validatePlanCard(access.ownerId, body.stockCardId))) {
    res.status(404).json({ error: "Seçilen stok kartı bulunamadı." });
    return;
  }
  const [plan] = await db.insert(qualityControlPlansTable).values({
    ownerId: access.ownerId,
    name: body.name.trim(),
    stage: body.stage,
    stockCardId: body.stockCardId,
    revision: body.revision.trim(),
    sampleSize: body.sampleSize,
    details: normalizePlanDetails(body.details),
    criteria: normalizeCriteria(body.criteria),
  }).returning();
  if (!plan) {
    res.status(500).json({ error: "Kalite kontrol planı kaydedilemedi." });
    return;
  }
  res.status(201).json(serializePlanDateFields(CreateQualityControlPlanResponse.parse(plan)));
});

router.patch("/quality/control-plans/:id", async (req, res, next): Promise<void> => {
  const access = await resolveProductionAccess(req, res);
  if (
    !access ||
    !requireProductionMenuPermission(access, "quality", "edit", res) ||
    !requireProductionPermission(access, "plan", res)
  ) return;
  const parsed = UpdateQualityControlPlanBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const [existing] = await db.select().from(qualityControlPlansTable).where(and(
    eq(qualityControlPlansTable.id, req.params.id),
    eq(qualityControlPlansTable.ownerId, access.ownerId),
  )).limit(1);
  if (!existing) {
    res.status(404).json({ error: "Kalite kontrol planı bulunamadı." });
    return;
  }
  const body = parsed.data;
  const limitsError = body.criteria ? checkCriterionLimits(body.criteria) : null;
  if (limitsError) {
    res.status(400).json({ error: limitsError });
    return;
  }
  if (body.stockCardId !== undefined && !(await validatePlanCard(access.ownerId, body.stockCardId))) {
    res.status(404).json({ error: "Seçilen stok kartı bulunamadı." });
    return;
  }
  const [plan] = await db.update(qualityControlPlansTable).set({
    ...(body.name !== undefined ? { name: body.name.trim() } : {}),
    ...(body.stage !== undefined ? { stage: body.stage } : {}),
    ...(body.stockCardId !== undefined ? { stockCardId: body.stockCardId } : {}),
    ...(body.revision !== undefined ? { revision: body.revision.trim() } : {}),
    ...(body.sampleSize !== undefined ? { sampleSize: body.sampleSize } : {}),
    ...(body.details !== undefined ? { details: normalizePlanDetails(body.details) } : {}),
    ...(body.criteria !== undefined ? { criteria: normalizeCriteria(body.criteria) } : {}),
    ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
  }).where(and(
    eq(qualityControlPlansTable.id, req.params.id),
    eq(qualityControlPlansTable.ownerId, access.ownerId),
  )).returning();
  if (!plan) {
    res.status(404).json({ error: "Kalite kontrol planı bulunamadı." });
    return;
  }
  res.json(serializePlanDateFields(UpdateQualityControlPlanResponse.parse(plan)));
});

router.post("/quality/inspections", async (req, res, next): Promise<void> => {
  const access = await resolveProductionAccess(req, res);
  if (
    !access ||
    !requireProductionMenuPermission(access, "quality", "edit", res) ||
    !requireProductionPermission(access, "execute", res)
  ) return;
  const parsed = CreateQualityInspectionBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const body = parsed.data;
  const inspectionId = randomUUID();
  const inspectionDate = dateOnly(body.inspectionDate);
  const inspectionNumber = `QC-${inspectionDate.replaceAll("-", "")}-${inspectionId.slice(0, 6).toUpperCase()}`;

  try {
    const result = await db.transaction(async (tx) => {
      let preReceiptFinalGate = false;
      let existingProductionReceipt = false;
      let workOrderForReceipt: {
        id: string;
        workOrderNumber: string;
        lotNumber: string | null;
        stockCardId: string | null;
        quantity: number;
      } | null = null;
      let productionReceiptStatus:
        | "not_applicable"
        | "quality_hold"
        | "cost_incomplete"
        | "received"
        | "existing" = "not_applicable";
      let productionReceipt: {
        stockMovementId: string;
        warehouseId: string;
        warehouseName: string;
        locationId: string | null;
        locationCode: string | null;
        locationName: string;
        quantity: number;
      } | null = null;
      let missingCostPrerequisites: string[] = [];
      let inspectionCheckpointId: string | null = body.checkpointId;
      let qualityCheckpoint: typeof workOrderQualityCheckpointsTable.$inferSelect | null = null;
      let qualityCheckpointOperation: { name: string; station: string | null; sequence: number } | null = null;
      if (inspectionCheckpointId && !body.workOrderId) return { kind: "checkpoint-mismatch" as const };
      const [plan] = await tx.select().from(qualityControlPlansTable).where(and(
        eq(qualityControlPlansTable.id, body.planId),
        eq(qualityControlPlansTable.ownerId, access.ownerId),
      )).limit(1);
      if (!plan || plan.stage !== body.stage) return { kind: "plan-not-found" as const };
      if (plan.stockCardId && plan.stockCardId !== body.stockCardId) return { kind: "plan-card-mismatch" as const };
      if (checkCriterionLimits(plan.criteria)) return { kind: "invalid-plan" as const };

      const [card] = await tx.select().from(stockCardsTable).where(and(
        eq(stockCardsTable.id, body.stockCardId),
        eq(stockCardsTable.ownerId, access.ownerId),
      )).limit(1).for("update");
      if (!card) return { kind: "not-found" as const };
      let incomingReceipt: {
        item: typeof goodsReceiptItemsTable.$inferSelect;
        receipt: typeof goodsReceiptsTable.$inferSelect;
        movement: typeof stockMovementsTable.$inferSelect;
      } | null = null;
      if (body.goodsReceiptItemId) {
        if (body.stage !== "incoming" || body.workOrderId || body.reinspectionOfId) {
          return { kind: "invalid-receipt-inspection" as const };
        }
        const [receiptItem] = await tx.select().from(goodsReceiptItemsTable).where(and(
          eq(goodsReceiptItemsTable.ownerId, access.ownerId),
          eq(goodsReceiptItemsTable.id, body.goodsReceiptItemId),
          eq(goodsReceiptItemsTable.stockCardId, body.stockCardId),
          eq(goodsReceiptItemsTable.inspectionStatus, "pending"),
        )).limit(1).for("update");
        if (!receiptItem || !receiptItem.goodMovementId ||
          roundQuantity(receiptItem.receivedQuantity - receiptItem.damagedQuantity) !== roundQuantity(body.quantity)) {
          return { kind: "receipt-item-not-found" as const };
        }
        const [receipt] = await tx.select().from(goodsReceiptsTable).where(and(
          eq(goodsReceiptsTable.ownerId, access.ownerId),
          eq(goodsReceiptsTable.id, receiptItem.goodsReceiptId),
          eq(goodsReceiptsTable.status, "posted"),
        )).limit(1);
        const [movement] = await tx.select().from(stockMovementsTable).where(and(
          eq(stockMovementsTable.ownerId, access.ownerId),
          eq(stockMovementsTable.id, receiptItem.goodMovementId),
          eq(stockMovementsTable.movementType, "receipt"),
        )).limit(1);
        if (!receipt || !movement || movement.warehouseId !== body.quarantineWarehouseId ||
          movement.locationId !== body.quarantineLocationId ||
          receipt.receivingWarehouseId !== body.sourceWarehouseId) {
          return { kind: "receipt-location-mismatch" as const };
        }
        const [quarantine] = await tx.select({ type: warehousesTable.type }).from(warehousesTable).where(and(
          eq(warehousesTable.ownerId, access.ownerId),
          eq(warehousesTable.id, movement.warehouseId),
        )).limit(1);
        if (quarantine?.type !== "quarantine") return { kind: "receipt-location-mismatch" as const };
        incomingReceipt = { item: receiptItem, receipt, movement };
      }
      let workOrderTrace: { workOrderNumber: string; lotNumber: string | null } | null = null;
      if (body.workOrderId) {
        const [workOrder] = await tx.select({
          id: workOrdersTable.id,
          branchId: workOrdersTable.branchId,
          stockCardId: workOrdersTable.stockCardId,
          status: workOrdersTable.status,
          workOrderNumber: workOrdersTable.workOrderNumber,
          lotNumber: workOrdersTable.lotNumber,
          quantity: workOrdersTable.quantity,
        }).from(workOrdersTable).where(and(
          eq(workOrdersTable.id, body.workOrderId),
          eq(workOrdersTable.ownerId, access.ownerId),
          ...(access.branchId ? [eq(workOrdersTable.branchId, access.branchId)] : []),
        )).limit(1).for("update");
        if (!workOrder || workOrder.stockCardId !== body.stockCardId) return { kind: "work-order-not-found" as const };
        workOrderTrace = {
          workOrderNumber: workOrder.workOrderNumber,
          lotNumber: workOrder.lotNumber,
        };
        workOrderForReceipt = workOrder;

        if (body.reinspectionOfId) {
          const [parent] = await tx.select().from(qualityInspectionsTable).where(and(
            eq(qualityInspectionsTable.id, body.reinspectionOfId),
            eq(qualityInspectionsTable.ownerId, access.ownerId),
            ...(access.branchId ? [eq(qualityInspectionsTable.branchId, access.branchId)] : []),
          )).limit(1);
          if (!parent || parent.workOrderId !== workOrder.id || parent.stage !== body.stage) {
            return { kind: "reinspection-not-found" as const };
          }
          if (body.checkpointId && parent.checkpointId !== body.checkpointId) {
            return { kind: "checkpoint-mismatch" as const };
          }
          inspectionCheckpointId = parent.checkpointId ?? body.checkpointId;
        }
        const scheduledCheckpoints = await tx.select().from(workOrderQualityCheckpointsTable).where(and(
          eq(workOrderQualityCheckpointsTable.ownerId, access.ownerId),
          eq(workOrderQualityCheckpointsTable.workOrderId, workOrder.id),
          inArray(
            workOrderQualityCheckpointsTable.kind,
            body.stage === "final" ? ["final"] : ["first_sample", "process"],
          ),
        ));
        if (scheduledCheckpoints.length && !inspectionCheckpointId) {
          return { kind: "checkpoint-required" as const };
        }
        if (inspectionCheckpointId) {
          const [checkpoint] = await tx.select().from(workOrderQualityCheckpointsTable).where(and(
            eq(workOrderQualityCheckpointsTable.id, inspectionCheckpointId),
            eq(workOrderQualityCheckpointsTable.ownerId, access.ownerId),
            eq(workOrderQualityCheckpointsTable.workOrderId, workOrder.id),
          )).limit(1);
          if (!checkpoint || checkpoint.planId !== plan.id) return { kind: "checkpoint-mismatch" as const };
          if ((checkpoint.kind === "final") !== (body.stage === "final")) {
            return { kind: "checkpoint-mismatch" as const };
          }
          if (checkpoint.kind === "first_sample" || checkpoint.kind === "process") {
            if (body.stage !== "process") return { kind: "checkpoint-mismatch" as const };
            const [operation] = await tx.select({
              status: workOrderOperationsTable.status,
              name: workOrderOperationsTable.name,
              station: workOrderOperationsTable.station,
              sequence: workOrderOperationsTable.sequence,
            })
              .from(workOrderOperationsTable)
              .where(and(
                eq(workOrderOperationsTable.id, checkpoint.operationId!),
                eq(workOrderOperationsTable.workOrderId, workOrder.id),
                eq(workOrderOperationsTable.ownerId, access.ownerId),
              )).limit(1);
            if (!operation || (
              checkpoint.kind === "first_sample"
                ? operation.status !== "pending"
                : operation.status !== "completed"
            )) return { kind: "checkpoint-not-ready" as const };
            qualityCheckpointOperation = {
              name: operation.name,
              station: operation.station,
              sequence: operation.sequence,
            };
          }
          if (checkpoint.kind === "final" && workOrder.status !== "completed") {
            return { kind: "final-work-order-not-completed" as const };
          }
          const [latestInspection] = await tx.select({ id: qualityInspectionsTable.id, status: qualityInspectionsTable.status })
            .from(qualityInspectionsTable)
            .where(and(
              eq(qualityInspectionsTable.ownerId, access.ownerId),
              eq(qualityInspectionsTable.checkpointId, checkpoint.id),
            ))
            .orderBy(desc(qualityInspectionsTable.createdAt))
            .limit(1);
          if (latestInspection?.status === "passed") {
            return { kind: "checkpoint-already-passed" as const };
          }
          qualityCheckpoint = checkpoint;
        } else if (!plan.isActive) {
          return { kind: "plan-not-found" as const };
        }

        if (body.stage === "final") {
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
              eq(qualityControlPlansTable.stockCardId, body.stockCardId),
              isNull(qualityControlPlansTable.stockCardId),
            ),
          ));
          const requiredPlan = qualityCheckpoint
            ? { kind: "selected" as const, plan: { id: qualityCheckpoint.planId } }
            : selectRequiredFinalQualityPlan(finalPlans, body.stockCardId);
          if (requiredPlan.kind === "ambiguous") return { kind: "final-plan-ambiguous" as const };
          if (requiredPlan.kind === "selected") {
            if (requiredPlan.plan.id !== plan.id) return { kind: "required-final-plan-mismatch" as const };
            if (workOrder.status !== "completed") return { kind: "final-work-order-not-completed" as const };
            const [existingReceipt] = await tx.select({ id: stockMovementsTable.id })
              .from(stockMovementsTable)
              .where(and(
                eq(stockMovementsTable.ownerId, access.ownerId),
                eq(stockMovementsTable.sourceReference, workOrderStockReceiptReference(workOrder.id)),
                eq(stockMovementsTable.movementType, "receipt"),
                eq(stockMovementsTable.receiptSource, "production"),
              ))
              .limit(1);
            existingProductionReceipt = Boolean(existingReceipt);
            if (!existingReceipt && !body.reinspectionOfId) {
              const packedCartons = await tx.select({ quantity: workOrderCartonsTable.quantity })
                .from(workOrderCartonsTable)
                .where(and(
                  eq(workOrderCartonsTable.ownerId, access.ownerId),
                  eq(workOrderCartonsTable.workOrderId, workOrder.id),
                  isNull(workOrderCartonsTable.voidedAt),
                ));
              const packedQuantity = roundQuantity(packedCartons.reduce((sum, carton) => sum + carton.quantity, 0));
              if (packedQuantity <= 0 || roundQuantity(body.quantity) !== packedQuantity) {
                return { kind: "final-inspection-quantity-mismatch" as const, packedQuantity };
              }
              preReceiptFinalGate = true;
            }
          }
        }
      }
      if (!plan.isActive && !qualityCheckpoint) return { kind: "plan-not-found" as const };
      const inspectionCriteria = qualityCheckpoint && qualityCheckpoint.kind !== "final"
        ? criteriaForCheckpointOperation(plan.criteria, qualityCheckpointOperation)
        : plan.criteria;
      if (qualityCheckpoint && qualityCheckpoint.kind !== "final" && !inspectionCriteria.length) {
        return { kind: "checkpoint-no-applicable-criteria" as const };
      }
      const criterionById = new Map(inspectionCriteria.map((criterion) => [criterion.id, criterion]));
      const seenResults = new Set<string>();
      const normalizedResults = [];
      for (const inputResult of body.results) {
        if (seenResults.has(inputResult.criterionId)) return { kind: "duplicate-result" as const };
        seenResults.add(inputResult.criterionId);
        const criterion = criterionById.get(inputResult.criterionId);
        if (!criterion) return { kind: "unknown-criterion" as const };
        if (inputResult.outcome === "not_applicable" && criterion.required) return { kind: "required-result" as const };
        let outcome = inputResult.outcome;
        if (criterion.method === "measurement") {
          const measuredValue = inputResult.measuredValue?.trim();
          if (!measuredValue && criterion.required) return { kind: "missing-measurement" as const };
          if (measuredValue) {
            const value = Number(measuredValue.replace(",", "."));
            if (!Number.isFinite(value)) return { kind: "invalid-measurement" as const };
            if (
              (criterion.lowerLimit !== null && value < criterion.lowerLimit) ||
              (criterion.upperLimit !== null && value > criterion.upperLimit)
            ) outcome = "fail";
          }
        }
        normalizedResults.push({
          criterionId: criterion.id,
          criterionName: criterion.name,
          outcome,
          measuredValue: cleanNullable(inputResult.measuredValue),
          notes: cleanNullable(inputResult.notes),
        });
      }
      if (inspectionCriteria.some((criterion) => criterion.required && !seenResults.has(criterion.id))) {
        return { kind: "missing-required-result" as const };
      }
      if (roundQuantity(body.acceptedQuantity + body.rejectedQuantity) !== roundQuantity(body.quantity)) {
        return { kind: "quantity-mismatch" as const };
      }
      const failed = body.rejectedQuantity > 0 || normalizedResults.some((item) => item.outcome === "fail");
      if (failed && body.rejectedQuantity <= 0) return { kind: "missing-rejected-quantity" as const };
      const checkpointDeferredQuarantine = Boolean(
        qualityCheckpoint &&
        qualityCheckpoint.kind !== "final" &&
        body.stage === "process" &&
        !body.sourceWarehouseId,
      );

      const source = body.sourceWarehouseId
        ? await validateWarehouseLocation(tx, access.ownerId, body.sourceWarehouseId, body.sourceLocationId)
        : { kind: "missing-warehouse" as const };
      if (body.sourceWarehouseId && source.kind !== "ok") return { kind: source.kind as "not-found" | "invalid-location" | "missing-warehouse" };
      if (preReceiptFinalGate && source.kind !== "ok") {
        return { kind: "final-source-warehouse-required" as const };
      }
      if (preReceiptFinalGate && source.kind === "ok" &&
        (source.warehouse.type === "quarantine" || source.warehouse.type === "scrap")) {
        return { kind: "invalid-source-warehouse" as const };
      }

      let parentHold: typeof qualityHoldsTable.$inferSelect | null = null;
      let inspectionBranchId = access.branchId;
      if (body.reinspectionOfId) {
        const [parent] = await tx.select().from(qualityInspectionsTable).where(and(
          eq(qualityInspectionsTable.id, body.reinspectionOfId),
          eq(qualityInspectionsTable.ownerId, access.ownerId),
          ...(access.branchId ? [eq(qualityInspectionsTable.branchId, access.branchId)] : []),
        )).limit(1);
        if (!parent || parent.stockCardId !== body.stockCardId) return { kind: "reinspection-not-found" as const };
        const [hold] = await tx.select().from(qualityHoldsTable).where(and(
          eq(qualityHoldsTable.inspectionId, parent.id),
          eq(qualityHoldsTable.ownerId, access.ownerId),
          eq(qualityHoldsTable.status, "active"),
        )).limit(1).for("update");
        if (!hold || body.quantity !== hold.quantity) return { kind: "hold-not-found" as const };
        if (
          body.sourceWarehouseId !== hold.quarantineWarehouseId ||
          body.sourceLocationId !== hold.quarantineLocationId
        ) return { kind: "reinspection-source-mismatch" as const };
        parentHold = hold;
        inspectionBranchId = parent.branchId;
      } else if (failed) {
        if (!checkpointDeferredQuarantine && (!body.sourceWarehouseId || !body.quarantineWarehouseId)) {
          return { kind: "quarantine-required" as const };
        }
      }

      let quarantineMovementId: string | null = null;
      let resolutionMovementId: string | null = null;
      if (incomingReceipt) {
        quarantineMovementId = incomingReceipt.movement.id;
        if (body.acceptedQuantity > 0) {
          const transfer = await transferQualityStock(tx, {
            ownerId: access.ownerId,
            stockCardId: body.stockCardId,
            sourceWarehouseId: incomingReceipt.movement.warehouseId,
            sourceLocationId: incomingReceipt.movement.locationId,
            targetWarehouseId: incomingReceipt.receipt.receivingWarehouseId,
            targetLocationId: null,
            quantity: body.acceptedQuantity,
            movementDate: inspectionDate,
            notes: `Mal kabul kalite onayı · ${inspectionNumber}`,
            traceAllocations: takeReceiptTraceAllocations(
              incomingReceipt.item.traceAllocations,
              body.acceptedQuantity,
            ),
          });
          if (transfer.kind !== "ok") return { kind: transfer.kind as "not-found" | "insufficient" | "same-location", available: transfer.kind === "insufficient" ? transfer.available : undefined };
          resolutionMovementId = transfer.movementId;
          await tx.insert(putawayTasksTable).values({
            ownerId: access.ownerId,
            goodsReceiptItemId: incomingReceipt.item.id,
            stockCardId: body.stockCardId,
            sourceWarehouseId: incomingReceipt.receipt.receivingWarehouseId,
            sourceLocationId: null,
            quantity: body.acceptedQuantity,
            status: "pending",
          });
        }
      } else if (failed && !parentHold && !preReceiptFinalGate && !checkpointDeferredQuarantine) {
        const destination = await validateWarehouseLocation(
          tx,
          access.ownerId,
          body.quarantineWarehouseId,
          body.quarantineLocationId,
        );
        if (destination.kind !== "ok" || destination.warehouse.type !== "quarantine") {
          return { kind: "quarantine-warehouse-required" as const };
        }
        if (!source || source.kind !== "ok" || source.warehouse.type === "quarantine" || source.warehouse.type === "scrap") {
          return { kind: "invalid-source-warehouse" as const };
        }
        const transfer = await transferQualityStock(tx, {
          ownerId: access.ownerId,
          stockCardId: body.stockCardId,
          sourceWarehouseId: body.sourceWarehouseId!,
          sourceLocationId: body.sourceLocationId,
          targetWarehouseId: body.quarantineWarehouseId!,
          targetLocationId: body.quarantineLocationId,
          quantity: body.rejectedQuantity,
          movementDate: inspectionDate,
          notes: `Kalite karantinası · ${inspectionNumber}`,
        });
        if (transfer.kind !== "ok") return { kind: transfer.kind as "not-found" | "tracking-required" | "insufficient" | "same-location", available: transfer.kind === "insufficient" ? transfer.available : undefined };
        quarantineMovementId = transfer.movementId;
      } else if (parentHold && !failed) {
        const destination = await validateWarehouseLocation(
          tx,
          access.ownerId,
          parentHold.sourceWarehouseId,
          parentHold.sourceLocationId,
        );
        if (destination.kind !== "ok" || destination.warehouse.type === "quarantine" || destination.warehouse.type === "scrap") {
          return { kind: "invalid-release-destination" as const };
        }
        if (parentHold.quarantineMovementId) {
          const transfer = await transferQualityStock(tx, {
            ownerId: access.ownerId,
            stockCardId: parentHold.stockCardId,
            sourceWarehouseId: parentHold.quarantineWarehouseId,
            sourceLocationId: parentHold.quarantineLocationId,
            targetWarehouseId: parentHold.sourceWarehouseId,
            targetLocationId: parentHold.sourceLocationId,
            quantity: parentHold.quantity,
            movementDate: inspectionDate,
            notes: `Yeniden kontrol serbest bırakma · ${inspectionNumber}`,
          });
          if (transfer.kind !== "ok") return { kind: transfer.kind as "not-found" | "tracking-required" | "insufficient" | "same-location", available: transfer.kind === "insufficient" ? transfer.available : undefined };
          resolutionMovementId = transfer.movementId;
        }
      } else if (parentHold && failed) {
        const quarantineSource = await validateWarehouseLocation(
          tx,
          access.ownerId,
          parentHold.quarantineWarehouseId,
          parentHold.quarantineLocationId,
        );
        if (quarantineSource.kind !== "ok" || quarantineSource.warehouse.type !== "quarantine") {
          return { kind: "quarantine-warehouse-required" as const };
        }
        if (body.acceptedQuantity > 0 && parentHold.quarantineMovementId) {
          const destination = await validateWarehouseLocation(
            tx,
            access.ownerId,
            parentHold.sourceWarehouseId,
            parentHold.sourceLocationId,
          );
          if (destination.kind !== "ok" || destination.warehouse.type === "quarantine" || destination.warehouse.type === "scrap") {
            return { kind: "invalid-release-destination" as const };
          }
          const transfer = await transferQualityStock(tx, {
            ownerId: access.ownerId,
            stockCardId: parentHold.stockCardId,
            sourceWarehouseId: parentHold.quarantineWarehouseId,
            sourceLocationId: parentHold.quarantineLocationId,
            targetWarehouseId: parentHold.sourceWarehouseId,
            targetLocationId: parentHold.sourceLocationId,
            quantity: body.acceptedQuantity,
            movementDate: inspectionDate,
            notes: `Kısmi yeniden kontrol serbest bırakma · ${inspectionNumber}`,
          });
          if (transfer.kind !== "ok") return { kind: transfer.kind as "not-found" | "tracking-required" | "insufficient" | "same-location", available: transfer.kind === "insufficient" ? transfer.available : undefined };
          resolutionMovementId = transfer.movementId;
        }
      }

      const [inspection] = await tx.insert(qualityInspectionsTable).values({
        id: inspectionId,
        ownerId: access.ownerId,
        branchId: inspectionBranchId,
        inspectionNumber,
        planId: plan.id,
        stage: body.stage,
        status: failed ? "failed" : "passed",
        stockCardId: body.stockCardId,
        workOrderId: body.workOrderId,
        checkpointId: inspectionCheckpointId,
        reinspectionOfId: body.reinspectionOfId,
        lotNumber: cleanNullable(body.lotNumber),
        sourceDocument: cleanNullable(body.sourceDocument),
        supplierName: cleanNullable(body.supplierName),
        quantity: body.quantity,
        acceptedQuantity: body.acceptedQuantity,
        rejectedQuantity: body.rejectedQuantity,
        sampleSize: body.sampleSize,
        inspectedBy: access.actorName,
        inspectionDate,
        results: normalizedResults,
        goodsReceiptItemId: body.goodsReceiptItemId,
        sourceWarehouseId: body.sourceWarehouseId,
        sourceLocationId: body.sourceLocationId,
        quarantineWarehouseId: parentHold?.quarantineWarehouseId ?? body.quarantineWarehouseId,
        quarantineLocationId: parentHold?.quarantineLocationId ?? body.quarantineLocationId,
        notes: cleanNullable(body.notes),
      }).returning();
      if (!inspection) throw new Error("Kalite muayenesi kaydedilemedi.");

      if (incomingReceipt) {
        await tx.update(goodsReceiptItemsTable).set({
          inspectionStatus: failed ? "failed" : "passed",
        }).where(and(
          eq(goodsReceiptItemsTable.ownerId, access.ownerId),
          eq(goodsReceiptItemsTable.id, incomingReceipt.item.id),
          eq(goodsReceiptItemsTable.inspectionStatus, "pending"),
        ));
      }
      if (
        failed &&
        !parentHold &&
        (quarantineMovementId || preReceiptFinalGate) &&
        body.sourceWarehouseId &&
        body.quarantineWarehouseId
      ) {
        await tx.insert(qualityHoldsTable).values({
          ownerId: access.ownerId,
          branchId: inspectionBranchId,
          inspectionId: inspection.id,
          stockCardId: body.stockCardId,
          sourceWarehouseId: body.sourceWarehouseId,
          sourceLocationId: body.sourceLocationId,
          quarantineWarehouseId: body.quarantineWarehouseId,
          quarantineLocationId: body.quarantineLocationId,
          quantity: body.rejectedQuantity,
          status: "active",
          quarantineMovementId,
        });
      }
      if (parentHold && (resolutionMovementId || !parentHold.quarantineMovementId)) {
        if (body.rejectedQuantity === 0) {
          await tx.update(qualityHoldsTable).set({
            status: "released",
            resolutionMovementId,
            resolutionReason: `Yeniden kontrol ${inspectionNumber} sonucunda uygun bulundu.`,
            resolvedAt: new Date(),
          }).where(and(
            eq(qualityHoldsTable.id, parentHold.id),
            eq(qualityHoldsTable.status, "active"),
          ));
        } else {
          const disposition = getQualityReinspectionDisposition(
            body.acceptedQuantity,
            body.rejectedQuantity,
          );
          await tx.update(qualityHoldsTable).set({
            quantity: disposition.remainingHeldQuantity,
          }).where(and(
            eq(qualityHoldsTable.id, parentHold.id),
            eq(qualityHoldsTable.status, "active"),
          ));
        }
      }
      if (failed) {
        const failedCriteria = normalizedResults.filter((item) => item.outcome === "fail")
          .map((item) => item.criterionName);
        const details = [
          failedCriteria.length ? `Başarısız kriterler: ${failedCriteria.join(", ")}.` : null,
          cleanNullable(body.notes),
          checkpointDeferredQuarantine
            ? `Üretim adımı kalite onayı bekliyor; ret miktarı ${body.rejectedQuantity} ${card.mainUnit}.`
            : `Karantina miktarı: ${body.rejectedQuantity} ${card.mainUnit}.`,
        ].filter(Boolean).join(" ");
        await tx.insert(qualityNonconformitiesTable).values({
          ownerId: access.ownerId,
          branchId: inspectionBranchId,
          inspectionId: inspection.id,
          code: `NC-${inspectionDate.replaceAll("-", "")}-${inspection.id.slice(0, 6).toUpperCase()}`,
          title: `${body.stage === "incoming" ? "Giriş" : body.stage === "process" ? "Proses" : "Final"} kalite uygunsuzluğu · ${card.code}`,
          description: details,
          severity: "major",
          status: "open",
        });
      }
      if (body.stage === "final" && workOrderForReceipt) {
        if (failed) {
          productionReceiptStatus = "quality_hold";
        } else if (preReceiptFinalGate || parentHold) {
          const destination = parentHold
            ? await validateWarehouseLocation(
                tx,
                access.ownerId,
                parentHold.sourceWarehouseId,
                parentHold.sourceLocationId,
              )
            : source;
          if (
            destination.kind !== "ok" ||
            destination.warehouse.type === "quarantine" ||
            destination.warehouse.type === "scrap"
          ) return { kind: "invalid-release-destination" as const };
          const receiptResult = await createQualityApprovedWorkOrderReceipt(tx, {
            ownerId: access.ownerId,
            workOrder: workOrderForReceipt,
            stockCard: card,
            warehouseId: destination.warehouse.id,
            locationId: parentHold ? parentHold.sourceLocationId : body.sourceLocationId ?? null,
            movementDate: inspectionDate,
          });
          productionReceipt = receiptResult.receipt;
          missingCostPrerequisites = receiptResult.missingPrerequisites;
          productionReceiptStatus = receiptResult.kind === "created"
            ? "received"
            : receiptResult.kind === "existing"
              ? "existing"
              : "cost_incomplete";
        } else if (existingProductionReceipt) {
          productionReceiptStatus = "existing";
        }
      }
      return {
        kind: "ok" as const,
        inspection: {
          ...inspection,
          inspectionDate: dateOnly(inspection.inspectionDate),
        },
        productionReceiptStatus,
        productionReceipt,
        missingCostPrerequisites,
      };
    });

    if (result.kind !== "ok") {
      const messages: Record<string, { status: number; error: string }> = {
        "plan-not-found": { status: 404, error: "Etkin kalite planı bulunamadı veya kontrol aşaması uyuşmuyor." },
        "plan-card-mismatch": { status: 400, error: "Bu kontrol planı başka bir stok kartına bağlı." },
        "invalid-plan": { status: 400, error: "Kontrol planındaki ölçüm sınırları geçersiz." },
        "not-found": { status: 404, error: "Stok kartı veya depo bulunamadı." },
        "tracking-required": { status: 409, error: "Parti veya seri takibi açık stok kartları kalite karantina transferinde henüz desteklenmiyor." },
        "work-order-not-found": { status: 404, error: "İş emri bulunamadı, başka şubeye ait veya stok kartıyla eşleşmiyor." },
        "checkpoint-required": { status: 409, error: "Bu iş emrinde tanımlı kalite kontrol noktasını seçerek kontrol kaydedin." },
        "checkpoint-mismatch": { status: 400, error: "Kontrol noktası iş emri, kontrol planı veya muayene aşamasıyla eşleşmiyor." },
        "checkpoint-not-ready": { status: 409, error: "Bağlı operasyon, bu kalite kontrolü için gerekli durumda değil." },
        "checkpoint-no-applicable-criteria": { status: 409, error: "Bu aşama için kontrol planında eşleşen kriter bulunmuyor." },
        "checkpoint-already-passed": { status: 409, error: "Bu kontrol noktası zaten onaylandı; yeni kontrol kaydı oluşturulamaz." },
        "final-plan-ambiguous": { status: 409, error: "Bu ürün için birden fazla etkin Final kontrol planı var. Tek bir planı etkin bırakın." },
        "required-final-plan-mismatch": { status: 409, error: "Bu iş emri için etkin olan Final kontrol planını seçin." },
        "final-work-order-not-completed": { status: 409, error: "Final kalite kontrolü, iş emri tamamlanıp mamul miktarı paketlendikten sonra yapılabilir." },
        "final-inspection-quantity-mismatch": {
          status: 409,
          error: `Final kontrol miktarı iş emrinin paketlenmiş miktarıyla aynı olmalıdır (${ "packedQuantity" in result ? result.packedQuantity : 0 }).`,
        },
        "final-source-warehouse-required": { status: 400, error: "Final kontrol için kabul edilen mamulün gireceği normal depoyu ve rafı seçin." },
        "duplicate-result": { status: 400, error: "Aynı kontrol kriteri birden fazla kez girilemez." },
        "unknown-criterion": { status: 400, error: "Sonuçlardan biri seçilen kalite planına ait değil." },
        "required-result": { status: 400, error: "Zorunlu bir kriter 'Uygulanamaz' olarak işaretlenemez." },
        "invalid-measurement": { status: 400, error: "Ölçüm değeri sayısal olmalıdır." },
        "missing-measurement": { status: 400, error: "Zorunlu ölçüm kriteri için bir değer girin." },
        "missing-required-result": { status: 400, error: "Bu kalite aşamasındaki tüm zorunlu kriterleri yanıtlayın." },
        "quantity-mismatch": { status: 400, error: "Kabul ve red miktarlarının toplamı kontrol edilen miktara eşit olmalıdır." },
        "missing-rejected-quantity": { status: 400, error: "Başarısız kontrolde reddedilen miktarı girin; bu miktar karantinaya alınacaktır." },
        "missing-warehouse": { status: 400, error: "Stok miktarı için kaynak depo seçin." },
        "invalid-location": { status: 400, error: "Seçilen raf aktif değil veya ilgili depoya ait değil." },
        "quarantine-required": { status: 400, error: "Red miktarı için kaynak depo ve karantina deposu seçin." },
        "quarantine-warehouse-required": { status: 400, error: "Hedef olarak türü Karantina olan bir depo ve bu depoya ait aktif raf seçin." },
        "invalid-source-warehouse": { status: 400, error: "Karantinaya aktarım kaynağı normal veya emanet depo olmalıdır." },
        "reinspection-not-found": { status: 404, error: "Yeniden kontrol edilecek kayıt bulunamadı veya kapsamınız dışında." },
        "hold-not-found": { status: 409, error: "Bu kayıt için aktif karantina miktarı bulunamadı." },
        "reinspection-source-mismatch": { status: 400, error: "Yeniden kontrol kaynağı, aktif karantina deposu ve rafıyla aynı olmalıdır." },
        "invalid-release-destination": { status: 409, error: "Önceki kaynak depo artık serbest bırakma için uygun değil." },
        "same-location": { status: 400, error: "Kaynak ve hedef depo/raf aynı olamaz." },
        "insufficient": { status: 409, error: `Seçilen rafta yeterli stok yok. Kullanılabilir miktar: ${"available" in result ? result.available : 0}.` },
      };
      const response = messages[result.kind] ?? { status: 409, error: "Kalite işlemi tamamlanamadı." };
      res.status(response.status).json({ error: response.error });
      return;
    }
    res.status(201).json(CreateQualityInspectionResponse.parse({
      inspection: result.inspection,
      productionReceiptStatus: result.productionReceiptStatus,
      productionReceipt: result.productionReceipt,
      missingCostPrerequisites: result.missingCostPrerequisites,
    }));
  } catch (error) {
    if (error instanceof StockTraceConflictError) {
      res.status(409).json({ error: error.message });
      return;
    }
    next(error);
  }
});

router.patch("/quality/nonconformities/:id", async (req, res, next): Promise<void> => {
  const access = await resolveProductionAccess(req, res);
  if (
    !access ||
    !requireProductionMenuPermission(access, "quality", "edit", res) ||
    !requireProductionPermission(access, "plan", res)
  ) return;
  const parsed = UpdateQualityNonconformityBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  try {
    const [existing] = await db.select().from(qualityNonconformitiesTable).where(and(
      eq(qualityNonconformitiesTable.id, req.params.id),
      eq(qualityNonconformitiesTable.ownerId, access.ownerId),
      ...(access.branchId ? [eq(qualityNonconformitiesTable.branchId, access.branchId)] : []),
    )).limit(1);
    if (!existing) {
      res.status(404).json({ error: "Uygunsuzluk kaydı bulunamadı." });
      return;
    }
    const body = parsed.data;
    if (body.responsibleEmployeeId) {
      const [employee] = await db.select({ id: employeesTable.id }).from(employeesTable).where(and(
        eq(employeesTable.id, body.responsibleEmployeeId),
        eq(employeesTable.ownerId, access.ownerId),
        eq(employeesTable.status, "active"),
        ...(access.companyId ? [eq(employeesTable.companyId, access.companyId)] : []),
        ...(access.branchId ? [eq(employeesTable.branchId, access.branchId)] : []),
      )).limit(1);
      if (!employee) {
        res.status(400).json({ error: "Sorumlu çalışan aktif değil veya yetki kapsamınızda bulunmuyor." });
        return;
      }
    }
    const nextStatus = body.status ?? existing.status;
    const nextRootCause = body.rootCause === undefined ? existing.rootCause : body.rootCause;
    const nextCorrection = body.immediateCorrection === undefined ? existing.immediateCorrection : body.immediateCorrection;
    const nextCorrective = body.correctiveAction === undefined ? existing.correctiveAction : body.correctiveAction;
    const nextClosure = body.closureNotes === undefined ? existing.closureNotes : body.closureNotes;
    if (nextStatus === "closed" && (!nextRootCause?.trim() || !nextCorrection?.trim() || !nextCorrective?.trim() || !nextClosure?.trim())) {
      res.status(400).json({ error: "Kapatmadan önce kök neden, düzeltme, düzeltici faaliyet ve kapanış notunu tamamlayın." });
      return;
    }
    const [updated] = await db.update(qualityNonconformitiesTable).set({
      ...(body.title !== undefined ? { title: body.title.trim() } : {}),
      ...(body.description !== undefined ? { description: body.description.trim() } : {}),
      ...(body.severity !== undefined ? { severity: body.severity } : {}),
      ...(body.status !== undefined ? { status: body.status } : {}),
      ...(body.rootCause !== undefined ? { rootCause: cleanNullable(body.rootCause) } : {}),
      ...(body.immediateCorrection !== undefined ? { immediateCorrection: cleanNullable(body.immediateCorrection) } : {}),
      ...(body.correctiveAction !== undefined ? { correctiveAction: cleanNullable(body.correctiveAction) } : {}),
      ...(body.preventiveAction !== undefined ? { preventiveAction: cleanNullable(body.preventiveAction) } : {}),
      ...(body.responsibleEmployeeId !== undefined ? { responsibleEmployeeId: body.responsibleEmployeeId } : {}),
      ...(body.dueDate !== undefined ? { dueDate: body.dueDate ? dateOnly(body.dueDate) : null } : {}),
      ...(body.closureNotes !== undefined ? { closureNotes: cleanNullable(body.closureNotes) } : {}),
      ...(body.status === "closed" ? { closedAt: new Date() } : body.status ? { closedAt: null } : {}),
    }).where(eq(qualityNonconformitiesTable.id, existing.id)).returning();
    if (!updated) {
      res.status(404).json({ error: "Uygunsuzluk kaydı bulunamadı." });
      return;
    }
    res.json(UpdateQualityNonconformityResponse.parse({
      ...updated,
      dueDate: updated.dueDate ? dateOnly(updated.dueDate) : null,
      inspectionNumber: "—",
    }));
  } catch (error) {
    next(error);
  }
});

router.post("/quality/holds/:id/scrap", async (req, res, next): Promise<void> => {
  const access = await resolveProductionAccess(req, res);
  if (
    !access ||
    !requireProductionMenuPermission(access, "quality", "edit", res) ||
    !requireProductionPermission(access, "admin", res)
  ) return;
  const parsed = ScrapQualityHoldBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  try {
    const result = await db.transaction(async (tx) => {
      const [hold] = await tx.select().from(qualityHoldsTable).where(and(
        eq(qualityHoldsTable.id, req.params.id),
        eq(qualityHoldsTable.ownerId, access.ownerId),
        eq(qualityHoldsTable.status, "active"),
        ...(access.branchId ? [eq(qualityHoldsTable.branchId, access.branchId)] : []),
      )).limit(1).for("update");
      if (!hold) return { kind: "hold-not-found" as const };
      const destination = await validateWarehouseLocation(
        tx,
        access.ownerId,
        parsed.data.scrapWarehouseId,
        parsed.data.scrapLocationId,
      );
      if (destination.kind !== "ok" || destination.warehouse.type !== "scrap") {
        return { kind: "scrap-warehouse-required" as const };
      }
      let resolutionMovementId: string | null = null;
      if (hold.quarantineMovementId) {
        const transfer = await transferQualityStock(tx, {
          ownerId: access.ownerId,
          stockCardId: hold.stockCardId,
          sourceWarehouseId: hold.quarantineWarehouseId,
          sourceLocationId: hold.quarantineLocationId,
          targetWarehouseId: parsed.data.scrapWarehouseId,
          targetLocationId: parsed.data.scrapLocationId,
          quantity: hold.quantity,
          movementDate: dateOnly(new Date()),
          notes: `Kalite hurdası · ${parsed.data.reason.trim()}`,
        });
        if (transfer.kind !== "ok") return { ...transfer };
        resolutionMovementId = transfer.movementId;
      }
      const [updated] = await tx.update(qualityHoldsTable).set({
        status: "scrapped",
        resolutionMovementId,
        resolutionReason: parsed.data.reason.trim(),
        resolvedAt: new Date(),
      }).where(and(
        eq(qualityHoldsTable.id, hold.id),
        eq(qualityHoldsTable.status, "active"),
      )).returning();
      if (!updated) throw new Error("Karantina kaydı sonuçlandırılamadı.");
      const [inspection] = await tx.select({
        stage: qualityInspectionsTable.stage,
        workOrderId: qualityInspectionsTable.workOrderId,
      }).from(qualityInspectionsTable).where(and(
        eq(qualityInspectionsTable.id, hold.inspectionId),
        eq(qualityInspectionsTable.ownerId, access.ownerId),
      )).limit(1);
      if (inspection?.stage === "final" && inspection.workOrderId) {
        const [workOrder] = await tx.select({
          id: workOrdersTable.id,
          workOrderNumber: workOrdersTable.workOrderNumber,
          lotNumber: workOrdersTable.lotNumber,
          stockCardId: workOrdersTable.stockCardId,
          quantity: workOrdersTable.quantity,
          status: workOrdersTable.status,
        }).from(workOrdersTable).where(and(
          eq(workOrdersTable.id, inspection.workOrderId),
          eq(workOrdersTable.ownerId, access.ownerId),
        )).limit(1).for("update");
        const [card] = workOrder?.stockCardId
          ? await tx.select().from(stockCardsTable).where(and(
              eq(stockCardsTable.id, workOrder.stockCardId),
              eq(stockCardsTable.ownerId, access.ownerId),
            )).limit(1).for("update")
          : [undefined];
        const target = await validateWarehouseLocation(
          tx,
          access.ownerId,
          hold.sourceWarehouseId,
          hold.sourceLocationId,
        );
        if (
          workOrder?.status === "completed" &&
          workOrder.stockCardId &&
          card &&
          target.kind === "ok" &&
          target.warehouse.type !== "quarantine" &&
          target.warehouse.type !== "scrap"
        ) {
          await createQualityApprovedWorkOrderReceipt(tx, {
            ownerId: access.ownerId,
            workOrder,
            stockCard: card,
            warehouseId: target.warehouse.id,
            locationId: hold.sourceLocationId,
            movementDate: dateOnly(new Date()),
          });
        }
      }
      return { kind: "ok" as const, hold: updated };
    });
    if (result.kind !== "ok") {
      if (result.kind === "hold-not-found") {
        res.status(404).json({ error: "Aktif karantina kaydı bulunamadı." });
        return;
      }
      if (result.kind === "scrap-warehouse-required") {
        res.status(400).json({ error: "Türü Hurda olan bir hedef depo ve bu depoya ait aktif raf seçin." });
        return;
      }
      const transferError = mapTransferError(result);
      res.status(transferError?.status ?? 409).json({ error: transferError?.error ?? "Hurda transferi tamamlanamadı." });
      return;
    }
    const [inspection] = await db.select({ inspectionNumber: qualityInspectionsTable.inspectionNumber })
      .from(qualityInspectionsTable).where(eq(qualityInspectionsTable.id, result.hold.inspectionId)).limit(1);
    const [card] = await db.select({ code: stockCardsTable.code, name: stockCardsTable.name })
      .from(stockCardsTable).where(eq(stockCardsTable.id, result.hold.stockCardId)).limit(1);
    const [sourceWarehouse] = await db.select({ name: warehousesTable.name }).from(warehousesTable)
      .where(eq(warehousesTable.id, result.hold.sourceWarehouseId)).limit(1);
    const [quarantineWarehouse] = await db.select({ name: warehousesTable.name }).from(warehousesTable)
      .where(eq(warehousesTable.id, result.hold.quarantineWarehouseId)).limit(1);
    const [sourceLocation] = result.hold.sourceLocationId
      ? await db.select({ name: stockLocationsTable.name }).from(stockLocationsTable)
        .where(eq(stockLocationsTable.id, result.hold.sourceLocationId)).limit(1)
      : [undefined];
    const [quarantineLocation] = result.hold.quarantineLocationId
      ? await db.select({ name: stockLocationsTable.name }).from(stockLocationsTable)
        .where(eq(stockLocationsTable.id, result.hold.quarantineLocationId)).limit(1)
      : [undefined];
    res.json(ScrapQualityHoldResponse.parse({
      id: result.hold.id,
      branchId: result.hold.branchId,
      inspectionId: result.hold.inspectionId,
      inspectionNumber: inspection?.inspectionNumber ?? "—",
      stockCardId: result.hold.stockCardId,
      stockCode: card?.code ?? "—",
      stockName: card?.name ?? "Bilinmeyen stok",
      sourceWarehouseId: result.hold.sourceWarehouseId,
      sourceWarehouseName: sourceWarehouse?.name ?? "Bilinmeyen depo",
      sourceLocationId: result.hold.sourceLocationId,
      sourceLocationName: sourceLocation?.name ?? null,
      quarantineWarehouseId: result.hold.quarantineWarehouseId,
      quarantineWarehouseName: quarantineWarehouse?.name ?? "Bilinmeyen depo",
      quarantineLocationId: result.hold.quarantineLocationId,
      quarantineLocationName: quarantineLocation?.name ?? null,
      quantity: result.hold.quantity,
      status: result.hold.status,
      createdAt: result.hold.createdAt.toISOString(),
      resolvedAt: result.hold.resolvedAt?.toISOString() ?? null,
      resolutionReason: result.hold.resolutionReason,
    }));
  } catch (error) {
    next(error);
  }
});

export default router;
