import assert from "node:assert/strict";
import test from "node:test";
import {
  decryptGmailRefreshToken,
  encryptGmailRefreshToken,
  getSafeGmailOAuthErrorDiagnostics,
  isGmailAuthorizationError,
} from "../src/lib/gmail-client";
import {
  buildGmailOAuthReturnUrl,
  createGmailOAuthState,
  isSafeMailSettingsReturnPath,
  verifyGmailOAuthState,
} from "../src/lib/gmail-oauth-state";

process.env.SESSION_SECRET = "gmail-oauth-test-session-secret";

test("Gmail OAuth state is signed, scoped, and expires", () => {
  const state = createGmailOAuthState(
    {
      ownerId: "company-owner",
      actorId: "manager-user",
      returnPath: "/settings?panel=mail",
    },
    10_000,
  );
  assert.deepEqual(verifyGmailOAuthState(state, 10_001), {
    ownerId: "company-owner",
    actorId: "manager-user",
    returnPath: "/settings?panel=mail",
    issuedAt: 10_000,
  });

  const [payload, signature] = state.split(".");
  assert.equal(verifyGmailOAuthState(`${payload}.${signature}x`, 10_001), null);
  assert.equal(verifyGmailOAuthState(state, 10_000 + 10 * 60 * 1000 + 1), null);
  assert.equal(isSafeMailSettingsReturnPath("//example.com/steal"), false);
  assert.equal(isSafeMailSettingsReturnPath("/settings"), true);
});

test("Gmail OAuth returns local users to the Vite app instead of the API port", () => {
  assert.equal(
    buildGmailOAuthReturnUrl("/settings?section=E-posta", "connected", {
      callbackUri:
        "http://localhost:3001/api/settings/mail-integration/oauth/callback",
    }),
    "http://localhost:5173/settings?section=E-posta&gmailConnection=connected",
  );
});

test("Gmail OAuth return keeps the deployed app origin and validates app overrides", () => {
  assert.equal(
    buildGmailOAuthReturnUrl("/settings?section=E-posta", "connected", {
      callbackUri:
        "https://uretim.example.com/api/settings/mail-integration/oauth/callback",
    }),
    "https://uretim.example.com/settings?section=E-posta&gmailConnection=connected",
  );
  assert.equal(
    buildGmailOAuthReturnUrl("/settings", "cancelled", {
      appBaseUrl: "http://localhost:5173",
      callbackUri:
        "http://localhost:3001/api/settings/mail-integration/oauth/callback",
    }),
    "http://localhost:5173/settings?gmailConnection=cancelled",
  );
  assert.throws(() =>
    buildGmailOAuthReturnUrl("/settings", "connected", {
      appBaseUrl: "http://attacker.example",
      callbackUri:
        "http://localhost:3001/api/settings/mail-integration/oauth/callback",
    }),
  );
  assert.throws(() =>
    buildGmailOAuthReturnUrl("/settings", "connected", {
      appBaseUrl:
        "http://localhost:3001/api/settings/mail-integration/oauth/callback",
      callbackUri:
        "http://localhost:3001/api/settings/mail-integration/oauth/callback",
    }),
  );
});

test("Gmail refresh tokens are encrypted and authenticated at rest", () => {
  const token = "google-refresh-token-value";
  const encrypted = encryptGmailRefreshToken(token);
  assert.equal(encrypted.includes(token), false);
  assert.equal(decryptGmailRefreshToken(encrypted), token);

  const parts = encrypted.split(".");
  parts[3] = `${parts[3]}x`;
  assert.throws(() => decryptGmailRefreshToken(parts.join(".")));
});

test("Gmail auth failures are distinguished from temporary server errors", () => {
  assert.equal(isGmailAuthorizationError({ response: { status: 401 } }), true);
  assert.equal(isGmailAuthorizationError({ response: { status: 403 } }), true);
  assert.equal(isGmailAuthorizationError({ response: { status: 503 } }), false);
  assert.equal(isGmailAuthorizationError(new Error("temporary network issue")), false);
});

test("OAuth failure diagnostics retain safe status codes without logging secrets or messages", () => {
  const diagnostics = getSafeGmailOAuthErrorDiagnostics({
    name: "GaxiosError",
    code: "ERR_BAD_REQUEST",
    message: "private error text",
    response: {
      status: 403,
      data: {
        error: {
          status: "PERMISSION_DENIED",
          message: "private response text",
          errors: [
            {
              reason: "accessNotConfigured",
              message: "private provider detail",
            },
          ],
        },
      },
    },
    config: { data: { client_secret: "must-not-be-logged" } },
  });

  assert.deepEqual(diagnostics, {
    errorType: "GaxiosError",
    httpStatus: 403,
    transportCode: "ERR_BAD_REQUEST",
    providerCode: "PERMISSION_DENIED",
    providerReason: "accessNotConfigured",
  });
  assert.equal(JSON.stringify(diagnostics).includes("private"), false);
  assert.equal(JSON.stringify(diagnostics).includes("must-not-be-logged"), false);
});
