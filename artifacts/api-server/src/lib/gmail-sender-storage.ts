import { asc, eq, sql } from "drizzle-orm";
import {
  db,
  mailIntegrationSendersTable,
} from "@workspace/db";

export async function getCompanyMailSenders(ownerId: string) {
  // Publish adds the new table through Replit's schema diff. This idempotent
  // backfill keeps the former single-sender setting active after that publish.
  await db.execute(sql`
    INSERT INTO mail_integration_senders (owner_id, sender_email, authorized_at)
    SELECT owner_id, lower(trim(sender_email)), COALESCE(enabled_at, created_at, now())
    FROM mail_integration_settings
    WHERE owner_id = ${ownerId}
      AND sender_email IS NOT NULL
      AND trim(sender_email) <> ''
    ON CONFLICT (owner_id, sender_email) DO NOTHING
  `);

  return db
    .select()
    .from(mailIntegrationSendersTable)
    .where(eq(mailIntegrationSendersTable.ownerId, ownerId))
    .orderBy(
      asc(mailIntegrationSendersTable.authorizedAt),
      asc(mailIntegrationSendersTable.id),
    );
}
