CREATE TABLE IF NOT EXISTS company_profile_details (
  company_id uuid PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  owner_id text NOT NULL,
  tax_number text,
  tax_office text,
  trade_registry_number text,
  address text,
  phone text,
  email text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS company_profile_details_owner_idx
  ON company_profile_details (owner_id, company_id);

CREATE TABLE IF NOT EXISTS branch_contact_details (
  branch_id uuid PRIMARY KEY REFERENCES branches(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  owner_id text NOT NULL,
  contact_name text,
  address text,
  phone text,
  email text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS branch_contact_details_owner_company_idx
  ON branch_contact_details (owner_id, company_id);
