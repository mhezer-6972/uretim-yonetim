import { and, asc, desc, eq, sql } from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  ApproveMrpWorkOrderSuggestionParams,
  ApproveMrpWorkOrderSuggestionResponse,
  GetMrpRunsResponse,
  PreviewMrpBody,
  PreviewMrpResponse,
  RunMrpBody,
  RunMrpResponse,
} from "@workspace/api-zod";
import {
  activitiesTable,
  db,
  mrpRecipeOperationsTable,
  mrpRecipesTable,
  mrpRunsTable,
  productionStationsTable,
  stockCardsTable,
  workOrderOperationsTable,
  workOrderStatusEventsTable,
  workOrdersTable,
} from "@workspace/db";
import { calculateMrp, type MrpPreviewResult } from "../lib/mrp";
import {
  requireProductionMenuPermission,
  requireProductionPermission,
  resolveProductionAccess,
} from "../lib/productionAccess";
import { allocateLotNumber } from "../lib/documentNumbers";
import { requireUser } from "../lib/requireUser";

const router: IRouter = Router();

function normalizeSavedResult(result: Record<string, unknown>): Record<string, unknown> {
  const materials = Array.isArray(result.materials)
    ? result.materials as Array<Record<string, unknown>>
    : [];
  return {
    ...result,
    materials: materials.map((material) => ({
      ...material,
      stockCardId: typeof material.stockCardId === "string" ? material.stockCardId : null,
      stockCode: typeof material.stockCode === "string" ? material.stockCode : null,
      plannedSupplyQuantity:
        typeof material.plannedSupplyQuantity === "number"
          ? material.plannedSupplyQuantity
          : 0,
    })),
    workOrderSuggestions: Array.isArray(result.workOrderSuggestions)
      ? result.workOrderSuggestions
      : [],
  };
}

router.post("/mrp/preview", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const input = PreviewMrpBody.safeParse(req.body);
  if (!input.success) {
    res.status(400).json({ error: input.error.message });
    return;
  }
  const preview = await calculateMrp(userId, input.data);
  res.json(PreviewMrpResponse.parse(preview));
});

router.get("/mrp/runs", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const runs = await db
    .select()
    .from(mrpRunsTable)
    .where(eq(mrpRunsTable.ownerId, userId))
    .orderBy(desc(mrpRunsTable.createdAt));
  res.json(
    GetMrpRunsResponse.parse(
      runs.map((run) => ({
        id: run.id,
        createdAt: run.createdAt.toISOString(),
        result: normalizeSavedResult(run.result),
      })),
    ),
  );
});

router.post("/mrp/runs", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const input = RunMrpBody.safeParse(req.body);
  if (!input.success) {
    res.status(400).json({ error: input.error.message });
    return;
  }

  const outcome = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${userId}))`);
    const result = await calculateMrp(userId, input.data, tx);
    if (!result.readyToRun) return { result, run: null };

    const [run] = await tx
      .insert(mrpRunsTable)
      .values({
        ownerId: userId,
        orderIds: input.data.orderIds,
        planningStart: result.planningStart,
        planningEnd: result.planningEnd,
        result: { ...result },
      })
      .returning();
    return { result, run };
  });
  if (!outcome.run) {
    res.status(409).json({
      error: "MRP çalıştırılamadı. Önce gerekli reçete, stok ve kapasite verilerini tamamlayın.",
      blockingIssues: outcome.result.blockingIssues,
    });
    return;
  }

  res.status(201).json(
    RunMrpResponse.parse({
      id: outcome.run.id,
      createdAt: outcome.run.createdAt.toISOString(),
      result: outcome.run.result,
    }),
  );
});

router.post(
  "/mrp/runs/:id/suggestions/:suggestionId/approve",
  async (req, res): Promise<void> => {
    const userId = requireUser(req, res);
    if (!userId) return;
    const params = ApproveMrpWorkOrderSuggestionParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const access = await resolveProductionAccess(req, res);
    if (
      !access ||
      !requireProductionPermission(access, "plan", res) ||
      !requireProductionMenuPermission(access, "workOrders", "edit", res)
    ) return;

    const outcome = await db.transaction(async (tx) => {
      const [run] = await tx
        .select()
        .from(mrpRunsTable)
        .where(and(
          eq(mrpRunsTable.id, params.data.id),
          eq(mrpRunsTable.ownerId, userId),
        ))
        .for("update")
        .limit(1);
      if (!run) return { kind: "run-missing" as const };

      const result = normalizeSavedResult(run.result) as unknown as MrpPreviewResult;
      const suggestionIndex = result.workOrderSuggestions.findIndex(
        (item) => item.id === params.data.suggestionId,
      );
      if (suggestionIndex < 0) return { kind: "suggestion-missing" as const };
      const suggestion = result.workOrderSuggestions[suggestionIndex];
      if (suggestion.workOrderId) {
        return { kind: "approved" as const, run, result };
      }
      if (
        suggestion.shortageQuantity === null ||
        suggestion.shortageQuantity <= 0 ||
        suggestion.workOrderQuantity < 1
      ) {
        return { kind: "not-approvable" as const };
      }

      const [card] = await tx
        .select({
          id: stockCardsTable.id,
          name: stockCardsTable.name,
        })
        .from(stockCardsTable)
        .where(and(
          eq(stockCardsTable.id, suggestion.stockCardId),
          eq(stockCardsTable.ownerId, userId),
        ))
        .limit(1);
      const [recipe] = await tx
        .select({ id: mrpRecipesTable.id, stockCardId: mrpRecipesTable.stockCardId })
        .from(mrpRecipesTable)
        .where(and(
          eq(mrpRecipesTable.id, suggestion.recipeId),
          eq(mrpRecipesTable.ownerId, userId),
        ))
        .limit(1);
      if (!card || !recipe || recipe.stockCardId !== card.id) {
        return { kind: "mapping-changed" as const };
      }

      const workOrderNumber =
        `MRP-${run.id.slice(0, 8).toUpperCase()}-${String(suggestionIndex + 1).padStart(2, "0")}`;
      const [existingWorkOrder] = await tx
        .select({ id: workOrdersTable.id })
        .from(workOrdersTable)
        .where(and(
          eq(workOrdersTable.ownerId, userId),
          eq(workOrdersTable.workOrderNumber, workOrderNumber),
        ))
        .limit(1);
      if (existingWorkOrder) return { kind: "number-conflict" as const };

      const operations = await tx
        .select({
          sequence: mrpRecipeOperationsTable.sequence,
          name: mrpRecipeOperationsTable.name,
          station: productionStationsTable.name,
          setupMinutes: mrpRecipeOperationsTable.setupMinutes,
          runMinutesPerUnit: mrpRecipeOperationsTable.runMinutesPerUnit,
        })
        .from(mrpRecipeOperationsTable)
        .innerJoin(
          productionStationsTable,
          eq(mrpRecipeOperationsTable.stationId, productionStationsTable.id),
        )
        .where(and(
          eq(mrpRecipeOperationsTable.recipeId, recipe.id),
          eq(productionStationsTable.ownerId, userId),
        ))
        .orderBy(asc(mrpRecipeOperationsTable.sequence));
      if (!operations.length) return { kind: "recipe-changed" as const };

      const lotNumber = await allocateLotNumber(tx, userId);
      const [workOrder] = await tx
        .insert(workOrdersTable)
        .values({
          ownerId: userId,
          workOrderNumber,
          lotNumber,
          orderId: null,
          recipeId: null,
          stockCardId: card.id,
          companyId: access.companyId,
          branchId: access.branchId,
          workCenterId: null,
          operatorEmployeeId: null,
          productName: card.name,
          quantity: suggestion.workOrderQuantity,
          plannedStart: run.planningStart,
          dueDate: run.planningEnd,
          station: null,
        })
        .returning();
      if (!workOrder) throw new Error("MRP önerisinden iş emri oluşturulamadı.");

      await tx.insert(workOrderStatusEventsTable).values({
        ownerId: userId,
        workOrderId: workOrder.id,
        fromStatus: null,
        toStatus: workOrder.status,
        note: "MRP yarı mamül önerisi kullanıcı tarafından onaylandı.",
      });
      await tx.insert(workOrderOperationsTable).values(
        operations.map((operation) => ({
          ownerId: userId,
          workOrderId: workOrder.id,
          sequence: operation.sequence,
          name: operation.name,
          station: operation.station,
          workCenterId: null,
          operationDefinitionId: null,
          notes: null,
          status: "pending" as const,
          plannedMinutes:
            operation.setupMinutes +
            operation.runMinutesPerUnit * suggestion.workOrderQuantity,
        })),
      );
      await tx.insert(activitiesTable).values({
        ownerId: userId,
        entityType: "work_order",
        entityId: workOrder.id,
        title: "MRP önerisi onaylanarak iş emri oluşturuldu",
        details: `${workOrder.workOrderNumber} · ${workOrder.productName}`,
      });

      const updatedSuggestions = result.workOrderSuggestions.map((item, index) =>
        index === suggestionIndex
          ? {
              ...item,
              workOrderId: workOrder.id,
              workOrderNumber: workOrder.workOrderNumber,
            }
          : item,
      );
      const updatedResult = {
        ...result,
        workOrderSuggestions: updatedSuggestions,
      };
      await tx
        .update(mrpRunsTable)
        .set({ result: updatedResult })
        .where(and(
          eq(mrpRunsTable.id, run.id),
          eq(mrpRunsTable.ownerId, userId),
        ));
      return {
        kind: "approved" as const,
        run: { ...run, result: updatedResult },
        result: updatedResult,
      };
    });

    if (outcome.kind === "run-missing" || outcome.kind === "suggestion-missing") {
      res.status(404).json({ error: "MRP kaydı veya iş emri önerisi bulunamadı." });
      return;
    }
    if (outcome.kind === "not-approvable") {
      res.status(409).json({ error: "Stok açığı olmayan bir öneri için iş emri açılamaz." });
      return;
    }
    if (outcome.kind === "mapping-changed") {
      res.status(409).json({ error: "Önerinin stok kartı eşleştirmesi değişmiş; MRP'yi yeniden çalıştırın." });
      return;
    }
    if (outcome.kind === "recipe-changed") {
      res.status(409).json({ error: "Yarı mamül reçetesinde operasyon kalmamış; MRP'yi yeniden çalıştırın." });
      return;
    }
    if (outcome.kind === "number-conflict") {
      res.status(409).json({ error: "MRP iş emri numarası zaten kullanılıyor." });
      return;
    }
    res.json(
      ApproveMrpWorkOrderSuggestionResponse.parse({
        id: outcome.run.id,
        createdAt: outcome.run.createdAt.toISOString(),
        result: normalizeSavedResult(outcome.run.result),
      }),
    );
  },
);

export default router;