import { and, eq } from "drizzle-orm";
import type { Response } from "express";
import { branchesTable, db } from "@workspace/db";
import { getCachedProductionAccess } from "./productionAccess";

export function getAccountingBranchId(res: Response): string | null {
  return getCachedProductionAccess(res)?.branchId ?? null;
}

/**
 * New accounting transactions must have a branch when a company has active
 * branches. Existing branchless rows remain untouched and are visible in the
 * all-branches view.
 */
export async function requireAccountingBranchForCreate(
  ownerId: string,
  res: Response,
): Promise<string | null | undefined> {
  const selectedBranchId = getAccountingBranchId(res);
  if (selectedBranchId) return selectedBranchId;
  const [activeBranch] = await db
    .select({ id: branchesTable.id })
    .from(branchesTable)
    .where(and(
      eq(branchesTable.ownerId, ownerId),
      eq(branchesTable.status, "active"),
    ))
    .limit(1);
  if (activeBranch) {
    res.status(400).json({ error: "Yeni muhasebe kaydı için üst panelden önce bir şube seçin." });
    return undefined;
  }
  return null;
}
