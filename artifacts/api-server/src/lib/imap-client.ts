import { ImapFlow } from "imapflow";

export type ImapMailboxConfig = {
  host: string;
  port: number;
  username: string;
  password: string;
  secure: boolean;
};

function createClient(config: ImapMailboxConfig): ImapFlow {
  return new ImapFlow({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: { user: config.username, pass: config.password },
    logger: false,
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
  });
}

export async function verifyImapMailbox(config: ImapMailboxConfig): Promise<void> {
  const client = createClient(config);
  try {
    await client.connect();
    const lock = await client.getMailboxLock("INBOX");
    lock.release();
  } finally {
    if (client.usable) await client.logout().catch(() => undefined);
  }
}

export { createClient as createImapClient };
