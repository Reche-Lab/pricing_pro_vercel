create table if not exists commerce_engagement_events (
  tenant_id uuid not null references tenants(id) on delete cascade,
  event_id uuid not null,
  visit_id uuid not null,
  name text not null check (name in ('page_view','view_item','studio_open','studio_interaction','studio_artwork_used','price_simulation','shipping_quote_requested','shipping_quote','shipping_quote_failed')),
  product_id uuid references commerce_products(id) on delete set null,
  quantity integer check (quantity between 1 and 1000000),
  artwork_count integer check (artwork_count between 1 and 10),
  source text check (source in ('studio','product','checkout','quote')),
  interaction text check (interaction in ('text','background','layout','product','image','restore','quantity','artwork_count','quantity_table')),
  result text check (result in ('success','empty','error')),
  environment text not null default 'production' check (environment in ('production','test')),
  created_at timestamptz not null default now(),
  primary key (tenant_id,event_id)
);
create index if not exists commerce_engagement_period on commerce_engagement_events(tenant_id,created_at,name);
alter table commerce_engagement_events enable row level security;
revoke all on commerce_engagement_events from public,anon,authenticated;
