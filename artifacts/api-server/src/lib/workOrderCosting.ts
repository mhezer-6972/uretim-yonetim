import { and, eq, inArray } from "drizzle-orm";
import {
  accountingVoucherLinesTable,
  accountingVouchersTable,
  db,
  hourlyWageSettingsTable,
  productionCostAccountMappingsTable,
  productionLaborCostSettingsTable,
  productionWorkCenterCostCentersTable,
  qualityControlPlansTable,
  qualityHoldsTable,
  qualityInspectionsTable,
  stockCardsTable,
  stockLocationsTable,
  stockMovementsTable,
  warehousesTable,
  workOrderCartonsTable,
  workOrderMaterialConsumptionsTable,
  workOrderOperationsTable,
  workOrdersTable,
} from "@workspace/db";
import {
  allocateOverheadByMinutes,
  calculateLoadedLaborCost,
} from "./productionCostMath";
import {
  GetWorkOrderCostBreakdownResponse,
  type WorkOrderCostBreakdown as WorkOrderCostBreakdownType,
} from "@workspace/api-zod";
import { selectRequiredFinalQualityPlan } from "./requiredFinalQualityPlan";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

type OperationTime = {
  workOrderId: string;
  workCenterId: string | null;
  startedAt: Date | null;
  finishedAt: Date | null;
};

const roundMoney = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
const roundMinutes = (value: number) => Math.round((value + Number.EPSILON) * 1000) / 1000;
const monthKey = (date: Date) => date.toISOString().slice(0, 7);
const monthFromDate = (value: string) => value.slice(0, 7);

export async function calculateWorkOrderCost(
  tx: Transaction,
  ownerId: string,
  workOrderId: string,
): Promise<WorkOrderCostBreakdownType> {
  const missingPrerequisites: string[] = [];
  const [workOrder] = await tx.select().from(workOrdersTable).where(and(
    eq(workOrdersTable.id, workOrderId),
    eq(workOrdersTable.ownerId, ownerId),
  )).limit(1);
  if (!workOrder) {
    return GetWorkOrderCostBreakdownResponse.parse({
      status: "incomplete",
      missingPrerequisites: ["İş emri bulunamadı."],
      outputQuantity: 0,
      directMaterials: 0,
      directLabor: 0,
      generalOverhead: 0,
      totalCost: 0,
      unitCost: null,
      operationMinutes: 0,
      materialItems: [],
      overheadItems: [],
      laborDetails: { baseWage: 0, employerSgk: 0, unemployment: 0, benefits: 0, overtimePremium: 0 },
    });
  }

  const [stockCard] = workOrder.stockCardId
    ? await tx.select().from(stockCardsTable).where(and(
      eq(stockCardsTable.id, workOrder.stockCardId),
      eq(stockCardsTable.ownerId, ownerId),
    )).limit(1)
    : [undefined];
  if (!stockCard) missingPrerequisites.push("İş emri bir mamul stok kartına bağlı değil.");

  const cartonRows = await tx.select().from(workOrderCartonsTable).where(and(
    eq(workOrderCartonsTable.ownerId, ownerId),
    eq(workOrderCartonsTable.workOrderId, workOrder.id),
  ));
  const packedQuantity = cartonRows
    .filter((row) => row.voidedAt === null)
    .reduce((sum, row) => sum + Number(row.quantity), 0);

  const finalPlans = stockCard
    ? await tx.select({
      id: qualityControlPlansTable.id,
      stage: qualityControlPlansTable.stage,
      stockCardId: qualityControlPlansTable.stockCardId,
      isActive: qualityControlPlansTable.isActive,
    }).from(qualityControlPlansTable).where(and(
      eq(qualityControlPlansTable.ownerId, ownerId),
      eq(qualityControlPlansTable.stage, "final"),
      eq(qualityControlPlansTable.isActive, true),
    ))
    : [];
  const requiredPlan = stockCard ? selectRequiredFinalQualityPlan(finalPlans, stockCard.id) : { kind: "none" as const };
  if (requiredPlan.kind === "ambiguous") {
    missingPrerequisites.push("Birden fazla etkin Final kalite planı var; tek planı etkin bırakın.");
  }

  const finalInspections = stockCard && requiredPlan.kind === "selected"
    ? await tx.select().from(qualityInspectionsTable).where(and(
      eq(qualityInspectionsTable.ownerId, ownerId),
      eq(qualityInspectionsTable.workOrderId, workOrder.id),
      eq(qualityInspectionsTable.planId, requiredPlan.plan.id),
      eq(qualityInspectionsTable.stage, "final"),
    ))
    : [];
  const rootInspections = finalInspections.filter((inspection) => inspection.reinspectionOfId === null);
  if (requiredPlan.kind === "selected" && rootInspections.length === 0) {
    missingPrerequisites.push("Final kalite kontrolü henüz tamamlanmadı.");
  }
  if (requiredPlan.kind === "selected" && rootInspections.length > 0) {
    const initiallyInspected = rootInspections.reduce((sum, inspection) => sum + Number(inspection.quantity), 0);
    if (Math.abs(initiallyInspected - packedQuantity) > 0.0001) {
      missingPrerequisites.push("Paketlenen miktarın tamamı Final kalite kontrolünden geçmemiş.");
    }
  }

  const rootInspectionIds = rootInspections.map((inspection) => inspection.id);
  const holdRows = rootInspectionIds.length
    ? await tx.select().from(qualityHoldsTable).where(and(
      eq(qualityHoldsTable.ownerId, ownerId),
      inArray(qualityHoldsTable.inspectionId, rootInspectionIds),
    ))
    : [];
  const activeHeldQuantity = holdRows
    .filter((hold) => hold.status === "active")
    .reduce((sum, hold) => sum + Number(hold.quantity), 0);
  for (const inspection of rootInspections) {
    if (Number(inspection.rejectedQuantity) > 0 &&
        !holdRows.some((hold) => hold.inspectionId === inspection.id)) {
      missingPrerequisites.push("Final kontroldeki red miktarı için yeniden kontrol/hurda kararı kaydı eksik.");
    }
  }
  if (activeHeldQuantity > 0) {
    missingPrerequisites.push(
      `${roundMinutes(activeHeldQuantity)} adet kalite karantinasında; yeniden kontrol veya kesin hurda kararı bekleniyor.`,
    );
  }
  const outputQuantity = requiredPlan.kind === "selected"
    ? finalInspections.reduce((sum, inspection) => sum + Number(inspection.acceptedQuantity), 0)
    : packedQuantity;
  if (outputQuantity <= 0) missingPrerequisites.push("Stoğa aktarılabilecek uygun üretim miktarı yok.");

  const materialRows = await tx.select({
    id: workOrderMaterialConsumptionsTable.id,
    stockCardId: stockMovementsTable.stockCardId,
    stockCardName: stockCardsTable.name,
    warehouseId: stockMovementsTable.warehouseId,
    warehouseName: warehousesTable.name,
    locationId: stockMovementsTable.locationId,
    locationName: stockLocationsTable.name,
    quantity: stockMovementsTable.quantity,
    unit: stockCardsTable.mainUnit,
    unitCost: stockMovementsTable.unitCost,
    totalCost: stockMovementsTable.totalCost,
    subcategory: workOrderMaterialConsumptionsTable.subcategory,
    consumedAt: workOrderMaterialConsumptionsTable.createdAt,
  }).from(workOrderMaterialConsumptionsTable)
    .innerJoin(stockMovementsTable, eq(workOrderMaterialConsumptionsTable.stockMovementId, stockMovementsTable.id))
    .innerJoin(stockCardsTable, eq(stockMovementsTable.stockCardId, stockCardsTable.id))
    .innerJoin(warehousesTable, eq(stockMovementsTable.warehouseId, warehousesTable.id))
    .leftJoin(stockLocationsTable, eq(stockMovementsTable.locationId, stockLocationsTable.id))
    .where(and(
      eq(workOrderMaterialConsumptionsTable.ownerId, ownerId),
      eq(workOrderMaterialConsumptionsTable.workOrderId, workOrder.id),
      eq(stockMovementsTable.ownerId, ownerId),
    ));
  const materialItems = materialRows.map((item) => ({
    ...item,
    locationName: item.locationName ?? null,
    unitCost: Number(item.unitCost ?? 0),
    totalCost: Number(item.totalCost ?? 0),
    quantity: Number(item.quantity),
  }));
  const directMaterials = roundMoney(materialItems.reduce((sum, item) => sum + item.totalCost, 0));
  if (materialItems.length === 0) missingPrerequisites.push("Gerçek hammadde/yarı mamul tüketimi kaydedilmemiş.");

  const operations = await tx.select({
    id: workOrderOperationsTable.id,
    workCenterId: workOrderOperationsTable.workCenterId,
    plannedMinutes: workOrderOperationsTable.plannedMinutes,
    startedAt: workOrderOperationsTable.startedAt,
    finishedAt: workOrderOperationsTable.finishedAt,
  }).from(workOrderOperationsTable).where(and(
    eq(workOrderOperationsTable.ownerId, ownerId),
    eq(workOrderOperationsTable.workOrderId, workOrder.id),
  ));
  const operationMinutes = operations.reduce((sum, operation) => {
    if (!operation.startedAt || !operation.finishedAt || operation.finishedAt <= operation.startedAt) return sum;
    return sum + (operation.finishedAt.getTime() - operation.startedAt.getTime()) / 60_000;
  }, 0);
  if (operationMinutes <= 0 || operations.some((operation) => !operation.startedAt || !operation.finishedAt)) {
    missingPrerequisites.push("Tüm operasyonların gerçek başlangıç ve bitiş süreleri kaydedilmemiş.");
  }

  const [wage] = await tx.select().from(hourlyWageSettingsTable)
    .where(eq(hourlyWageSettingsTable.ownerId, ownerId)).limit(1);
  const [burden] = await tx.select().from(productionLaborCostSettingsTable)
    .where(eq(productionLaborCostSettingsTable.ownerId, ownerId)).limit(1);
  if (!wage) missingPrerequisites.push("Şirket geneli aylık brüt ücret varsayımı tanımlanmamış.");
  if (!burden) missingPrerequisites.push("SGK, işsizlik ve yan hak işveren oranları tanımlanmamış.");
  const laborCost = wage && burden
    ? calculateLoadedLaborCost({
      operationMinutes,
      monthlyGrossWage: Number(wage.monthlyGrossWage),
      employerSgkRate: Number(burden.employerSgkRate),
      unemploymentRate: Number(burden.unemploymentRate),
      benefitsRate: Number(burden.benefitsRate),
    })
    : { baseWage: 0, employerSgk: 0, unemployment: 0, benefits: 0, total: 0 };
  const { baseWage, employerSgk, unemployment, benefits } = laborCost;
  const directLabor = laborCost.total;

  const workCenterMappings = await tx.select().from(productionWorkCenterCostCentersTable).where(and(
    eq(productionWorkCenterCostCentersTable.ownerId, ownerId),
    eq(productionWorkCenterCostCentersTable.active, true),
  ));
  const mappingByWorkCenter = new Map(workCenterMappings.map((mapping) => [mapping.workCenterId, mapping.responsibilityCenterId]));
  const currentOperationTimes = operations.flatMap((operation) => {
    if (!operation.startedAt || !operation.finishedAt || operation.finishedAt <= operation.startedAt) return [];
    const workCenterId = operation.workCenterId;
    const responsibilityCenterId = workCenterId ? mappingByWorkCenter.get(workCenterId) : undefined;
    if (!responsibilityCenterId) {
      missingPrerequisites.push("Her üretim iş merkezi bir FVYS sorumluluk merkezine bağlanmalıdır.");
      return [];
    }
    const minutes = (operation.finishedAt.getTime() - operation.startedAt.getTime()) / 60_000;
    return [{ workCenterId: workCenterId!, responsibilityCenterId, month: monthKey(operation.finishedAt), minutes }];
  });

  const accountMappings = await tx.select().from(productionCostAccountMappingsTable).where(and(
    eq(productionCostAccountMappingsTable.ownerId, ownerId),
    eq(productionCostAccountMappingsTable.active, true),
  ));
  if (accountMappings.length === 0) missingPrerequisites.push("Genel üretim gideri hesapları maliyet alt kategorilerine eşleştirilmemiş.");
  const accountIds = [...new Set(accountMappings.map((mapping) => mapping.chartAccountId))];

  const companyOperations = workOrder.companyId
    ? await tx.select({
      workOrderId: workOrderOperationsTable.workOrderId,
      workCenterId: workOrderOperationsTable.workCenterId,
      startedAt: workOrderOperationsTable.startedAt,
      finishedAt: workOrderOperationsTable.finishedAt,
    }).from(workOrderOperationsTable)
      .innerJoin(workOrdersTable, eq(workOrderOperationsTable.workOrderId, workOrdersTable.id))
      .where(and(
        eq(workOrderOperationsTable.ownerId, ownerId),
        eq(workOrdersTable.ownerId, ownerId),
        eq(workOrdersTable.companyId, workOrder.companyId),
      ))
    : [];
  const denominatorByCenterMonth = new Map<string, number>();
  for (const operation of companyOperations) {
    if (!operation.workCenterId || !operation.startedAt || !operation.finishedAt || operation.finishedAt <= operation.startedAt) continue;
    const centerId = mappingByWorkCenter.get(operation.workCenterId);
    if (!centerId) continue;
    const key = `${centerId}:${monthKey(operation.finishedAt)}`;
    denominatorByCenterMonth.set(
      key,
      (denominatorByCenterMonth.get(key) ?? 0) + (operation.finishedAt.getTime() - operation.startedAt.getTime()) / 60_000,
    );
  }

  const voucherRows = accountIds.length
    ? await tx.select({
      accountId: accountingVoucherLinesTable.chartAccountId,
      centerId: accountingVoucherLinesTable.responsibilityCenterId,
      debit: accountingVoucherLinesTable.debit,
      credit: accountingVoucherLinesTable.credit,
      voucherDate: accountingVouchersTable.voucherDate,
      currencyCode: accountingVouchersTable.currencyCode,
      status: accountingVouchersTable.status,
    }).from(accountingVoucherLinesTable)
      .innerJoin(accountingVouchersTable, eq(accountingVoucherLinesTable.voucherId, accountingVouchersTable.id))
      .where(and(
        eq(accountingVoucherLinesTable.ownerId, ownerId),
        eq(accountingVouchersTable.ownerId, ownerId),
        inArray(accountingVoucherLinesTable.chartAccountId, accountIds),
        eq(accountingVouchersTable.status, "posted"),
      ))
    : [];

  const mappingByAccount = new Map(accountMappings.map((mapping) => [mapping.chartAccountId, mapping.subcategory]));
  const overheadPool = new Map<string, number>();
  for (const line of voucherRows) {
    if (line.currencyCode.toUpperCase() !== "TRY" && line.currencyCode.toUpperCase() !== "TL") {
      missingPrerequisites.push("Döviz cinsinden genel giderler için TL tutar/kur bilgisi olmadan güvenilir dağıtım yapılamaz.");
      continue;
    }
    if (!line.centerId) continue;
    const key = `${line.centerId}:${monthFromDate(line.voucherDate)}:${mappingByAccount.get(line.accountId) ?? "other"}`;
    overheadPool.set(key, (overheadPool.get(key) ?? 0) + Number(line.debit) - Number(line.credit));
  }
  const overheadBySubcategory = new Map<string, number>();
  const overheadSubcategories = [...new Set(accountMappings.map((mapping) => mapping.subcategory))];
  for (const operation of currentOperationTimes) {
    const denominator = denominatorByCenterMonth.get(`${operation.responsibilityCenterId}:${operation.month}`) ?? 0;
    if (denominator <= 0) {
      missingPrerequisites.push("Genel gider dağıtımı için aynı ay ve sorumluluk merkezinde makine/operasyon dakikası bulunamadı.");
      continue;
    }
    for (const subcategory of overheadSubcategories) {
      const key = `${operation.responsibilityCenterId}:${operation.month}:${subcategory}`;
      const pool = Math.max(0, overheadPool.get(key) ?? 0);
      const allocated = allocateOverheadByMinutes(pool, operation.minutes, denominator);
      overheadBySubcategory.set(subcategory, (overheadBySubcategory.get(subcategory) ?? 0) + allocated);
    }
  }
  const overheadItems = [...overheadBySubcategory.entries()].map(([subcategory, amount]) => ({
    subcategory,
    label: subcategory.replaceAll("_", " "),
    amount: roundMoney(amount),
  }));
  const generalOverhead = roundMoney(overheadItems.reduce((sum, item) => sum + item.amount, 0));

  const totalCost = roundMoney(directMaterials + directLabor + generalOverhead);
  const uniqueMissing = [...new Set(missingPrerequisites)];
  const ready = uniqueMissing.length === 0;
  return GetWorkOrderCostBreakdownResponse.parse({
    status: ready ? "ready" : "incomplete",
    missingPrerequisites: uniqueMissing,
    outputQuantity: roundMinutes(outputQuantity),
    directMaterials,
    directLabor,
    generalOverhead,
    totalCost,
    unitCost: ready && outputQuantity > 0 ? roundMoney(totalCost / outputQuantity) : null,
    operationMinutes: roundMinutes(operationMinutes),
    materialItems,
    overheadItems,
    laborDetails: { baseWage, employerSgk, unemployment, benefits, overtimePremium: 0 },
  });
}
