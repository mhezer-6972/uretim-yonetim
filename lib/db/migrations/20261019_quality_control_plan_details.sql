-- Additive-only change for the quality control plan header metadata.
-- Existing plans remain valid with NULL details; do not rewrite or drop legacy fields.
ALTER TABLE public.quality_control_plans
  ADD COLUMN IF NOT EXISTS details jsonb;
