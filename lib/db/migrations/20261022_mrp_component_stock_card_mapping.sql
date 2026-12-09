-- Add explicit stock-card mapping for MRP material requirements.
-- Historical component rows stay unmapped until a user confirms the correct card.
ALTER TABLE public.mrp_recipe_components
  ADD COLUMN stock_card_id uuid;

ALTER TABLE public.mrp_recipe_components
  ADD CONSTRAINT mrp_recipe_components_stock_card_id_stock_cards_id_fk
    FOREIGN KEY (stock_card_id)
    REFERENCES public.stock_cards(id)
    ON DELETE RESTRICT;
