ALTER TYPE public.account_type ADD VALUE IF NOT EXISTS 'subcontractor';

ALTER TABLE public.business_partners
  DROP CONSTRAINT IF EXISTS business_partners_warehouse_code_format_check;

ALTER TABLE public.business_partners
  ADD CONSTRAINT business_partners_warehouse_code_format_check
  CHECK (
    warehouse_code IS NULL
    OR warehouse_code ~ '^(MUS|TED|TAS)-[0-9]{4,}$'
  );
