-- Add branch ownership to accounting transactions. Existing records retain
-- NULL branch_id and remain visible from the all-branches view.
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS branch_id uuid;
ALTER TABLE account_transactions ADD COLUMN IF NOT EXISTS branch_id uuid;
ALTER TABLE accounting_vouchers ADD COLUMN IF NOT EXISTS branch_id uuid;
ALTER TABLE accounting_posting_events ADD COLUMN IF NOT EXISTS branch_id uuid;
ALTER TABLE accounting_electronic_documents ADD COLUMN IF NOT EXISTS branch_id uuid;

ALTER TABLE invoices
  ADD CONSTRAINT invoices_branch_id_fk
  FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE RESTRICT;
ALTER TABLE account_transactions
  ADD CONSTRAINT account_transactions_branch_id_fk
  FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE RESTRICT;
ALTER TABLE accounting_vouchers
  ADD CONSTRAINT accounting_vouchers_branch_id_fk
  FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE RESTRICT;
ALTER TABLE accounting_posting_events
  ADD CONSTRAINT accounting_posting_events_branch_id_fk
  FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE RESTRICT;
ALTER TABLE accounting_electronic_documents
  ADD CONSTRAINT accounting_electronic_documents_branch_id_fk
  FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS invoices_owner_branch_date_idx
  ON invoices (owner_id, branch_id, invoice_date);
CREATE INDEX IF NOT EXISTS account_transactions_owner_branch_account_date_idx
  ON account_transactions (owner_id, branch_id, account_id, movement_date);
CREATE INDEX IF NOT EXISTS accounting_vouchers_owner_branch_date_idx
  ON accounting_vouchers (owner_id, branch_id, voucher_date);
CREATE INDEX IF NOT EXISTS accounting_posting_events_owner_branch_created_idx
  ON accounting_posting_events (owner_id, branch_id, created_at);
CREATE INDEX IF NOT EXISTS accounting_electronic_documents_owner_branch_created_idx
  ON accounting_electronic_documents (owner_id, branch_id, created_at);
