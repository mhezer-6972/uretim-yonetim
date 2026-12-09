import { Router, type IRouter } from "express";
import { desc, eq } from "drizzle-orm";
import { GetProductionStockOptionsResponse } from "@workspace/api-zod";
import { db, stockCardsTable } from "@workspace/db";
import { requireProductionPermission, resolveProductionAccess } from "../lib/productionAccess";

const router: IRouter = Router();

router.get("/access", async (req, res) => {
  const access = await resolveProductionAccess(req, res);
  if (!access) return;

  // The API needs role and location context, not the legacy tenant owner ID.
  res.json({
    companyId: access.companyId,
    branchId: access.branchId,
    employeeId: access.employeeId,
    role: access.role,
    isOwner: access.isOwner,
    bootstrapAllowed: access.isOwner && access.companyId === null,
  });
});

router.get("/stock-options", async (req, res): Promise<void> => {
  const access = await resolveProductionAccess(req, res);
  if (!access || !requireProductionPermission(access, "read", res)) return;

  const rows = await db
    .select({
      id: stockCardsTable.id,
      code: stockCardsTable.code,
      name: stockCardsTable.name,
    })
    .from(stockCardsTable)
    .where(eq(stockCardsTable.ownerId, access.ownerId))
    .orderBy(desc(stockCardsTable.createdAt));

  res.json(GetProductionStockOptionsResponse.parse(rows));
});

export default router;