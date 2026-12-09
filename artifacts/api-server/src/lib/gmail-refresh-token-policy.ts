export function canReuseStoredGmailRefreshToken(input: {
  sameMailbox: boolean;
  hasStoredRefreshToken: boolean;
  reauthorizationRequired: boolean;
}): boolean {
  return (
    input.sameMailbox &&
    input.hasStoredRefreshToken &&
    !input.reauthorizationRequired
  );
}
