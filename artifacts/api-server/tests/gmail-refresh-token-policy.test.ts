import assert from "node:assert/strict";
import test from "node:test";
import { canReuseStoredGmailRefreshToken } from "../src/lib/gmail-refresh-token-policy";

test("keeps an existing token only for the same mailbox when it has not been rejected", () => {
  assert.equal(
    canReuseStoredGmailRefreshToken({
      sameMailbox: true,
      hasStoredRefreshToken: true,
      reauthorizationRequired: false,
    }),
    true,
  );
});

test("requires a newly issued token after Google rejects the stored token", () => {
  assert.equal(
    canReuseStoredGmailRefreshToken({
      sameMailbox: true,
      hasStoredRefreshToken: true,
      reauthorizationRequired: true,
    }),
    false,
  );
});

test("does not reuse a token if the mailbox changed or no token was stored", () => {
  assert.equal(
    canReuseStoredGmailRefreshToken({
      sameMailbox: false,
      hasStoredRefreshToken: true,
      reauthorizationRequired: false,
    }),
    false,
  );
  assert.equal(
    canReuseStoredGmailRefreshToken({
      sameMailbox: true,
      hasStoredRefreshToken: false,
      reauthorizationRequired: false,
    }),
    false,
  );
});
