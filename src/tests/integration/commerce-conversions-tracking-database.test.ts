// @vitest-environment node
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getPool } from "@/lib/db/client";
import { recentBuyerPurchases, commerceAnalyticsReport } from "@/repositories/commerce-analytics";
import { getOrderWorkspace } from "@/repositories/commerce-orders";
import { processCommerceShippingTracking } from "@/services/commerce/shipping-tracking";
import { commerceShippingRequest } from "@/services/commerce/shipping-client";
vi.mock("@/services/commerce/shipping-client", () => ({ commerceShippingRequest: vi.fn() }));
const url = process.env.COMMERCE_TRACKING_TEST_DATABASE_URL;

describe.skipIf(!url)("confirmed conversions and shipment polling PostgreSQL contracts", () => {
  const schema = `conversion_tracking_${randomUUID().replaceAll("-", "")}`;
  let admin: pg.Client;
  beforeAll(async () => {
    if (!url || new URL(url).hostname !== "127.0.0.1" || !new URL(url).pathname.startsWith("/commerce_test_tracking_")) throw new Error("Dedicated local tracking test database required.");
    vi.stubEnv("COMMERCE_ENABLED", "true");
    admin = new pg.Client({ connectionString: url }); await admin.connect();
    await admin.query(`create schema ${schema}`);
    await admin.query("do $$ begin if not exists(select 1 from pg_roles where rolname='anon') then create role anon nologin; end if; if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if; end $$");
    globalThis.__pricingPool = new pg.Pool({ connectionString: url, options: `-c search_path=${schema}`, max: 3 });
    await getPool().query(`
      create table tenants(id uuid primary key,status text default 'active');
      create table app_users(id uuid primary key);
      create table commerce_stores(tenant_id uuid primary key,enabled boolean default true,analytics_settings jsonb default '{}');
      create table commerce_customers(id uuid,tenant_id uuid,email text);
      create table integration_connections(id uuid primary key,tenant_id uuid,provider text,status text,settings jsonb,credentials_encrypted text);
      create table commerce_orders(id uuid primary key,tenant_id uuid,customer_id uuid,snapshot jsonb,total_cents int,shipping_cents int,
        payment_status text default 'paid',payment_environment text default 'production',fulfillment_status text default 'production',provider text default 'manual',
        created_at timestamptz default now(),updated_at timestamptz default now(),cancelled_at timestamptz,deleted_at timestamptz,session_id uuid,cart_revision int,unique(tenant_id,id));
      create table commerce_buyer_quotes(tenant_id uuid,total_cents int,created_at timestamptz,environment text,session_id uuid,snapshot jsonb);
      create table commerce_sessions(id uuid,tenant_id uuid,customer_id uuid,cart jsonb,cart_intent text,cart_updated_at timestamptz,revision int,cart_environment text);
      create table commerce_order_events(id uuid primary key default gen_random_uuid(),tenant_id uuid,order_id uuid,type text,metadata jsonb,created_at timestamptz default now());
      create table commerce_order_reads(tenant_id uuid,order_id uuid,user_id uuid,seen_through timestamptz);
      create table commerce_artwork_proofs(tenant_id uuid,order_id uuid,line_id uuid,side text,prepared_path text,approved_at timestamptz,production_authorized_at timestamptz,published_at timestamptz,updated_at timestamptz);
    `);
    for (const file of ["0083_commerce_order_shipments.sql", "0100_commerce_shipping_generation.sql", "0107_commerce_shipping_tracking_poll.sql"]) await getPool().query(await readFile(`supabase/migrations/${file}`, "utf8"));
  });
  afterAll(async () => {
    await globalThis.__pricingPool?.end(); globalThis.__pricingPool = undefined;
    if (admin) { await admin.query(`drop schema if exists ${schema} cascade`); await admin.end(); }
    vi.unstubAllEnvs();
  });
  beforeEach(() => { vi.clearAllMocks(); });
  async function fixture(options: { status?: string; payment?: string; environment?: string; cancelled?: boolean; deleted?: boolean; enabled?: boolean; age?: number } = {}) {
    const db = getPool(), tenant = randomUUID(), buyer = randomUUID(), order = randomUUID(), shipment = randomUUID(), connection = randomUUID(), provider = randomUUID(), product = randomUUID(), line = randomUUID();
    await db.query("insert into tenants(id) values($1)", [tenant]);
    await db.query("insert into commerce_stores(tenant_id,enabled) values($1,$2)", [tenant, options.enabled ?? true]);
    await db.query("insert into integration_connections(id,tenant_id,provider,status,settings,credentials_encrypted) values($1,$2,'melhor_envio','connected','{}','mock-not-a-real-credential')", [connection, tenant]);
    const snapshot = { customer: { name: "Cliente", email: "private@example.test" }, billing: { document: "private-document" },
      items: [{ productId: product, name: "Botton", quantity: 2, totalCents: 2400, artworkName: "private-art" }],
      lines: [{ id: line, productId: product }], products: [{ id: product, personalized: false }], delivery: "delivery" };
    await db.query(`insert into commerce_orders(id,tenant_id,customer_id,snapshot,total_cents,shipping_cents,payment_status,payment_environment,cancelled_at,deleted_at,created_at)
      values($1,$2,$3,$4,3000,600,$5,$6,case when $7 then now() end,case when $8 then now() end,now()-$9::int*interval '1 day')`,
    [order, tenant, buyer, snapshot, options.payment ?? "paid", options.environment ?? "production", options.cancelled ?? false, options.deleted ?? false, options.age ?? 0]);
    await db.query("insert into commerce_order_shipments(id,tenant_id,order_id,connection_id,service_code,service_name,status,quoted_cents,snapshot) values($1,$2,$3,$4,'1','SEDEX',$5,600,$6)", [shipment, tenant, order, connection, options.status ?? "label_ready", { carrier: { volumes: [{}] } }]);
    await db.query("insert into commerce_order_shipment_parcels(id,tenant_id,shipment_id,parcel_index,provider_id,status,snapshot) values($1,$2,$3,0,$4,'label_ready','{}')", [randomUUID(), tenant, shipment, provider]);
    return { tenant, buyer, order, shipment, provider };
  }
  async function dueOnly(f: Awaited<ReturnType<typeof fixture>>) {
    await getPool().query("update commerce_order_shipments set tracking_next_at=now()+interval '1 day' where id<>$1", [f.shipment]);
    await getPool().query("update commerce_order_shipments set tracking_next_at=now()-interval '1 minute' where id=$1", [f.shipment]);
  }
  it("exports only actual paid recent purchases scoped to the authenticated buyer and tenant", async () => {
    const f = await fixture(), other = await fixture();
    expect(await recentBuyerPurchases(f.tenant, other.buyer)).toEqual([]);
    expect(await recentBuyerPurchases(other.tenant, f.buyer)).toEqual([]);
    const rows = await recentBuyerPurchases(f.tenant, f.buyer);
    expect(rows).toHaveLength(1); expect(rows[0]).toMatchObject({ id: f.order, total_cents: 3000, shipping_cents: 600 });
    expect(JSON.stringify(rows)).not.toMatch(/private|billing|artworkName|customer/);
  });
  it("distinguishes purchase conversions from retained financial receipts and includes closed orders in the denominator", async () => {
    const f = await fixture();
    for (const [payment, environment, closed, deleted] of [["paid", "production", true, false], ["pending", "production", true, false], ["refunded", "production", false, false], ["pending", "production", false, false], ["paid", "test", false, false], ["paid", "production", false, true]]) {
      await getPool().query(`insert into commerce_orders(id,tenant_id,customer_id,snapshot,total_cents,shipping_cents,payment_status,payment_environment,cancelled_at,deleted_at)
        select gen_random_uuid(),tenant_id,customer_id,snapshot,total_cents,shipping_cents,$2,$3,case when $4 then now() end,case when $5 then now() end from commerce_orders where id=$1`, [f.order, payment, environment, closed, deleted]);
    }
    const report = await commerceAnalyticsReport(f.tenant, { days: "7", environment: "production" });
    expect(report.summary).toMatchObject({ conversions: 1, conversionOrders: 5, paidOrders: 2, paidCents: 6000 });
  });
  it.each([{ payment: "pending" }, { payment: "refunded" }, { environment: "test" }, { cancelled: true }, { deleted: true }, { age: 30 }])("does not export ineligible purchases: %j", async options => {
    const f = await fixture(options); expect(await recentBuyerPurchases(f.tenant, f.buyer)).toEqual([]);
  });
  it("recovers a newly confirmed delayed payment without replaying old paid history", async () => {
    const f = await fixture({ age: 30 });
    await getPool().query("insert into commerce_order_events(tenant_id,order_id,type) values($1,$2,'payment.paid')", [f.tenant, f.order]);
    expect(await recentBuyerPurchases(f.tenant, f.buyer)).toHaveLength(1);
  });
  it("automatically persists posting and delivery, updates fulfillment and exposes a tenant-scoped list badge", async () => {
    const f = await fixture(); await dueOnly(f);
    vi.mocked(commerceShippingRequest).mockResolvedValue({ [f.provider]: { id: f.provider, status: "posted", posted_at: "2026-12-22T12:00:00Z", tracking: "TRACK123" } });
    expect(await processCommerceShippingTracking()).toBe(1);
    const row = (await getPool().query("select fulfillment_status from commerce_orders where id=$1", [f.order])).rows[0];
    expect(row.fulfillment_status).toBe("shipped");
    const workspace = await getOrderWorkspace(f.tenant, randomUUID());
    expect(workspace.orders).toHaveLength(1);
    expect(workspace.orders[0].shipping).toMatchObject({ status: "posted", serviceName: "SEDEX", syncError: false });
    expect(workspace.orders[0].shipping?.checkedAt).toBeTruthy();
    await dueOnly(f);
    vi.mocked(commerceShippingRequest).mockResolvedValue({ [f.provider]: { id: f.provider, status: "delivered", delivered_at: "2026-12-22T16:00:00Z" } });
    await processCommerceShippingTracking();
    expect((await getPool().query("select fulfillment_status from commerce_orders where id=$1", [f.order])).rows[0].fulfillment_status).toBe("completed");
  });
  it("keeps the last carrier state on failure and persists a generic retry notice", async () => {
    const f = await fixture({ status: "posted" }); await dueOnly(f);
    vi.mocked(commerceShippingRequest).mockRejectedValue(new Error("private-provider-response"));
    await processCommerceShippingTracking();
    const row = (await getPool().query("select status,tracking_poll_error,tracking_next_at>now() as retry from commerce_order_shipments where id=$1", [f.shipment])).rows[0];
    expect(row).toEqual({ status: "posted", tracking_poll_error: "tracking_unavailable", retry: true });
    const workspace = await getOrderWorkspace(f.tenant, randomUUID()); expect(workspace.orders[0].shipping?.syncError).toBe(true);
  });
  it.each([{ payment: "pending" }, { environment: "test" }, { cancelled: true }, { deleted: true }, { enabled: false }, { status: "delivered" }, { status: "cancelled" }])("does not call the carrier for ineligible jobs: %j", async options => {
    const f = await fixture(options); await dueOnly(f);
    expect(await processCommerceShippingTracking()).toBe(0); expect(commerceShippingRequest).not.toHaveBeenCalled();
  });
  it("atomically claims work so overlapping runs do not poll the same shipment twice", async () => {
    const f = await fixture(); await dueOnly(f);
    vi.mocked(commerceShippingRequest).mockResolvedValue({ [f.provider]: { id: f.provider, status: "generated" } });
    // Concurrent service runs intentionally exercise PostgreSQL's SKIP LOCKED claim.
    const first = processCommerceShippingTracking(), second = processCommerceShippingTracking();
    expect(await first + await second).toBe(1); expect(commerceShippingRequest).toHaveBeenCalledTimes(1);
  });
});
