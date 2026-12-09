ALTER TABLE business_partners
  ADD COLUMN IF NOT EXISTS accounting_code text,
  ADD COLUMN IF NOT EXISTS warehouse_code text;

CREATE UNIQUE INDEX IF NOT EXISTS business_partners_owner_accounting_code_unique_idx
  ON business_partners (owner_id, lower(accounting_code))
  WHERE accounting_code IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS business_partners_owner_warehouse_code_unique_idx
  ON business_partners (owner_id, lower(warehouse_code))
  WHERE warehouse_code IS NOT NULL;

ALTER TABLE business_partners
  ADD CONSTRAINT business_partners_accounting_code_format_check
  CHECK (
    accounting_code IS NULL
    OR accounting_code ~ '^(120|320)\.[0-9]{2}\.[0-9]{3,}$'
  );

ALTER TABLE business_partners
  ADD CONSTRAINT business_partners_warehouse_code_format_check
  CHECK (
    warehouse_code IS NULL
    OR warehouse_code ~ '^(MUS|TED)-[0-9]{4,}$'
  );
