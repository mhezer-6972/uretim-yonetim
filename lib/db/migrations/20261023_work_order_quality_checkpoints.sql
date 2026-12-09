CREATE TABLE IF NOT EXISTS public.work_order_quality_checkpoints (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id text NOT NULL,
  work_order_id uuid NOT NULL,
  sequence integer NOT NULL,
  kind text NOT NULL,
  plan_id uuid NOT NULL,
  operation_id uuid,
  label text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT work_order_quality_checkpoints_work_order_id_fk
    FOREIGN KEY (work_order_id) REFERENCES public.work_orders(id) ON DELETE CASCADE,
  CONSTRAINT work_order_quality_checkpoints_plan_id_fk
    FOREIGN KEY (plan_id) REFERENCES public.quality_control_plans(id) ON DELETE RESTRICT,
  CONSTRAINT work_order_quality_checkpoints_operation_id_fk
    FOREIGN KEY (operation_id) REFERENCES public.work_order_operations(id) ON DELETE RESTRICT,
  CONSTRAINT work_order_quality_checkpoints_sequence_check CHECK (sequence > 0),
  CONSTRAINT work_order_quality_checkpoints_label_nonblank_check CHECK (length(trim(label)) > 0),
  CONSTRAINT work_order_quality_checkpoints_kind_check CHECK (
    (kind IN ('first_sample', 'process') AND operation_id IS NOT NULL)
    OR (kind = 'final' AND operation_id IS NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS work_order_quality_checkpoints_owner_id_idx
  ON public.work_order_quality_checkpoints(owner_id, id);
CREATE UNIQUE INDEX IF NOT EXISTS work_order_quality_checkpoints_owner_sequence_idx
  ON public.work_order_quality_checkpoints(owner_id, work_order_id, sequence);
CREATE UNIQUE INDEX IF NOT EXISTS work_order_quality_checkpoints_first_sample_idx
  ON public.work_order_quality_checkpoints(owner_id, work_order_id)
  WHERE kind = 'first_sample';
CREATE UNIQUE INDEX IF NOT EXISTS work_order_quality_checkpoints_final_idx
  ON public.work_order_quality_checkpoints(owner_id, work_order_id)
  WHERE kind = 'final';
CREATE INDEX IF NOT EXISTS work_order_quality_checkpoints_owner_order_idx
  ON public.work_order_quality_checkpoints(owner_id, work_order_id, kind, sequence);

ALTER TABLE public.quality_inspections
  ADD COLUMN IF NOT EXISTS checkpoint_id uuid;
ALTER TABLE public.quality_inspections
  ADD CONSTRAINT quality_inspections_checkpoint_id_fk
  FOREIGN KEY (checkpoint_id)
  REFERENCES public.work_order_quality_checkpoints(id)
  ON DELETE RESTRICT;
