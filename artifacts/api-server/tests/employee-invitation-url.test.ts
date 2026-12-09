import assert from "node:assert/strict";
import test from "node:test";
import { buildEmployeeInvitationRedirectUrl } from "../src/lib/employee-invitation-url";

test("builds an absolute sign-up URL from the forwarded app host", () => {
  assert.equal(
    buildEmployeeInvitationRedirectUrl("invite id", {
      headers: {
        host: "api.internal",
        "x-forwarded-host": "production.example.com",
        "x-forwarded-proto": "https",
      },
      protocol: "http",
    }),
    "https://production.example.com/sign-up?employee_invitation_id=invite+id",
  );
});

test("uses the first forwarded host and protocol when proxies append values", () => {
  assert.equal(
    buildEmployeeInvitationRedirectUrl("inv-123", {
      headers: {
        "x-forwarded-host": ["preview.example.com, internal.example.com"],
        "x-forwarded-proto": "https, http",
      },
      protocol: "http",
    }),
    "https://preview.example.com/sign-up?employee_invitation_id=inv-123",
  );
});

test("assumes HTTPS for a forwarded public host when the proxy omits its protocol", () => {
  assert.equal(
    buildEmployeeInvitationRedirectUrl("inv-123", {
      headers: { "x-forwarded-host": "preview.example.com" },
      protocol: "http",
    }),
    "https://preview.example.com/sign-up?employee_invitation_id=inv-123",
  );
});

test("falls back to the direct request host and rejects invalid host data", () => {
  assert.equal(
    buildEmployeeInvitationRedirectUrl("inv-123", {
      headers: { host: "localhost:23105" },
      protocol: "http",
    }),
    "http://localhost:23105/sign-up?employee_invitation_id=inv-123",
  );
  assert.throws(() =>
    buildEmployeeInvitationRedirectUrl("inv-123", {
      headers: { host: "example.com/path" },
      protocol: "https",
    }),
  );
});
