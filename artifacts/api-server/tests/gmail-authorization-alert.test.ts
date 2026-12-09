import assert from "node:assert/strict";
import { test } from "node:test";
import { shouldShowGmailAuthorizationAlert } from "../src/lib/gmail-authorization-alert";

const companySettings = {
  ownerId: "owner-a",
  mailEnabled: true,
  mailProvider: "gmail" as const,
  reauthorizationRequired: true,
};

test("shows Gmail authorization alerts to the company owner and its administrators", () => {
  assert.equal(
    shouldShowGmailAuthorizationAlert(
      { ownerId: "owner-a", companyId: null, isOwner: true, role: "admin" },
      companySettings,
    ),
    true,
  );
  assert.equal(
    shouldShowGmailAuthorizationAlert(
      { ownerId: "owner-a", companyId: "company-a", isOwner: false, role: "admin" },
      companySettings,
    ),
    true,
  );
});

test("does not show Gmail authorization alerts when the company uses IMAP for order imports", () => {
  assert.equal(
    shouldShowGmailAuthorizationAlert(
      { ownerId: "owner-a", companyId: "company-a", isOwner: false, role: "admin" },
      { ...companySettings, mailProvider: "imap" },
    ),
    false,
  );
});

test("does not show Gmail authorization alerts to other roles or other companies", () => {
  assert.equal(
    shouldShowGmailAuthorizationAlert(
      { ownerId: "owner-a", companyId: "company-a", isOwner: false, role: "planner" },
      companySettings,
    ),
    false,
  );
  assert.equal(
    shouldShowGmailAuthorizationAlert(
      { ownerId: "owner-b", companyId: "company-b", isOwner: false, role: "admin" },
      companySettings,
    ),
    false,
  );
  assert.equal(
    shouldShowGmailAuthorizationAlert(
      { ownerId: "owner-a", companyId: null, isOwner: false, role: "admin" },
      companySettings,
    ),
    false,
  );
});

test("only reports an alert while Gmail order import is enabled and authorization is lost", () => {
  assert.equal(
    shouldShowGmailAuthorizationAlert(
      { ownerId: "owner-a", companyId: "company-a", isOwner: false, role: "admin" },
      { ...companySettings, mailEnabled: false },
    ),
    false,
  );
  assert.equal(
    shouldShowGmailAuthorizationAlert(
      { ownerId: "owner-a", companyId: "company-a", isOwner: false, role: "admin" },
      { ...companySettings, reauthorizationRequired: false },
    ),
    false,
  );
});
