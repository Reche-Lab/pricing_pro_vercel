begin;

create table if not exists commerce_engagement_daily (
  tenant_id uuid not null references tenants(id) on delete cascade,
  day date not null,
  name text not null check (name in ('page_view','view_item','studio_open','studio_interaction','studio_artwork_used','price_simulation','shipping_quote_requested','shipping_quote','shipping_quote_failed')),
  product_key uuid not null default '00000000-0000-0000-0000-000000000000',
  quantity integer not null default 0 check (quantity between 0 and 1000000),
  artwork_count integer not null default 0 check (artwork_count between 0 and 10),
  source text not null default '' check (source in ('','studio','product','checkout','quote')),
  interaction text not null default '' check (interaction in ('','text','background','layout','product','image','restore','quantity','artwork_count','quantity_table')),
  result text not null default '' check (result in ('','success','empty','error')),
  total bigint not null default 1 check (total > 0),
  primary key (tenant_id,day,name,product_key,quantity,artwork_count,source,interaction,result)
);
alter table commerce_engagement_daily enable row level security;
revoke all on commerce_engagement_daily from public,anon,authenticated;

-- Preserve counts, not the old visit/event identifiers or individual timestamps.
do $$begin
  if to_regclass('public.commerce_engagement_events') is not null then
    lock table commerce_engagement_events in access exclusive mode;
    insert into commerce_engagement_daily(tenant_id,day,name,product_key,quantity,artwork_count,source,interaction,result,total)
    select tenant_id,(created_at at time zone 'America/Sao_Paulo')::date,name,
      coalesce(product_id,'00000000-0000-0000-0000-000000000000'::uuid),coalesce(quantity,0),coalesce(artwork_count,0),
      coalesce(source,''),coalesce(interaction,''),coalesce(result,''),count(*)
    from commerce_engagement_events where environment='production'
    group by 1,2,3,4,5,6,7,8,9
    on conflict(tenant_id,day,name,product_key,quantity,artwork_count,source,interaction,result)
      do update set total=commerce_engagement_daily.total+excluded.total;
    drop table commerce_engagement_events;
  end if;
end$$;

update commerce_stores set analytics_settings=jsonb_set(analytics_settings,'{internalEnabled}',
  to_jsonb(coalesce(analytics_settings->>'enabled'='true' and analytics_settings->>'privacyReviewed'='true',false)))
where not (analytics_settings ? 'internalEnabled');

commit;
