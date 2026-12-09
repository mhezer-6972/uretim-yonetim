-- New orders must carry an active company branch. Keep this nullable so legacy
-- orders remain explicitly unassigned until a user assigns them.
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS branch_id uuid;

ALTER TABLE public.orders
  ADD CONSTRAINT orders_branch_id_fk
  FOREIGN KEY (branch_id) REFERENCES public.branches(id) ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS orders_owner_branch_idx
  ON public.orders (owner_id, branch_id);
