import { and, eq, inArray, isNull, or } from "drizzle-orm";
import type { Request, Response } from "express";
import { branchesTable, db, warehousesTable } from "@workspace/db";
import type { ProductionAccess, ProductionPermission } from "./productionAccess";
import type { ProductionMenuAction } from "./employee-menu-access";
import {
  requireProductionMenuPermission,
  requireProductionPermission,
  resolveProductionAccess,
} from "./productionAccess";

export async function resolveStockAccess(
  req: Request,
  res: Response,
  permission: ProductionPermission,
  action: ProductionMenuAction,
): Promise<ProductionAccess | null> {
  const access = await resolveProductionAccess(req, res);
  if (
    !access ||
    !requireProductionPermission(access, permission, res) ||
    !requireProductionMenuPermission(access, "stock", action, res)
  ) {
    return null;
  }
  return access;
}

export function warehouseBranchFilter(access: ProductionAccess, includeUnassigned = false) {
  if (!access.branchId) return undefined;
  if (includeUnassigned && access.isOwner) {
    return or(
      eq(warehousesTable.branchId, access.branchId),
      isNull(warehousesTable.branchId),
    );
  }
  return eq(warehousesTable.branchId, access.branchId);
}

export async function areStockWarehousesAccessible(
  access: ProductionAccess,
  warehouseIds: string[],
): Promise<boolean> {
  const ids = [...new Set(warehouseIds)];
  if (!ids.length) return true;
  const branchFilter = warehouseBranchFilter(access);
  const rows = await db.select({ id: warehousesTable.id })
    .from(warehousesTable)
    .where(and(
      eq(warehousesTable.ownerId, access.ownerId),
      inArray(warehousesTable.id, ids),
      ...(branchFilter ? [branchFilter] : []),
    ));
  return rows.length === ids.length;
}

export async function isActiveCompanyBranch(
  access: ProductionAccess,
  branchId: string | null,
): Promise<boolean> {
  if (branchId === null) return access.isOwner && access.branchId === null;
  if (!access.isOwner || !access.companyId) return branchId === access.branchId;

  const [branch] = await db.select({ id: branchesTable.id })
    .from(branchesTable)
    .where(and(
      eq(branchesTable.id, branchId),
      eq(branchesTable.ownerId, access.ownerId),
      eq(branchesTable.companyId, access.companyId),
      eq(branchesTable.status, "active"),
    ))
    .limit(1);
  return Boolean(branch);
}
