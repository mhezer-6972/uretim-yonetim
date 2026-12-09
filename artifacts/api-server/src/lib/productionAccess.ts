import type { Request, Response } from "express";
import { clerkClient } from "@clerk/express";
import { getClerkUserId } from "./clerk-user-id";
import { and, eq, inArray, sql } from "drizzle-orm";
import {
  branchesTable,
  companiesTable,
  db,
  employeesTable,
} from "@workspace/db";
import {
  canEmployeeAccessMenu,
  type ProductionMenuAction,
} from "./employee-menu-access";
import type { ProductionMenuKey } from "@workspace/db";

export type ProductionRole = "admin" | "planner" | "operator" | "viewer";
export type ProductionPermission = "read" | "plan" | "execute" | "admin";

export function shouldBlockUnlinkedOwnerBootstrap(
  hasOwnedCompany: boolean,
  hasEmployeeEmailMatch: boolean,
): boolean {
  return !hasOwnedCompany && hasEmployeeEmailMatch;
}

const CLERK_EMAIL_CACHE_TTL_MS = 60_000;
const MAX_CACHED_CLERK_USERS = 500;
const clerkEmailCache = new Map<string, { expiresAt: number; emails: string[] }>();
const clerkEmailLookups = new Map<string, Promise<string[]>>();

async function getClerkAccountEmails(userId: string): Promise<string[]> {
  const now = Date.now();
  const cached = clerkEmailCache.get(userId);
  if (cached && cached.expiresAt > now) return cached.emails;
  if (cached) clerkEmailCache.delete(userId);

  const existingLookup = clerkEmailLookups.get(userId);
  if (existingLookup) return existingLookup;

  // Parallel guarded API requests share this short-lived identity lookup.
  const lookup = clerkClient.users
    .getUser(userId)
    .then((user) => [...new Set(
      user.emailAddresses
        .map((email) => email.emailAddress.trim().toLowerCase())
        .filter(Boolean),
    )])
    .then((emails) => {
      clerkEmailCache.set(userId, {
        expiresAt: Date.now() + CLERK_EMAIL_CACHE_TTL_MS,
        emails,
      });
      while (clerkEmailCache.size > MAX_CACHED_CLERK_USERS) {
        const oldestUserId = clerkEmailCache.keys().next().value;
        if (oldestUserId === undefined) break;
        clerkEmailCache.delete(oldestUserId);
      }
      return emails;
    })
    .finally(() => clerkEmailLookups.delete(userId));
  clerkEmailLookups.set(userId, lookup);
  return lookup;
}

export interface ProductionAccess {
  /** Tenant owner id used by existing stock/MRP records; never client supplied. */
  ownerId: string;
  /** Authenticated actor snapshot used for production audit records. */
  actorId: string;
  actorName: string;
  companyId: string | null;
  branchId: string | null;
  employeeId: string | null;
  role: ProductionRole;
  isOwner: boolean;
  menuPermissions: import("@workspace/db").EmployeeMenuPermissionOverrides;
}

export function getCachedProductionAccess(
  res: Response,
): ProductionAccess | undefined {
  return res.locals.productionAccess as ProductionAccess | undefined;
}

const permissions: Record<ProductionRole, ReadonlySet<ProductionPermission>> = {
  admin: new Set(["read", "plan", "execute", "admin"]),
  planner: new Set(["read", "plan"]),
  operator: new Set(["read", "execute"]),
  viewer: new Set(["read"]),
};

/**
 * Resolve only the production-planning identity. Existing non-production APIs
 * must continue using their current authentication/owner resolution.
 *
 * For production handlers:
 *   const access = await resolveProductionAccess(req, res);
 *   if (!access) return;
 *   // Use access.ownerId/companyId/branchId in every DB predicate; do not use
 *   // owner/company/branch IDs from query strings or request bodies.
 *   if (!requireProductionPermission(access, "plan", res)) return;
 *
 * Roles: admin manages all planning and execution; planner reads and manages
 * plans/recipes; operator reads and records execution; viewer is read-only.
 * Every employee must be active, linked to this Clerk user, and assigned to an
 * active branch in the same company. Company owners retain admin access and can
 * bootstrap their one company when no company exists yet.
 */
export async function resolveProductionAccess(
  req: Request,
  res: Response,
  options: { ignoreRequestedBranch?: boolean } = {},
): Promise<ProductionAccess | null> {
  const cachedAccess = getCachedProductionAccess(res);
  if (cachedAccess) return cachedAccess;

  const userId = getClerkUserId(req);
  if (!userId) {
    res.status(401).json({ error: "Oturum açmanız gerekiyor." });
    return null;
  }

  const [employee] = await db
    .select()
    .from(employeesTable)
    .where(eq(employeesTable.clerkUserId, userId))
    .limit(1);

  // A linked employee always takes precedence: an employee of another owner
  // must not fall through to owner bootstrap, even if the employee's assignment
  // is invalid or inactive.
  if (!employee) {
    // Company ownership is tied to the authenticated Clerk subject, never a
    // client-provided owner ID.
    const [ownedCompany] = await db
      .select({ id: companiesTable.id })
      .from(companiesTable)
      .where(eq(companiesTable.ownerId, userId))
      .limit(1);

    // A verified employee invitation must be accepted before the account can
    // be linked. Until then, an email matching an employee record must not be
    // treated as a brand-new owner and receive every menu by default.
    let hasEmployeeEmailMatch = false;
    if (!ownedCompany) {
      const accountEmails = await getClerkAccountEmails(userId);

      if (accountEmails.length > 0) {
        const [emailMatchedEmployee] = await db
          .select({ id: employeesTable.id })
          .from(employeesTable)
          .where(inArray(sql<string>`lower(trim(${employeesTable.loginEmail}))`, accountEmails))
          .limit(1);
        hasEmployeeEmailMatch = Boolean(emailMatchedEmployee);
      }
    }

    if (shouldBlockUnlinkedOwnerBootstrap(Boolean(ownedCompany), hasEmployeeEmailMatch)) {
      res.status(403).json({
        error: "Bu e-posta bir çalışan kaydıyla eşleşiyor ancak davet bu Clerk hesabına bağlanmamış. Davet e-postasındaki bağlantıyı doğru hesapla kabul edin.",
        code: "MEMBERSHIP_INVITATION_REQUIRED",
      });
      return null;
    }

    let branchId: string | null = null;
    const requestedBranchId = options.ignoreRequestedBranch
      ? undefined
      : req.get("X-Production-Branch-Id")?.trim();
    if (requestedBranchId) {
      if (!ownedCompany || requestedBranchId.length > 128) {
        res.status(403).json({ error: "Seçilen şube bu firma için kullanılamıyor." });
        return null;
      }
      const [selectedBranch] = await db
        .select({ id: branchesTable.id })
        .from(branchesTable)
        .where(and(
          eq(branchesTable.id, requestedBranchId),
          eq(branchesTable.ownerId, userId),
          eq(branchesTable.companyId, ownedCompany.id),
          eq(branchesTable.status, "active"),
        ))
        .limit(1);
      if (!selectedBranch) {
        res.status(403).json({ error: "Seçilen şube bu firma için kullanılamıyor." });
        return null;
      }
      branchId = selectedBranch.id;
    }

    return {
      ownerId: userId,
      actorId: userId,
      actorName: "Firma sahibi",
      companyId: ownedCompany?.id ?? null,
      branchId,
      employeeId: null,
      role: "admin",
      isOwner: true,
      menuPermissions: {},
    };
  }
  if (employee.status !== "active") {
    res.status(403).json({ error: "Çalışan hesabınız aktif değil." });
    return null;
  }
  if (!employee.branchId) {
    res.status(403).json({ error: "Üretim planlama erişimi için bir şubeye atanmalısınız." });
    return null;
  }

  const [company] = await db
    .select({ id: companiesTable.id })
    .from(companiesTable)
    .where(
      and(
        eq(companiesTable.id, employee.companyId),
        eq(companiesTable.ownerId, employee.ownerId),
      ),
    )
    .limit(1);
  const [branch] = await db
    .select({ id: branchesTable.id, status: branchesTable.status })
    .from(branchesTable)
    .where(
      and(
        eq(branchesTable.id, employee.branchId),
        eq(branchesTable.companyId, employee.companyId),
        eq(branchesTable.ownerId, employee.ownerId),
      ),
    )
    .limit(1);

  if (!company || !branch || branch.status !== "active") {
    res.status(403).json({ error: "Çalışan hesabınızın şirket veya şube ataması geçerli değil." });
    return null;
  }

  return {
    ownerId: employee.ownerId,
    actorId: userId,
    actorName: `${employee.name} ${employee.surname}`.trim(),
    companyId: employee.companyId,
    branchId: employee.branchId,
    employeeId: employee.id,
    role: employee.role,
    isOwner: false,
    menuPermissions: employee.menuPermissions ?? {},
  };
}

export function requireProductionPermission(
  access: ProductionAccess,
  permission: ProductionPermission,
  res: Response,
): boolean {
  if (permissions[access.role].has(permission)) return true;
  res.status(403).json({ error: "Bu işlem için üretim planlama yetkiniz yok." });
  return false;
}

export function requireProductionMenuPermission(
  access: ProductionAccess,
  menu: ProductionMenuKey,
  action: ProductionMenuAction,
  res: Response,
): boolean {
  if (access.isOwner || canEmployeeAccessMenu(access.role, access.menuPermissions, menu, action)) {
    return true;
  }
  res.status(403).json({ error: "Bu menü için erişim yetkiniz yok." });
  return false;
}

export function requireAnyProductionMenuPermission(
  access: ProductionAccess,
  menus: ProductionMenuKey[],
  action: ProductionMenuAction,
  res: Response,
): boolean {
  if (
    access.isOwner ||
    menus.some((menu) => canEmployeeAccessMenu(access.role, access.menuPermissions, menu, action))
  ) {
    return true;
  }
  res.status(403).json({ error: "Bu menü için erişim yetkiniz yok." });
  return false;
}