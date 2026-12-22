// @vitest-environment node
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getPool } from "@/lib/db/client";
import { getCommerceStore } from "@/repositories/commerce";
import { processCommerceOrderNotifications } from "@/services/commerce/order-notifications";
import { sendStoreEmail } from "@/services/email/store-email";
vi.mock("@/services/email/store-email", () => ({ sendStoreEmail: vi.fn() }));
const url = process.env.SALE_ALERT_TEST_DATABASE_URL;
describe.skipIf(!url)("paid sale alert PostgreSQL contracts", () => {
  const schema = `sale_alert_${randomUUID().replaceAll("-", "")}`;
  let admin: pg.Client;
  beforeAll(async () => {
    if (!url || new URL(url).hostname !== "127.0.0.1" || !new URL(url).pathname.startsWith("/commerce_test_sale_alert_")) throw new Error("Dedicated local sale-alert database required.");
    vi.stubEnv("COMMERCE_ENABLED", "true"); vi.stubEnv("APP_URL", "https://panel.example.test"); vi.stubEnv("COMMERCE_CUSTOM_DOMAINS", "");
    admin = new pg.Client({ connectionString: url }); await admin.connect(); await admin.query(`create schema ${schema}`);
    globalThis.__pricingPool = new pg.Pool({ connectionString: url, options: `-c search_path=${schema}`, max: 3 });
    await getPool().query(`
      create function current_user_is_super_admin() returns boolean language sql as 'select true';
      create function current_tenant_id() returns uuid language sql as 'select null::uuid';
      create function current_user_has_permission(text) returns boolean language sql as 'select true';
      create function commerce_nfc_entitled(uuid) returns boolean language sql as 'select true';
      create table tenants(id uuid primary key,slug text,status text default 'active',name text,production_settings jsonb default '{}',company_document text,company_phone text,address_line text,address_number text,address_complement text,district text,city text,state text,postal_code text);
      create table commerce_stores(tenant_id uuid primary key,enabled boolean default true,status text default 'published',settings jsonb,platform_id uuid,revision int default 1,updated_at timestamptz default now(),art_library_enabled boolean default false,analytics_settings jsonb default '{}');
      create table commerce_customers(id uuid primary key,tenant_id uuid,name text,email text);
      create table commerce_orders(id uuid primary key,tenant_id uuid,customer_id uuid,snapshot jsonb,subtotal_cents int,shipping_cents int,total_cents int,payment_environment text default 'production',payment_status text default 'pending',fulfillment_status text default 'received',created_at timestamptz default now(),cancelled_at timestamptz,deleted_at timestamptz,unique(tenant_id,id));
      create table commerce_order_events(id uuid primary key default gen_random_uuid(),tenant_id uuid,order_id uuid,type text,metadata jsonb);
      create table commerce_artwork_proofs(tenant_id uuid,order_id uuid,line_id uuid,side text,revision int,prepared_path text,published_at timestamptz,reviewed_at timestamptz,approved_at timestamptz,production_authorized_at timestamptz);
      create table commerce_order_shipments(id uuid,tenant_id uuid,order_id uuid,status text,service_name text,tracking_code text,tracking_url text);
      create table commerce_order_shipment_parcels(tenant_id uuid,shipment_id uuid,parcel_index int,tracking_code text,tracking_url text);
      create table commerce_olist_orders(tenant_id uuid,order_id uuid,invoice_id text,invoice_number text,invoice_series text,invoice_status int,invoice_link text);
      create table commerce_order_delivery_adjustments(tenant_id uuid,order_id uuid,address jsonb);
      create table commerce_payment_connections(tenant_id uuid,payment_environment text);
      create table tenant_nfc_contracts(tenant_id uuid,policy jsonb);
    `);
    for (const file of ["0084_commerce_order_notifications.sql", "0101_commerce_invoice_email.sql", "0106_commerce_sale_alert.sql"]) {
      const sql = await readFile(`supabase/migrations/${file}`, "utf8");
      await getPool().query(sql.replaceAll("set search_path=public", `set search_path=${schema}`));
    }
  });
  afterAll(async () => {
    await globalThis.__pricingPool?.end(); globalThis.__pricingPool = undefined;
    if (admin) { await admin.query(`drop schema if exists ${schema} cascade`); await admin.end(); }
    vi.unstubAllEnvs();
  });
  beforeEach(() => { vi.clearAllMocks(); vi.mocked(sendStoreEmail).mockResolvedValue({ sent: true, provider: "smtp", message: "mock SMTP; no real email" }); });
  async function fixture(options: { payment?: string; email?: string; environment?: string; cancelled?: boolean; deleted?: boolean; enabled?: boolean } = {}) {
    const db = getPool(), tenant = randomUUID(), order = randomUUID(), customer = randomUUID(), line = randomUUID(), product = randomUUID(), slug = `sale-${randomUUID()}`;
    await db.query("insert into tenants(id,slug,name) values($1,$2,'Ground Shop')", [tenant, slug]);
    await db.query("insert into commerce_stores(tenant_id,enabled,settings) values($1,$2,$3)", [tenant, options.enabled ?? true, { name: "Ground Shop", contactEmail: "contact@example.test", saleAlertEmail: options.email ?? "sales@example.test", accent: "#047857" }]);
    await db.query("insert into commerce_customers(id,tenant_id,name,email) values($1,$2,'Ana','buyer@example.test')", [customer, tenant]);
    const snapshot = {
      items: [{ name: "Botton", quantity: 50, unitCents: 300, totalCents: 15000 }],
      lines: [{ id: line, productId: product, artworkId: randomUUID(), preparation: "customer", quantity: 50 }], products: [{ id: product, name: "Botton", personalized: true }],
      delivery: "delivery", address: { name: "Ana", street: "Rua privada", number: "1", district: "Centro", city: "São Paulo", state: "SP", postalCode: "01001000" },
      production: { productionDays: 3, transportDays: 2, deliveryDate: "2026-12-31" },
    };
    await db.query(`insert into commerce_orders(id,tenant_id,customer_id,snapshot,subtotal_cents,shipping_cents,total_cents,payment_status,payment_environment,cancelled_at,deleted_at)
      values($1,$2,$3,$4,15000,2000,17000,$5,$6,case when $7 then now() end,case when $8 then now() end)`, [order, tenant, customer, snapshot, options.payment ?? "pending", options.environment ?? "production", options.cancelled ?? false, options.deleted ?? false]);
    await db.query("insert into commerce_artwork_proofs(tenant_id,order_id,line_id,side,revision,prepared_path,approved_at) values($1,$2,$3,'front',1,'prepared.png',now())", [tenant, order, line]);
    return { tenant, order, slug };
  }
  async function count(f: { tenant: string; order: string }) {
    return (await getPool().query("select * from commerce_order_notifications where tenant_id=$1 and order_id=$2 and event_type='sale.paid'", [f.tenant, f.order])).rows;
  }
  it("queues one separate merchant notification per paid sale and leaves buyer messages intact", async () => {
    const f = await fixture(); expect(await count(f)).toHaveLength(0);
    await getPool().query("update commerce_orders set payment_status='paid' where id=$1", [f.order]);
    await getPool().query("update commerce_orders set payment_status='paid',snapshot=snapshot || '{\"note\":\"unchanged sale\"}'::jsonb where id=$1", [f.order]);
    expect(await count(f)).toHaveLength(1);
    expect(await processCommerceOrderNotifications(f.tenant, 5, f.order)).toBe(3);
    const mails = vi.mocked(sendStoreEmail).mock.calls.map(([, mail]) => mail);
    expect(mails.filter(mail => mail.to === "buyer@example.test")).toHaveLength(2);
    const alerts = mails.filter(mail => mail.to === "sales@example.test"); expect(alerts).toHaveLength(1);
    expect(alerts[0].text).toContain("50 unidades"); expect(alerts[0].text).toContain("R$ 170,00"); expect(alerts[0].text).toContain("São Paulo/SP");
    expect(alerts[0].text).toContain("Todas as artes já foram aprovadas pelo cliente"); expect(alerts[0].text).not.toContain("Rua privada");
    expect((await count(f))[0].status).toBe("sent");
    expect(await processCommerceOrderNotifications(f.tenant, 5, f.order)).toBe(0);
  });
  it.each([{ payment: "paid" }, { payment: "paid", environment: "test" }, { payment: "paid", email: "" }, { payment: "paid", cancelled: true }, { payment: "paid", deleted: true }, { payment: "paid", enabled: false }])("only queues eligible paid inserts: %j", async options => {
    const f = await fixture(options); expect(await count(f)).toHaveLength(Object.keys(options).length === 1 ? 1 : 0);
  });
  it("does not backfill paid orders when the email setting is enabled or duplicate after payment callbacks", async () => {
    const f = await fixture({ payment: "paid", email: "" });
    await getPool().query("update commerce_stores set settings=settings || '{\"saleAlertEmail\":\"sales@example.test\"}'::jsonb where tenant_id=$1", [f.tenant]);
    await getPool().query("update commerce_orders set payment_status='paid' where id=$1", [f.order]); expect(await count(f)).toHaveLength(0);
    await getPool().query("update commerce_orders set payment_status='refunded' where id=$1", [f.order]);
    await getPool().query("update commerce_orders set payment_status='paid' where id=$1", [f.order]); expect(await count(f)).toHaveLength(1);
    await getPool().query("update commerce_orders set payment_status='refunded' where id=$1", [f.order]);
    await getPool().query("update commerce_orders set payment_status='paid' where id=$1", [f.order]); expect(await count(f)).toHaveLength(1);
  });
  it("rolls the outbox back with the payment transaction and enforces tenant scoping", async () => {
    const f = await fixture(), other = await fixture({ payment: "paid" });
    const client = await getPool().connect();
    try { await client.query("begin"); await client.query("update commerce_orders set payment_status='paid' where id=$1", [f.order]); await client.query("rollback"); }
    finally { client.release(); }
    expect(await count(f)).toHaveLength(0);
    expect(await processCommerceOrderNotifications(f.tenant, 5, other.order)).toBe(0); expect(sendStoreEmail).not.toHaveBeenCalled();
  });
  it("never leaks the alert address in storefront settings or redirects old alerts to a new address", async () => {
    const f = await fixture({ payment: "paid" });
    const store = await getCommerceStore(f.slug, false, true); expect(store?.settings).not.toHaveProperty("saleAlertEmail");
    await getPool().query("update commerce_stores set settings=settings || '{\"saleAlertEmail\":\"new@example.test\"}'::jsonb where tenant_id=$1", [f.tenant]);
    await processCommerceOrderNotifications(f.tenant, 5, f.order);
    expect(vi.mocked(sendStoreEmail).mock.calls.every(([, mail]) => mail.to === "buyer@example.test")).toBe(true);
    expect((await count(f))[0]).toMatchObject({ status: "skipped", last_error_code: "sale_alert_recipient_changed" });
  });
  it("does not treat a converted test order as a new real sale", async () => {
    const f = await fixture({ environment: "test" });
    await getPool().query("update commerce_orders set payment_environment='production',payment_status='paid' where id=$1", [f.order]);
    expect(await count(f)).toHaveLength(0);
  });
  it("retries the same outbox row on SMTP failure without changing financial data", async () => {
    const f = await fixture({ payment: "paid" });
    vi.mocked(sendStoreEmail).mockImplementation(async (_tenant, mail) => ({ sent: mail.to !== "sales@example.test", provider: "smtp", message: "simulated" }));
    await processCommerceOrderNotifications(f.tenant, 5, f.order);
    const pending = (await count(f))[0]; expect(pending).toMatchObject({ status: "pending", attempts: 1, last_error_code: "smtp_unavailable" });
    const before = (await getPool().query("select snapshot,total_cents,payment_status from commerce_orders where id=$1", [f.order])).rows[0];
    await getPool().query("update commerce_order_notifications set next_attempt_at=now()-interval '1 minute' where id=$1", [pending.id]);
    vi.mocked(sendStoreEmail).mockResolvedValue({ sent: true, provider: "smtp", message: "simulated" });
    expect(await processCommerceOrderNotifications(f.tenant, 5, f.order)).toBe(1);
    const sent = (await count(f))[0]; expect(sent).toMatchObject({ id: pending.id, status: "sent", attempts: 2 });
    expect((await getPool().query("select snapshot,total_cents,payment_status from commerce_orders where id=$1", [f.order])).rows[0]).toEqual(before);
  });
});
