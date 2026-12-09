interface GmailAuthorizationAlertAccess {
  ownerId: string;
  companyId: string | null;
  isOwner: boolean;
  role: "admin" | "planner" | "operator" | "viewer";
}

interface GmailAuthorizationAlertSettings {
  ownerId: string;
  mailEnabled: boolean;
  mailProvider: "gmail" | "imap";
  reauthorizationRequired: boolean;
}

export function shouldShowGmailAuthorizationAlert(
  access: GmailAuthorizationAlertAccess,
  settings: GmailAuthorizationAlertSettings | null,
): boolean {
  const isCompanyAdmin =
    access.isOwner || (access.role === "admin" && Boolean(access.companyId));

  return Boolean(
    isCompanyAdmin &&
      settings?.ownerId === access.ownerId &&
      settings.mailProvider === "gmail" &&
      settings.mailEnabled &&
      settings.reauthorizationRequired,
  );
}
