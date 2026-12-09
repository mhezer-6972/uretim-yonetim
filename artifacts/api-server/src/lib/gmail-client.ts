import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";
import { OAuth2Client } from "google-auth-library";

const GMAIL_API_BASE_URL = "https://gmail.googleapis.com";
const GMAIL_SCOPES = [
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/gmail.send",
];
const CALLBACK_PATH = "/api/settings/mail-integration/oauth/callback";

export type GmailProfile = {
  emailAddress?: string;
  historyId?: string;
};

export type GmailMessageSummary = {
  id: string;
  threadId?: string;
};

export type GmailMessagePayload = {
  mimeType?: string;
  body?: { data?: string | null };
  parts?: GmailMessagePayload[];
  headers?: Array<{ name?: string; value?: string }>;
};

export type GmailMessage = {
  id: string;
  threadId?: string;
  internalDate?: string;
  payload?: GmailMessagePayload;
};

export type GmailMailboxCredential = {
  refreshTokenCiphertext: string | null;
  connectedEmail: string | null;
};

type GmailOAuthConfig = {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
};

export class GmailOAuthConfigurationError extends Error {
  constructor(message = "Gmail OAuth yapılandırması eksik.") {
    super(message);
    this.name = "GmailOAuthConfigurationError";
  }
}

export class GmailRefreshTokenRequiredError extends Error {
  constructor() {
    super(
      "Google yenileme belirteci göndermedi. Google hesabı bağlantısını kaldırıp yeniden deneyin.",
    );
    this.name = "GmailRefreshTokenRequiredError";
  }
}

function getOAuthConfig(): GmailOAuthConfig {
  const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET?.trim();
  let redirectUri = process.env.GOOGLE_OAUTH_REDIRECT_URI?.trim();
  if (!redirectUri && process.env.NODE_ENV !== "production") {
    const devDomain = process.env.REPLIT_DEV_DOMAIN?.trim();
    if (devDomain) {
      redirectUri = `https://${devDomain}${CALLBACK_PATH}`;
    }
  }
  if (!clientId || !clientSecret || !redirectUri) {
    throw new GmailOAuthConfigurationError();
  }

  let parsedRedirect: URL;
  try {
    parsedRedirect = new URL(redirectUri);
  } catch {
    throw new GmailOAuthConfigurationError(
      "Google OAuth yönlendirme adresi geçerli bir URL değil.",
    );
  }
  if (
    parsedRedirect.pathname !== CALLBACK_PATH ||
    parsedRedirect.search ||
    parsedRedirect.hash ||
    (parsedRedirect.protocol !== "https:" &&
      !(parsedRedirect.protocol === "http:" && parsedRedirect.hostname === "localhost"))
  ) {
    throw new GmailOAuthConfigurationError(
      "Google OAuth yönlendirme adresi beklenen HTTPS callback adresiyle eşleşmiyor.",
    );
  }
  return { clientId, clientSecret, redirectUri: parsedRedirect.toString() };
}

function createOAuthClient(): OAuth2Client {
  const config = getOAuthConfig();
  return new OAuth2Client(
    config.clientId,
    config.clientSecret,
    config.redirectUri,
  );
}

function encryptionKey(): Buffer {
  const secret = process.env.SESSION_SECRET;
  if (!secret) {
    throw new GmailOAuthConfigurationError(
      "Gmail belirteçlerini şifrelemek için SESSION_SECRET yapılandırılmalı.",
    );
  }
  return createHash("sha256")
    .update("company-gmail-refresh-token-v1:")
    .update(secret)
    .digest();
}

export function encryptGmailRefreshToken(refreshToken: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ciphertext = Buffer.concat([
    cipher.update(refreshToken, "utf8"),
    cipher.final(),
  ]);
  return [
    "v1",
    iv.toString("base64url"),
    cipher.getAuthTag().toString("base64url"),
    ciphertext.toString("base64url"),
  ].join(".");
}

export function decryptGmailRefreshToken(value: string): string {
  const [version, ivValue, tagValue, ciphertextValue, extra] = value.split(".");
  if (
    version !== "v1" ||
    !ivValue ||
    !tagValue ||
    !ciphertextValue ||
    extra !== undefined
  ) {
    throw new Error("Stored Gmail refresh token has an invalid format.");
  }
  const decipher = createDecipheriv(
    "aes-256-gcm",
    encryptionKey(),
    Buffer.from(ivValue, "base64url"),
  );
  decipher.setAuthTag(Buffer.from(tagValue, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(ciphertextValue, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}

export function isGmailOAuthConfigured(): boolean {
  try {
    getOAuthConfig();
    return true;
  } catch {
    return false;
  }
}

export function createGmailAuthorizationUrl(state: string): string {
  return createOAuthClient().generateAuthUrl({
    access_type: "offline",
    include_granted_scopes: true,
    prompt: "consent select_account",
    scope: GMAIL_SCOPES,
    state,
  });
}

export async function exchangeGmailAuthorizationCode(
  code: string,
): Promise<{ emailAddress: string; refreshToken: string | null }> {
  const client = createOAuthClient();
  const { tokens } = await client.getToken(code);
  client.setCredentials(tokens);
  const profile = await client.request<GmailProfile>({
    url: `${GMAIL_API_BASE_URL}/gmail/v1/users/me/profile`,
  });
  const emailAddress = profile.data.emailAddress?.trim().toLowerCase();
  if (!emailAddress) {
    throw new Error("Gmail профили e-posta adresi döndürmedi.");
  }
  return {
    emailAddress,
    refreshToken: tokens.refresh_token ?? null,
  };
}

function authenticatedClient(
  mailbox: GmailMailboxCredential,
): OAuth2Client {
  if (!mailbox.refreshTokenCiphertext) {
    throw new GmailOAuthConfigurationError(
      "Bu şirket için Gmail hesabı bağlanmamış.",
    );
  }
  const client = createOAuthClient();
  client.setCredentials({
    refresh_token: decryptGmailRefreshToken(mailbox.refreshTokenCiphertext),
  });
  return client;
}

export async function gmailRequest<T>(
  mailbox: GmailMailboxCredential,
  path: string,
  options: { method?: string; body?: unknown } = {},
): Promise<T> {
  if (!path.startsWith("/") || path.startsWith("//")) {
    throw new Error("Gmail API path must be relative to the Gmail API root.");
  }
  const response = await authenticatedClient(mailbox).request<T>({
    url: `${GMAIL_API_BASE_URL}${path}`,
    method: options.method ?? "GET",
    ...(options.body === undefined ? {} : { data: options.body }),
  });
  return response.data;
}

export function getGmailProfile(
  mailbox: GmailMailboxCredential,
): Promise<GmailProfile> {
  return gmailRequest<GmailProfile>(
    mailbox,
    "/gmail/v1/users/me/profile",
  );
}

export async function sendGmailMessage(
  mailbox: GmailMailboxCredential,
  to: string,
  subject: string,
  body: string,
): Promise<void> {
  const from = mailbox.connectedEmail;
  if (!from) throw new GmailOAuthConfigurationError();
  const encodedSubject = `=?UTF-8?B?${Buffer.from(subject, "utf8").toString("base64")}?=`;
  const encodedBody = Buffer.from(body, "utf8").toString("base64");
  const rawMessage = [
    `From: ${from}`,
    `To: ${to}`,
    `Subject: ${encodedSubject}`,
    "MIME-Version: 1.0",
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    encodedBody,
  ].join("\r\n");

  await gmailRequest(mailbox, "/gmail/v1/users/me/messages/send", {
    method: "POST",
    body: { raw: Buffer.from(rawMessage, "utf8").toString("base64url") },
  });
}

export async function revokeGmailRefreshToken(
  refreshToken: string,
): Promise<void> {
  await createOAuthClient().revokeToken(refreshToken);
}

function asErrorRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function safeOAuthDiagnosticCode(value: unknown): string | undefined {
  const candidate =
    typeof value === "string"
      ? value.trim()
      : typeof value === "number" && Number.isFinite(value)
        ? String(value)
        : "";
  return /^[A-Za-z0-9_.-]{1,80}$/.test(candidate)
    ? candidate
    : undefined;
}

export function getSafeGmailOAuthErrorDiagnostics(
  error: unknown,
): {
  errorType: string;
  httpStatus?: number;
  transportCode?: string;
  providerCode?: string;
  providerReason?: string;
} {
  const candidate = asErrorRecord(error);
  if (!candidate) return { errorType: "unknown" };

  const response = asErrorRecord(candidate.response);
  const responseData = asErrorRecord(response?.data);
  const providerErrorValue = responseData?.error;
  const providerError = asErrorRecord(providerErrorValue);
  const providerErrors = Array.isArray(providerError?.errors)
    ? providerError.errors
    : [];
  const firstProviderError = asErrorRecord(providerErrors[0]);
  const statusValue =
    response?.status ??
    response?.statusCode ??
    candidate.status ??
    candidate.statusCode;
  const numericStatus = Number(statusValue);
  const httpStatus =
    Number.isInteger(numericStatus) &&
    numericStatus >= 100 &&
    numericStatus <= 599
      ? numericStatus
      : undefined;
  const providerCode = safeOAuthDiagnosticCode(
    typeof providerErrorValue === "string"
      ? providerErrorValue
      : providerError?.status ?? providerError?.code,
  );
  const providerReason = safeOAuthDiagnosticCode(firstProviderError?.reason);
  const transportCode = safeOAuthDiagnosticCode(candidate.code);

  return {
    errorType: safeOAuthDiagnosticCode(candidate.name) ?? "Error",
    ...(httpStatus === undefined ? {} : { httpStatus }),
    ...(transportCode ? { transportCode } : {}),
    ...(providerCode ? { providerCode } : {}),
    ...(providerReason ? { providerReason } : {}),
  };
}

export function isGmailAuthorizationError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as {
    code?: unknown;
    message?: unknown;
    response?: { status?: unknown; statusCode?: unknown };
    status?: unknown;
    statusCode?: unknown;
  };
  const status = Number(
    candidate.response?.status ??
      candidate.response?.statusCode ??
      candidate.status ??
      candidate.statusCode,
  );
  if (status === 401 || status === 403) return true;
  const details = `${String(candidate.code ?? "")} ${String(candidate.message ?? "")}`;
  return /invalid_grant|invalid_token|token has been expired|revoked|unauthorized/i.test(
    details,
  );
}
