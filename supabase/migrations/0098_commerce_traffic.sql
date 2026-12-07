-- Separate optional pseudonymous traffic from the anonymous business counters.
-- No existing store or visitor is opted in by this migration.
create table if not exists commerce_traffic_daily (
  tenant_id uuid not null references tenants(id) on delete cascade,
  day date not null,
  device text not null check(device in ('mobile','desktop','tablet','unknown')),
  page_views bigint not null default 0 check(page_views >= 0),
  consented_page_views bigint not null default 0 check(consented_page_views >= 0),
  primary key(tenant_id,day,device)
);
create table if not exists commerce_traffic_receipts (
  tenant_id uuid not null references tenants(id) on delete cascade,
  event_id uuid not null,
  name text not null,
  day date not null,
  device text not null,
  consented boolean not null default false,
  created_at timestamptz not null default now(),
  primary key(tenant_id,event_id)
);
create index if not exists idx_commerce_traffic_receipts_expiry on commerce_traffic_receipts(created_at);
create table if not exists commerce_traffic_browsers (
  tenant_id uuid not null references tenants(id) on delete cascade,
  browser_hash text not null,
  last_seen timestamptz not null default now(),
  session_id uuid not null default gen_random_uuid(),
  primary key(tenant_id,browser_hash)
);
create index if not exists idx_commerce_traffic_browsers_expiry on commerce_traffic_browsers(last_seen);
create table if not exists commerce_traffic_sessions (
  tenant_id uuid not null references tenants(id) on delete cascade,
  id uuid not null,
  device text not null,
  started_at timestamptz not null default now(),
  primary key(tenant_id,id)
);
create index if not exists idx_commerce_traffic_sessions_period on commerce_traffic_sessions(tenant_id,started_at);
create index if not exists idx_commerce_traffic_sessions_expiry on commerce_traffic_sessions(started_at);
create table if not exists commerce_traffic_browser_days (
  tenant_id uuid not null references tenants(id) on delete cascade,
  day date not null,
  browser_hash text not null,
  primary key(tenant_id,day,browser_hash)
);
create index if not exists idx_commerce_traffic_browser_days_expiry on commerce_traffic_browser_days(day);
create index if not exists idx_commerce_traffic_daily_expiry on commerce_traffic_daily(day);
alter table commerce_traffic_daily enable row level security;
alter table commerce_traffic_receipts enable row level security;
alter table commerce_traffic_browsers enable row level security;
alter table commerce_traffic_sessions enable row level security;
alter table commerce_traffic_browser_days enable row level security;
revoke all on commerce_traffic_daily,commerce_traffic_receipts,commerce_traffic_browsers,commerce_traffic_sessions,commerce_traffic_browser_days from public,anon,authenticated;
