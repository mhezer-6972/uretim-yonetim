import assert from "node:assert/strict";
import test from "node:test";
import { isMembershipInvitationRequiredError } from "../src/lib/membership-invitation-required";

test("recognizes only the structured unlinked employee invitation error", () => {
  assert.equal(
    isMembershipInvitationRequiredError({
      status: 403,
      data: { error: "Membership required", code: "MEMBERSHIP_INVITATION_REQUIRED" },
    }),
    true,
  );
  assert.equal(
    isMembershipInvitationRequiredError({
      status: 403,
      data: { error: "Other access failure" },
    }),
    false,
  );
  assert.equal(isMembershipInvitationRequiredError(new Error("fetch failed")), false);
});
