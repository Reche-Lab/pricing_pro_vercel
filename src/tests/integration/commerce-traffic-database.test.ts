// @vitest-environment node
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { recordCommerceTrafficEvent, commerceTrafficReport, purgeExpiredCommerceTraffic } from "@/repositories/commerce-traffic";
import { commerceEngagementReport } from "@/repositories/commerce-engagement";
import type { EngagementEvent } from "@/domain/commerce/engagement";
const state = vi.hoisted(() => ({ pool: null as pg.Pool | null }));
vi.mock("@/lib/db/client", () => ({ getPool: () => { if (!state.pool) throw new Error("No isolated database"); return state.pool; } }));
const url = process.env.COMMERCE_TRAFFIC_TEST_DATABASE_URL;
const a = "00000000-0000-4000-8000-000000000001", b = "00000000-0000-4000-8000-000000000002";
const query = { days: "30" as const, environment: "production" as const };
const sql = (text: string, values: unknown[] = []) => state.pool!.query(text,values);
const migration = (file: string) => readFile(new URL(`../../../supabase/migrations/${file}`, import.meta.url),"utf8");
const event = (browserId?: string, eventId: string = randomUUID()): EngagementEvent => ({ name: "page_view", eventId, ...(browserId ? { traffic: { consent: true, browserId } } : {}) });
describe.skipIf(!url)("tenant traffic in isolated PostgreSQL", () => {
  beforeAll(async () => {
    const target = new URL(url!);
    if (target.hostname !== "127.0.0.1" || !target.pathname.startsWith("/commerce_traffic_test_")) throw new Error("Use a fresh localhost commerce_traffic_test_* database.");
    state.pool = new pg.Pool({ connectionString: url, max: 3 });
    vi.stubEnv("AUTH_SECRET","traffic-isolated-test-key-at-least-32-characters");
    await sql(`create table tenants(id uuid primary key);
      create table commerce_stores(tenant_id uuid primary key references tenants(id) on delete cascade,enabled boolean default true,status text default 'published',analytics_settings jsonb default '{"internalEnabled":true,"trafficEnabled":true,"privacyReviewed":true}');
      create table commerce_payment_connections(tenant_id uuid primary key references tenants(id) on delete cascade,payment_environment text default 'production');
      create table commerce_products(id uuid primary key,tenant_id uuid references tenants(id) on delete cascade,active boolean default true,snapshot jsonb);
      do $$begin if not exists(select from pg_roles where rolname='anon') then create role anon; end if;
      if not exists(select from pg_roles where rolname='authenticated') then create role authenticated; end if; end$$;`);
    await sql(await migration("0094_commerce_engagement_aggregates.sql")); await sql(await migration("0098_commerce_traffic.sql"));
  });
  beforeEach(async () => {
    await sql("delete from tenants where id in ($1,$2)",[a,b]);
    await sql("insert into tenants values($1),($2)",[a,b]); await sql("insert into commerce_stores(tenant_id) values($1),($2)",[a,b]);
    await sql("insert into commerce_payment_connections(tenant_id) values($1),($2)",[a,b]);
  });
  afterAll(async () => { await state.pool?.end(); state.pool = null; vi.unstubAllEnvs(); });
  it("deduplicates concurrent retries and counts simultaneous tabs as one visit", async () => {
    const browser = randomUUID(), repeated = event(browser);
    await Promise.all(Array.from({ length: 10 }, () => recordCommerceTrafficEvent(a,repeated,"mobile")));
    await Promise.all(Array.from({ length: 10 }, () => recordCommerceTrafficEvent(a,event(browser),"mobile")));
    const report = await commerceTrafficReport(a,query);
    expect(report.summary).toEqual({ pageViews: 11, consentedPageViews: 11, visits: 1, browsers: 1 });
    expect(report.devices.find(d => d.device === "mobile")).toMatchObject({ pageViews: 11, visits: 1 });
    expect((await commerceEngagementReport(a,query)).summary.pageViews).toBe(11);
  });
  it("keeps anonymous pages anonymous and enriches a receipt after consent without duplicating its page view", async () => {
    const original = event(); await recordCommerceTrafficEvent(a,original,"desktop");
    expect((await sql("select * from commerce_traffic_browsers")).rows).toHaveLength(0);
    expect((await commerceTrafficReport(a,query)).summary).toEqual({ pageViews: 1, consentedPageViews: 0, visits: 0, browsers: 0 });
    const approved = event(randomUUID(),original.eventId); await recordCommerceTrafficEvent(a,approved,"desktop"); await recordCommerceTrafficEvent(a,approved,"desktop");
    expect((await commerceTrafficReport(a,query)).summary).toEqual({ pageViews: 1, consentedPageViews: 1, visits: 1, browsers: 1 });
  });
  it("handles consent enrichment racing new page views without deadlocks or lost counts", async () => {
    const browser = randomUUID(), anonymous = Array.from({ length: 12 }, () => event());
    for (const item of anonymous) await recordCommerceTrafficEvent(a,item,"mobile");
    await Promise.all(anonymous.flatMap(item => [
      recordCommerceTrafficEvent(a,event(browser,item.eventId),"mobile"),
      recordCommerceTrafficEvent(a,event(browser),"mobile"),
    ]));
    expect((await commerceTrafficReport(a,query)).summary).toEqual({ pageViews: 24, consentedPageViews: 24, visits: 1, browsers: 1 });
  });
  it("starts a visit after 30 minutes, extends it on meaningful interactions and deduplicates browsers across days", async () => {
    const browser = randomUUID(); await recordCommerceTrafficEvent(a,event(browser),"tablet");
    await sql("update commerce_traffic_browsers set last_seen=now()-interval '29 minutes' where tenant_id=$1",[a]);
    await recordCommerceTrafficEvent(a,{ ...event(browser), name: "studio_open", source: "studio" },"tablet");
    expect((await commerceTrafficReport(a,query)).summary.visits).toBe(1);
    await sql("update commerce_traffic_browsers set last_seen=now()-interval '31 minutes' where tenant_id=$1",[a]);
    await recordCommerceTrafficEvent(a,event(browser),"tablet");
    await sql("insert into commerce_traffic_browser_days select tenant_id,day-1,browser_hash from commerce_traffic_browser_days where tenant_id=$1 on conflict do nothing",[a]);
    const report = await commerceTrafficReport(a,query);
    expect(report.summary).toMatchObject({ visits: 2, browsers: 1 }); expect(report.daily.reduce((sum,d) => sum+d.browsers,0)).toBe(2);
  });
  it("enforces tenant, product, optional activation, publication and payment environment boundaries", async () => {
    const browser = randomUUID(), same = event(browser);
    await recordCommerceTrafficEvent(a,same,"mobile"); await recordCommerceTrafficEvent(b,same,"desktop");
    expect((await commerceTrafficReport(b,query)).summary.visits).toBe(1);
    const hashes = (await sql("select browser_hash from commerce_traffic_browsers order by tenant_id")).rows;
    expect(hashes[0].browser_hash).not.toBe(hashes[1].browser_hash); expect(JSON.stringify(hashes)).not.toContain(browser);
    for (const update of ["update commerce_stores set enabled=false", "update commerce_stores set status='draft'", "update commerce_payment_connections set payment_environment='test'", "update commerce_stores set analytics_settings='{\"internalEnabled\":true,\"privacyReviewed\":false}'"]) {
      await sql(update+" where tenant_id=$1",[a]); await recordCommerceTrafficEvent(a,event(browser),"mobile");
      await sql("update commerce_stores set enabled=true,status='published',analytics_settings='{\"internalEnabled\":true,\"trafficEnabled\":true,\"privacyReviewed\":true}' where tenant_id=$1",[a]);
      await sql("update commerce_payment_connections set payment_environment='production' where tenant_id=$1",[a]);
    }
    await recordCommerceTrafficEvent(a,{ ...event(browser), name: "view_item", productId: randomUUID() },"mobile");
    expect((await commerceTrafficReport(a,query)).summary.pageViews).toBe(1);
    expect((await commerceTrafficReport(a,{ ...query,environment: "test" })).summary).toEqual({ pageViews: 0, consentedPageViews: 0, visits: 0, browsers: 0 });
    await sql("update commerce_stores set analytics_settings=analytics_settings-'trafficEnabled' where tenant_id=$1",[a]);
    await recordCommerceTrafficEvent(a,event(randomUUID()),"mobile");
    expect((await commerceTrafficReport(a,query)).summary).toMatchObject({ pageViews: 2, visits: 1, browsers: 1, consentedPageViews: 1 });
  });
  it("retains no raw identity or contact data, denies public reads and reapplies the migration safely", async () => {
    const browser = randomUUID(); await recordCommerceTrafficEvent(a,event(browser),"unknown");
    await sql(await migration("0098_commerce_traffic.sql"));
    const rows = (await sql("select * from commerce_traffic_browsers")).rows;
    expect(JSON.stringify(rows)).not.toContain(browser); for (const key of ["ip","email","user_agent","customer_id","browser_id"]) expect(rows[0]).not.toHaveProperty(key);
    const client = await state.pool!.connect();
    try { await client.query("set role authenticated"); await expect(client.query("select * from commerce_traffic_browsers")).rejects.toMatchObject({ code: "42501" }); }
    finally { await client.query("reset role"); client.release(); }
    expect((await commerceTrafficReport(a,query)).summary.visits).toBe(1);
  });
  it("removes expired records even for inactive tenants and excludes them before cleanup", async () => {
    await recordCommerceTrafficEvent(a,event(randomUUID()),"mobile");
    await sql("update commerce_traffic_receipts set created_at=now()-interval '2 days'");
    await sql("update commerce_traffic_browsers set last_seen=now()-interval '91 days'");
    await sql("update commerce_traffic_sessions set started_at=now()-interval '91 days'");
    await sql("update commerce_traffic_browser_days set day=day-91"); await sql("update commerce_traffic_daily set day=day-91");
    expect((await commerceTrafficReport(a,query)).summary).toEqual({ pageViews: 0, consentedPageViews: 0, visits: 0, browsers: 0 });
    expect(await purgeExpiredCommerceTraffic()).toBe(5); expect(await purgeExpiredCommerceTraffic()).toBe(0);
  });
});
