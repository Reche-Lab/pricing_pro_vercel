-- Explicit per-order consent; never substitutes artwork approval or production completion.
alter table commerce_olist_orders
  add column if not exists early_invoice_requested_at timestamptz,
  add column if not exists early_invoice_requested_by uuid references app_users(id) on delete set null,
  add column if not exists early_invoice_note text;

alter table commerce_olist_orders
  add constraint commerce_olist_early_invoice_note_check
  check (early_invoice_requested_at is null or
    (early_invoice_note is not null and char_length(btrim(early_invoice_note)) between 5 and 500));
