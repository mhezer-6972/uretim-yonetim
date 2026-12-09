import { getAuth } from "@clerk/express";
import type { Request } from "express";

type ClerkAuthIdentity = {
  userId: string | null;
  sessionClaims?: unknown;
};

export function resolveClerkUserId(auth: ClerkAuthIdentity): string | null {
  const sessionClaims = auth.sessionClaims;
  const claimedUserId =
    typeof sessionClaims === "object" && sessionClaims !== null && "userId" in sessionClaims
      ? (sessionClaims as { userId?: unknown }).userId
      : undefined;

  if (typeof claimedUserId === "string" && claimedUserId.length > 0) {
    return claimedUserId;
  }
  return auth.userId || null;
}

export function getClerkUserId(req: Request): string | null {
  return resolveClerkUserId(getAuth(req));
}
