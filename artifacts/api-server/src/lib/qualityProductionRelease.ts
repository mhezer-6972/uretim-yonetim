import { and, eq, inArray, isNull, or } from "drizzle-orm";
import {
  db,
  qualityControlPlansTable,
  qualityInspectionsTable,
  stockMovementsTable,
} from "@workspace/db";
import { selectRequiredFinalQualityPlan } from "./requiredFinalQualityPlan";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
const WORK_ORDER_RECEIPT_PREFIX = "work-order-stock:";

/**
 * Conservatively blocks outbound use if a finished-goods production receipt
 * predates or bypasses its applicable final inspection. It does not change
 * balances; the owner can inspect the work order, after which accepted stock
 * can flow and rejected stock is handled by the quarantine process.
 */
export async function findUninspectedFinalProductionCards(
  tx: Transaction,
  ownerId: string,
  stockCardIds: string[],
): Promise<Set<string>> {
  const uniqueCardIds = [...new Set(stockCardIds)];
  if (!uniqueCardIds.length) return new Set();

  const finalPlans = await tx.select({
    id: qualityControlPlansTable.id,
    stage: qualityControlPlansTable.stage,
    stockCardId: qualityControlPlansTable.stockCardId,
    isActive: qualityControlPlansTable.isActive,
  }).from(qualityControlPlansTable).where(and(
    eq(qualityControlPlansTable.ownerId, ownerId),
    eq(qualityControlPlansTable.stage, "final"),
    eq(qualityControlPlansTable.isActive, true),
    or(
      inArray(qualityControlPlansTable.stockCardId, uniqueCardIds),
      isNull(qualityControlPlansTable.stockCardId),
    ),
  ));
  const requiredPlanByCard = new Map<string, string>();
  const blocked = new Set<string>();
  for (const cardId of uniqueCardIds) {
    const selection = selectRequiredFinalQualityPlan(finalPlans, cardId);
    if (selection.kind === "selected") requiredPlanByCard.set(cardId, selection.plan.id);
    if (selection.kind === "ambiguous") blocked.add(cardId);
  }
  if (!requiredPlanByCard.size) return blocked;

  const receipts = await tx.select({
    stockCardId: stockMovementsTable.stockCardId,
    sourceReference: stockMovementsTable.sourceReference,
    quantity: stockMovementsTable.quantity,
  }).from(stockMovementsTable).where(and(
    eq(stockMovementsTable.ownerId, ownerId),
    eq(stockMovementsTable.movementType, "receipt"),
    eq(stockMovementsTable.receiptSource, "production"),
    inArray(stockMovementsTable.stockCardId, [...requiredPlanByCard.keys()]),
  ));
  const productionReceipts = receipts.flatMap((receipt) => {
    const reference = receipt.sourceReference;
    if (!reference?.startsWith(WORK_ORDER_RECEIPT_PREFIX)) return [];
    const workOrderId = reference.slice(WORK_ORDER_RECEIPT_PREFIX.length);
    return workOrderId ? [{ ...receipt, workOrderId }] : [];
  });
  const workOrderIds = [...new Set(productionReceipts.map((receipt) => receipt.workOrderId))];
  if (!workOrderIds.length) return new Set();

  const inspections = await tx.select({
    workOrderId: qualityInspectionsTable.workOrderId,
    planId: qualityInspectionsTable.planId,
    quantity: qualityInspectionsTable.quantity,
  }).from(qualityInspectionsTable).where(and(
    eq(qualityInspectionsTable.ownerId, ownerId),
    eq(qualityInspectionsTable.stage, "final"),
    inArray(qualityInspectionsTable.workOrderId, workOrderIds),
  ));
  const approvedByWorkOrder = new Map<string, Array<{ planId: string; quantity: number }>>();
  for (const inspection of inspections) {
    if (!inspection.workOrderId) continue;
    const rows = approvedByWorkOrder.get(inspection.workOrderId) ?? [];
    rows.push({ planId: inspection.planId, quantity: inspection.quantity });
    approvedByWorkOrder.set(inspection.workOrderId, rows);
  }

  for (const receipt of productionReceipts) {
    const requiredPlanId = requiredPlanByCard.get(receipt.stockCardId);
    if (!requiredPlanId) continue;
    const hasInspection = approvedByWorkOrder.get(receipt.workOrderId)?.some(
      (inspection) =>
        inspection.planId === requiredPlanId &&
        inspection.quantity + 0.00005 >= receipt.quantity,
    );
    if (!hasInspection) blocked.add(receipt.stockCardId);
  }
  return blocked;
}
