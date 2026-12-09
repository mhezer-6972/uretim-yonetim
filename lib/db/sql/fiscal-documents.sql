-- Additive development/external Test schema only. Managed production changes via Publish.
-- No historical document number, amount or association is changed.
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS automatic_number boolean NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS fiscal_document_counters (
  owner_id text NOT NULL, series text NOT NULL, year integer NOT NULL, last_sequence integer NOT NULL DEFAULT 0,
  CONSTRAINT fiscal_document_counters_owner_id_series_year_pk PRIMARY KEY (owner_id, series, year),
  CONSTRAINT fiscal_document_counters_series_check CHECK (series IN ('invoice', 'shipment')),
  CONSTRAINT fiscal_document_counters_year_check CHECK (year BETWEEN 1 AND 9999),
  CONSTRAINT fiscal_document_counters_sequence_check CHECK (last_sequence BETWEEN 0 AND 999999999)
);
CREATE TABLE IF NOT EXISTS invoice_shipment_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id text NOT NULL,
  invoice_id uuid NOT NULL, shipment_id uuid NOT NULL, stock_card_id uuid NOT NULL,
  quantity numeric(14,4) NOT NULL,
  CONSTRAINT invoice_shipment_allocations_invoice_fk FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE RESTRICT,
  CONSTRAINT invoice_shipment_allocations_shipment_fk FOREIGN KEY (shipment_id) REFERENCES shipments(id) ON DELETE RESTRICT,
  CONSTRAINT invoice_shipment_allocations_stock_fk FOREIGN KEY (stock_card_id) REFERENCES stock_cards(id) ON DELETE RESTRICT,
  CONSTRAINT invoice_shipment_allocations_quantity_check CHECK (quantity > 0)
);
CREATE UNIQUE INDEX IF NOT EXISTS invoice_shipment_allocations_owner_invoice_shipment_stock_idx
  ON invoice_shipment_allocations(owner_id, invoice_id, shipment_id, stock_card_id);
