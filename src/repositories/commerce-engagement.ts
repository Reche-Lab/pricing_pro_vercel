import { getPool } from "@/lib/db/client";
import { engagementSchema, emptyEngagementReport, type EngagementEvent, type CommerceEngagementReport } from "@/domain/commerce/engagement";
import type { AnalyticsReportQuery } from "@/domain/commerce/analytics";

export async function recordCommerceEngagement(tenantId: string, raw: EngagementEvent) {
  const event = engagementSchema.parse(raw);
  const result = await getPool().query(`insert into commerce_engagement_events(tenant_id,event_id,visit_id,name,product_id,quantity,artwork_count,source,interaction,result)
    select $1,$2,$3,$4,$5::uuid,$6::integer,$7::integer,$8,$9,$10 from commerce_stores s
    left join commerce_payment_connections p on p.tenant_id=s.tenant_id
    where s.tenant_id=$1 and s.enabled and s.status='published'
      and s.analytics_settings->>'enabled'='true' and s.analytics_settings->>'privacyReviewed'='true'
      and coalesce(p.payment_environment,'production')='production'
      and ($5::uuid is null or exists(select 1 from commerce_products cp where cp.tenant_id=s.tenant_id and cp.id=$5::uuid and cp.active))
    on conflict(tenant_id,event_id) do nothing returning event_id`,
  [tenantId, event.eventId, event.visitId, event.name, event.productId ?? null, event.quantity ?? null, event.artworkCount ?? null, event.source ?? null, event.interaction ?? null, event.result ?? null]);
  // Remove older events in bounded batches as this tenant receives new activity.
  if (result.rowCount) await getPool().query(`delete from commerce_engagement_events where tenant_id=$1 and event_id in
    (select event_id from commerce_engagement_events where tenant_id=$1 and created_at<now()-interval '120 days' order by created_at limit 200)`, [tenantId]);
}

export async function commerceEngagementReport(tenantId: string, query: AnalyticsReportQuery): Promise<CommerceEngagementReport> {
  try {
    const row = (await getPool().query<CommerceEngagementReport>(`with events as (
      select * from commerce_engagement_events where tenant_id=$1
        and created_at >= date_trunc('day',now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo'-(($2::integer-1)*interval '1 day')
        and ($3::text='all' or environment=$3::text)
    ), daily as (
      select to_char(created_at at time zone 'America/Sao_Paulo','YYYY-MM-DD') as day,
        count(*) filter(where name='view_item') as "productViews",count(*) filter(where name='studio_open') as "studioOpens",
        count(*) filter(where name='price_simulation') as "priceSimulations",count(*) filter(where name='shipping_quote_requested') as "shippingRequests"
      from events group by 1
    ), products as (
      select e.product_id as id,coalesce(left(cp.snapshot->>'name',120),'Produto') as name,count(*) filter(where e.name='view_item') as views,
        count(distinct visit_id) filter(where e.name='view_item') as visits,count(*) filter(where e.name='price_simulation') as simulations,
        count(*) filter(where e.name='shipping_quote_requested') as "shippingRequests"
      from events e join commerce_products cp on cp.tenant_id=$1 and cp.id=e.product_id
      group by e.product_id,cp.snapshot->>'name' order by views desc,simulations desc,e.product_id limit 10
    ), quantities as (
      select quantity,count(*) as simulations from events where name='price_simulation' and quantity is not null group by quantity order by simulations desc,quantity limit 8
    ), studio as (
      select interaction,count(*) as count from events where name='studio_interaction' and interaction is not null group by interaction order by count desc,interaction
    ), shipping as (
      select coalesce(source,'checkout') as source,count(*) filter(where name='shipping_quote_requested') as requests,
        count(*) filter(where name='shipping_quote' and result='success') as success,
        count(*) filter(where name='shipping_quote' and result='empty') as empty,count(*) filter(where name='shipping_quote_failed') as failed
      from events where name in ('shipping_quote_requested','shipping_quote','shipping_quote_failed') group by source
    ) select true as available,(select to_jsonb(min(created_at)) from commerce_engagement_events where tenant_id=$1) as since,
    (select jsonb_build_object('visits',count(distinct visit_id),'pageViews',count(*) filter(where name='page_view'),
      'productViews',count(*) filter(where name='view_item'),'studioOpens',count(*) filter(where name='studio_open'),
      'studioVisits',count(distinct visit_id) filter(where name='studio_open'),'studioInteractions',count(*) filter(where name='studio_interaction'),
      'studioUsed',count(*) filter(where name='studio_artwork_used'),'priceSimulations',count(*) filter(where name='price_simulation'),
      'simulationVisits',count(distinct visit_id) filter(where name='price_simulation'),'shippingRequests',count(*) filter(where name='shipping_quote_requested'),
      'shippingSuccess',count(*) filter(where name='shipping_quote' and result='success'),'shippingEmpty',count(*) filter(where name='shipping_quote' and result='empty'),
      'shippingFailed',count(*) filter(where name='shipping_quote_failed')) from events) as summary,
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
