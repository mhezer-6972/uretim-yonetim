CREATE TABLE IF NOT EXISTS accounting_chart_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id text NOT NULL,
  code text NOT NULL,
  name text NOT NULL,
  account_class text NOT NULL,
  parent_id uuid,
  active boolean NOT NULL DEFAULT true,
  is_control_account boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT accounting_chart_accounts_parent_id_fk
    FOREIGN KEY (parent_id) REFERENCES accounting_chart_accounts(id) ON DELETE RESTRICT,
  CONSTRAINT accounting_chart_accounts_code_nonblank_check CHECK (length(trim(code)) > 0),
  CONSTRAINT accounting_chart_accounts_name_nonblank_check CHECK (length(trim(name)) > 0)
);

CREATE TABLE IF NOT EXISTS accounting_responsibility_centers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id text NOT NULL,
  code text NOT NULL,
  name text NOT NULL,
  branch_id uuid,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT accounting_responsibility_centers_branch_id_fk
    FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE RESTRICT,
  CONSTRAINT accounting_responsibility_centers_code_nonblank_check CHECK (length(trim(code)) > 0),
  CONSTRAINT accounting_responsibility_centers_name_nonblank_check CHECK (length(trim(name)) > 0)
);

CREATE TABLE IF NOT EXISTS accounting_cash_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id text NOT NULL,
  account_type text NOT NULL,
  code text NOT NULL,
  name text NOT NULL,
  bank_name text,
  iban text,
  currency_code text NOT NULL DEFAULT 'TRY',
  chart_account_id uuid,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT accounting_cash_accounts_chart_account_id_fk
    FOREIGN KEY (chart_account_id) REFERENCES accounting_chart_accounts(id) ON DELETE RESTRICT,
  CONSTRAINT accounting_cash_accounts_code_nonblank_check CHECK (length(trim(code)) > 0),
  CONSTRAINT accounting_cash_accounts_name_nonblank_check CHECK (length(trim(name)) > 0),
  CONSTRAINT accounting_cash_accounts_currency_nonblank_check CHECK (length(trim(currency_code)) > 0)
);

CREATE TABLE IF NOT EXISTS accounting_vouchers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id text NOT NULL,
  voucher_number text NOT NULL,
  voucher_type text NOT NULL DEFAULT 'journal',
  status text NOT NULL DEFAULT 'draft',
  voucher_date date NOT NULL,
  description text NOT NULL,
  currency_code text NOT NULL DEFAULT 'TRY',
  source_type text,
  source_id uuid,
  debit_total numeric(16, 2) NOT NULL DEFAULT 0,
  credit_total numeric(16, 2) NOT NULL DEFAULT 0,
  posted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT accounting_vouchers_number_nonblank_check CHECK (length(trim(voucher_number)) > 0),
  CONSTRAINT accounting_vouchers_description_nonblank_check CHECK (length(trim(description)) > 0),
  CONSTRAINT accounting_vouchers_totals_nonnegative_check CHECK (debit_total >= 0 AND credit_total >= 0)
);

CREATE TABLE IF NOT EXISTS accounting_voucher_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id text NOT NULL,
  voucher_id uuid NOT NULL,
  line_number integer NOT NULL,
  chart_account_id uuid NOT NULL,
  responsibility_center_id uuid,
  business_partner_id uuid,
  stock_card_id uuid,
  description text NOT NULL,
  debit numeric(16, 2) NOT NULL DEFAULT 0,
  credit numeric(16, 2) NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT accounting_voucher_lines_voucher_id_fk
    FOREIGN KEY (voucher_id) REFERENCES accounting_vouchers(id) ON DELETE RESTRICT,
  CONSTRAINT accounting_voucher_lines_chart_account_id_fk
    FOREIGN KEY (chart_account_id) REFERENCES accounting_chart_accounts(id) ON DELETE RESTRICT,
  CONSTRAINT accounting_voucher_lines_responsibility_center_id_fk
    FOREIGN KEY (responsibility_center_id) REFERENCES accounting_responsibility_centers(id) ON DELETE RESTRICT,
  CONSTRAINT accounting_voucher_lines_business_partner_id_fk
    FOREIGN KEY (business_partner_id) REFERENCES business_partners(id) ON DELETE RESTRICT,
  CONSTRAINT accounting_voucher_lines_stock_card_id_fk
    FOREIGN KEY (stock_card_id) REFERENCES stock_cards(id) ON DELETE RESTRICT,
  CONSTRAINT accounting_voucher_lines_amounts_nonnegative_check CHECK (debit >= 0 AND credit >= 0),
  CONSTRAINT accounting_voucher_lines_one_side_check
    CHECK ((debit > 0 AND credit = 0) OR (credit > 0 AND debit = 0)),
  CONSTRAINT accounting_voucher_lines_description_nonblank_check CHECK (length(trim(description)) > 0)
);

CREATE TABLE IF NOT EXISTS accounting_posting_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id text NOT NULL,
  event_type text NOT NULL,
  name text NOT NULL,
  auto_post boolean NOT NULL DEFAULT true,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT accounting_posting_rules_event_nonblank_check CHECK (length(trim(event_type)) > 0),
  CONSTRAINT accounting_posting_rules_name_nonblank_check CHECK (length(trim(name)) > 0)
);

CREATE TABLE IF NOT EXISTS accounting_posting_rule_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id text NOT NULL,
  rule_id uuid NOT NULL,
  line_number integer NOT NULL,
  amount_basis text NOT NULL,
  direction text NOT NULL,
  chart_account_id uuid NOT NULL,
  description text NOT NULL,
  CONSTRAINT accounting_posting_rule_lines_rule_id_fk
    FOREIGN KEY (rule_id) REFERENCES accounting_posting_rules(id) ON DELETE CASCADE,
  CONSTRAINT accounting_posting_rule_lines_chart_account_id_fk
    FOREIGN KEY (chart_account_id) REFERENCES accounting_chart_accounts(id) ON DELETE RESTRICT,
  CONSTRAINT accounting_posting_rule_lines_basis_nonblank_check CHECK (length(trim(amount_basis)) > 0),
  CONSTRAINT accounting_posting_rule_lines_description_nonblank_check CHECK (length(trim(description)) > 0)
);

CREATE TABLE IF NOT EXISTS accounting_posting_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id text NOT NULL,
  source_type text NOT NULL,
  source_id uuid NOT NULL,
  event_type text NOT NULL,
  status text NOT NULL,
  voucher_id uuid,
  message text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT accounting_posting_events_voucher_id_fk
    FOREIGN KEY (voucher_id) REFERENCES accounting_vouchers(id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS accounting_electronic_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id text NOT NULL,
  source_type text NOT NULL,
  source_id uuid NOT NULL,
  document_type text NOT NULL,
  direction text NOT NULL DEFAULT 'outbound',
  status text NOT NULL DEFAULT 'draft',
  provider text NOT NULL DEFAULT 'unconfigured',
  external_id text,
  gib_uuid text,
  response_summary text,
  last_attempt_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT accounting_electronic_documents_provider_nonblank_check CHECK (length(trim(provider)) > 0)
);

CREATE TABLE IF NOT EXISTS accounting_reference_catalogs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id text NOT NULL,
  category text NOT NULL,
  code text NOT NULL,
  name text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT accounting_reference_catalogs_code_nonblank_check CHECK (length(trim(code)) > 0),
  CONSTRAINT accounting_reference_catalogs_name_nonblank_check CHECK (length(trim(name)) > 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS accounting_chart_accounts_owner_code_idx
  ON accounting_chart_accounts (owner_id, code);
CREATE UNIQUE INDEX IF NOT EXISTS accounting_chart_accounts_owner_id_idx
  ON accounting_chart_accounts (owner_id, id);
CREATE INDEX IF NOT EXISTS accounting_chart_accounts_owner_active_idx
  ON accounting_chart_accounts (owner_id, active);

CREATE UNIQUE INDEX IF NOT EXISTS accounting_responsibility_centers_owner_code_idx
  ON accounting_responsibility_centers (owner_id, code);
CREATE UNIQUE INDEX IF NOT EXISTS accounting_responsibility_centers_owner_id_idx
  ON accounting_responsibility_centers (owner_id, id);
CREATE INDEX IF NOT EXISTS accounting_responsibility_centers_owner_active_idx
  ON accounting_responsibility_centers (owner_id, active);

CREATE UNIQUE INDEX IF NOT EXISTS accounting_cash_accounts_owner_code_idx
  ON accounting_cash_accounts (owner_id, code);
CREATE UNIQUE INDEX IF NOT EXISTS accounting_cash_accounts_owner_id_idx
  ON accounting_cash_accounts (owner_id, id);
CREATE INDEX IF NOT EXISTS accounting_cash_accounts_owner_active_idx
  ON accounting_cash_accounts (owner_id, active);

CREATE UNIQUE INDEX IF NOT EXISTS accounting_vouchers_owner_number_idx
  ON accounting_vouchers (owner_id, voucher_number);
CREATE UNIQUE INDEX IF NOT EXISTS accounting_vouchers_owner_id_idx
  ON accounting_vouchers (owner_id, id);
CREATE UNIQUE INDEX IF NOT EXISTS accounting_vouchers_owner_source_idx
  ON accounting_vouchers (owner_id, source_type, source_id)
  WHERE source_type IS NOT NULL AND source_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS accounting_vouchers_owner_status_date_idx
  ON accounting_vouchers (owner_id, status, voucher_date);

CREATE UNIQUE INDEX IF NOT EXISTS accounting_voucher_lines_voucher_number_idx
  ON accounting_voucher_lines (voucher_id, line_number);
CREATE INDEX IF NOT EXISTS accounting_voucher_lines_owner_account_idx
  ON accounting_voucher_lines (owner_id, chart_account_id);

CREATE UNIQUE INDEX IF NOT EXISTS accounting_posting_rules_owner_event_idx
  ON accounting_posting_rules (owner_id, event_type);
CREATE UNIQUE INDEX IF NOT EXISTS accounting_posting_rules_owner_id_idx
  ON accounting_posting_rules (owner_id, id);

CREATE UNIQUE INDEX IF NOT EXISTS accounting_posting_rule_lines_rule_number_idx
  ON accounting_posting_rule_lines (rule_id, line_number);

CREATE UNIQUE INDEX IF NOT EXISTS accounting_posting_events_owner_source_event_idx
  ON accounting_posting_events (owner_id, source_type, source_id, event_type);
CREATE INDEX IF NOT EXISTS accounting_posting_events_owner_status_idx
  ON accounting_posting_events (owner_id, status, created_at);

CREATE UNIQUE INDEX IF NOT EXISTS accounting_electronic_documents_owner_source_type_idx
  ON accounting_electronic_documents (owner_id, source_type, source_id, document_type, direction);
CREATE INDEX IF NOT EXISTS accounting_electronic_documents_owner_status_idx
  ON accounting_electronic_documents (owner_id, status, created_at);

CREATE UNIQUE INDEX IF NOT EXISTS accounting_reference_catalogs_owner_category_code_idx
  ON accounting_reference_catalogs (owner_id, category, code);
