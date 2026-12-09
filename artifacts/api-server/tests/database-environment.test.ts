import { test } from "node:test";
import assert from "node:assert/strict";
import { isTestExternalOperation } from "../src/lib/database-environment";

test("test blocks real OAuth, mail changes, employee invitations and shared asset mutations", () => {
  for (const [path, method] of [
    ["/settings/mail-integration/connection", "GET"],
    ["/settings/mail-integration/connection", "DELETE"],
    ["/settings/mail-integration", "PATCH"],
    ["/settings/mail-integration/senders", "POST"],
    ["/settings/mail-integration/senders/123e4567-e89b-12d3-a456-426614174000", "DELETE"],
    ["/settings/mail-integration/oauth/callback", "GET"],
    ["/employees/example/invitations", "POST"],
    ["/employees/example/membership-invitations", "POST"],
    ["/settings/branding/logo/discard", "POST"],
  ]) assert.equal(isTestExternalOperation(path!, method!), true, path);
});

test("ordinary stock, orders, recipes and execution remain usable in test", () => {
  for (const [path, method] of [
    ["/stock", "POST"], ["/orders", "POST"], ["/recipes", "PUT"],
    ["/work-orders/example/execution", "PATCH"], ["/settings/mail-integration", "GET"],
  ]) assert.equal(isTestExternalOperation(path!, method!), false, path);
});
