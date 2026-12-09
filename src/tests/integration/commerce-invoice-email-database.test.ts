// @vitest-environment node
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getPool } from "@/lib/db/client";
import { commerceInvoiceEmailContext, queueCommerceInvoiceEmail } from "@/services/commerce/invoice-email";
import { processCommerceOrderNotifications } from "@/services/commerce/order-notifications";
import { commerceOlistRequest } from "@/services/commerce/olist-client";
import { sendStoreEmail } from "@/services/email/store-email";
import { testCommerceBilling } from "../fixtures/commerce-checkout";
vi.mock("@/services/commerce/olist-client", () => ({ commerceOlistRequest: vi.fn() }));
vi.mock("@/services/email/store-email", () => ({ sendStoreEmail: vi.fn() }));
const url = process.env.COMMERCE_TEST_DATABASE_URL;
describe.skipIf(!url)("invoice emails through the durable store outbox", () => {
  let actor: string;
  beforeAll(async () => {
    if (!url || new URL(url).hostname !== "127.0.0.1" || !new URL(url).pathname.startsWith("/commerce_test_")) throw new Error("Isolated local database required");
    vi.stubEnv("DATABASE_URL", url); vi.stubEnv("DATABASE_SSL", "false"); vi.stubEnv("COMMERCE_ENABLED", "true"); vi.stubEnv("APP_URL", "https://panel.example.test");
    actor = (await getPool().query("insert into app_users(email,name,password_hash,status) values($1,'Invoice tester','fake','active') returning id", [`invoice-${randomUUID()}@example.test`])).rows[0].id;
  });
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(commerceOlistRequest).mockResolvedValue({ link: "https://erp.tiny.com.br/nota/333" });
    vi.mocked(sendStoreEmail).mockResolvedValue({ sent: true, provider: "smtp", message: "simulated acceptance" });
  });
  afterEach(() => vi.unstubAllGlobals());
  afterAll(async () => { await getPool().end(); globalThis.__pricingPool = undefined; vi.unstubAllEnvs(); });
  async function fixture() {
    const db = getPool(), slug = `invoice-${randomUUID()}`;
    const tenantId = (await db.query("insert into tenants(name,slug) values('Ground Shop',$1) returning id", [slug])).rows[0].id;
    await db.query("insert into commerce_stores(tenant_id,enabled,settings) values($1,true,$2)", [tenantId, { name: "Ground Shop", logoUrl: "https://cdn.example.test/logo.png", contactEmail: "loja@example.test" }]);
    const customer = (await db.query("insert into commerce_customers(tenant_id,name,email) values($1,'Login','login@example.test') returning id", [tenantId])).rows[0].id;
    const session = (await db.query("insert into commerce_sessions(tenant_id,customer_id,token_hash) values($1,$2,$3) returning id", [tenantId, customer, randomUUID()])).rows[0].id;
    const snapshot = { billing: { ...testCommerceBilling, name: "Empresa cliente", email: "financeiro@example.test" }, customer: { name: "Login", email: "login@example.test" }, delivery: "pickup", products: [], lines: [], items: [{ name: "Botton", quantity: 50, unitCents: 200, totalCents: 10000 }] };
    const orderId = (await db.query("insert into commerce_orders(tenant_id,customer_id,session_id,cart_revision,snapshot,subtotal_cents,shipping_cents,total_cents,provider,payment_status,payment_environment) values($1,$2,$3,0,$4,10000,2000,12000,'manual','paid','production') returning id", [tenantId, customer, session, snapshot])).rows[0].id;
    await db.query("delete from commerce_order_notifications where tenant_id=$1 and order_id=$2", [tenantId, orderId]);
    await db.query("insert into commerce_olist_orders(tenant_id,order_id,invoice_id,invoice_status,invoice_number,invoice_series,invoice_link,email_requested_at,status) values($1,$2,'333',6,'224','4','https://erp.tiny.com.br/nota/333',now(),'done')", [tenantId, orderId]);
    await db.query("insert into commerce_email_connections(tenant_id,host,port,username,from_email,from_name,reply_to,password_encrypted,enabled,revision,tested_revision,tested_at) values($1,'smtp.example.test',587,'user','loja@example.test','Ground Shop','','not-used-in-tests',true,1,1,now())", [tenantId]);
    return { tenantId, orderId, slug };
  }
  async function queue(f: { tenantId: string; orderId: string }) {
    const context = await commerceInvoiceEmailContext(f.tenantId, f.orderId);
    return queueCommerceInvoiceEmail(f.tenantId, f.orderId, actor, context.reviewToken);
  }
  it("keeps the sender and billing recipient explicit, sends once and restores sent status after re-entry", async () => {
    const f = await fixture();
    expect(await commerceInvoiceEmailContext(f.tenantId, f.orderId)).toMatchObject({ storeName: "Ground Shop", senderEmail: "loja@example.test", recipientEmail: "financeiro@example.test", canSend: true, notification: null });
    expect(await queue(f)).toEqual({ queued: true }); expect(await queue(f)).toEqual({ queued: false });
    expect(await processCommerceOrderNotifications(f.tenantId, 5, f.orderId)).toBe(1);
    expect(sendStoreEmail).toHaveBeenCalledWith(f.tenantId, expect.objectContaining({ to: "financeiro@example.test", subject: expect.stringContaining("Nota fiscal nº 224"), html: expect.stringContaining("https://cdn.example.test/logo.png") }), { requireTenantSender: true, expectedRevision: 1 });
    expect(vi.mocked(sendStoreEmail).mock.calls[0][1].text).toContain("https://erp.tiny.com.br/nota/333");
    expect(await commerceInvoiceEmailContext(f.tenantId, f.orderId)).toMatchObject({ canSend: false, notification: { status: "sent", sentAt: expect.any(String) } });
    expect(await queue(f)).toEqual({ queued: false }); expect(sendStoreEmail).toHaveBeenCalledOnce();
    expect(commerceOlistRequest).not.toHaveBeenCalled();
  });
  it("deduplicates simultaneous clicks in one tenant-scoped transaction", async () => {
    const f = await fixture();
    const results = await Promise.all([queue(f), queue(f)]);
    expect(results.filter(result => result.queued)).toHaveLength(1);
    expect((await getPool().query("select id from commerce_order_notifications where tenant_id=$1 and order_id=$2", [f.tenantId, f.orderId])).rows).toHaveLength(1);
    expect((await getPool().query("select id from commerce_order_events where tenant_id=$1 and order_id=$2 and type='invoice.store_email_requested'", [f.tenantId, f.orderId])).rows).toHaveLength(1);
  });
  it("requires another confirmation when the recipient or sender changes", async () => {
    const f = await fixture(), old = await commerceInvoiceEmailContext(f.tenantId, f.orderId);
    await getPool().query("update commerce_email_connections set revision=2,tested_revision=2 where tenant_id=$1", [f.tenantId]);
    await expect(queueCommerceInvoiceEmail(f.tenantId, f.orderId, actor, old.reviewToken)).rejects.toThrow("mudaram");
    await queue(f);
    await getPool().query("update commerce_orders set snapshot=jsonb_set(snapshot,'{billing,email}','\"novo@example.test\"') where tenant_id=$1 and id=$2", [f.tenantId, f.orderId]);
    await processCommerceOrderNotifications(f.tenantId, 5, f.orderId);
    expect(sendStoreEmail).not.toHaveBeenCalled();
    expect((await commerceInvoiceEmailContext(f.tenantId, f.orderId)).notification?.status).toBe("skipped");
    await queue(f); await processCommerceOrderNotifications(f.tenantId, 5, f.orderId);
    expect(sendStoreEmail).toHaveBeenCalledWith(f.tenantId, expect.objectContaining({ to: "novo@example.test" }), { requireTenantSender: true, expectedRevision: 2 });
  });
  it("does not fall back to the platform sender and keeps SMTP failures retryable rather than claiming delivery", async () => {
    const f = await fixture();
    await getPool().query("update commerce_email_connections set enabled=false where tenant_id=$1", [f.tenantId]);
    expect((await commerceInvoiceEmailContext(f.tenantId, f.orderId)).canSend).toBe(false);
    await expect(queue(f)).rejects.toThrow("Configure");
    await getPool().query("update commerce_email_connections set enabled=true where tenant_id=$1", [f.tenantId]);
    await queue(f); vi.mocked(sendStoreEmail).mockResolvedValue({ sent: false, provider: "smtp", message: "simulated rejection" });
    await processCommerceOrderNotifications(f.tenantId, 5, f.orderId);
    expect((await commerceInvoiceEmailContext(f.tenantId, f.orderId)).notification).toEqual({ status: "pending", sentAt: null });
  });
  it("recovers only the document link, never recreating or reauthorizing an invoice", async () => {
    const f = await fixture();
    await getPool().query("update commerce_olist_orders set invoice_link=null where tenant_id=$1 and order_id=$2", [f.tenantId, f.orderId]);
    await queue(f);
    expect(commerceOlistRequest).toHaveBeenCalledOnce();
    expect(commerceOlistRequest).toHaveBeenCalledWith(f.tenantId, "/notas/333/link");
    expect((await getPool().query("select invoice_link from commerce_olist_orders where tenant_id=$1 and order_id=$2", [f.tenantId, f.orderId])).rows[0].invoice_link).toBe("https://erp.tiny.com.br/nota/333");
  });
  it("rejects unpaid/test/cancelled orders, unauthorized notes and cross-tenant access", async () => {
    for (const change of ["payment_status='pending'", "payment_environment='test'", "cancelled_at=now()"] ) {
      const f = await fixture();
      await getPool().query(`update commerce_orders set ${change} where tenant_id=$1 and id=$2`, [f.tenantId, f.orderId]);
      await expect(queue(f)).rejects.toThrow("não permite");
    }
    const f = await fixture();
    await getPool().query("update commerce_olist_orders set invoice_status=1 where tenant_id=$1 and order_id=$2", [f.tenantId, f.orderId]);
    await expect(queue(f)).rejects.toThrow("autorização");
    await expect(commerceInvoiceEmailContext(randomUUID(), f.orderId)).rejects.toThrow("não encontrado");
    expect(sendStoreEmail).not.toHaveBeenCalled();
  });
});
