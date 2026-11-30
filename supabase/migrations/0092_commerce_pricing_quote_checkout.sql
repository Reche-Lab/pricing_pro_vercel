alter table commerce_buyer_quotes
  add column if not exists source_pricing_quote_id uuid references quotes(id) on delete set null;
create unique index if not exists commerce_buyer_quotes_pricing_source
  on commerce_buyer_quotes(tenant_id,customer_id,source_pricing_quote_id,request_hash)
  where source_pricing_quote_id is not null;

create table if not exists commerce_pricing_quote_carts (
  tenant_id uuid not null references tenants(id) on delete cascade,
  session_id uuid not null,
  buyer_quote_id uuid not null references commerce_buyer_quotes(id) on delete cascade,
  primary key(tenant_id,session_id),
  foreign key(tenant_id,session_id) references commerce_sessions(tenant_id,id) on delete cascade
);
alter table commerce_pricing_quote_carts enable row level security;
revoke all on commerce_pricing_quote_carts from public,anon,authenticated;

create or replace function clear_pricing_quote_cart_context() returns trigger language plpgsql as $$
begin
  if new.cart='[]'::jsonb or old.cart='[]'::jsonb then
    delete from commerce_pricing_quote_carts where tenant_id=new.tenant_id and session_id=new.id;
  end if;
  return new;
end;
$$;
drop trigger if exists clear_pricing_quote_cart_context on commerce_sessions;
create trigger clear_pricing_quote_cart_context after update of cart on commerce_sessions
  for each row execute function clear_pricing_quote_cart_context();

alter table commerce_orders add column if not exists source_pricing_quote_id uuid references quotes(id) on delete set null;
create unique index if not exists commerce_orders_pricing_source_active
  on commerce_orders(tenant_id,source_pricing_quote_id)
  where source_pricing_quote_id is not null and cancelled_at is null and deleted_at is null;
