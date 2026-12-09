export type EmployeeEmailInvitationAcceptanceState =
  | "already-linked"
  | "unavailable"
  | "inactive"
  | "email-mismatch"
  | "linked-elsewhere"
  | "ready";

type ClerkEmailAddress = {
  emailAddress: string;
  verification?: { status?: string | null } | null;
};

export function getEmployeeEmailInvitationMismatchMessage(
  employeeEmail: string | null,
  clerkEmailAddresses: readonly ClerkEmailAddress[],
  currentPrimaryEmail: string | null = null,
): string {
  const normalizedEmployeeEmail = employeeEmail?.trim().toLowerCase();
  if (!normalizedEmployeeEmail) {
    return "Çalışan kaydında davet e-posta adresi bulunamadı. Şirket sahibinden çalışan e-postasını kontrol edip daveti yeniden göndermesini isteyin.";
  }

  const accountEmail = clerkEmailAddresses.find(
    (email) => email.emailAddress.trim().toLowerCase() === normalizedEmployeeEmail,
  );
  if (!accountEmail) {
    const accountHint = currentPrimaryEmail
      ? ` Bu oturumun Clerk hesabındaki birincil e-posta: ${currentPrimaryEmail}.`
      : "";
    return `Davet ${normalizedEmployeeEmail} adresine gönderilmiş; bu adres şu anda giriş yaptığınız Clerk hesabında kayıtlı değil.${accountHint} Oturumu kapatıp bu e-posta ile ilişkilendirilmiş hesapla giriş yapın.`;
  }

  if (accountEmail.verification?.status !== "verified") {
    return `${normalizedEmployeeEmail} adresi bu Clerk hesabında kayıtlı, ancak doğrulanmamış. E-posta doğrulamasını tamamlayıp daveti yeniden deneyin.`;
  }

  return "Davet e-postası ile Clerk hesabındaki doğrulanmış e-posta eşleşmiyor. Güncel davetin doğru çalışan kaydı için oluşturulduğunu kontrol edin.";
}

export function getEmployeeEmailInvitationAcceptanceState(input: {
  currentUserId: string;
  linkedClerkUserId: string | null;
  employeeStatus: "active" | "inactive";
  employeeEmail: string | null;
  verifiedEmails: readonly string[];
  acceptedAt: Date | null;
  revokedAt: Date | null;
  expiresAt: Date;
  now?: Date;
}): EmployeeEmailInvitationAcceptanceState {
  if (input.linkedClerkUserId === input.currentUserId) return "already-linked";
  if (input.acceptedAt || input.revokedAt || input.expiresAt <= (input.now ?? new Date())) return "unavailable";
  if (input.employeeStatus !== "active") return "inactive";
  if (
    !input.employeeEmail ||
    !input.verifiedEmails.some((email) => email.trim().toLowerCase() === input.employeeEmail?.trim().toLowerCase())
  ) {
    return "email-mismatch";
  }
  if (input.linkedClerkUserId) return "linked-elsewhere";
  return "ready";
}