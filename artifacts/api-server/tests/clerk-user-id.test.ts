import assert from "node:assert/strict";
import test from "node:test";
import { resolveClerkUserId } from "../src/lib/clerk-user-id";

test("uses the authenticated session user ID from claims when present", () => {
  assert.equal(
    resolveClerkUserId({ userId: null, sessionClaims: { userId: "user_from_session" } }),
    "user_from_session",
  );
});

test("falls back to Clerk's top-level user ID", () => {
  assert.equal(resolveClerkUserId({ userId: "user_from_auth" }), "user_from_auth");
});

test("does not accept malformed session claim values", () => {
  assert.equal(resolveClerkUserId({ userId: "user_from_auth", sessionClaims: { userId: 7 } }), "user_from_auth");
  assert.equal(resolveClerkUserId({ userId: null, sessionClaims: { userId: 7 } }), null);
});
