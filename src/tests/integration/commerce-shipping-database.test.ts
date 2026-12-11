// @vitest-environment node
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createHmac, randomUUID } from "node:crypto";
import { getPool } from "@/lib/db/client";
import { encryptTenantSecret } from "@/lib/crypto/secrets";
import { performCommerceOrderShipping, commerceOrderShippingState } from "@/services/commerce/order-shipping";
import { commerceShippingRequest } from "@/services/commerce/shipping-client";
import { receiveShippingWebhook } from "@/services/commerce/shipping-webhook";
import { getOrderShipment, buyerShippingForOrders } from "@/repositories/commerce-shipping";
import { testCommerceBilling } from "../fixtures/commerce-checkout";
import { MelhorEnvioRequestError } from "@/services/melhor-envio/melhor-envio";
import { commerceOlistRequest } from "@/services/commerce/olist-client";
import { getTenantShippingProfile, updateTenantShippingProfile } from "@/repositories/tenant-settings";
import { POST as changeOrder } from "@/app/api/commerce/admin/orders/[orderId]/route";
import { requireCommerceOrderAccess } from "@/services/commerce/order-access";
import { scheduleCommerceOrderNotifications } from "@/services/commerce/order-notification-schedule";
vi.mock("@/services/commerce/olist-client", () => ({ commerceOlistRequest: vi.fn() }));
vi.mock("@/services/commerce/order-access", () => ({ requireCommerceOrderAccess: vi.fn() }));
vi.mock("@/services/commerce/order-notification-schedule", () => ({ scheduleCommerceOrderNotifications: vi.fn() }));
vi.mock("@/services/commerce/olist-schedule", () => ({ scheduleCommerceOlist: vi.fn() }));

vi.mock("@/services/commerce/shipping-client", async original => ({ ...await original<typeof import("@/services/commerce/shipping-client")>(), commerceShippingRequest: vi.fn() }));
const url = process.env.COMMERCE_TEST_DATABASE_URL;
describe.skipIf(!url)("commerce shipping in isolated PostgreSQL", () => {
  let actor: string;
  beforeAll(async () => {
    if (!url || new URL(url).hostname !== "127.0.0.1" || !new URL(url).pathname.startsWith("/commerce_test_")) throw new Error("Isolated local database required");
    vi.stubEnv("DATABASE_URL", url); vi.stubEnv("DATABASE_SSL", "false"); vi.stubEnv("COMMERCE_ENABLED", "true"); vi.stubEnv("APP_URL", "https://panel.example.test");
    actor = (await getPool().query("insert into app_users(email,name,password_hash,status) values($1,'Shipping tester','fake','active') returning id", [`shipping-${randomUUID()}@example.test`])).rows[0].id;
  });
  afterAll(async () => { await getPool().end(); globalThis.__pricingPool = undefined; vi.unstubAllEnvs(); });
  afterEach(() => { vi.mocked(commerceShippingRequest).mockReset(); vi.mocked(commerceOlistRequest).mockReset(); vi.mocked(requireCommerceOrderAccess).mockReset(); vi.mocked(scheduleCommerceOrderNotifications).mockClear(); });
  async function fixture(count = 1) {
    const pool = getPool();
    const tenantId = (await pool.query(`insert into tenants(name,slug,company_phone,company_document,postal_code,address_line,address_number,district,city,state)
      values('Shipping store',$1,'11999999999',$2,'12212650','Rua origem','10','Centro','São José dos Campos','SP') returning id`, [`ship-${randomUUID()}`, testCommerceBilling.document])).rows[0].id;
    await pool.query("insert into commerce_stores(tenant_id,enabled,settings) values($1,true,'{\"name\":\"Loja de teste\"}')", [tenantId]);
    const customer = (await pool.query("insert into commerce_customers(tenant_id,name,email) values($1,'Comprador','buyer@example.test') returning id", [tenantId])).rows[0].id;
    const session = (await pool.query("insert into commerce_sessions(tenant_id,customer_id,token_hash) values($1,$2,$3) returning id", [tenantId, customer, randomUUID()])).rows[0].id;
    const productId = randomUUID();
    const snapshot = { delivery: "delivery", address: { ...testCommerceBilling, attention: "Recepção", email: undefined }, billing: testCommerceBilling,
      customer: { name: "Comprador", email: "buyer@example.test" },
      shippingOption: { id: "melhor_envio:2", name: "Correios - SEDEX", priceCents: count * 1500,
        carrierSnapshot: { originPostalCode: "12212650", destinationPostalCode: testCommerceBilling.postalCode, insuranceValueCents: 10000,
          volumes: Array.from({ length: count }, () => ({ width: 15, height: 8, length: 20, weight: 0.5 })) } },
      products: [{ id: productId, name: "Botton", personalized: false }],
      lines: [{ id: randomUUID(), productId, quantity: 10 }], items: [{ id: randomUUID(), productId, name: "Botton", quantity: 10, unitCents: 1000, totalCents: 10000 }], terms: "Teste", storeRevision: 1 };
    const orderId = (await pool.query("insert into commerce_orders(tenant_id,customer_id,session_id,cart_revision,snapshot,subtotal_cents,shipping_cents,total_cents,provider,payment_environment,payment_status,fulfillment_status) values($1,$2,$3,0,$4,10000,$5,$6,'manual','production','paid','production') returning id", [tenantId, customer, session, JSON.stringify(snapshot), count * 1500, 10000 + count * 1500])).rows[0].id;
    await pool.query("insert into integration_connections(tenant_id,provider,status,settings,credentials_encrypted) values($1,'melhor_envio','active','{}',$2)", [tenantId, encryptTenantSecret({ accessToken: "fake", clientSecret: "webhook-test-secret" })]);
    return { tenantId, orderId, customer, snapshot };
  }
  function provider(options: { quoteResponse?: unknown; trackingResponse?: unknown; loseCart?: boolean; losePurchase?: boolean; loseAfterFirst?: boolean; omitPrice?: boolean; rejectCart?: boolean; delayedGeneration?: boolean; loseGeneration?: boolean } = {}) {
    const orders = new Map<string, Record<string, unknown>>();
    const tracking = new Map<string, Record<string, unknown>>();
    vi.mocked(commerceShippingRequest).mockImplementation(async (_tenant, path, method, body) => {
      if (path === "/me/shipment/tracking") return (Object.hasOwn(options, "trackingResponse") ? options.trackingResponse : Object.fromEntries((body as { orders: string[] }).orders.map(id => [id, tracking.get(id) ?? orders.get(id)]))) as never;
      if (path === "/me/shipment/calculate") return (Object.hasOwn(options, "quoteResponse") ? options.quoteResponse : [{ id: 2, price: "15.00" }]) as never;
      if (path === "/me/cart") {
        if (options.rejectCart) throw new MelhorEnvioRequestError("Unauthenticated.", 401, {});
        const id = randomUUID(); orders.set(id, { id, status: "pending", price: "15.00" });
        if (options.loseCart || options.loseAfterFirst && orders.size > 1) throw new Error("Connection lost after creating label");
        if (options.omitPrice) orders.set(id, { id, status: "pending" });
        return { id, ...(options.omitPrice ? {} : { price: "15.00" }) } as never;
      }
      if (path === "/me/shipment/checkout") {
        for (const id of (body as { orders: string[] }).orders) orders.set(id, { ...orders.get(id), status: "released", paid_at: new Date().toISOString() });
        if (options.losePurchase) throw new Error("Connection lost after charge");
        return { purchase: { id: "payment-test" } } as never;
      }
      if (path === "/me/shipment/generate") {
        if (!options.delayedGeneration) for (const id of (body as { orders: string[] }).orders) orders.set(id, { ...orders.get(id), status: "generated", generated_at: new Date().toISOString(), tracking: "AA123456789BR", tracking_url: "https://www.melhorrastreio.com.br/rastreio/AA123456789BR" });
        if (options.loseGeneration) throw new Error("Connection lost after generation request");
        return {} as never;
      }
      if (path === "/me/shipment/print") return { url: "https://www.melhorenvio.com.br/print/private-test" } as never;
      if (path.startsWith("/me/orders/") && (!method || method === "GET")) return orders.get(path.split("/").pop()!) as never;
      throw new Error(`Unexpected provider request ${method} ${path}`);
    });
    return { orders, tracking, calls: () => vi.mocked(commerceShippingRequest).mock.calls };
  }
  async function confirmPosting(f: { tenantId: string; orderId: string }) {
    vi.mocked(requireCommerceOrderAccess).mockResolvedValue({ session: { tenantId: f.tenantId, userId: actor } } as never);
    return changeOrder(new Request(`https://panel.example.test/api/commerce/admin/orders/${f.orderId}`, { method: "POST", headers: { origin: "https://panel.example.test", "content-type": "application/json" }, body: JSON.stringify({ action: "shipped", note: "Pacote conferido no Melhor Envio" }) }), { params: Promise.resolve({ orderId: f.orderId }) });
  }
  const fiscal = { invoiceKey: "1".repeat(44), senderStateRegister: "ISENTO", productionReady: true };
  it.each([
    { name: "single service object", response: { id: 2, name: "SEDEX", price: "23.00", custom_price: "20.79", packages: [{}] } },
    { name: "single service string ID", response: { id: "2", price: "20.79" } },
    { name: "list of services", response: [{ id: 1, price: "10.00" }, { id: 2, price: "20.79" }] },
  ])("reviews the contracted service from a $name without creating or buying labels", async ({ response }) => {
    const f = await fixture(), api = provider({ quoteResponse: response });
    const result = await run(f, "review", fiscal);
    expect("review" in result ? result.review : undefined).toMatchObject({ serviceName: "Correios - SEDEX", currentCents: 2079, contractedCents: 1500, changed: true });
    expect((await getOrderShipment(f.tenantId, f.orderId))?.snapshot.review?.currentCents).toBe(2079);
    expect(api.calls().every(call => call[1] === "/me/shipment/calculate")).toBe(true);
    const quote = api.calls()[0][3] as { services: string; volumes: Array<{ insurance: number }> };
    expect(quote.services).toBe("2");
    expect(quote.volumes[0].insurance).toBe(100);
    await expect(run(f, "cart", { ...fiscal, expectedCostCents: 1500 })).rejects.toThrow();
    expect(api.calls().every(call => call[1] === "/me/shipment/calculate")).toBe(true);
  });
  it.each([
    null, [], "unavailable", { id: 1, price: "20.79" }, { id: 2, price: "20.79", error: "Serviço indisponível" },
    { id: 2, price: "invalid" }, { id: 2, price: -1 }, { id: 2 }, { message: "Serviço indisponível" },
  ])("does not accept another service, provider errors or missing/invalid prices: %j", async quoteResponse => {
    const f = await fixture(), api = provider({ quoteResponse });
    await expect(run(f, "review", fiscal)).rejects.toThrow("O serviço contratado não está disponível");
    expect(api.calls().every(call => call[1] === "/me/shipment/calculate")).toBe(true);
    expect((await getOrderShipment(f.tenantId, f.orderId))?.parcels).toEqual([]);
  });
  it("autofills and caches the linked authorized invoice and sender default, then keeps the cart fiscal snapshot frozen", async () => {
    const f = await fixture(), api = provider();
    await getPool().query("update tenants set company_state_register='110042490114' where id=$1", [f.tenantId]);
    await getPool().query("insert into commerce_olist_orders(tenant_id,order_id,invoice_id,invoice_status,production_completed_at) values($1,$2,'33',6,now())", [f.tenantId, f.orderId]);
    vi.mocked(commerceOlistRequest).mockResolvedValue({ id: 33, situacao: 6, chaveAcesso: fiscal.invoiceKey });
    expect((await commerceOrderShippingState(f.tenantId, f.orderId)).fiscal).toMatchObject({ invoiceKey: fiscal.invoiceKey, senderStateRegister: "110042490114", canLookup: true, lookupError: null });
    expect((await commerceOrderShippingState(f.tenantId, f.orderId)).fiscal.invoiceKey).toBe(fiscal.invoiceKey);
    expect(commerceOlistRequest).toHaveBeenCalledTimes(1);
    expect(commerceShippingRequest).not.toHaveBeenCalled();
    expect(await getOrderShipment(f.tenantId, f.orderId)).toBeNull();
    await run(f, "review");
    await run(f, "cart", { expectedCostCents: 1500 });
    expect(api.calls().find(call => call[1] === "/me/cart")?.[3]).toMatchObject({ from: { state_register: "110042490114" }, to: { state_register: "ISENTO", document: testCommerceBilling.document }, options: { invoice: { key: fiscal.invoiceKey } } });
    await getPool().query("update tenants set company_state_register='ISENTO' where id=$1", [f.tenantId]);
    expect((await commerceOrderShippingState(f.tenantId, f.orderId)).fiscal.senderStateRegister).toBe("110042490114");
    expect(api.calls().filter(call => call[1] === "/me/shipment/checkout")).toHaveLength(0);
  });
  it("keeps incomplete Olist keys out of the cache and allows manual correction without inventing sender exemption", async () => {
    const f = await fixture();
    await getPool().query("insert into commerce_olist_orders(tenant_id,order_id,invoice_id,invoice_status,production_completed_at) values($1,$2,'33',6,now())", [f.tenantId, f.orderId]);
    vi.mocked(commerceOlistRequest).mockResolvedValue({ id: 33, situacao: 6, chaveAcesso: "000226", numero: fiscal.invoiceKey });
    const state = await commerceOrderShippingState(f.tenantId, f.orderId);
    expect(state.fiscal).toMatchObject({ invoiceKey: null, senderStateRegister: null, canLookup: true, lookupError: expect.stringContaining("44 dígitos") });
    expect((await getPool().query("select invoice_key from commerce_olist_orders where tenant_id=$1 and order_id=$2", [f.tenantId, f.orderId])).rows[0].invoice_key).toBeNull();
    expect(commerceShippingRequest).not.toHaveBeenCalled();
  });
  it("stores the sender registration per tenant, preserves it when omitted, and allows explicitly clearing it", async () => {
    const f = await fixture(), other = await fixture();
    await updateTenantShippingProfile(actor, f.tenantId, { companyStateRegister: "110042490114" });
    expect((await getTenantShippingProfile(actor, f.tenantId))?.company_state_register).toBe("110042490114");
    expect((await getTenantShippingProfile(actor, other.tenantId))?.company_state_register).toBeNull();
    await updateTenantShippingProfile(actor, f.tenantId, { name: "Updated name" });
    expect((await getTenantShippingProfile(actor, f.tenantId))?.company_state_register).toBe("110042490114");
    await updateTenantShippingProfile(actor, f.tenantId, { companyStateRegister: "ISENTO" });
    expect((await getTenantShippingProfile(actor, f.tenantId))?.company_state_register).toBe("ISENTO");
    await updateTenantShippingProfile(actor, f.tenantId, { companyStateRegister: "" });
    expect((await getTenantShippingProfile(actor, f.tenantId))?.company_state_register).toBeNull();
  });
  it("refreshes before creating a cart as a successful local check and preserves the review step", async () => {
    const f = await fixture(); provider();
    const result = await performCommerceOrderShipping(f.tenantId, f.orderId, actor, { action: "refresh" });
    expect(result).toMatchObject({ message: expect.stringContaining("Revisar envio") });
    expect(commerceShippingRequest).not.toHaveBeenCalled();
    expect((await getOrderShipment(f.tenantId, f.orderId))).toMatchObject({ status: "quoted", parcels: [], operation: null, last_error: null, purchase_attempted_at: null });
    expect((await commerceOrderShippingState(f.tenantId, f.orderId)).shipping?.status).toBe("quoted");
  });
  it("recovers an empty local review without duplicating external requests and continues from review to cart", async () => {
    const f = await fixture(), api = provider();
    await run(f, "review", fiscal);
    await getPool().query("update commerce_order_shipments set status='review',last_error='Nenhuma etiqueta foi incluída no carrinho ainda.' where tenant_id=$1 and order_id=$2", [f.tenantId, f.orderId]);
    expect((await commerceOrderShippingState(f.tenantId, f.orderId)).shipping?.status).toBe("quoted");
    const before = api.calls().length;
    await run(f, "refresh");
    expect(api.calls()).toHaveLength(before);
    expect((await getOrderShipment(f.tenantId, f.orderId))).toMatchObject({ status: "quoted", parcels: [], operation: null, last_error: null });
    await cart(f);
    expect(api.calls().filter(call => call[1] === "/me/cart")).toHaveLength(1);
    expect(api.calls().filter(call => call[1] === "/me/shipment/checkout")).toHaveLength(0);
  });
  it("does not reset missing parcels when a previous purchase may exist, and logs the actual local error", async () => {
    const f = await fixture(), api = provider();
    await run(f, "review", fiscal);
    await getPool().query("update commerce_order_shipments set purchase_attempted_at=now(),status='review' where tenant_id=$1 and order_id=$2", [f.tenantId, f.orderId]);
    const before = api.calls().length;
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await expect(run(f, "refresh")).rejects.toThrow("operação anterior");
      expect(spy).toHaveBeenCalledWith("Commerce shipping operation failed.", expect.objectContaining({ action: "refresh", message: expect.stringContaining("operação anterior"), httpStatus: 409, initialParcelCount: 0, hasPurchaseAttempt: true, ambiguous: false }));
    } finally { spy.mockRestore(); }
    expect(api.calls()).toHaveLength(before);
    expect((await commerceOrderShippingState(f.tenantId, f.orderId)).shipping?.status).toBe("review");
    await expect(run(f, "cart", { ...fiscal, expectedCostCents: 1500 })).rejects.toThrow("operação anterior");
    expect(api.calls()).toHaveLength(before);
    expect((await getOrderShipment(f.tenantId, f.orderId))?.purchase_attempted_at).not.toBeNull();
  });
  it("never takes an active empty preparation claim and only releases an expired claim without external work", async () => {
    const f = await fixture(), api = provider();
    await run(f, "review", fiscal);
    await getPool().query("update commerce_order_shipments set status='review',operation='cart',operation_token=$3::uuid,operation_started_at=now() where tenant_id=$1 and order_id=$2", [f.tenantId, f.orderId, randomUUID()]);
    const before = api.calls().length;
    await expect(run(f, "refresh")).rejects.toThrow("operação em andamento");
    expect((await getOrderShipment(f.tenantId, f.orderId))?.operation).toBe("cart");
    await getPool().query("update commerce_order_shipments set operation_started_at=now()-interval '6 minutes' where tenant_id=$1 and order_id=$2", [f.tenantId, f.orderId]);
    await run(f, "refresh");
    expect((await getOrderShipment(f.tenantId, f.orderId))).toMatchObject({ status: "quoted", operation: null, parcels: [] });
    expect(api.calls()).toHaveLength(before);
  });
  it("reuses Olist production completion before any shipping or label purchase exists, isolated per tenant", async () => {
    const first = await fixture(), other = await fixture();
    await getPool().query("insert into commerce_olist_orders(tenant_id,order_id,production_completed_at) values($1,$2,now())", [first.tenantId, first.orderId]);
    expect((await commerceOrderShippingState(first.tenantId, first.orderId)).fiscal).toMatchObject({ productionReady: true, productionSource: "olist" });
    expect((await commerceOrderShippingState(other.tenantId, other.orderId)).fiscal).toMatchObject({ productionReady: false, productionSource: null });
    expect(await getOrderShipment(first.tenantId, first.orderId)).toBeNull();
    expect(commerceShippingRequest).not.toHaveBeenCalled();
  });
  const run = (f: { tenantId: string; orderId: string }, action: string, extra = {}) => performCommerceOrderShipping(f.tenantId, f.orderId, actor, { action, ...extra } as Parameters<typeof performCommerceOrderShipping>[3]);
  async function cart(f: { tenantId: string; orderId: string }, count = 1) {
    await run(f, "review", fiscal);
    await run(f, "cart", { ...fiscal, expectedCostCents: count * 1500 });
  }
  async function issue(f: { tenantId: string; orderId: string }, count = 1) {
    await cart(f, count); await run(f, "checkout", { expectedCostCents: count * 1500 }); await run(f, "generate");
  }
  it("checks the documented tracking endpoint before confirming posting, preserving old carrier dates and updating the buyer without another label or charge", async () => {
    const f = await fixture(), api = provider();
    await issue(f);
    const id = [...api.orders.keys()][0], postedAt = new Date(Date.now() - 86400000).toISOString();
    api.tracking.set(id, { id, status: "posted", posted_at: postedAt, tracking: "AA123456789BR" });
    const result = await confirmPosting(f);
    expect(result.status).toBe(200); expect(await result.json()).toMatchObject({ ok: true, alreadyCompleted: true });
    expect((await getPool().query("select fulfillment_status from commerce_orders where tenant_id=$1 and id=$2", [f.tenantId, f.orderId])).rows[0].fulfillment_status).toBe("shipped");
    expect((await getOrderShipment(f.tenantId, f.orderId))?.status).toBe("posted");
    expect((await buyerShippingForOrders(f.tenantId, [f.orderId])).get(f.orderId)).toMatchObject({ status: "posted", postedAt, trackingCode: "AA123456789BR" });
    expect(api.calls().filter(call => call[1] === "/me/shipment/tracking")).toEqual([[f.tenantId, "/me/shipment/tracking", "POST", { orders: [id] }]]);
    expect(scheduleCommerceOrderNotifications).toHaveBeenCalledWith(f.tenantId, f.orderId);
    expect((await confirmPosting(f)).status).toBe(200);
    expect(api.calls().filter(call => call[1] === "/me/cart")).toHaveLength(1);
    expect(api.calls().filter(call => call[1] === "/me/shipment/checkout")).toHaveLength(1);
    expect(api.calls().filter(call => call[1] === "/me/shipment/generate")).toHaveLength(1);
    expect((await getPool().query("select type from commerce_order_events where tenant_id=$1 and order_id=$2 and type in ('shipping.posted','shipped')", [f.tenantId, f.orderId])).rows.map(row => row.type)).toEqual(["shipping.posted"]);
    expect((await getPool().query("select event_key from commerce_order_notifications where tenant_id=$1 and order_id=$2 and event_key='fulfillment.shipped'", [f.tenantId, f.orderId])).rows).toHaveLength(1);
  });
  it("still blocks a generated label that has no confirmed posting in either provider response", async () => {
    const f = await fixture(), api = provider(); await issue(f);
    const result = await confirmPosting(f);
    expect(result.status).toBe(409); expect((await result.json()).error).toContain("todos os volumes");
    expect((await getPool().query("select fulfillment_status from commerce_orders where id=$1", [f.orderId])).rows[0].fulfillment_status).toBe("production");
    expect(api.calls().filter(call => call[1] === "/me/shipment/tracking")).toHaveLength(1);
  });
  it("requires every parcel to be posted before advancing a multiple-volume order", async () => {
    const f = await fixture(2), api = provider(); await issue(f, 2);
    const ids = [...api.orders.keys()], at = new Date(Date.now() - 86400000).toISOString();
    api.tracking.set(ids[0], { id: ids[0], status: "posted", posted_at: at });
    expect((await confirmPosting(f)).status).toBe(409);
    expect((await getPool().query("select fulfillment_status from commerce_orders where id=$1", [f.orderId])).rows[0].fulfillment_status).toBe("production");
    api.tracking.set(ids[1], { id: ids[1], status: "posted", posted_at: at });
    expect((await confirmPosting(f)).status).toBe(200);
    expect((await getOrderShipment(f.tenantId, f.orderId))?.status).toBe("posted");
  });
  it("reconciles an already delivered shipment without regressing it back to shipped", async () => {
    const f = await fixture(), api = provider(); await issue(f);
    const id = [...api.orders.keys()][0];
    api.tracking.set(id, { id, status: "delivered", posted_at: new Date(Date.now() - 86400000).toISOString(), delivered_at: new Date(Date.now() - 3600000).toISOString() });
    expect((await confirmPosting(f)).status).toBe(200);
    expect((await getPool().query("select fulfillment_status from commerce_orders where id=$1", [f.orderId])).rows[0].fulfillment_status).toBe("completed");
    expect((await buyerShippingForOrders(f.tenantId, [f.orderId])).get(f.orderId)?.status).toBe("delivered");
  });
  it("never accepts a tracking response for another label", async () => {
    const f = await fixture(), api = provider({ trackingResponse: {} }); await issue(f);
    const result = await confirmPosting(f);
    expect(result.status).toBe(409); expect((await result.json()).error).toContain("etiqueta esperada");
    expect((await getOrderShipment(f.tenantId, f.orderId))?.status).toBe("label_ready");
    expect(api.calls().filter(call => call[1] === "/me/shipment/checkout")).toHaveLength(1);
  });
  it("rejects a mismatched label ID even when the response key matches", async () => {
    const f = await fixture(), api = provider(); await issue(f);
    const id = [...api.orders.keys()][0];
    api.tracking.set(id, { id: randomUUID(), status: "posted", posted_at: new Date().toISOString() });
    expect((await confirmPosting(f)).status).toBe(409);
    expect((await getOrderShipment(f.tenantId, f.orderId))?.status).toBe("label_ready");
  });
  it("returns the reconnect response without advancing the order when tracking is unauthenticated", async () => {
    const f = await fixture(), api = provider(); await issue(f);
    const original = vi.mocked(commerceShippingRequest).getMockImplementation()!;
    vi.mocked(commerceShippingRequest).mockImplementation(async (...args) => {
      if (args[1] === "/me/shipment/tracking") throw new MelhorEnvioRequestError("Unauthenticated.", 401, {});
      return original(...args);
    });
    const result = await confirmPosting(f);
    expect(result.status).toBe(409);
    expect(await result.json()).toMatchObject({ provider: "melhor_envio", code: "melhor_envio_oauth_invalid", reconnectRequired: true });
    expect((await getOrderShipment(f.tenantId, f.orderId))?.status).toBe("label_ready");
    expect(api.calls().filter(call => call[1] === "/me/shipment/checkout")).toHaveLength(1);
  });
  it("does not query another tenant's shipment before confirming posting", async () => {
    const f = await fixture(), other = await fixture(), api = provider(); await issue(f);
    vi.mocked(commerceShippingRequest).mockClear();
    expect((await confirmPosting({ tenantId: other.tenantId, orderId: f.orderId })).status).toBe(404);
    expect(api.calls()).toHaveLength(0);
  });
  it.each(["pending", "test", "cancelled"])("does not query tracking for an ineligible %s order", async reason => {
    const f = await fixture(), api = provider(); await issue(f);
    const update = reason === "pending" ? "payment_status='pending'" : reason === "test" ? "payment_environment='test'" : "cancelled_at=now()";
    await getPool().query(`update commerce_orders set ${update} where id=$1`, [f.orderId]);
    vi.mocked(commerceShippingRequest).mockClear();
    expect((await confirmPosting(f)).status).toBe(409);
    expect(api.calls()).toHaveLength(0);
  });
  function webhook(data: Record<string, unknown>, event: string, secret = "webhook-test-secret") {
    const body = JSON.stringify({ event, data });
    return new Request("https://platform.example.test/api/commerce/webhooks/melhor-envio", { method: "POST", headers: { "x-me-signature": createHmac("sha256", secret).update(body).digest("base64") }, body });
  }
  it("preserves the service and persists cart, paid, label and private print without pretending tracking is posted", async () => {
    const f = await fixture(), api = provider();
    await cart(f);
    expect((await getOrderShipment(f.tenantId, f.orderId))?.status).toBe("cart");
    await run(f, "checkout", { expectedCostCents: 1500 });
    expect((await getOrderShipment(f.tenantId, f.orderId))?.status).toBe("purchased");
    await run(f, "generate"); await run(f, "print");
    const shipping = await getOrderShipment(f.tenantId, f.orderId);
    expect(shipping).toMatchObject({ status: "label_ready", tracking_code: "AA123456789BR", label_url: "https://www.melhorenvio.com.br/print/private-test" });
    expect((await commerceOrderShippingState(f.tenantId, f.orderId)).shipping).toMatchObject({ label_url: "https://www.melhorenvio.com.br/print/private-test" });
    await run(f, "print");
    expect(api.calls().filter(call => call[1] === "/me/shipment/print")).toHaveLength(2);
    for (const call of api.calls().filter(call => call[1] === "/me/shipment/print")) expect(call[3]).toEqual({ mode: "private", orders: [...api.orders.keys()] });
    expect(api.calls().filter(call => call[1] === "/me/shipment/generate")).toHaveLength(1);
    expect(shipping!.parcels.every(parcel => parcel.label_url === "https://www.melhorenvio.com.br/print/private-test")).toBe(true);
    expect((await getPool().query("select fulfillment_status from commerce_orders where id=$1", [f.orderId])).rows[0].fulfillment_status).toBe("production");
    const payload = api.calls().find(call => call[1] === "/me/cart")![3] as Record<string, unknown>;
    expect(payload).toMatchObject({ service: 2, to: { complement: expect.stringContaining("Recepção") }, options: { non_commercial: false, invoice: { key: fiscal.invoiceKey } } });
    await run(f, "checkout", { expectedCostCents: 1500 });
    expect(api.calls().filter(call => call[1] === "/me/shipment/checkout")).toHaveLength(1);
  });
  it("waits for actual production, authorized invoice and dispatch before releasing the entire shipping journey", async () => {
    const f = await fixture(), api = provider();
    await getPool().query("insert into commerce_olist_settings(tenant_id,settings,updated_by) values($1,$2,$3)", [f.tenantId, JSON.stringify({ enabled: true, autoInvoice: true, autoDispatch: true }), actor]);
    await getPool().query("insert into commerce_olist_orders(tenant_id,order_id,customer_id,sales_order_id,invoice_id,invoice_status,early_invoice_requested_at,early_invoice_note) values($1,$2,'11','22','33',6,now(),'Antecipada a pedido do cliente')", [f.tenantId, f.orderId]);
    const state = await commerceOrderShippingState(f.tenantId, f.orderId);
    expect(state.readiness).toMatchObject({ eligible: false, reason: expect.stringContaining("Conclua a produção") });
    expect(state.fiscal).toMatchObject({ productionManagedByOlist: true, productionReady: false });
    await expect(run(f, "cart", { ...fiscal, expectedCostCents: 1500 })).rejects.toThrow("Conclua a produção");
    await getPool().query("update commerce_olist_orders set production_completed_at=now(),invoice_status=4 where tenant_id=$1 and order_id=$2", [f.tenantId, f.orderId]);
    await expect(run(f, "review", fiscal)).rejects.toThrow("autorização");
    await getPool().query("update commerce_olist_orders set invoice_status=6 where tenant_id=$1 and order_id=$2", [f.tenantId, f.orderId]);
    await expect(run(f, "review", fiscal)).rejects.toThrow("expedição");
    expect(api.calls()).toHaveLength(0);
    await getPool().query("update commerce_olist_orders set expedition_id='44' where tenant_id=$1 and order_id=$2", [f.tenantId, f.orderId]);
    vi.mocked(commerceOlistRequest).mockResolvedValue({ situacao: 6, chaveAcesso: fiscal.invoiceKey, emitente: { inscricaoEstadual: "ISENTO" } });
    expect((await commerceOrderShippingState(f.tenantId, f.orderId)).readiness.eligible).toBe(true);
    await run(f, "review"); await run(f, "cart", { expectedCostCents: 1500 });
    await run(f, "checkout", { expectedCostCents: 1500 }); await run(f, "generate"); await run(f, "print");
    expect(await getOrderShipment(f.tenantId, f.orderId)).toMatchObject({ service_code: "2", status: "label_ready", tracking_code: "AA123456789BR", label_url: expect.stringContaining("/print/") });
    const id = [...api.orders.keys()][0];
    await receiveShippingWebhook(webhook({ id, posted_at: "2030-11-23T12:00:00Z", tracking: "AA123456789BR" }, "order.posted"));
    await receiveShippingWebhook(webhook({ id, delivered_at: "2030-11-24T12:00:00Z", tracking: "AA123456789BR" }, "order.delivered"));
    expect((await buyerShippingForOrders(f.tenantId, [f.orderId])).get(f.orderId)).toMatchObject({ status: "delivered", trackingCode: "AA123456789BR" });
    for (const path of ["/me/cart", "/me/shipment/checkout", "/me/shipment/generate"]) expect(api.calls().filter(call => call[1] === path)).toHaveLength(1);
  });
  it.each([false, true])("persists asynchronous generation and never resubmits it after reload or an uncertain response (%s)", async loseGeneration => {
    const f = await fixture(), api = provider({ delayedGeneration: true, loseGeneration });
    await cart(f); await run(f, "checkout", { expectedCostCents: 1500 });
    if (loseGeneration) await expect(run(f, "generate")).rejects.toThrow("confirmar"); else await run(f, "generate");
    expect((await getOrderShipment(f.tenantId, f.orderId))?.generation_requested_at).toBeTruthy();
    await run(f, "refresh");
    expect((await commerceOrderShippingState(f.tenantId, f.orderId)).shipping?.status).toBe("generating");
    await run(f, "generate");
    expect(api.calls().filter(call => call[1] === "/me/shipment/generate")).toHaveLength(1);
    const id = [...api.orders.keys()][0];
    api.orders.set(id, { ...api.orders.get(id), generated_at: new Date().toISOString(), status: "generated", tracking: "AA123456789BR" });
    await run(f, "refresh"); await run(f, "print");
    expect((await commerceOrderShippingState(f.tenantId, f.orderId)).shipping).toMatchObject({ status: "label_ready", label_url: expect.stringContaining("/print/"), tracking_code: "AA123456789BR" });
  });
  it("does not clear an accepted generation when its subsequent status query loses authentication", async () => {
    const f = await fixture(), api = provider({ delayedGeneration: true });
    await cart(f); await run(f, "checkout", { expectedCostCents: 1500 });
    const original = vi.mocked(commerceShippingRequest).getMockImplementation()!;
    let accepted = false;
    vi.mocked(commerceShippingRequest).mockImplementation(async (...args) => {
      if (accepted && args[1].startsWith("/me/orders/")) throw new MelhorEnvioRequestError("Unauthenticated.", 401, {});
      const response = await original(...args);
      if (args[1] === "/me/shipment/generate") accepted = true;
      return response;
    });
    await expect(run(f, "generate")).rejects.toThrow("Unauthenticated");
    expect((await getOrderShipment(f.tenantId, f.orderId))?.generation_requested_at).toBeTruthy();
    accepted = false;
    await run(f, "refresh"); await run(f, "generate");
    expect(api.calls().filter(call => call[1] === "/me/shipment/generate")).toHaveLength(1);
  });
  it("permits retry only after a definitive generation rejection that was not accepted", async () => {
    const f = await fixture(), api = provider({ delayedGeneration: true });
    await cart(f); await run(f, "checkout", { expectedCostCents: 1500 });
    const original = vi.mocked(commerceShippingRequest).getMockImplementation()!;
    let reject = true;
    vi.mocked(commerceShippingRequest).mockImplementation(async (...args) => {
      if (reject && args[1] === "/me/shipment/generate") throw new MelhorEnvioRequestError("Unauthenticated.", 401, {});
      return original(...args);
    });
    await expect(run(f, "generate")).rejects.toThrow("Unauthenticated");
    expect((await getOrderShipment(f.tenantId, f.orderId))?.generation_requested_at).toBeNull();
    reject = false; await run(f, "generate");
    expect((await commerceOrderShippingState(f.tenantId, f.orderId)).shipping?.status).toBe("generating");
    expect(api.calls().filter(call => call[1] === "/me/shipment/generate")).toHaveLength(2);
  });
  it("requires production, fiscal data, exact reviewed price and explicit acceptance of differences", async () => {
    const f = await fixture(); provider();
    await expect(run(f, "review")).rejects.toThrow("produção");
    await expect(run(f, "review", { productionReady: true })).rejects.toThrow("chave");
    await expect(run(f, "cart", { ...fiscal, expectedCostCents: 1 })).rejects.toThrow("custo");
    expect((await getOrderShipment(f.tenantId, f.orderId))?.parcels).toHaveLength(0);
    await getPool().query("update commerce_order_shipments set quoted_cents=1000 where tenant_id=$1 and order_id=$2", [f.tenantId, f.orderId]);
    await expect(run(f, "cart", { ...fiscal, expectedCostCents: 1500 })).rejects.toThrow("diferença");
    await run(f, "cart", { ...fiscal, expectedCostCents: 1500, acceptCostChange: true });
  });
  it("reconciles a lost checkout response without repeating the charge", async () => {
    const f = await fixture(), api = provider({ losePurchase: true }); await cart(f);
    await expect(run(f, "checkout", { expectedCostCents: 1500 })).rejects.toThrow("confirmar");
    expect((await getOrderShipment(f.tenantId, f.orderId))?.status).toBe("review");
    await run(f, "refresh"); await run(f, "checkout", { expectedCostCents: 1500 });
    expect(api.calls().filter(call => call[1] === "/me/shipment/checkout")).toHaveLength(1);
    expect((await getOrderShipment(f.tenantId, f.orderId))?.status).toBe("purchased");
  });
  it("blocks a lost cart response rather than creating a duplicate label", async () => {
    const f = await fixture(), api = provider({ loseCart: true });
    await expect(cart(f)).rejects.toThrow("confirmar");
    await expect(run(f, "cart", { ...fiscal, expectedCostCents: 1500 })).rejects.toThrow("já foi iniciada");
    await expect(run(f, "refresh")).rejects.toThrow("retorno da criação");
    expect(api.calls().filter(call => call[1] === "/me/cart")).toHaveLength(1);
  });
  it("allows a safe retry after an explicit OAuth rejection that created no labels", async () => {
    const f = await fixture(); provider({ rejectCart: true });
    await expect(cart(f)).rejects.toThrow("Unauthenticated");
    expect((await getOrderShipment(f.tenantId, f.orderId))?.parcels).toHaveLength(0);
    expect((await getOrderShipment(f.tenantId, f.orderId))?.status).toBe("quoted");
    await run(f, "refresh");
    expect((await getOrderShipment(f.tenantId, f.orderId))?.last_error).toBeNull();
    provider(); await cart(f);
    expect((await getOrderShipment(f.tenantId, f.orderId))?.status).toBe("cart");
  });
  it("persists every expected volume before contacting the provider and blocks partial purchases", async () => {
    const f = await fixture(2), api = provider({ loseAfterFirst: true });
    await expect(cart(f, 2)).rejects.toThrow("confirmar");
    const shipment = (await getOrderShipment(f.tenantId, f.orderId))!;
    expect(shipment.parcels).toHaveLength(2);
    expect(shipment.parcels.filter(p => p.provider_id)).toHaveLength(1);
    await expect(run(f, "checkout", { expectedCostCents: 1500 })).rejects.toThrow("volumes");
    expect(api.calls().filter(call => call[1] === "/me/shipment/checkout")).toHaveLength(0);
  });
  it("never interprets a missing provider price as a free label", async () => {
    const f = await fixture(), api = provider({ omitPrice: true });
    await expect(cart(f)).rejects.toThrow("custo");
    expect((await getOrderShipment(f.tenantId, f.orderId))?.parcels[0].price_cents).toBeNull();
    await expect(run(f, "checkout", { expectedCostCents: 0 })).rejects.toThrow("custo");
    expect(api.calls().filter(call => call[1] === "/me/shipment/checkout")).toHaveLength(0);
  });
  it("requires review when a fresh provider lookup reverses a paid label to pending", async () => {
    const f = await fixture(), api = provider(); await cart(f); await run(f, "checkout", { expectedCostCents: 1500 });
    const id = [...api.orders.keys()][0];
    api.orders.set(id, { id, status: "pending", price: "15.00", updated_at: "2030-11-24T12:00:00Z" });
    await run(f, "refresh");
    expect((await getOrderShipment(f.tenantId, f.orderId))?.status).toBe("review");
    await expect(run(f, "checkout", { expectedCostCents: 1500 })).rejects.toThrow();
    expect(api.calls().filter(call => call[1] === "/me/shipment/checkout")).toHaveLength(1);
  });
  it("fences simultaneous actions with one durable operation claim", async () => {
    const f = await fixture(); provider();
    const original = vi.mocked(commerceShippingRequest).getMockImplementation()!;
    let entered!: () => void, release!: () => void;
    const ready = new Promise<void>(resolve => { entered = resolve; });
    const blocked = new Promise<void>(resolve => { release = resolve; });
    // Keep the first provider call open so the second action really overlaps it.
    vi.mocked(commerceShippingRequest).mockImplementation(async (...args) => {
      if (args[1] === "/me/shipment/calculate") { entered(); await blocked; }
      return original(...args);
    });
    const first = run(f, "review", fiscal); await ready;
    let second: PromiseSettledResult<unknown>[];
    try { second = await Promise.allSettled([run(f, "review", fiscal)]); }
    finally { release(); }
    const results = [...await Promise.allSettled([first]), ...second];
    expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
    expect(results.filter(result => result.status === "rejected")).toHaveLength(1);
  });
  it("authenticates webhooks, deduplicates retries and never regresses delivered shipments", async () => {
    const f = await fixture(), api = provider(); await cart(f); await run(f, "checkout", { expectedCostCents: 1500 }); await run(f, "generate");
    const id = [...api.orders.keys()][0];
    const posted = { id, posted_at: "2030-11-23T12:00:00Z", tracking: "AA123456789BR", tracking_url: "https://www.melhorrastreio.com.br/rastreio/AA123456789BR" };
    await expect(receiveShippingWebhook(webhook(posted, "order.posted", "wrong"))).rejects.toThrow("Assinatura");
    await receiveShippingWebhook(webhook(posted, "order.posted"));
    const event = await receiveShippingWebhook(webhook(posted, "order.posted")); expect(event).toMatchObject({ duplicate: true });
    expect((await getOrderShipment(f.tenantId, f.orderId))?.status).toBe("posted");
    await receiveShippingWebhook(webhook({ ...posted, delivered_at: "2030-11-24T12:00:00Z" }, "order.delivered"));
    await receiveShippingWebhook(webhook({ id, generated_at: "2026-11-22T12:00:00Z" }, "order.generated"));
    expect((await getOrderShipment(f.tenantId, f.orderId))?.status).toBe("delivered");
    expect((await getPool().query("select fulfillment_status from commerce_orders where id=$1", [f.orderId])).rows[0].fulfillment_status).toBe("completed");
    const notifications = (await getPool().query("select event_key from commerce_order_notifications where tenant_id=$1 and order_id=$2 and event_key in ('fulfillment.shipped','fulfillment.completed')", [f.tenantId, f.orderId])).rows;
    expect(notifications).toHaveLength(2);
  });
  it("keeps all volumes independent and excludes private label/recipient data from buyer tracking", async () => {
    const f = await fixture(2), api = provider(); await cart(f, 2); await run(f, "checkout", { expectedCostCents: 3000 }); await run(f, "generate");
    const ids = [...api.orders.keys()];
    await receiveShippingWebhook(webhook({ id: ids[0], delivered_at: "2030-11-24T12:00:00Z" }, "order.delivered"));
    expect((await getOrderShipment(f.tenantId, f.orderId))?.status).toBe("label_ready");
    await receiveShippingWebhook(webhook({ id: ids[1], delivered_at: "2030-11-24T13:00:00Z" }, "order.delivered"));
    const buyer = (await buyerShippingForOrders(f.tenantId, [f.orderId])).get(f.orderId)!;
    expect(buyer.status).toBe("delivered"); expect(buyer.parcels).toHaveLength(2);
    expect(JSON.stringify(buyer)).not.toMatch(/invoiceKey|document|label_url|labelUrl|provider_id|snapshot/);
    expect((await buyerShippingForOrders(randomUUID(), [f.orderId])).size).toBe(0);
    const payloads = api.calls().filter(call => call[1] === "/me/cart").map(call => call[3] as { products: Array<{ quantity: number; unitary_value: number }>; options: { insurance_value: number } });
    expect(payloads.flatMap(p => p.products).reduce((sum, p) => sum + p.quantity, 0)).toBe(10);
    expect(payloads.reduce((sum, p) => sum + p.options.insurance_value, 0)).toBe(100);
  });
  it("rejects unpaid, test and pickup orders before making provider requests", async () => {
    const f = await fixture(); provider();
    for (const update of ["payment_status='pending'", "payment_status='paid',payment_environment='test'", "payment_environment='production',snapshot=jsonb_set(snapshot,'{delivery}','\"pickup\"')"]) {
      await getPool().query(`update commerce_orders set ${update} where tenant_id=$1 and id=$2`, [f.tenantId, f.orderId]);
      await expect(run(f, "review", fiscal)).rejects.toThrow();
    }
    expect(vi.mocked(commerceShippingRequest)).not.toHaveBeenCalled();
  });
});
