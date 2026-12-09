import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildGmailSenderSearchQuery,
  isAuthorizedGmailSender,
  type AuthorizedMailSender,
} from "../src/lib/gmail-sender-policy";

const enabledAt = new Date("2026-10-01T10:00:00.000Z");

test("builds a Gmail OR filter with a separate authorization cutoff per sender", () => {
  const senders: AuthorizedMailSender[] = [
    {
      senderEmail: "orders@example.com",
      authorizedAt: new Date("2026-10-01T10:00:00.000Z"),
    },
    {
      senderEmail: "sales@example.com",
      authorizedAt: new Date("2026-10-10T12:30:00.000Z"),
    },
  ];

  assert.equal(
    buildGmailSenderSearchQuery(enabledAt, senders),
    "{from:orders@example.com after:1790848800 from:sales@example.com after:1791635400} in:inbox",
  );
});

test("accepts only currently authorized senders and never imports before their grant", () => {
  const senders: AuthorizedMailSender[] = [
    {
      senderEmail: "orders@example.com",
      authorizedAt: new Date("2026-10-01T10:00:00.000Z"),
    },
    {
      senderEmail: "sales@example.com",
      authorizedAt: new Date("2026-10-10T12:30:00.000Z"),
    },
  ];

  assert.equal(
    isAuthorizedGmailSender(
      "ORDERS@example.com",
      new Date("2026-10-05T10:00:00.001Z"),
      enabledAt,
      senders,
    ),
    true,
  );
  assert.equal(
    isAuthorizedGmailSender(
      "sales@example.com",
      new Date("2026-10-10T12:30:00.000Z"),
      enabledAt,
      senders,
    ),
    false,
  );
  assert.equal(
    isAuthorizedGmailSender(
      "unknown@example.com",
      new Date("2026-10-11T10:00:00.000Z"),
      enabledAt,
      senders,
    ),
    false,
  );
});

test("returns no Gmail query for an empty or invalid allowlist", () => {
  assert.equal(buildGmailSenderSearchQuery(enabledAt, []), null);
  assert.equal(
    buildGmailSenderSearchQuery(enabledAt, [
      { senderEmail: "not an address", authorizedAt: enabledAt },
    ]),
    null,
  );
});
