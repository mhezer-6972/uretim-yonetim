-- Additive-only purchase classification and responsibility-center attribution.
-- Existing purchase lines default to stock; department/center remain NULL on
-- historical rows so no past cost allocation is invented.

CREATE TABLE public.purchasing_departments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id text NOT NULL,
  name text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT purchasing_departments_name_nonblank_check
    CHECK (length(trim(name)) > 0)
);
CREATE UNIQUE INDEX purchasing_departments_owner_name_idx
  ON public.purchasing_departments (owner_id, lower(name));
CREATE UNIQUE INDEX purchasing_departments_owner_id_idx
  ON public.purchasing_departments (owner_id, id);
CREATE INDEX purchasing_departments_owner_active_idx
  ON public.purchasing_departments (owner_id, active);

ALTER TABLE public.purchase_order_items
  ALTER COLUMN stock_card_id DROP NOT NULL;
ALTER TABLE public.purchase_order_items
  ADD COLUMN item_type text NOT NULL DEFAULT 'stock';
ALTER TABLE public.purchase_order_items
  ADD COLUMN description text;
ALTER TABLE public.purchase_order_items
  ADD COLUMN unit text NOT NULL DEFAULT 'adet';
ALTER TABLE public.purchase_order_items
  ADD COLUMN department_id uuid;
ALTER TABLE public.purchase_order_items
  ADD COLUMN responsibility_center_id uuid;
ALTER TABLE public.purchase_order_items
  ADD CONSTRAINT purchase_order_items_type_check
    CHECK (
      (item_type = 'stock' AND stock_card_id IS NOT NULL)
      OR (
        item_type = 'expense'
        AND stock_card_id IS NULL
        AND length(trim(coalesce(description, ''))) > 0
      )
    );
ALTER TABLE public.purchase_order_items
  ADD CONSTRAINT purchase_order_items_unit_nonblank_check
    CHECK (length(trim(unit)) > 0);
ALTER TABLE public.purchase_order_items
  ADD CONSTRAINT purchase_order_items_department_id_fk
    FOREIGN KEY (department_id)
    REFERENCES public.purchasing_departments(id)
    ON DELETE RESTRICT;
ALTER TABLE public.purchase_order_items
  ADD CONSTRAINT purchase_order_items_responsibility_center_id_fk
    FOREIGN KEY (responsibility_center_id)
    REFERENCES public.accounting_responsibility_centers(id)
    ON DELETE RESTRICT;
CREATE INDEX purchase_order_items_owner_department_center_idx
  ON public.purchase_order_items (owner_id, department_id, responsibility_center_id);

ALTER TABLE public.goods_receipt_items
  ALTER COLUMN stock_card_id DROP NOT NULL;

ALTER TABLE public.stock_movements
  ADD COLUMN responsibility_center_id uuid;
ALTER TABLE public.stock_movements
  ADD CONSTRAINT stock_movements_responsibility_center_id_fk
    FOREIGN KEY (responsibility_center_id)
    REFERENCES public.accounting_responsibility_centers(id)
    ON DELETE RESTRICT;
