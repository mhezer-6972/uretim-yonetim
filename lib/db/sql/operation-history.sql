-- Apply to development and the external test database.
-- Replit-managed production receives this table through the Publish schema diff.
CREATE TABLE public.operation_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id text NOT NULL,
  company_id uuid,
  branch_id uuid,
  actor_id text NOT NULL,
  actor_name text NOT NULL,
  actor_role text NOT NULL,
  environment text NOT NULL,
  source text NOT NULL DEFAULT 'application',
  module text NOT NULL,
  action text NOT NULL,
  method text NOT NULL,
  path text NOT NULL,
  record_id text,
  details text NOT NULL,
  status_code integer NOT NULL DEFAULT 0,
  duration_ms integer NOT NULL DEFAULT 0,
  occurred_at timestamp with time zone NOT NULL DEFAULT now()
);
CREATE INDEX operation_history_owner_time_idx ON public.operation_history (owner_id, occurred_at, id);
CREATE INDEX operation_history_owner_module_idx ON public.operation_history (owner_id, module);
