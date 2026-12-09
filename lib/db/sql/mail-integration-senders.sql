-- Add the company-scoped allowlist for order-email sender addresses.
-- Existing single-sender settings are preserved as an authorized sender.
CREATE TABLE IF NOT EXISTS mail_integration_senders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id text NOT NULL,
  sender_email text NOT NULL,
  authorized_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS mail_integration_senders_owner_email_uidx
  ON mail_integration_senders (owner_id, sender_email);

CREATE INDEX IF NOT EXISTS mail_integration_senders_owner_authorized_idx
  ON mail_integration_senders (owner_id, authorized_at);

INSERT INTO mail_integration_senders (owner_id, sender_email, authorized_at)
SELECT
  owner_id,
  lower(trim(sender_email)),
  COALESCE(enabled_at, created_at, now())
FROM mail_integration_settings
WHERE sender_email IS NOT NULL
  AND trim(sender_email) <> ''
ON CONFLICT (owner_id, sender_email) DO NOTHING;
