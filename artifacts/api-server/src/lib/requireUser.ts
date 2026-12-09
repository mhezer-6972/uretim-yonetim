import type { Request, Response } from "express";
import { getClerkUserId } from "./clerk-user-id";
import { getCachedProductionAccess } from "./productionAccess";

export function requireUser(req: Request, res: Response): string | null {
  const access = getCachedProductionAccess(res);
  if (access) return access.ownerId;

  const userId = getClerkUserId(req);
  if (!userId) {
    res.status(401).json({ error: "Oturum açmanız gerekiyor." });
    return null;
  }

  return userId;
}