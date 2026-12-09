-- Keep an accepted/uncertain asynchronous label generation request across reloads.
alter table commerce_order_shipments
  add column if not exists generation_requested_at timestamptz;
