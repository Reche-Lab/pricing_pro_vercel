// @vitest-environment node
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getPool } from "@/lib/db/client";
import { authorizedCommerceOrder, assertCommerceProofsReady, mutateCommerceProof, readCommerceProofs } from "@/services/commerce/order-artworks";
import { requestArtworkReview, readArtworkReview, readArtworkEditorMessage } from "@/services/commerce/order-artwork-review";
import { geometryHash, buyerOrders } from "@/repositories/commerce";
import { getOrderWorkspace, getOrderWorkspaceItem, markOrderSeen } from "@/repositories/commerce-orders";
import { orderProductionState } from "@/domain/commerce/order-workflow";
import { performAdditionalDelivery } from "@/services/commerce/additional-delivery";
import { commerceOrderShippingState, performCommerceOrderShipping } from "@/services/commerce/order-shipping";
import { commerceShippingRequest, commerceShippingConnection } from "@/services/commerce/shipping-client";
import { getAdditionalDelivery } from "@/repositories/commerce-additional-delivery";
import { getOrderShipment } from "@/repositories/commerce-shipping";
import { testCommerceBilling } from "../fixtures/commerce-checkout";
import { discoverySource } from "../fixtures/commerce-discovery";
import { sendStoreEmail } from "@/services/email/store-email";
import { processCommerceOrderNotifications } from "@/services/commerce/order-notifications";
vi.mock("@/services/commerce/shipping-client", () => ({ commerceShippingRequest: vi.fn(), commerceShippingConnection: vi.fn() }));
vi.mock("@/services/email/store-email", () => ({ sendStoreEmail: vi.fn() }));
vi.mock("@/repositories/packaging", () => ({ estimatePackagingWithClient: vi.fn(async () => ({ boxesNeeded: 1, box: { widthCm: 15, heightCm: 8, lengthCm: 20 }, grossWeightPerBoxKg: .5 })) }));
const url = process.env.COMMERCE_TEST_DATABASE_URL;
describe.skipIf(!url)("internal artwork release and additional delivery in PostgreSQL", () => {
  let actor: string;
  beforeAll(async () => {
    if (!url || new URL(url).hostname !== "127.0.0.1" || !new URL(url).pathname.startsWith("/commerce_test_")) throw new Error("Isolated local database required");
    vi.stubEnv("DATABASE_URL", url); vi.stubEnv("DATABASE_SSL", "false"); vi.stubEnv("COMMERCE_ENABLED", "true"); vi.stubEnv("APP_URL", "https://platform.example.test");
    actor = (await getPool().query("insert into app_users(email,name,password_hash,status) values($1,'Equipe teste','fake','active') returning id", [`release-${randomUUID()}@example.test`])).rows[0].id;
  });
  afterAll(async () => { await getPool().end(); globalThis.__pricingPool = undefined; vi.unstubAllEnvs(); });
  beforeEach(() => { vi.mocked(commerceShippingRequest).mockReset(); vi.mocked(sendStoreEmail).mockReset().mockResolvedValue({ sent: true, provider: "smtp", message: "mock SMTP" }); });
  async function fixture(personalized = true) {
    const pool = getPool(), slug = `delivery-${randomUUID()}`;
    const tenantId = (await pool.query(`insert into tenants(name,slug,company_phone,company_document,postal_code,address_line,address_number,district,city,state)
      values('Loja teste',$1,'11999999999',$2,'12212650','Rua origem','10','Centro','São José dos Campos','SP') returning id`, [slug, testCommerceBilling.document])).rows[0].id;
    await pool.query("insert into commerce_stores(tenant_id,enabled,settings) values($1,true,'{\"name\":\"Loja de teste\"}')", [tenantId]);
    const customer = (await pool.query("insert into commerce_customers(tenant_id,name,email) values($1,'Cliente','buyer@example.test') returning id", [tenantId])).rows[0].id;
    const session = (await pool.query("insert into commerce_sessions(tenant_id,customer_id,token_hash) values($1,$2,$3) returning id", [tenantId, customer, randomUUID()])).rows[0].id;
    const product = { ...discoverySource, id: randomUUID(), variantId: randomUUID(), minQuantity: 1, name: "Chaveiro", personalized, artworkOptions: { allowTeamPreparation: true, discountFixedCents: 100, maxDiscountPercent: 10, doubleSided: true } };
    const parent = (await pool.query("insert into products(tenant_id,name,slug,category) values($1,'Chaveiro','chaveiro','Personalizados') returning id", [tenantId])).rows[0].id;
    await pool.query("insert into product_variants(id,tenant_id,product_id,name) values($1,$2,$3,'35mm')", [product.variantId, tenantId, parent]);
    await pool.query("insert into commerce_products(id,tenant_id,variant_id,snapshot) values($1,$2,$3,$4)", [product.id, tenantId, product.variantId, JSON.stringify(product)]);
    const artId = (await pool.query("insert into commerce_artworks(tenant_id,session_id,product_id,storage_path,file_name,content_hash) values($1,$2,$3,'source.webp','Arte.webp','fake') returning id", [tenantId, session, product.id])).rows[0].id;
    const lineId = randomUUID(), snapshot = { delivery: "pickup", address: null, billing: testCommerceBilling, customer: { name: "Cliente", email: "buyer@example.test" }, products: [product], lines: [{ id: lineId, productId: product.id, quantity: 3, artworkId: null }], items: [{ id: lineId, productId: product.id, name: "Chaveiro", quantity: 3, unitCents: 1000, totalCents: 3000 }], terms: "Teste", storeRevision: 1 };
    const orderId = (await pool.query("insert into commerce_orders(tenant_id,customer_id,session_id,cart_revision,snapshot,subtotal_cents,shipping_cents,total_cents,provider,payment_environment,payment_status,fulfillment_status) values($1,$2,$3,0,$4,3000,0,3000,'manual','production','paid',$5) returning id", [tenantId, customer, session, JSON.stringify(snapshot), personalized ? "received" : "production"])).rows[0].id;
    if (personalized) for (const side of ["front", "back"]) await pool.query("insert into commerce_artwork_proofs(tenant_id,order_id,line_id,artwork_id,source_path,prepared_path,crop,reviewed_at,side) values($1,$2,$3,$6,'source.webp','prepared.png',$4,now(),$5)", [tenantId, orderId, lineId, JSON.stringify({ geometryHash: geometryHash(product), scale: 1, offsetX: 0, offsetY: 0, rotationDegrees: 0 }), side, artId]);
    const connectionId = (await pool.query("insert into integration_connections(tenant_id,provider,status,settings,credentials_encrypted) values($1,'melhor_envio','active','{}','fake') returning id", [tenantId])).rows[0].id;
    vi.mocked(commerceShippingConnection).mockResolvedValue({ id: connectionId, settings: {} } as never);
    const order = await authorizedCommerceOrder(tenantId, orderId, null);
    const proofs = [{ lineId, side: "front" as const, revision: 1 }, { lineId, side: "back" as const, revision: 1 }];
    return { tenantId, orderId, customer, session, slug, order, proofs };
  }
  const address = { ...testCommerceBilling, attention: "Recepção" };
  const note = "Cliente orientado por WhatsApp; equipe conferiu os dados.";
  function quoteProvider() { vi.mocked(commerceShippingRequest).mockResolvedValue([{ id: 1, name: "PAC", price: "15.00", delivery_time: 6 }, { id: 2, name: "SEDEX", price: "22.00", delivery_time: 2 }] as never); }
  async function deliveryQuote(f: Awaited<ReturnType<typeof fixture>>) { quoteProvider(); return await performAdditionalDelivery(f.tenantId, f.orderId, actor, { action: "quote", address }) as { quoteId: string; options: Array<{ id: string }> }; }
  const apply = (f: Awaited<ReturnType<typeof fixture>>, quoteId: string, payer: "store" | "customer" = "store") => performAdditionalDelivery(f.tenantId, f.orderId, actor, { action: "apply", quoteId, serviceId: "melhor_envio:2", payer, amountCents: payer === "store" ? 0 : 2200, instructions: payer === "customer" ? "Combine o pagamento por Pix com nossa equipe." : "", note, confirmed: true });
  it("counts every queue before pagination, isolates tenants and uses buyer contact rather than the delivery recipient", async () => {
    const f = await fixture(), pool = getPool();
    for (const [revision, status, payment, environment, cancelled, personalized] of [
      [1, "received", "paid", "production", false, false], [2, "received", "paid", "production", false, true],
      [3, "production", "paid", "production", false, true], [4, "shipped", "paid", "production", false, true],
      [5, "completed", "paid", "production", false, true], [6, "received", "pending", "production", false, false],
      [7, "completed", "paid", "test", false, true], [8, "received", "paid", "production", true, false],
    ] as const) {
      const snapshot = { ...f.order.snapshot, products: f.order.snapshot.products.map(product => ({ ...product, personalized })) };
      await pool.query(`insert into commerce_orders(tenant_id,customer_id,session_id,cart_revision,snapshot,subtotal_cents,shipping_cents,total_cents,provider,payment_environment,payment_status,fulfillment_status,cancelled_at)
        values($1,$2,$3,$4,$5,3000,0,3000,'manual',$6,$7,$8,case when $9::boolean then now() end)`, [f.tenantId, f.customer, f.session, revision, JSON.stringify(snapshot), environment, payment, status, cancelled]);
    }
    const result = await getOrderWorkspace(f.tenantId, actor, { pageSize: 1 });
    expect(result.orders).toHaveLength(1);
    expect(result.summary).toEqual({ total: 7, unread: 7, payment: 1, preparation: 1, approval: 1, ready: 1, production: 1, shipped: 1, completed: 1, test: 1, cancelled: 1, approvalOverdue: 0 });
    for (const filter of ["payment", "preparation", "approval", "ready", "production", "shipped", "completed", "test", "cancelled"] as const) expect((await getOrderWorkspace(f.tenantId, actor, { filter })).total).toBe(result.summary[filter]);
    await pool.query("update commerce_orders set snapshot=jsonb_set(snapshot,'{address}',$3::jsonb) where tenant_id=$1 and id=$2", [f.tenantId, f.orderId, JSON.stringify({ ...testCommerceBilling, phone: "21988887777", email: "recipient@example.test" })]);
    const row = (await getOrderWorkspaceItem(f.tenantId, actor, f.orderId))!;
    expect(row).toMatchObject({ customer_phone: testCommerceBilling.phone, customer_email: "buyer@example.test", approval_overdue: false, approval_waiting_since: null });
    await pool.query("insert into tenant_members(tenant_id,user_id,role_id,status) select $1,$2,id,'active' from roles where key='owner'", [f.tenantId, actor]);
    await markOrderSeen(f.tenantId, actor, f.orderId, row.activity_at);
    expect((await getOrderWorkspace(f.tenantId, actor)).summary.unread).toBe(6);
    await pool.query("update commerce_orders set deleted_at=now(),deleted_by=$2,deletion_reason='Registro duplicado de teste' where tenant_id=$1 and cart_revision=5", [f.tenantId, actor]);
    expect((await getOrderWorkspace(f.tenantId, actor)).summary).toMatchObject({ total: 6, completed: 0, unread: 5 });
    expect((await getOrderWorkspace(f.tenantId, actor, { filter: "completed" })).total).toBe(0);
    const otherTenant = randomUUID();
    expect((await getOrderWorkspace(otherTenant, actor)).summary.total).toBe(0);
    expect((await getOrderWorkspace(otherTenant, actor)).orders).toEqual([]);
    expect(await getOrderWorkspaceItem(otherTenant, actor, f.orderId)).toBeNull();
  });
  it("starts the 48-hour approval timer only when all pending faces have been published, preserving it across partial approval and refresh", async () => {
    const f = await fixture(), pool = getPool();
    expect((await getOrderWorkspaceItem(f.tenantId, actor, f.orderId))?.approval_overdue).toBe(false);
    await pool.query("update commerce_artwork_proofs set published_at=clock_timestamp()-interval '47 hours',updated_at=clock_timestamp()-interval '47 hours' where tenant_id=$1 and order_id=$2", [f.tenantId, f.orderId]);
    expect((await getOrderWorkspaceItem(f.tenantId, actor, f.orderId))?.approval_overdue).toBe(false);
    await pool.query("update commerce_artwork_proofs set published_at=clock_timestamp()-interval '49 hours' where tenant_id=$1 and order_id=$2", [f.tenantId, f.orderId]);
    const waiting = (await getOrderWorkspaceItem(f.tenantId, actor, f.orderId))!;
    expect(waiting).toMatchObject({ approval_overdue: true, approval_waiting_days: 2 });
    expect((await getOrderWorkspace(f.tenantId, actor)).summary.approvalOverdue).toBe(1);
    await pool.query("update commerce_artwork_proofs set approved_at=now(),updated_at=now() where tenant_id=$1 and order_id=$2 and side='front'", [f.tenantId, f.orderId]);
    await pool.query("update commerce_orders set updated_at=now() where tenant_id=$1 and id=$2", [f.tenantId, f.orderId]);
    expect(await getOrderWorkspaceItem(f.tenantId, actor, f.orderId)).toMatchObject({ approval_waiting_since: waiting.approval_waiting_since, approval_overdue: true });
    await pool.query("update commerce_artwork_proofs set published_at=null,revision=revision+1 where tenant_id=$1 and order_id=$2 and side='back'", [f.tenantId, f.orderId]);
    expect(await getOrderWorkspaceItem(f.tenantId, actor, f.orderId)).toMatchObject({ approval_overdue: false, approval_waiting_since: null });
    await pool.query("update commerce_artwork_proofs set published_at=now() where tenant_id=$1 and order_id=$2 and side='back'", [f.tenantId, f.orderId]);
    expect((await getOrderWorkspaceItem(f.tenantId, actor, f.orderId))?.approval_overdue).toBe(false);
    await pool.query("update commerce_artwork_proofs set approved_at=now() where tenant_id=$1 and order_id=$2", [f.tenantId, f.orderId]);
    expect(await getOrderWorkspaceItem(f.tenantId, actor, f.orderId)).toMatchObject({ approval_overdue: false, approval_waiting_since: null });
    expect((await getOrderWorkspace(f.tenantId, actor)).summary).toMatchObject({ ready: 1, approval: 0, approvalOverdue: 0 });
  });
  it("shows overdue approvals first within the approval filter even after another order has more recent activity", async () => {
    const f = await fixture(), pool = getPool();
    await pool.query("update commerce_artwork_proofs set published_at=now()-interval '72 hours',updated_at=now()-interval '72 hours' where tenant_id=$1 and order_id=$2", [f.tenantId, f.orderId]);
    await pool.query("update commerce_orders set updated_at=now()-interval '72 hours' where tenant_id=$1 and id=$2", [f.tenantId, f.orderId]);
    const recent = (await pool.query(`insert into commerce_orders(tenant_id,customer_id,session_id,cart_revision,snapshot,subtotal_cents,shipping_cents,total_cents,provider,payment_status,fulfillment_status)
      select tenant_id,customer_id,session_id,1,snapshot,subtotal_cents,shipping_cents,total_cents,provider,payment_status,fulfillment_status from commerce_orders where tenant_id=$1 and id=$2 returning id`, [f.tenantId, f.orderId])).rows[0].id;
    await pool.query(`insert into commerce_artwork_proofs(tenant_id,order_id,line_id,artwork_id,source_path,prepared_path,side,published_at)
      select tenant_id,$3,line_id,artwork_id,source_path,prepared_path,side,now() from commerce_artwork_proofs where tenant_id=$1 and order_id=$2`, [f.tenantId, f.orderId, recent]);
    const result = await getOrderWorkspace(f.tenantId, actor, { filter: "approval", pageSize: 1 });
    expect(result.summary).toMatchObject({ approval: 2, approvalOverdue: 1 });
    expect(result.total).toBe(2); expect(result.orders[0].id).toBe(f.orderId);
    expect((await getOrderWorkspace(f.tenantId, actor, { filter: "approval", page: 2, pageSize: 1 })).orders[0].id).toBe(recent);
  });
  it("publishes a copyable review link without queuing an email, and keeps customer preview read-only", async () => {
    const f = await fixture();
    const before = await (await readCommerceProofs(new Request("https://platform.example.test/proofs"), f.order, false, false)).json();
    expect(before.editable).toBe(false); expect(before.proofs.every((p: { prepared: boolean }) => !p.prepared)).toBe(true);
    await requestArtworkReview(f.order, actor, f.proofs, "share_review", undefined, "Revisamos as duas faces. Confira antes de aprovar.");
    const rows = (await getPool().query("select * from commerce_artwork_proofs where tenant_id=$1 and order_id=$2", [f.tenantId, f.orderId])).rows;
    expect(rows.every(p => p.published_at)).toBe(true);
    expect((await readArtworkReview(f.order, rows)).reviewUrl).toBe(`https://platform.example.test/loja/${f.slug}/pedidos/${f.orderId}?artes=aprovar#artes-do-pedido`);
    expect((await getPool().query("select * from commerce_order_notifications where tenant_id=$1 and order_id=$2 and event_type='artwork.review_requested'", [f.tenantId, f.orderId])).rowCount).toBe(0);
    const preview = await (await readCommerceProofs(new Request("https://platform.example.test/proofs"), f.order, false, false)).json();
    expect(preview.editable).toBe(false); expect(preview.proofs.every((p: { prepared: boolean }) => p.prepared)).toBe(true);
    expect(preview.editorMessage).toBe("Revisamos as duas faces. Confira antes de aprovar.");
  });
  it("persists the editor message for the published version without exposing internal notes or crossing tenants", async () => {
    const f = await fixture(), message = "Centralizamos sua marca.\nConfira o verso antes de aprovar.";
    await requestArtworkReview(f.order, actor, f.proofs, "request_review", undefined, message);
    const view = await (await readCommerceProofs(new Request("https://platform.example.test/proofs"), f.order, false, false)).json();
    expect(view.editorMessage).toBe(message); expect(JSON.stringify(view)).not.toContain(note);
    await processCommerceOrderNotifications(f.tenantId, 5, f.orderId);
    const invitation = vi.mocked(sendStoreEmail).mock.calls.find(([, mail]) => mail.subject.includes("Suas artes estão prontas para aprovação"));
    expect(invitation?.[1].text).toContain(message);
    expect(invitation?.[1].text).toContain("Mensagem da equipe sobre as artes");
    expect(vi.mocked(sendStoreEmail).mock.calls.filter(([, mail]) => !mail.subject.includes("Suas artes estão prontas para aprovação")).every(([, mail]) => !mail.text.includes(message))).toBe(true);
    const rows = (await getPool().query("select * from commerce_artwork_proofs where tenant_id=$1 and order_id=$2", [f.tenantId, f.orderId])).rows;
    expect(await readArtworkEditorMessage({ ...f.order, tenant_id: randomUUID() }, rows)).toBeNull();
    await getPool().query("update commerce_artwork_proofs set revision=revision+1,published_at=null where tenant_id=$1 and order_id=$2 and side='back'", [f.tenantId, f.orderId]);
    const revised = await (await readCommerceProofs(new Request("https://platform.example.test/proofs"), f.order, false, false)).json();
    expect(revised.editorMessage).toBeNull();
  });
  it("keeps queued messages immutable and preserves the original event when retrying a failed invitation", async () => {
    const f = await fixture();
    await requestArtworkReview(f.order, actor, f.proofs, "request_review", undefined, "Primeira mensagem para o cliente.");
    const firstEvent = (await getPool().query("select source_event_id from commerce_order_notifications where tenant_id=$1 and order_id=$2 and event_type='artwork.review_requested'", [f.tenantId, f.orderId])).rows[0].source_event_id;
    await requestArtworkReview(f.order, actor, f.proofs, "request_review", undefined, "Não deve substituir enquanto estiver na fila.");
    const rows = (await getPool().query("select * from commerce_artwork_proofs where tenant_id=$1 and order_id=$2", [f.tenantId, f.orderId])).rows;
    expect(await readArtworkEditorMessage(f.order, rows)).toBe("Primeira mensagem para o cliente.");
    await getPool().query("update commerce_order_notifications set status='failed' where tenant_id=$1 and order_id=$2 and event_type='artwork.review_requested'", [f.tenantId, f.orderId]);
    await requestArtworkReview(f.order, actor, f.proofs, "request_review", undefined, "Segunda mensagem, após corrigir o envio.");
    expect(await readArtworkEditorMessage(f.order, rows)).toBe("Segunda mensagem, após corrigir o envio.");
    const notifications = (await getPool().query("select status,source_event_id from commerce_order_notifications where tenant_id=$1 and order_id=$2 and event_type='artwork.review_requested'", [f.tenantId, f.orderId])).rows;
    expect(notifications).toHaveLength(1); expect(notifications[0].status).toBe("pending"); expect(notifications[0].source_event_id).not.toBe(firstEvent);
    expect((await getPool().query("select metadata->>'editorMessage' as message from commerce_order_events where tenant_id=$1 and id=$2", [f.tenantId, firstEvent])).rows[0].message).toBe("Primeira mensagem para o cliente.");
  });
  it("requires management permission, current versions, payment and internal review before bypassing customer approval", async () => {
    const f = await fixture();
    const request = new Request("https://platform.example.test/proofs", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "authorize_production", proofs: f.proofs, note }) });
    await expect(mutateCommerceProof(request, f.order, actor)).rejects.toMatchObject({ status: 403 });
    await expect(requestArtworkReview(f.order, actor, f.proofs.map(p => ({ ...p, revision: 2 })), "authorize_production", note)).rejects.toThrow("mudaram");
    await getPool().query("update commerce_orders set payment_status='pending' where id=$1", [f.orderId]);
    await expect(requestArtworkReview(f.order, actor, f.proofs, "authorize_production", note)).rejects.toThrow("pagamento");
    await getPool().query("update commerce_orders set payment_status='paid' where id=$1", [f.orderId]);
    await getPool().query("update commerce_artwork_proofs set reviewed_at=null where order_id=$1 and side='back'", [f.orderId]);
    await expect(requestArtworkReview(f.order, actor, f.proofs, "authorize_production", note)).rejects.toThrow("revisão interna");
  });
  it("starts production with attributed internal authorization without impersonating the customer", async () => {
    const f = await fixture();
    await requestArtworkReview(f.order, actor, f.proofs);
    await requestArtworkReview(f.order, actor, f.proofs, "authorize_production", note);
    const fresh = await authorizedCommerceOrder(f.tenantId, f.orderId, null);
    expect(fresh.fulfillment_status).toBe("production"); expect(fresh.total_cents).toBe(3000);
    const rows = (await getPool().query("select * from commerce_artwork_proofs where order_id=$1", [f.orderId])).rows;
    expect(rows.every(p => !p.approved_at && p.production_authorized_by === actor && p.production_authorization_note === note)).toBe(true);
    expect((await getPool().query("select status from commerce_order_notifications where order_id=$1 and event_type='artwork.review_requested'", [f.orderId])).rows[0].status).toBe("skipped");
    await expect(assertCommerceProofsReady(getPool(), fresh)).resolves.toBeUndefined();
    const facts = await getOrderWorkspaceItem(f.tenantId, actor, f.orderId); expect(orderProductionState(facts!)).toMatchObject({ key: "production", printable: true });
    expect((await getPool().query("select * from commerce_order_events where order_id=$1 and type='artwork.production_authorized'", [f.orderId])).rows[0].metadata).toMatchObject({ actorId: actor, note });
  });
  it("records store-paid delivery without changing the original paid amount, and makes it visible to the buyer", async () => {
    const f = await fixture(false), quote = await deliveryQuote(f); expect(quote.options[0].id).toBe("melhor_envio:2");
    expect(commerceShippingRequest).toHaveBeenCalledWith(f.tenantId, "/me/shipment/calculate", "POST", expect.objectContaining({ volumes: [expect.objectContaining({ insurance: 30 })] }));
    await apply(f, quote.quoteId);
    const saved = await getAdditionalDelivery(f.tenantId, f.orderId); expect(saved).toMatchObject({ payer: "store", amount_cents: 0, payment_status: "not_required" });
    const original = await authorizedCommerceOrder(f.tenantId, f.orderId, null); expect(original).toMatchObject({ total_cents: 3000, shipping_cents: 0, payment_status: "paid", snapshot: { delivery: "pickup" } });
    const state = await commerceOrderShippingState(f.tenantId, f.orderId); expect(state.readiness.eligible).toBe(true); expect(state.contracted?.priceCents).toBe(2200);
    const buyer = (await buyerOrders(f.tenantId, f.customer))[0]; expect(buyer).toMatchObject({ delivery: "delivery", address: { attention: "Recepção" }, additionalDelivery: { payer: "store", amountCents: 0 } });
    expect(JSON.stringify(buyer.additionalDelivery)).not.toContain(note);
    await expect(apply(f, quote.quoteId)).rejects.toThrow("Já existe");
  });
  it("blocks label purchase until supplemental receipt is explicitly confirmed", async () => {
    const f = await fixture(false), quote = await deliveryQuote(f); await apply(f, quote.quoteId, "customer");
    expect((await commerceOrderShippingState(f.tenantId, f.orderId)).readiness.eligible).toBe(false);
    await expect(performCommerceOrderShipping(f.tenantId, f.orderId, actor, { action: "review", productionReady: true })).rejects.toThrow("recebimento");
    expect(await getOrderShipment(f.tenantId, f.orderId)).toBeNull();
    await expect(performAdditionalDelivery(f.tenantId, f.orderId, actor, { action: "confirm_received", version: 9, note, confirmed: true })).rejects.toThrow("mudou");
    await performAdditionalDelivery(f.tenantId, f.orderId, actor, { action: "confirm_received", version: 1, note, confirmed: true });
    const state = await commerceOrderShippingState(f.tenantId, f.orderId); expect(state.readiness.eligible).toBe(true);
    await performCommerceOrderShipping(f.tenantId, f.orderId, actor, { action: "review", productionReady: true, invoiceKey: "1".repeat(44), senderStateRegister: "ISENTO" });
    expect((await getOrderShipment(f.tenantId, f.orderId))?.snapshot.review).toMatchObject({ contractedCents: 2200, recipient: { postalCode: address.postalCode } });
    await expect(performAdditionalDelivery(f.tenantId, f.orderId, actor, { action: "confirm_received", version: 1, note, confirmed: true })).rejects.toThrow("mudou");
  });
  it("rejects expired quotes and another tenant's quote", async () => {
    const f = await fixture(false), quote = await deliveryQuote(f), other = await fixture(false);
    await expect(apply(other, quote.quoteId)).rejects.toThrow("não pertence");
    await getPool().query("update commerce_order_delivery_quotes set expires_at=now()-interval '1 minute' where id=$1", [quote.quoteId]);
    await expect(apply(f, quote.quoteId)).rejects.toThrow("expirou"); expect(await getAdditionalDelivery(f.tenantId, f.orderId)).toBeNull();
  });
  it("resumes completed pickup ERP jobs only when additional delivery is paid, preserving fiscal records", async () => {
    const f = await fixture(false), quote = await deliveryQuote(f);
    await getPool().query(`insert into commerce_olist_orders(tenant_id,order_id,status,customer_id,sales_order_id,invoice_id,invoice_status,authorization_requested_at,email_requested_at)
      values($1,$2,'done','111','222','333',6,now(),now())`, [f.tenantId, f.orderId]);
    await apply(f, quote.quoteId, "customer");
    expect((await getPool().query("select status from commerce_olist_orders where tenant_id=$1 and order_id=$2", [f.tenantId, f.orderId])).rows[0].status).toBe("done");
    await performAdditionalDelivery(f.tenantId, f.orderId, actor, { action: "confirm_received", version: 1, note, confirmed: true });
    expect((await getPool().query("select * from commerce_olist_orders where tenant_id=$1 and order_id=$2", [f.tenantId, f.orderId])).rows[0]).toMatchObject({ status: "pending", customer_id: "111", sales_order_id: "222", invoice_id: "333", invoice_status: 6, attempt_stage: null });
    const blocked = await fixture(false), blockedQuote = await deliveryQuote(blocked);
    await getPool().query("insert into commerce_olist_orders(tenant_id,order_id,status,attempt_stage) values($1,$2,'review','dispatch')", [blocked.tenantId, blocked.orderId]);
    await apply(blocked, blockedQuote.quoteId);
    expect((await getPool().query("select status,attempt_stage from commerce_olist_orders where tenant_id=$1 and order_id=$2", [blocked.tenantId, blocked.orderId])).rows[0]).toEqual({ status: "review", attempt_stage: "dispatch" });
  });
});
