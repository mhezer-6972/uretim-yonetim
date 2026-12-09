import assert from "node:assert/strict";
import test from "node:test";
import { getEmployeeInvitationErrorMessage } from "../src/lib/employee-invitation-error";

test("shows the API's specific employee-invitation error", () => {
  const apiMessage = "Davet adresi bu Clerk hesabında kayıtlı, ancak doğrulanmamış.";
  assert.equal(
    getEmployeeInvitationErrorMessage({ data: { error: apiMessage } }),
    apiMessage,
  );
  assert.equal(
    getEmployeeInvitationErrorMessage({ message: `HTTP 401 Unauthorized: ${apiMessage}` }),
    apiMessage,
  );
  assert.equal(
    getEmployeeInvitationErrorMessage({ response: { data: { error: apiMessage } } }),
    apiMessage,
  );
});

test("uses a safe fallback when the response has no user-facing error", () => {
  assert.match(getEmployeeInvitationErrorMessage(new Error("fetch failed")), /Davet doğrulanamadı/);
  assert.match(getEmployeeInvitationErrorMessage({ data: {} }), /Davet doğrulanamadı/);
});
