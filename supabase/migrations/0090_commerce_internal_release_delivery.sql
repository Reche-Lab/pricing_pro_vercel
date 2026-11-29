alter table commerce_artwork_proofs
  add column production_authorized_at timestamptz,
  add column production_authorized_by uuid references app_users(id),
  add column production_authorization_note text;

create table commerce_order_delivery_adjustments (
  tenant_id uuid not null references tenants(id) on delete cascade,
  order_id uuid not null,
  version integer not null default 1 check (version > 0),
  address jsonb not null,
  shipping_option jsonb not null,
  payer text not null check (payer in ('store','customer')),
  amount_cents integer not null check (amount_cents >= 0 and amount_cents <= 100000000),
  payment_status text not null check (payment_status in ('not_required','pending','paid')),
  payment_instructions text not null default '',
  note text not null,
  created_by uuid references app_users(id),
  paid_by uuid references app_users(id),
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id,order_id),
  foreign key (tenant_id,order_id) references commerce_orders(tenant_id,id) on delete cascade,
  check ((payer='store' and amount_cents=0 and payment_status='not_required') or
    (payer='customer' and amount_cents>0 and payment_status in ('pending','paid'))),
  check ((payment_status='paid') = (paid_at is not null))
);
create table commerce_order_delivery_quotes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  order_id uuid not null,
  address jsonb not null,
  options jsonb not null,
  adjustment_version integer not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now()+interval '15 minutes',
  foreign key (tenant_id,order_id) references commerce_orders(tenant_id,id) on delete cascade
);
create index commerce_order_delivery_quotes_order on commerce_order_delivery_quotes(tenant_id,order_id,created_at desc);
alter table commerce_order_delivery_adjustments enable row level security;
alter table commerce_order_delivery_quotes enable row level security;
revoke all on commerce_order_delivery_adjustments,commerce_order_delivery_quotes from public,anon,authenticated;
