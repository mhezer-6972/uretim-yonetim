-- Additive-only Mal Kabul and lot/serial traceability schema.
-- Existing stock, quality, and operation-history rows are preserved.

CREATE TABLE public.purchase_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id text NOT NULL,
  supplier_id uuid NOT NULL,
  order_number text NOT NULL,
  status text NOT NULL DEFAULT 'draft',
  currency text NOT NULL DEFAULT 'TRY',
  order_date date NOT NULL,
  expected_date date,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT purchase_orders_supplier_id_fk
    FOREIGN KEY (supplier_id) REFERENCES public.business_partners(id) ON DELETE RESTRICT,
  CONSTRAINT purchase_orders_number_nonblank_check
    CHECK (length(trim(order_number)) > 0),
  CONSTRAINT purchase_orders_currency_check
    CHECK (currency ~ '^[A-Z]{3}$'),
  CONSTRAINT purchase_orders_status_check
    CHECK (status IN ('draft', 'open', 'partially_received', 'received', 'cancelled'))
);
CREATE UNIQUE INDEX purchase_orders_owner_number_idx
  ON public.purchase_orders (owner_id, order_number);
CREATE INDEX purchase_orders_owner_supplier_status_idx
  ON public.purchase_orders (owner_id, supplier_id, status);

CREATE TABLE public.purchase_order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id text NOT NULL,
  purchase_order_id uuid NOT NULL,
  stock_card_id uuid NOT NULL,
  ordered_quantity numeric(14, 4) NOT NULL,
  unit_cost numeric(14, 4) NOT NULL,
  vat_rate numeric(5, 2) NOT NULL DEFAULT 0,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT purchase_order_items_order_id_fk
    FOREIGN KEY (purchase_order_id) REFERENCES public.purchase_orders(id) ON DELETE RESTRICT,
  CONSTRAINT purchase_order_items_stock_card_id_fk
    FOREIGN KEY (stock_card_id) REFERENCES public.stock_cards(id) ON DELETE RESTRICT,
  CONSTRAINT purchase_order_items_quantity_check CHECK (ordered_quantity > 0),
  CONSTRAINT purchase_order_items_unit_cost_check CHECK (unit_cost >= 0),
  CONSTRAINT purchase_order_items_vat_rate_check CHECK (vat_rate BETWEEN 0 AND 100)
);
CREATE INDEX purchase_order_items_owner_order_idx
  ON public.purchase_order_items (owner_id, purchase_order_id);
CREATE INDEX purchase_order_items_owner_card_idx
  ON public.purchase_order_items (owner_id, stock_card_id);

CREATE TABLE public.goods_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id text NOT NULL,
  purchase_order_id uuid NOT NULL,
  receipt_number text NOT NULL,
  delivery_note_number text,
  supplier_invoice_number text,
  received_date date NOT NULL,
  receiving_warehouse_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'posted',
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT goods_receipts_purchase_order_id_fk
    FOREIGN KEY (purchase_order_id) REFERENCES public.purchase_orders(id) ON DELETE RESTRICT,
  CONSTRAINT goods_receipts_warehouse_id_fk
    FOREIGN KEY (receiving_warehouse_id) REFERENCES public.warehouses(id) ON DELETE RESTRICT,
  CONSTRAINT goods_receipts_number_nonblank_check
    CHECK (length(trim(receipt_number)) > 0),
  CONSTRAINT goods_receipts_status_check CHECK (status IN ('posted', 'cancelled'))
);
CREATE UNIQUE INDEX goods_receipts_owner_number_idx
  ON public.goods_receipts (owner_id, receipt_number);
CREATE INDEX goods_receipts_owner_order_idx
  ON public.goods_receipts (owner_id, purchase_order_id, received_date);

CREATE TABLE public.goods_receipt_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id text NOT NULL,
  goods_receipt_id uuid NOT NULL,
  purchase_order_item_id uuid NOT NULL,
  stock_card_id uuid NOT NULL,
  received_quantity numeric(14, 4) NOT NULL,
  damaged_quantity numeric(14, 4) NOT NULL DEFAULT 0,
  unit_cost numeric(14, 4) NOT NULL,
  good_movement_id uuid,
  damaged_movement_id uuid,
  trace_allocations jsonb NOT NULL DEFAULT '[]'::jsonb,
  inspection_status text NOT NULL,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT goods_receipt_items_receipt_id_fk
    FOREIGN KEY (goods_receipt_id) REFERENCES public.goods_receipts(id) ON DELETE RESTRICT,
  CONSTRAINT goods_receipt_items_po_item_id_fk
    FOREIGN KEY (purchase_order_item_id) REFERENCES public.purchase_order_items(id) ON DELETE RESTRICT,
  CONSTRAINT goods_receipt_items_stock_card_id_fk
    FOREIGN KEY (stock_card_id) REFERENCES public.stock_cards(id) ON DELETE RESTRICT,
  CONSTRAINT goods_receipt_items_good_movement_id_fk
    FOREIGN KEY (good_movement_id) REFERENCES public.stock_movements(id) ON DELETE RESTRICT,
  CONSTRAINT goods_receipt_items_damaged_movement_id_fk
    FOREIGN KEY (damaged_movement_id) REFERENCES public.stock_movements(id) ON DELETE RESTRICT,
  CONSTRAINT goods_receipt_items_quantity_check
    CHECK (received_quantity > 0 AND damaged_quantity >= 0 AND damaged_quantity <= received_quantity),
  CONSTRAINT goods_receipt_items_unit_cost_check CHECK (unit_cost >= 0),
  CONSTRAINT goods_receipt_items_inspection_status_check
    CHECK (inspection_status IN ('not_required', 'pending', 'passed', 'failed'))
);
CREATE INDEX goods_receipt_items_owner_receipt_idx
  ON public.goods_receipt_items (owner_id, goods_receipt_id);
CREATE INDEX goods_receipt_items_owner_po_item_idx
  ON public.goods_receipt_items (owner_id, purchase_order_item_id);

CREATE TABLE public.putaway_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id text NOT NULL,
  goods_receipt_item_id uuid NOT NULL,
  stock_card_id uuid NOT NULL,
  source_warehouse_id uuid NOT NULL,
  source_location_id uuid,
  target_warehouse_id uuid,
  target_location_id uuid,
  quantity numeric(14, 4) NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  movement_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  CONSTRAINT putaway_tasks_receipt_item_id_fk
    FOREIGN KEY (goods_receipt_item_id) REFERENCES public.goods_receipt_items(id) ON DELETE RESTRICT,
  CONSTRAINT putaway_tasks_stock_card_id_fk
    FOREIGN KEY (stock_card_id) REFERENCES public.stock_cards(id) ON DELETE RESTRICT,
  CONSTRAINT putaway_tasks_source_warehouse_id_fk
    FOREIGN KEY (source_warehouse_id) REFERENCES public.warehouses(id) ON DELETE RESTRICT,
  CONSTRAINT putaway_tasks_source_location_id_fk
    FOREIGN KEY (source_location_id) REFERENCES public.stock_locations(id) ON DELETE RESTRICT,
  CONSTRAINT putaway_tasks_target_warehouse_id_fk
    FOREIGN KEY (target_warehouse_id) REFERENCES public.warehouses(id) ON DELETE RESTRICT,
  CONSTRAINT putaway_tasks_target_location_id_fk
    FOREIGN KEY (target_location_id) REFERENCES public.stock_locations(id) ON DELETE RESTRICT,
  CONSTRAINT putaway_tasks_movement_id_fk
    FOREIGN KEY (movement_id) REFERENCES public.stock_movements(id) ON DELETE RESTRICT,
  CONSTRAINT putaway_tasks_quantity_check CHECK (quantity > 0),
  CONSTRAINT putaway_tasks_status_check CHECK (status IN ('pending', 'completed', 'cancelled'))
);
CREATE UNIQUE INDEX putaway_tasks_owner_receipt_item_idx
  ON public.putaway_tasks (owner_id, goods_receipt_item_id);
CREATE INDEX putaway_tasks_owner_status_idx
  ON public.putaway_tasks (owner_id, status);

CREATE TABLE public.stock_trace_identities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id text NOT NULL,
  stock_card_id uuid NOT NULL,
  tracking_type text NOT NULL,
  identifier text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT stock_trace_identity_stock_card_id_fk
    FOREIGN KEY (stock_card_id) REFERENCES public.stock_cards(id) ON DELETE RESTRICT,
  CONSTRAINT stock_trace_identity_type_check CHECK (tracking_type IN ('lot', 'serial')),
  CONSTRAINT stock_trace_identity_identifier_nonblank_check
    CHECK (length(trim(identifier)) > 0)
);
CREATE UNIQUE INDEX stock_trace_identity_owner_card_type_identifier_idx
  ON public.stock_trace_identities (owner_id, stock_card_id, tracking_type, identifier);
CREATE INDEX stock_trace_identity_owner_card_idx
  ON public.stock_trace_identities (owner_id, stock_card_id);

CREATE TABLE public.stock_movement_trace_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id text NOT NULL,
  movement_id uuid NOT NULL,
  trace_identity_id uuid NOT NULL,
  quantity numeric(14, 4) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT stock_movement_trace_movement_id_fk
    FOREIGN KEY (movement_id) REFERENCES public.stock_movements(id) ON DELETE RESTRICT,
  CONSTRAINT stock_movement_trace_identity_id_fk
    FOREIGN KEY (trace_identity_id) REFERENCES public.stock_trace_identities(id) ON DELETE RESTRICT,
  CONSTRAINT stock_movement_trace_quantity_check CHECK (quantity > 0)
);
CREATE UNIQUE INDEX stock_movement_trace_owner_movement_identity_idx
  ON public.stock_movement_trace_allocations (owner_id, movement_id, trace_identity_id);
CREATE INDEX stock_movement_trace_owner_identity_idx
  ON public.stock_movement_trace_allocations (owner_id, trace_identity_id);

ALTER TABLE public.stock_count_items
  ADD COLUMN trace_allocations jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE public.quality_inspections
  ADD COLUMN goods_receipt_item_id uuid;
ALTER TABLE public.quality_inspections
  ADD CONSTRAINT quality_inspections_goods_receipt_item_id_fk
  FOREIGN KEY (goods_receipt_item_id)
  REFERENCES public.goods_receipt_items(id)
  ON DELETE RESTRICT;
