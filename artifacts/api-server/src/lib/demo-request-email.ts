import { ReplitConnectors } from "@replit/connectors-sdk";
import type { DemoRequestInput } from "@workspace/api-zod";

const connectors = new ReplitConnectors();

export function buildDemoRequestRawMessage(
  request: DemoRequestInput,
  recipient: string,
): string {
  const body = [
    "Yeni FVYS demo talebi",
    "",
    `Ad soyad: ${request.name}`,
    `Telefon: ${request.phone}`,
    `E-posta: ${request.email}`,
    "",
    "Mesaj:",
    request.message,
  ].join("\r\n");
  const encodedSubject = `=?UTF-8?B?${Buffer.from("FVYS demo talebi", "utf8").toString("base64")}?=`;
  const encodedBody = Buffer.from(body, "utf8").toString("base64");
  const message = [
    `To: ${recipient}`,
    `Reply-To: ${request.email}`,
    `Subject: ${encodedSubject}`,
    "MIME-Version: 1.0",
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    encodedBody,
  ].join("\r\n");

  return Buffer.from(message, "utf8").toString("base64url");
}

export async function sendDemoRequestEmail(
  request: DemoRequestInput,
  recipient: string,
): Promise<void> {
  const response = await connectors.proxy(
    "google-mail",
    "/gmail/v1/users/me/messages/send",
    {
      method: "POST",
      body: { raw: buildDemoRequestRawMessage(request, recipient) },
    },
  );

  if (!response.ok) {
    throw new Error(`Gmail send failed with status ${response.status}`);
  }
}
