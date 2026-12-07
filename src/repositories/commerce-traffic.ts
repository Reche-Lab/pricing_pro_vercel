import { createHmac } from "node:crypto";
import { getPool } from "@/lib/db/client";
import { engagementSchema, type EngagementEvent } from "@/domain/commerce/engagement";
import type { AnalyticsReportQuery } from "@/domain/commerce/analytics";
import { emptyTrafficReport, type CommerceTrafficReport, type TrafficDevice } from "@/domain/commerce/traffic";
import { recordCommerceEngagement } from "./commerce-engagement";

export async function recordCommerceTrafficEvent(tenantId: string, raw: EngagementEvent, device: TrafficDevice) {
  const event = engagementSchema.parse(raw);
  if (!event.eventId) return;
  const client = await getPool().connect();
  try {
    await client.query("begin");
    const store = (await client.query<{ traffic: boolean }>(`select coalesce((s.analytics_settings->>'trafficEnabled')='true',false) as traffic
      from commerce_stores s left join commerce_payment_connections p on p.tenant_id=s.tenant_id
      where s.tenant_id=$1 and s.enabled and s.status='published'
        and s.analytics_settings->>'internalEnabled'='true' and s.analytics_settings->>'privacyReviewed'='true'
        and coalesce(p.payment_environment,'production')='production'
        and ($2::uuid is null or exists(select 1 from commerce_products cp where cp.tenant_id=s.tenant_id and cp.id=$2::uuid and cp.active))`, [tenantId,event.productId ?? null])).rows[0];
    if (!store) { await client.query("commit"); return; }
    const inserted = await client.query(`insert into commerce_traffic_receipts(tenant_id,event_id,name,day,device)
      values($1,$2,$4,(now() at time zone 'America/Sao_Paulo')::date,$3) on conflict do nothing`, [tenantId,event.eventId,device,event.name]);
    // Lock a receipt so a consent update can enrich the same view without counting it twice.
    const receipt = (await client.query<{ day: string; device: TrafficDevice; consented: boolean; name: string }>(
      "select day::text,device,consented,name from commerce_traffic_receipts where tenant_id=$1 and event_id=$2 for update", [tenantId,event.eventId])).rows[0];
    if (receipt.name !== event.name) { await client.query("commit"); return; }
    if (inserted.rowCount) await recordCommerceEngagement(tenantId, event, client);
    let enriched = false;
    if (store.traffic && event.traffic?.consent && !receipt.consented) {
      const secret = process.env.AUTH_SECRET;
      if (!secret || secret.length < 32) throw new Error("Traffic measurement requires AUTH_SECRET.");
      const hash = createHmac("sha256", secret).update(`commerce-traffic:v1\0${tenantId}\0${event.traffic.browserId}`).digest("hex");
      // Serializes simultaneous tabs; the server, not the visitor, decides the 30-minute boundary.
      const browser = (await client.query<{ session_id: string }>(`insert into commerce_traffic_browsers(tenant_id,browser_hash) values($1,$2)
        on conflict(tenant_id,browser_hash) do update set
          session_id=case when commerce_traffic_browsers.last_seen<=now()-interval '30 minutes' then gen_random_uuid() else commerce_traffic_browsers.session_id end,
          last_seen=now() returning session_id`, [tenantId,hash])).rows[0];
      await client.query("insert into commerce_traffic_sessions(tenant_id,id,device) values($1,$2,$3) on conflict do nothing", [tenantId,browser.session_id,receipt.device]);
      await client.query("insert into commerce_traffic_browser_days(tenant_id,day,browser_hash) values($1,(now() at time zone 'America/Sao_Paulo')::date,$2) on conflict do nothing", [tenantId,hash]);
      await client.query("update commerce_traffic_receipts set consented=true where tenant_id=$1 and event_id=$2", [tenantId,event.eventId]);
      enriched = true;
    }
    // Always lock aggregates after browser state, including a late consent update.
    if (event.name === "page_view" && (inserted.rowCount || enriched)) await client.query(`
      insert into commerce_traffic_daily(tenant_id,day,device,page_views,consented_page_views) values($1,$2::date,$3,$4::int,$5::int)
      on conflict(tenant_id,day,device) do update set page_views=commerce_traffic_daily.page_views+excluded.page_views,
        consented_page_views=commerce_traffic_daily.consented_page_views+excluded.consented_page_views`, [tenantId,receipt.day,receipt.device,inserted.rowCount ? 1 : 0,enriched ? 1 : 0]);
    await client.query("commit");
  } catch (error) { await client.query("rollback"); throw error; }
  finally { client.release(); }
}

export async function purgeExpiredCommerceTraffic() {
  let removed = 0;
  for (const [table,column,cutoff] of [
    ["commerce_traffic_receipts","created_at","now()-interval '1 day'"],
    ["commerce_traffic_browsers","last_seen","now()-interval '90 days'"],
    ["commerce_traffic_sessions","started_at","date_trunc('day',now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo'-interval '89 days'"],
    ["commerce_traffic_browser_days","day","(now() at time zone 'America/Sao_Paulo')::date-89"],
    ["commerce_traffic_daily","day","(now() at time zone 'America/Sao_Paulo')::date-89"],
  ]) removed += (await getPool().query(`delete from ${table} where ctid in (select ctid from ${table} where ${column}<${cutoff} order by ${column} limit 1000)`)).rowCount ?? 0;
  return removed;
}

export async function commerceTrafficReport(tenantId: string, query: AnalyticsReportQuery): Promise<CommerceTrafficReport> {
  try {
    const result = await getPool().query<CommerceTrafficReport>(`with boundary as (
      select (now() at time zone 'America/Sao_Paulo')::date-($2::int-1) as start
    ), views as (
      select d.* from commerce_traffic_daily d,boundary b where tenant_id=$1 and day>=b.start and $3::text in ('production','all')
    ), sessions as (
      select s.*, (started_at at time zone 'America/Sao_Paulo')::date as day from commerce_traffic_sessions s,boundary b
      where tenant_id=$1 and started_at>=b.start::timestamp at time zone 'America/Sao_Paulo' and $3::text in ('production','all')
    ), browsers as (
      select d.* from commerce_traffic_browser_days d,boundary b where tenant_id=$1 and day>=b.start and $3::text in ('production','all')
    ), days as (
      select d::date as day from boundary b,generate_series(b.start,(now() at time zone 'America/Sao_Paulo')::date,interval '1 day') d
    ) select true as available,
      (select min(day)::text from commerce_traffic_daily where tenant_id=$1 and day>=(now() at time zone 'America/Sao_Paulo')::date-89) as since,
      jsonb_build_object('pageViews',coalesce((select sum(page_views) from views),0),
        'consentedPageViews',coalesce((select sum(consented_page_views) from views),0),
        'visits',(select count(*) from sessions),'browsers',(select count(distinct browser_hash) from browsers)) as summary,
      (select jsonb_agg(jsonb_build_object('day',d.day::text,'pageViews',coalesce((select sum(page_views) from views v where v.day=d.day),0),
        'visits',(select count(*) from sessions s where s.day=d.day),'browsers',(select count(*) from browsers b where b.day=d.day)) order by d.day) from days d) as daily,
      (select jsonb_agg(jsonb_build_object('device',device,'pageViews',coalesce((select sum(page_views) from views v where v.device=k.device),0),
        'visits',(select count(*) from sessions s where s.device=k.device))) from unnest(array['mobile','desktop','tablet','unknown']) k(device)) as devices`, [tenantId,Number(query.days),query.environment]);
    return result.rows[0] ?? emptyTrafficReport();
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "42P01") return emptyTrafficReport(false);
    throw error;
  }
}
