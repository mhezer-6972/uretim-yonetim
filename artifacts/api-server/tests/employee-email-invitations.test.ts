import assert from "node:assert/strict";
import test from "node:test";
import {
  getEmployeeEmailInvitationAcceptanceState,
  getEmployeeEmailInvitationMismatchMessage,
} from "../src/lib/employee-invitations";

const now = new Date("2026-10-05T12:00:00.000Z");
const validInvitation = {
  currentUserId: "user-invited",
  linkedClerkUserId: null,
  employeeStatus: "active" as const,
  employeeEmail: "worker@example.com",
  verifiedEmails: [" Worker@Example.com "],
  acceptedAt: null,
  revokedAt: null,
  expiresAt: new Date("2026-10-12T12:00:00.000Z"),
  now,
};

test("an active, pending invitation accepts only a verified matching email", () => {
  assert.equal(getEmployeeEmailInvitationAcceptanceState(validInvitation), "ready");
  assert.equal(
    getEmployeeEmailInvitationAcceptanceState({ ...validInvitation, verifiedEmails: ["other@example.com"] }),
    "email-mismatch",
  );
});

test("email mismatch diagnostics distinguish an unverified address from a different account", () => {
  assert.match(
    getEmployeeEmailInvitationMismatchMessage("worker@example.com", [
      { emailAddress: "worker@example.com", verification: { status: "unverified" } },
    ]),
    /kayıtlı, ancak doğrulanmamış/,
  );
  assert.match(
    getEmployeeEmailInvitationMismatchMessage("worker@example.com", [
      { emailAddress: "other@example.com", verification: { status: "verified" } },
    ], "other@example.com"),
    /birincil e-posta: other@example\.com/,
  );
  assert.match(
    getEmployeeEmailInvitationMismatchMessage(null, []),
    /Çalışan kaydında davet e-posta adresi bulunamadı/,
  );
});

test("expired, revoked, or already-used invitations cannot link a new account", () => {
  assert.equal(
    getEmployeeEmailInvitationAcceptanceState({ ...validInvitation, expiresAt: new Date(now.getTime() - 1) }),
    "unavailable",
  );
  assert.equal(
    getEmployeeEmailInvitationAcceptanceState({ ...validInvitation, revokedAt: now }),
    "unavailable",
  );
  assert.equal(
    getEmployeeEmailInvitationAcceptanceState({ ...validInvitation, acceptedAt: now }),
    "unavailable",
  );
});

test("inactive employees and employees linked to another account cannot accept", () => {
  assert.equal(
    getEmployeeEmailInvitationAcceptanceState({ ...validInvitation, employeeStatus: "inactive" }),
    "inactive",
  );
  assert.equal(
    getEmployeeEmailInvitationAcceptanceState({ ...validInvitation, linkedClerkUserId: "different-user" }),
    "linked-elsewhere",
  );
});

test("an already-linked account remains idempotent after the invitation expires", () => {
  assert.equal(
    getEmployeeEmailInvitationAcceptanceState({
      ...validInvitation,
      linkedClerkUserId: "user-invited",
      expiresAt: new Date(now.getTime() - 1),
    }),
    "already-linked",
  );
});