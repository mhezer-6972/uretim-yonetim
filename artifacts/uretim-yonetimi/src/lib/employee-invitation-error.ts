const FALLBACK_MESSAGE =
  "Davet doğrulanamadı. Bağlantının süresi dolmuş olabilir veya doğrulanmış e-posta adresi davetle eşleşmiyor.";

function readApiError(value: unknown): string | undefined {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) return undefined;
    try {
      return readApiError(JSON.parse(trimmed));
    } catch {
      return undefined;
    }
  }

  if (typeof value !== "object" || value === null) return undefined;
  const record = value as Record<string, unknown>;
  if (typeof record.error === "string" && record.error.trim()) {
    return record.error.trim();
  }

  for (const key of ["data", "body", "response"]) {
    const nested = readApiError(record[key]);
    if (nested) return nested;
  }
  return undefined;
}

export function getEmployeeInvitationErrorMessage(error: unknown): string {
  const apiError = readApiError(error);
  if (apiError) return apiError;

  if (typeof error !== "object" || error === null || !("message" in error)) return FALLBACK_MESSAGE;

  const message = (error as { message?: unknown }).message;
  if (typeof message !== "string") return FALLBACK_MESSAGE;
  const httpPayload = message.match(/^HTTP \d{3} [^:]+:\s*(.+)$/s)?.[1]?.trim();
  if (!httpPayload) return FALLBACK_MESSAGE;

  const payloadError = readApiError(httpPayload);
  if (payloadError) return payloadError;
  if (httpPayload && !httpPayload.startsWith("<") && !/^internal server error$/i.test(httpPayload)) {
    return httpPayload;
  }
  return FALLBACK_MESSAGE;
}
