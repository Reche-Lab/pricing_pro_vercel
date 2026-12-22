begin;

alter table commerce_order_shipments
  add column tracking_checked_at timestamptz,
  add column tracking_next_at timestamptz not null default now(),
  add column tracking_poll_error text;

create index commerce_shipping_tracking_due_idx on commerce_order_shipments(tracking_next_at)
  where status in ('purchased','label_ready','posted','exception','review');

commit;
