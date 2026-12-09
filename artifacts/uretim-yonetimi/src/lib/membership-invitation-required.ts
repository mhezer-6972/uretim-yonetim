const MEMBERSHIP_INVITATION_REQUIRED_CODE = "MEMBERSHIP_INVITATION_REQUIRED";

export function isMembershipInvitationRequiredError(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("data" in error)) {
    return false;
  }

  const data = (error as { data?: unknown }).data;
  return (
    typeof data === "object" &&
    data !== null &&
    "code" in data &&
    (data as { code?: unknown }).code === MEMBERSHIP_INVITATION_REQUIRED_CODE
  );
}
