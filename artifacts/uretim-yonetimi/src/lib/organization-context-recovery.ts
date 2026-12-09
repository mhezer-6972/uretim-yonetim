export function shouldRetryOrganizationContext(
  failureCount: number,
  error: unknown,
): boolean {
  if (failureCount >= 2) return false;
  if (error instanceof TypeError) return true;
  if (typeof error !== "object" || error === null) return false;

  const status = "status" in error ? error.status : undefined;
  return (
    status === 401 ||
    status === 408 ||
    status === 429 ||
    (typeof status === "number" && status >= 500)
  );
}
