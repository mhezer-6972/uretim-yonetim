import assert from "node:assert/strict";
import { test } from "node:test";
import { buildDemoRequestRawMessage } from "../src/lib/demo-request-email";

test("builds a UTF-8 Gmail message with the fixed recipient and requester reply address", () => {
  const raw = buildDemoRequestRawMessage(
    {
      name: "Ayşe Yılmaz",
      phone: "+90 533 000 00 00",
      email: "ayse@example.com",
      message: "Üretim paneli için demo istiyorum.",
    },
    "mhezer@gmail.com",
  );
  const decodedMessage = Buffer.from(raw, "base64url").toString("utf8");
  const encodedBody = decodedMessage.split("\r\n\r\n").at(-1);

  assert.match(decodedMessage, /^To: mhezer@gmail\.com\r\n/m);
  assert.match(decodedMessage, /^Reply-To: ayse@example\.com\r\n/m);
  assert.match(decodedMessage, /^Subject: =\?UTF-8\?B\?/m);
  assert.ok(encodedBody);
  const decodedBody = Buffer.from(encodedBody, "base64").toString("utf8");
  assert.match(decodedBody, /Ad soyad: Ayşe Yılmaz/);
  assert.match(decodedBody, /Üretim paneli için demo istiyorum\./);
});
