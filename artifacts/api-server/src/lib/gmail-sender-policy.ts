export type AuthorizedMailSender = {
  senderEmail: string;
  authorizedAt: Date;
};

function normalizeAddress(value: string): string {
  return value.trim().toLowerCase();
}

function isValidAddress(value: string): boolean {
  return /^[^\s@{}<>]+@[^\s@{}<>]+\.[^\s@{}<>]+$/.test(value);
}

export function buildGmailSenderSearchQuery(
  enabledAt: Date,
  senders: AuthorizedMailSender[],
): string | null {
  const clauses = senders.flatMap((sender) => {
    const email = normalizeAddress(sender.senderEmail);
    if (!isValidAddress(email)) return [];
    const startsAt = Math.max(enabledAt.getTime(), sender.authorizedAt.getTime());
    return [`from:${email} after:${Math.floor(startsAt / 1000)}`];
  });
  if (!clauses.length) return null;
  const senderFilter =
    clauses.length === 1 ? clauses[0] : `{${clauses.join(" ")}}`;
  return `${senderFilter} in:inbox`;
}

export function isAuthorizedGmailSender(
  email: string,
  receivedAt: Date,
  enabledAt: Date,
  senders: AuthorizedMailSender[],
): boolean {
  const normalizedEmail = normalizeAddress(email);
  const sender = senders.find(
    (candidate) => normalizeAddress(candidate.senderEmail) === normalizedEmail,
  );
  if (!sender) return false;
  const eligibleAfter = Math.max(
    enabledAt.getTime(),
    sender.authorizedAt.getTime(),
  );
  return receivedAt.getTime() > eligibleAfter;
}
