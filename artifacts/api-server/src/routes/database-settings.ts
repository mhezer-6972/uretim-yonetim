import { Router } from "express";
import { branchesTable, companiesTable, db, employeesTable, operationHistoryTable, defaultDatabaseEnvironment, getDatabaseAvailability, withDatabaseEnvironment } from "@workspace/db";
import { and, eq, sql } from "drizzle-orm";
import { resolveProductionAccess, requireProductionMenuPermission } from "../lib/productionAccess";
import { seedSyntheticTestData } from "./test-data-reset";

const router = Router();
router.get("/settings/database", async (req, res, next) => {
  try {
    const access = await withDatabaseEnvironment(defaultDatabaseEnvironment, () =>
      resolveProductionAccess(req, res, { ignoreRequestedBranch: true }),
    );
    if (!access || !requireProductionMenuPermission(access, "settings", "view", res)) return;
    const available = await getDatabaseAvailability();
    const requested = req.get("X-Database-Environment");
    const testWorkspaceReady = available.testAvailable && await withDatabaseEnvironment("test", async () => {
      const [company] = await db.select({ id: companiesTable.id }).from(companiesTable).where(eq(companiesTable.ownerId, access.actorId)).limit(1);
      const [employee] = await db.select({ id: employeesTable.id }).from(employeesTable).where(and(eq(employeesTable.clerkUserId, access.actorId), eq(employeesTable.status, "active"))).limit(1);
      return Boolean(company || employee);
    });
    res.setHeader("Cache-Control", "no-store");
    res.json({
      ...available,
      testWorkspaceReady,
      canInitializeTest: access.isOwner && Boolean(access.companyId),
      activeEnvironment: requested === "test" || requested === "live" ? requested : defaultDatabaseEnvironment,
      defaultEnvironment: defaultDatabaseEnvironment,
    });
  } catch (error) { next(error); }
});
router.post("/settings/database/test-workspace", async (req, res, next) => {
  try {
    const access = await withDatabaseEnvironment(defaultDatabaseEnvironment, () =>
      resolveProductionAccess(req, res, { ignoreRequestedBranch: true }),
    );
    if (!access) return;
    if (!access.isOwner || !access.companyId) {
      res.status(403).json({ error: "Test çalışma alanını yalnızca şirket kurulumu tamamlanmış şirket sahibi hazırlayabilir." });
      return;
    }
    const available = await getDatabaseAvailability();
    if (!available.testAvailable) {
      res.status(503).json({ error: "Test şeması erişilebilir değil. Hiçbir kayıt değiştirilmedi." });
      return;
    }
    // Source identity and membership come ONLY from the primary deployment.
    const source = await withDatabaseEnvironment(defaultDatabaseEnvironment, async () => ({
      company: (await db.select().from(companiesTable).where(and(eq(companiesTable.ownerId, access.ownerId), eq(companiesTable.id, access.companyId!))))[0],
      branches: await db.select().from(branchesTable).where(and(eq(branchesTable.ownerId, access.ownerId), eq(branchesTable.companyId, access.companyId!))),
      employees: await db.select().from(employeesTable).where(and(eq(employeesTable.ownerId, access.ownerId), eq(employeesTable.companyId, access.companyId!))),
    }));
    if (!source.company) { res.status(409).json({ error: "Kaynak şirket doğrulanamadı." }); return; }
    await withDatabaseEnvironment("test", () => db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`test-workspace:${access.ownerId}`}))`);
      const [existing] = await tx.select({ id: companiesTable.id }).from(companiesTable).where(eq(companiesTable.ownerId, access.ownerId)).limit(1);
      // Existing test workspaces are kept exactly as they are.
      if (existing) return;
      const [company] = await tx.insert(companiesTable).values({ ownerId: access.ownerId, code: source.company!.code, name: source.company!.name }).returning();
      const branchIds = new Map<string, string>();
      for (const branch of source.branches) {
        const [copy] = await tx.insert(branchesTable).values({ ownerId: access.ownerId, companyId: company!.id, code: branch.code, name: branch.name, status: branch.status }).returning({ id: branchesTable.id });
        branchIds.set(branch.id, copy!.id);
      }
      for (const employee of source.employees) {
        await tx.insert(employeesTable).values({
          ownerId: access.ownerId, companyId: company!.id,
          branchId: employee.branchId ? branchIds.get(employee.branchId) ?? null : null,
          employeeCode: employee.employeeCode, name: employee.name, surname: employee.surname,
          role: employee.role, status: employee.status, loginEmail: employee.loginEmail,
          menuPermissions: employee.menuPermissions, clerkUserId: employee.clerkUserId,
        });
      }
      // Synthetic products/recipes only: no live orders, stock movements,
      // invoices, Gmail credentials, invitation tokens or balances are copied.
      await seedSyntheticTestData(tx, access.ownerId, company!.id);
      await tx.insert(operationHistoryTable).values({
        ownerId: access.ownerId, companyId: company!.id,
        actorId: access.actorId, actorName: access.actorName, actorRole: access.role,
        environment: "test", module: "settings", action: "process", method: "POST",
        path: "/settings/database/test-workspace", recordId: company!.id, statusCode: 200,
        details: "Ayrı test çalışma alanı ve sentetik test verileri hazırlandı.",
      });
    }));
    res.json({ message: "Test çalışma alanı hazır. Mevcut kayıtların üzerine yazılmadı." });
  } catch (error) {
    // Do not expose database connection details in a client error.
    res.status(409).json({ error: "Test çalışma alanı hazırlanamadı. Çakışan kayıtlar korunarak işlem geri alındı." });
  }
});
export default router;
