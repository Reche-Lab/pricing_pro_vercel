import { getPool } from "@/lib/db/client";
import { engagementSchema, emptyEngagementReport, type EngagementEvent, type CommerceEngagementReport } from "@/domain/commerce/engagement";
import type { AnalyticsReportQuery } from "@/domain/commerce/analytics";
import type { PoolClient } from "pg";

export async function recordCommerceEngagement(tenantId: string, raw: EngagementEvent, client?: PoolClient) {
  const event = engagementSchema.parse(raw);
  const db = client ?? getPool();
  const result = await db.query(`insert into commerce_engagement_daily(tenant_id,day,name,product_key,quantity,artwork_count,source,interaction,result)
    select $1,(now() at time zone 'America/Sao_Paulo')::date,$2,coalesce($3::uuid,'00000000-0000-0000-0000-000000000000'::uuid),$4::integer,$5::integer,$6,$7,$8
    from commerce_stores s left join commerce_payment_connections p on p.tenant_id=s.tenant_id
    where s.tenant_id=$1 and s.enabled and s.status='published'
      and s.analytics_settings->>'internalEnabled'='true' and s.analytics_settings->>'privacyReviewed'='true'
      and coalesce(p.payment_environment,'production')='production'
      and ($3::uuid is null or exists(select 1 from commerce_products cp where cp.tenant_id=s.tenant_id and cp.id=$3::uuid and cp.active))
    on conflict(tenant_id,day,name,product_key,quantity,artwork_count,source,interaction,result)
      do update set total=commerce_engagement_daily.total+1 returning day`,
  [tenantId, event.name, event.productId ?? null, event.quantity ?? 0, event.artworkCount ?? 0, event.source ?? "", event.interaction ?? "", event.result ?? ""]);
  // Bounded cleanup of aggregates as the same tenant receives new activity.
  if (result.rowCount) await db.query(`delete from commerce_engagement_daily where tenant_id=$1 and ctid in
    (select ctid from commerce_engagement_daily where tenant_id=$1 and day<(now() at time zone 'America/Sao_Paulo')::date-120 order by day limit 200)`, [tenantId]);
}

export async function commerceEngagementReport(tenantId: string, query: AnalyticsReportQuery): Promise<CommerceEngagementReport> {
  try {
    const row = (await getPool().query<CommerceEngagementReport>(`with events as (
      select * from commerce_engagement_daily where tenant_id=$1
        and day >= (now() at time zone 'America/Sao_Paulo')::date-($2::integer-1) and $3::text in ('production','all')
    ), daily as (
      select day::text as day,
        coalesce(sum(total) filter(where name='view_item'),0) as "productViews",coalesce(sum(total) filter(where name='studio_open'),0) as "studioOpens",
        coalesce(sum(total) filter(where name='price_simulation'),0) as "priceSimulations",coalesce(sum(total) filter(where name='shipping_quote_requested'),0) as "shippingRequests"
      from events group by day
    ), products as (
      select e.product_key as id,coalesce(left(cp.snapshot->>'name',120),'Produto removido') as name,
        coalesce(sum(e.total) filter(where e.name='view_item'),0) as views,
        coalesce(sum(e.total) filter(where e.name='price_simulation'),0) as simulations,
        coalesce(sum(e.total) filter(where e.name='shipping_quote_requested'),0) as "shippingRequests"
      from events e left join commerce_products cp on cp.tenant_id=$1 and cp.id=e.product_key
      where e.product_key<>'00000000-0000-0000-0000-000000000000'::uuid
      group by e.product_key,cp.snapshot->>'name' order by views desc,simulations desc,e.product_key limit 10
    ), quantities as (
      select quantity,sum(total) as simulations from events where name='price_simulation' and quantity>0 group by quantity order by simulations desc,quantity limit 8
    ), studio as (
      select interaction,sum(total) as count from events where name='studio_interaction' and interaction<>'' group by interaction order by count desc,interaction
    ), shipping as (
      select coalesce(nullif(source,''),'checkout') as source,coalesce(sum(total) filter(where name='shipping_quote_requested'),0) as requests,
        coalesce(sum(total) filter(where name='shipping_quote' and result='success'),0) as success,
        coalesce(sum(total) filter(where name='shipping_quote' and result='empty'),0) as empty,coalesce(sum(total) filter(where name='shipping_quote_failed'),0) as failed
      from events where name in ('shipping_quote_requested','shipping_quote','shipping_quote_failed') group by 1
    ) select true as available,(select min(day)::text from commerce_engagement_daily where tenant_id=$1) as since,
    (select jsonb_build_object('pageViews',coalesce(sum(total) filter(where name='page_view'),0),
      'productViews',coalesce(sum(total) filter(where name='view_item'),0),'studioOpens',coalesce(sum(total) filter(where name='studio_open'),0),
      'studioInteractions',coalesce(sum(total) filter(where name='studio_interaction'),0),'studioUsed',coalesce(sum(total) filter(where name='studio_artwork_used'),0),
      'priceSimulations',coalesce(sum(total) filter(where name='price_simulation'),0),'shippingRequests',coalesce(sum(total) filter(where name='shipping_quote_requested'),0),
      'shippingSuccess',coalesce(sum(total) filter(where name='shipping_quote' and result='success'),0),'shippingEmpty',coalesce(sum(total) filter(where name='shipping_quote' and result='empty'),0),
      'shippingFailed',coalesce(sum(total) filter(where name='shipping_quote_failed'),0)) from events) as summary,
    (select coalesce(jsonb_agg(to_jsonb(d) order by day),'[]') from daily d) as daily,
    (select coalesce(jsonb_agg(to_jsonb(p) order by views desc,simulations desc,id),'[]') from products p) as products,
    (select coalesce(jsonb_agg(to_jsonb(q) order by simulations desc,quantity),'[]') from quantities q) as quantities,
    (select coalesce(jsonb_agg(to_jsonb(s) order by count desc,interaction),'[]') from studio s) as studio,
    (select coalesce(jsonb_agg(to_jsonb(s) order by requests desc,source),'[]') from shipping s) as shipping`, [tenantId, Number(query.days), query.environment])).rows[0];
    return row ?? emptyEngagementReport();
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "42P01") return emptyEngagementReport(false);
    throw error;
  }
}
