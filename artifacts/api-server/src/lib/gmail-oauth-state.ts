import {
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

const STATE_TTL_MS = 10 * 60 * 1000;

export type GmailOAuthState = {
  ownerId: string;
  actorId: string;
  returnPath: string;
  issuedAt: number;
};

function stateKey(): Buffer {
  const secret = process.env.SESSION_SECRET;
  if (!secret) {
    throw new Error("SESSION_SECRET is required to sign Gmail OAuth state.");
  }
  return createHmac("sha256", secret)
    .update("gmail-oauth-state-v1")
    .digest();
}

export function isSafeMailSettingsReturnPath(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.startsWith("/") &&
    !value.startsWith("//") &&
    !value.includes("\\") &&
    value.length <= 2048
  );
}

export function buildGmailOAuthReturnUrl(
  returnPath: string,
  result: string,
  config: {
    callbackUri?: string;
    appBaseUrl?: string;
    replitDevDomain?: string;
  },
): string {
  if (!isSafeMailSettingsReturnPath(returnPath)) {
    throw new Error("A safe mail-settings return path is required.");
  }

  const callbackUri =
    config.callbackUri?.trim() ||
    (config.replitDevDomain?.trim()
      ? `https://${config.replitDevDomain.trim()}/api/settings/mail-integration/oauth/callback`
      : "");
  let frontendOrigin: URL;

  if (config.appBaseUrl?.trim()) {
    frontendOrigin = new URL(config.appBaseUrl.trim());
    if (
      (frontendOrigin.protocol !== "https:" &&
        !(
          frontendOrigin.protocol === "http:" &&
          ["localhost", "127.0.0.1"].includes(frontendOrigin.hostname)
        )) ||
      frontendOrigin.username ||
      frontendOrigin.password ||
      frontendOrigin.pathname !== "/" ||
      frontendOrigin.search ||
      frontendOrigin.hash
    ) {
      throw new Error("The Gmail OAuth app base URL must be a trusted origin.");
    }
  } else {
    if (!callbackUri) {
      throw new Error("A Gmail OAuth callback URL is required.");
    }
    frontendOrigin = new URL(callbackUri);
    if (
      frontendOrigin.pathname !==
        "/api/settings/mail-integration/oauth/callback" ||
      frontendOrigin.search ||
      frontendOrigin.hash ||
      (frontendOrigin.protocol !== "https:" &&
        !(
          frontendOrigin.protocol === "http:" &&
          frontendOrigin.hostname === "localhost"
        ))
    ) {
      throw new Error("The Gmail OAuth callback URL is invalid.");
    }

    // In local development the API callback is on :3001 and Vite serves the
    // browser application on :5173. Deployed callbacks already share origin.
    if (
      frontendOrigin.protocol === "http:" &&
      frontendOrigin.hostname === "localhost" &&
      frontendOrigin.port === "3001"
    ) {
      frontendOrigin.port = "5173";
    }
  }

  const target = new URL(returnPath, frontendOrigin.origin);
  target.searchParams.set("gmailConnection", result);
  return target.toString();
}

export function createGmailOAuthState(
  values: Omit<GmailOAuthState, "issuedAt">,
  now = Date.now(),
): string {
  if (!isSafeMailSettingsReturnPath(values.returnPath)) {
    throw new Error("A safe mail-settings return path is required.");
  }
  const payload = Buffer.from(
    JSON.stringify({
      v: 1,
      ...values,
      issuedAt: now,
      nonce: randomBytes(18).toString("base64url"),
    }),
  ).toString("base64url");
  const signature = createHmac("sha256", stateKey())
    .update(payload)
    .digest("base64url");
  return `${payload}.${signature}`;
}

export function verifyGmailOAuthState(
  state: string,
  now = Date.now(),
): GmailOAuthState | null {
  try {
    const [payload, suppliedSignature, extra] = state.split(".");
    if (!payload || !suppliedSignature || extra !== undefined) return null;
    const expectedSignature = createHmac("sha256", stateKey())
      .update(payload)
      .digest();
    const supplied = Buffer.from(suppliedSignature, "base64url");
    if (
      supplied.length !== expectedSignature.length ||
      !timingSafeEqual(supplied, expectedSignature)
    ) {
      return null;
    }

    const decoded = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8"),
    ) as Record<string, unknown>;
    if (
      decoded.v !== 1 ||
      typeof decoded.ownerId !== "string" ||
      !decoded.ownerId ||
      typeof decoded.actorId !== "string" ||
      !decoded.actorId ||
      !isSafeMailSettingsReturnPath(decoded.returnPath) ||
      typeof decoded.issuedAt !== "number" ||
      !Number.isSafeInteger(decoded.issuedAt) ||
      typeof decoded.nonce !== "string" ||
      now - decoded.issuedAt < 0 ||
      now - decoded.issuedAt > STATE_TTL_MS
    ) {
      return null;
    }
    return {
      ownerId: decoded.ownerId,
      actorId: decoded.actorId,
      returnPath: decoded.returnPath,
      issuedAt: decoded.issuedAt,
    };
  } catch {
    return null;
  }
}
