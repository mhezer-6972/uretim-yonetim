import type { NextFunction, Request, Response } from "express";
import {
  defaultDatabaseEnvironment,
  getDatabaseAvailability,
  withDatabaseEnvironment,
  type DatabaseEnvironment,
} from "@workspace/db";
import { resolveProductionAccess, requireProductionMenuPermission } from "./productionAccess";
import { operationHistoryMiddleware } from "./operation-history";

export function isTestExternalOperation(path: string, method: string): boolean {
  return (
    (path.startsWith("/settings/mail-integration") &&
      (method !== "GET" || path === "/settings/mail-integration/connection" || path.includes("/oauth/"))) ||
    (/^\/employees\/[^/]+\/(invitations|membership-invitations)/.test(path)) ||
    path.includes("/invitations/accept") ||
    (path.startsWith("/settings/branding") && method !== "GET") ||
    (path.startsWith("/stock") && /photo|image|upload/.test(path) && method !== "GET")
  );
}

export async function databaseEnvironmentMiddleware(req: Request, res: Response, next: NextFunction) {
  const selected = req.get("X-Database-Environment") ?? defaultDatabaseEnvironment;
  if (selected !== "test" && selected !== "live") {
    res.status(400).json({ error: "Geçersiz veritabanı ortamı." });
    return;
  }
  // Connection status remains available even when a selected DB is unavailable.
  if (req.path === "/settings/database" || req.path === "/settings/database/test-workspace") {
    await withDatabaseEnvironment(defaultDatabaseEnvironment, () => operationHistoryMiddleware(req, res, next));
    return;
  }
  const available = await getDatabaseAvailability();
  if (!(selected === "test" ? available.testAvailable : available.liveAvailable)) {
    res.status(503).json({ error: selected === "live"
      ? "Canlı ortam yalnızca yayınlanmış uygulamada kullanılabilir."
      : "Test bağlantısı kullanılamıyor; Canlı ile aynı veritabanına yöneliyor veya Test şeması uyumlu değil. Canlıya otomatik geçiş yapılmadı." });
    return;
  }
  res.setHeader("X-Database-Environment", selected);
  if (selected === "test" && defaultDatabaseEnvironment === "live") {
    // A client header never grants more privileges than its real membership.
    // The selected branch may exist only in Test. Verify the user's primary
    // company/settings permission without trying to resolve that Test branch
    // against Live; the branch is validated below against the selected DB.
    const primaryAccess = await withDatabaseEnvironment("live", () =>
      resolveProductionAccess(req, res, { ignoreRequestedBranch: true }),
    );
    if (!primaryAccess || !requireProductionMenuPermission(primaryAccess, "settings", "view", res)) return;
    if (!primaryAccess.isOwner && primaryAccess.role !== "admin") {
      res.status(403).json({ error: "Veritabanı ortamını yalnızca şirket sahibi veya yönetici değiştirebilir." });
      return;
    }
    const testAccess = await withDatabaseEnvironment("test", () => resolveProductionAccess(req, res));
    if (!testAccess) return;
    if (!primaryAccess.isOwner && testAccess.isOwner) {
      res.status(403).json({ error: "Bu çalışan hesabı için test ortamında üyelik tanımlı değil." });
      return;
    }
    res.locals.productionAccess = testAccess;
  }
  await withDatabaseEnvironment(selected as DatabaseEnvironment, () => operationHistoryMiddleware(req, res, () => {
    if (selected === "test" && isTestExternalOperation(req.path, req.method)) {
      res.status(409).json({ error: "Test ortamında gerçek e-posta, çalışan daveti ve ortak dosya değişikliği kapalıdır." });
      return;
    }
    next();
  }));
}
