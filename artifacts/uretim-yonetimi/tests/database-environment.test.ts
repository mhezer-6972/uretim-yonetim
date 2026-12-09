import assert from "node:assert/strict";
import test from "node:test";
import { gmailOAuthReturnDatabaseEnvironment } from "../src/lib/database-environment";

test("Gmail OAuth return restores the Live environment before app queries", () => {
  assert.equal(
    gmailOAuthReturnDatabaseEnvironment(
      "?section=E-posta&gmailConnection=connected",
    ),
    "live",
  );
  assert.equal(
    gmailOAuthReturnDatabaseEnvironment(
      "?section=E-posta&gmailConnection=reauthorization_required",
    ),
    "live",
  );
  assert.equal(
    gmailOAuthReturnDatabaseEnvironment("?section=E-posta"),
    null,
  );
  assert.equal(
    gmailOAuthReturnDatabaseEnvironment("?gmailConnection=unknown"),
    null,
  );
});
