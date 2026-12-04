// @vitest-environment node
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { recordCommerceEngagement, commerceEngagementReport } from "@/repositories/commerce-engagement";
import type { EngagementEvent } from "@/domain/commerce/engagement";
const state = vi.hoisted(() => ({ pool: null as pg.Pool | null }));
vi.mock("@/lib/db/client", () => ({ getPool: () => { if (!state.pool) throw new Error("No isolated database"); return state.pool; } }));
const url = process.env.COMMERCE_ENGAGEMENT_TEST_DATABASE_URL;
const a = "00000000-0000-4000-8000-000000000001", b = "00000000-0000-4000-8000-000000000002";
const product = "00000000-0000-4000-8000-000000000003", foreignProduct = "00000000-0000-4000-8000-000000000004";
const migration = () => readFile(new URL("../../../supabase/migrations/0094_commerce_engagement_aggregates.sql", import.meta.url), "utf8");
const legacy = () => readFile(new URL("../../../supabase/migrations/0093_commerce_engagement.sql", import.meta.url), "utf8");
const query = { days: "30" as const, environment: "production" as const };
const sql = (text: string, values: unknown[] = []) => state.pool!.query(text, values);
function event(name: EngagementEvent["name"], fields: Partial<EngagementEvent> = {}): EngagementEvent { return { name, ...fields }; }
describe.skipIf(!url)("aggregate-only engagement in isolated PostgreSQL", () => {
  beforeAll(async () => {
    const target = new URL(url!);
    if (target.hostname !== "127.0.0.1" || !target.pathname.startsWith("/commerce_engagement_test_")) throw new Error("Use a fresh localhost commerce_engagement_test_* database.");
    state.pool = new pg.Pool({ connectionString: url, max: 2 });
    await sql(`create table tenants(id uuid primary key);
      create table commerce_stores(tenant_id uuid primary key,enabled boolean default true,status text default 'published',analytics_settings jsonb default '{"enabled":false,"internalEnabled":true,"privacyReviewed":true}');
      create table commerce_payment_connections(tenant_id uuid primary key,payment_environment text default 'production');
      create table commerce_products(id uuid primary key,tenant_id uuid,active boolean default true,snapshot jsonb);
      do $$begin if not exists(select from pg_roles where rolname='anon') then create role anon; end if;
      if not exists(select from pg_roles where rolname='authenticated') then create role authenticated; end if; end$$;`);
    await sql(await legacy()); await sql(await migration());
  });
  beforeEach(async () => {
    await sql("truncate tenants,commerce_stores,commerce_payment_connections,commerce_products cascade");
    await sql("insert into tenants values($1),($2)", [a,b]); await sql("insert into commerce_stores(tenant_id) values($1),($2)", [a,b]);
    await sql("insert into commerce_payment_connections(tenant_id) values($1),($2)", [a,b]);
    await sql("insert into commerce_products(id,tenant_id,snapshot) values($1,$2,'{\"name\":\"Botton 3,5 cm\"}'),($3,$4,'{\"name\":\"Other tenant\"}')", [product,a,foreignProduct,b]);
  });
  afterAll(async () => { await state.pool?.end(); state.pool = null; });
  it("increments a daily counter atomically without individual records and rejects cross-tenant/inactive products", async () => {
    await Promise.all(Array.from({ length: 20 }, () => recordCommerceEngagement(a,event("view_item", { productId: product }))));
    await recordCommerceEngagement(a,event("view_item", { productId: foreignProduct }));
    await sql("update commerce_products set active=false where id=$1", [product]); await recordCommerceEngagement(a,event("view_item", { productId: product }));
    const rows = (await sql("select * from commerce_engagement_daily")).rows; expect(rows).toHaveLength(1); expect(Number(rows[0].total)).toBe(20);
    for (const key of ["visit_id", "event_id", "created_at"]) expect(rows[0]).not.toHaveProperty(key);
    expect((await commerceEngagementReport(a,query)).summary.productViews).toBe(20); expect((await commerceEngagementReport(b,query)).summary.productViews).toBe(0);
  });
  it("works with GA4 off but refuses test mode, private/disabled stores and missing internal activation/review", async () => {
    await recordCommerceEngagement(a,event("page_view")); expect((await commerceEngagementReport(a,query)).summary.pageViews).toBe(1);
    for (const update of ["update commerce_payment_connections set payment_environment='test'", "update commerce_stores set status='draft'", "update commerce_stores set enabled=false", "update commerce_stores set analytics_settings='{\"internalEnabled\":true,\"privacyReviewed\":false}'", "update commerce_stores set analytics_settings='{\"enabled\":true,\"internalEnabled\":false,\"privacyReviewed\":true}'"]) {
      await sql(update); await recordCommerceEngagement(a,event("page_view"));
      await sql("update commerce_payment_connections set payment_environment='production'"); await sql("update commerce_stores set status='published',enabled=true,analytics_settings='{\"enabled\":false,\"internalEnabled\":true,\"privacyReviewed\":true}'");
    }
    expect((await commerceEngagementReport(a,query)).summary.pageViews).toBe(1);
    await expect(recordCommerceEngagement(a,{ ...event("page_view"), visitId: a } as never)).rejects.toThrow();
  });
  it("reports totals, quantities and freight outcomes with Brasília calendar days, not unique people", async () => {
    await recordCommerceEngagement(a,event("page_view")); await recordCommerceEngagement(a,event("view_item", { productId: product }));
    await recordCommerceEngagement(a,event("studio_open", { source: "studio" })); await recordCommerceEngagement(a,event("studio_interaction", { source: "studio", interaction: "background" }));
    await recordCommerceEngagement(a,event("studio_artwork_used", { productId: product, source: "studio" }));
    for (const quantity of [50,50,100]) await recordCommerceEngagement(a,event("price_simulation", { productId: product, quantity, artworkCount: 1 }));
    for (const source of ["product", "checkout", "quote"] as const) await recordCommerceEngagement(a,event("shipping_quote_requested", { source, ...(source === "product" ? { productId: product } : {}) }));
    await recordCommerceEngagement(a,event("shipping_quote", { source: "product", result: "success" })); await recordCommerceEngagement(a,event("shipping_quote", { source: "quote", result: "empty" })); await recordCommerceEngagement(a,event("shipping_quote_failed", { source: "checkout", result: "error" })); await recordCommerceEngagement(b,event("page_view"));
    const report = await commerceEngagementReport(a,query);
    expect(report.since).toMatch(/^\d{4}-\d{2}-\d{2}$/); expect(report.summary).not.toHaveProperty("visits");
    expect(report.summary).toMatchObject({ pageViews: 1, productViews: 1, studioOpens: 1, studioInteractions: 1, studioUsed: 1, priceSimulations: 3, shippingRequests: 3, shippingSuccess: 1, shippingEmpty: 1, shippingFailed: 1 });
    expect(report.products).toEqual([{ id: product, name: "Botton 3,5 cm", views: 1, simulations: 3, shippingRequests: 1 }]); expect(report.quantities[0]).toEqual({ quantity: 50, simulations: 2 });
    expect(report.daily).toHaveLength(1); expect(report.daily[0].day).toBe(new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }));
    expect(report.shipping.find(item => item.source === "checkout")).toMatchObject({ requests: 1, failed: 1 }); expect((await commerceEngagementReport(a, { ...query, environment: "test" })).summary.pageViews).toBe(0);
  });
  it("converts historical events once, discards visitor identifiers, preserves explicit settings and survives reapplication", async () => {
    await recordCommerceEngagement(a,event("view_item", { productId: product })); await sql(await legacy());
    for (let i=0;i<2;i++) await sql("insert into commerce_engagement_events(tenant_id,event_id,visit_id,name,product_id) values($1,$2,$3,'view_item',$4)", [a,randomUUID(),randomUUID(),product]);
    await sql("update commerce_stores set analytics_settings='{\"enabled\":true,\"privacyReviewed\":true}' where tenant_id=$1",[a]);
    await sql("update commerce_stores set analytics_settings='{\"enabled\":true,\"privacyReviewed\":true,\"internalEnabled\":false}' where tenant_id=$1",[b]);
    await sql(await migration()); await sql(await migration());
    expect((await commerceEngagementReport(a,query)).summary.productViews).toBe(3); expect((await sql("select to_regclass('commerce_engagement_events') as old")).rows[0].old).toBeNull();
    expect((await sql("select analytics_settings->>'internalEnabled' as enabled from commerce_stores where tenant_id=$1",[a])).rows[0].enabled).toBe("true");
    expect((await sql("select analytics_settings->>'internalEnabled' as enabled from commerce_stores where tenant_id=$1",[b])).rows[0].enabled).toBe("false");
  });
  it("denies public raw access and prunes only older aggregates belonging to the current tenant", async () => {
    await recordCommerceEngagement(a,event("page_view")); await recordCommerceEngagement(b,event("page_view")); await sql("update commerce_engagement_daily set day=day-121"); await recordCommerceEngagement(a,event("page_view"));
    expect((await sql("select tenant_id from commerce_engagement_daily where day<(now() at time zone 'America/Sao_Paulo')::date-120")).rows).toEqual([{ tenant_id: b }]);
    const client = await state.pool!.connect();
    try { await client.query("set role authenticated"); await expect(client.query("select * from commerce_engagement_daily")).rejects.toMatchObject({ code: "42501" }); } finally { await client.query("reset role"); client.release(); }
  });
});
