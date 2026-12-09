ALTER TABLE public.stock_movements
  ADD COLUMN IF NOT EXISTS responsibility_center_id uuid;

ALTER TABLE public.stock_movements
  ADD CONSTRAINT stock_movements_responsibility_center_id_fk
  FOREIGN KEY (responsibility_center_id)
  REFERENCES public.accounting_responsibility_centers(id)
  ON DELETE RESTRICT;

ALTER TABLE public.accounting_reference_catalogs
  ADD COLUMN IF NOT EXISTS description text;

ALTER TABLE public.accounting_reference_catalogs
  ADD COLUMN IF NOT EXISTS parent_id uuid;

ALTER TABLE public.accounting_reference_catalogs
  ADD CONSTRAINT accounting_reference_catalogs_parent_id_fk
  FOREIGN KEY (parent_id)
  REFERENCES public.accounting_reference_catalogs(id)
  ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS accounting_reference_catalogs_owner_parent_idx
  ON public.accounting_reference_catalogs (owner_id, parent_id);

ALTER TABLE public.accounting_reference_catalogs
  ADD CONSTRAINT accounting_reference_catalogs_parent_group_check
  CHECK (parent_id IS NULL OR category = 'business_partner_group');

ALTER TABLE public.accounting_reference_catalogs
  ADD CONSTRAINT accounting_reference_catalogs_parent_not_self_check
  CHECK (parent_id IS NULL OR parent_id <> id);
