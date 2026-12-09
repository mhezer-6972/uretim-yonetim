import { Router } from "express";
import { and, count, desc, eq, gte, ilike, lt, or, sql, type SQL } from "drizzle-orm";
import { GetOperationHistoryQueryParams } from "@workspace/api-zod";
import { db, operationHistoryTable, getDatabaseEnvironment } from "@workspace/db";
import { resolveProductionAccess, requireProductionMenuPermission } from "../lib/productionAccess";

const router = Router();
const filters = GetOperationHistoryQueryParams;

router.get("/settings/operation-history", async (req, res, next) => {
  try {
    const access = await resolveProductionAccess(req, res);
    if (!access || !requireProductionMenuPermission(access, "settings", "view", res)) return;
    if (!access.isOwner && access.role !== "admin") {
      res.status(403).json({ error: "İşlem geçmişini yalnızca şirket sahibi ve yöneticiler görebilir." });
      return;
    }
    // Generated date-time query validators expect Date objects, while HTTP supplies strings.
    const query: Record<string, unknown> = { ...req.query };
    for (const key of ["from", "to"]) {
      if (query[key] === undefined) continue;
      const value = query[key];
      if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value) || !Number.isFinite(Date.parse(value))) {
        res.status(400).json({ error: "Geçersiz tarih filtresi." }); return;
      }
      query[key] = new Date(value);
    }
    const parsed = filters.safeParse(query);
    if (!parsed.success) { res.status(400).json({ error: "Geçersiz işlem geçmişi filtresi." }); return; }
    const input = parsed.data;
    if (input.from && input.to && new Date(input.from) >= new Date(input.to)) {
      res.status(400).json({ error: "Başlangıç zamanı bitiş zamanından önce olmalıdır." }); return;
    }
    const conditions: SQL[] = [eq(operationHistoryTable.ownerId, access.ownerId)];
    if (access.branchId) conditions.push(eq(operationHistoryTable.branchId, access.branchId));
    if (input.module) conditions.push(eq(operationHistoryTable.module, input.module));
    if (input.action) conditions.push(eq(operationHistoryTable.action, input.action));
    if (input.result === "pending") conditions.push(eq(operationHistoryTable.statusCode, 0));
    if (input.result === "success") conditions.push(sql`${operationHistoryTable.statusCode} between 100 and 399`);
    if (input.result === "failure") conditions.push(gte(operationHistoryTable.statusCode, 400));
    if (input.from) conditions.push(gte(operationHistoryTable.occurredAt, new Date(input.from)));
    if (input.to) conditions.push(lt(operationHistoryTable.occurredAt, new Date(input.to)));
    if (input.search) {
      const pattern = `%${input.search.replace(/[\\%_]/g, "\\$&")}%`;
      conditions.push(or(
        ilike(operationHistoryTable.actorName, pattern),
        ilike(operationHistoryTable.actorId, pattern),
        ilike(operationHistoryTable.details, pattern),
        ilike(operationHistoryTable.path, pattern),
        ilike(operationHistoryTable.recordId, pattern),
      )!);
    }
    const where = and(...conditions);
    const [items, totals, modules] = await Promise.all([
      db.select().from(operationHistoryTable).where(where)
        .orderBy(desc(operationHistoryTable.occurredAt), desc(operationHistoryTable.id))
        .limit(input.limit).offset((input.page - 1) * input.limit),
      db.select({ total: count() }).from(operationHistoryTable).where(where),
      db.selectDistinct({ module: operationHistoryTable.module }).from(operationHistoryTable)
        .where(eq(operationHistoryTable.ownerId, access.ownerId)).orderBy(operationHistoryTable.module),
    ]);
    res.json({
      items: items.map(({ ownerId: _owner, companyId: _company, branchId: _branch, ...item }) => ({
        ...item, occurredAt: item.occurredAt.toISOString(),
      })),
      total: totals[0]?.total ?? 0, page: input.page, limit: input.limit,
      environment: getDatabaseEnvironment(), modules: modules.map(item => item.module),
    });
  } catch (error) { next(error); }
});

export default router;
