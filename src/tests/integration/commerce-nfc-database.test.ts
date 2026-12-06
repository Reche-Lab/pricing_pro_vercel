// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getPool } from "@/lib/db/client";
import { buyerOrders, commerceProducts, createBuyerSession, createCommerceOrder, getCommerceStore, replaceCart, saveCommerceStore, type BuyerSession, type CommerceStore } from "@/repositories/commerce";
import { createNfcProject, listNfcProjects, mutateNfcProject, publicNfcProject, readNfcImage, saveNfcImage } from "@/repositories/commerce-nfc";
import { calculateCart } from "@/domain/commerce/commerce";
import { cartLineSchema, type CartLine } from "@/domain/commerce/schemas";
import { testCommerceBilling } from "../fixtures/commerce-checkout";
import { discoverySettings } from "../fixtures/commerce-discovery";
import { DEFAULT_NFC_POLICY } from "@/domain/commerce/nfc-policy";
import { getNfcContract, requestNfcAddon, updateNfcContract, renewNfcHosting, moderateNfcPage } from "@/repositories/nfc-contracts";
import { applyMercadoPagoPayment, getBillingOverview, getOrCreateOpenInvoice } from "@/repositories/billing";
import { processNfcLifecycle } from "@/services/commerce/nfc-lifecycle";
import { sendStoreEmail } from "@/services/email/store-email";
vi.mock("@/services/email/store-email", () => ({ sendStoreEmail: vi.fn().mockResolvedValue({ sent: true }) }));
const url = process.env.COMMERCE_TEST_DATABASE_URL;
describe.skipIf(!url)("NFC isolated PostgreSQL publication and order persistence", () => {
  let store: CommerceStore, otherStore: CommerceStore, session: BuyerSession, otherCustomer: BuyerSession, otherTenantSession: BuyerSession;
  let project: Awaited<ReturnType<typeof createNfcProject>>;
  let actorId: string;
  beforeAll(async () => {
    if (!url || new URL(url).hostname !== "127.0.0.1" || !new URL(url).pathname.startsWith("/commerce_test_")) throw new Error("Only an isolated local database is permitted.");
    process.env.DATABASE_URL = url; process.env.DATABASE_SSL = "false"; process.env.COMMERCE_ENABLED = "true"; process.env.APP_URL = "https://app.example.com"; process.env.COMMERCE_CUSTOM_DOMAINS = JSON.stringify({ "groundshop.example.com": "ground-shop" });
    const pool = getPool(), tenant = (await pool.query("select id from tenants where slug='ground-shop'")).rows[0].id;
    const actor = (await pool.query("insert into app_users(email,name,password_hash,status) values('nfc-admin@example.com','NFC Admin','not-real','active') returning id")).rows[0].id;
    actorId = actor;
    await pool.query("insert into tenant_members(tenant_id,user_id,role_id,status) select $1,$2,id,'active' from roles where key='owner'", [tenant, actor]);
    const platform = (await pool.query("select id from platform_rules where tenant_id=$1 limit 1", [tenant])).rows[0].id;
    const variant = (await pool.query("select id from product_variants where tenant_id=$1 limit 1", [tenant])).rows[0].id;
    await pool.query("insert into tenant_nfc_contracts(tenant_id,status,valid_until) values($1,'trial',now()+interval '30 days')", [tenant]);
    await saveCommerceStore(actor, tenant, { enabled: true, status: "draft", platformId: platform, settings: { ...discoverySettings, nfcEnabled: true, nfcTestMode: true, nfcTestEmails: ["nfc-buyer@example.com", "nfc-other@example.com"], pickupEnabled: true, pickupAddress: "Local de retirada" }, products: [{ variantId: variant, active: true, nfcEnabled: true, name: "Botton NFC", description: "NFC de teste", category: "Bottons", imageUrl: "https://example.com/product.webp", minQuantity: 1, maxQuantity: 1000, maxArtworks: 10, personalized: false, pricingRule: "total" }] });
    await pool.query("insert into commerce_payment_connections(tenant_id,manual_enabled,manual_instructions) values($1,true,'Pagar na loja')", [tenant]);
    await pool.query("update commerce_stores set status='published' where tenant_id=$1", [tenant]);
    store = (await getCommerceStore("ground-shop"))!;
    const other = (await pool.query("insert into tenants(name,slug) values('NFC outra loja','nfc-other') returning id")).rows[0].id;
    await pool.query("insert into commerce_stores(tenant_id,enabled,status,settings) values($1,true,'published',$2)", [other, JSON.stringify(store.settings)]);
    await pool.query("insert into tenant_nfc_contracts(tenant_id,status,valid_until) values($1,'trial',now()+interval '30 days')", [other]);
    otherStore = (await getCommerceStore("nfc-other"))!;
    async function customerSession(tenantId: string, email: string) {
      const created = (await createBuyerSession(tenantId)).session;
      created.customer_id = (await pool.query("insert into commerce_customers(tenant_id,email,name) values($1,$2,'NFC Cliente') returning id", [tenantId, email])).rows[0].id;
      await pool.query("update commerce_sessions set customer_id=$2 where id=$1", [created.id, created.customer_id]); return created;
    }
    session = await customerSession(store.tenant_id, "nfc-buyer@example.com"); otherCustomer = await customerSession(store.tenant_id, "nfc-other@example.com"); otherTenantSession = await customerSession(other, "nfc-buyer@example.com");
  });
  afterAll(async () => { await getPool().end(); globalThis.__pricingPool = undefined; });
  it("creates a private page using the trusted store host, not sequential IDs", async () => {
    project = await createNfcProject(store, session, "card");
    expect(project.code).toMatch(/^[A-Za-z0-9_-]{16}$/); expect(project.url).toBe(`https://groundshop.example.com/n/${project.code}`);
    expect(await publicNfcProject(store, project.code)).toBeNull();
    expect(await listNfcProjects(store, otherCustomer)).toHaveLength(0);
    expect(await listNfcProjects(otherStore, otherTenantSession)).toHaveLength(0);
  });
  it("denies writes, images and selection from other customers or tenants", async () => {
    await expect(mutateNfcProject(store, otherCustomer, project.id, { action: "publish", version: project.version, confirmed: true })).rejects.toMatchObject({ status: 404 });
    await expect(mutateNfcProject(otherStore, otherTenantSession, project.id, { action: "publish", version: project.version, confirmed: true })).rejects.toMatchObject({ status: 404 });
    expect(await publicNfcProject(otherStore, project.code)).toBeNull();
    await expect(createNfcProject(store, otherTenantSession, "card")).rejects.toMatchObject({ status: 401 });
    await expect(getPool().query("insert into commerce_nfc_projects(tenant_id,customer_id,code,public_url,draft,draft_hash) values($1,$2,'ABCDEFGHIJKLMNOP','https://example.com/n/abc','{}','x')", [otherStore.tenant_id, session.customer_id])).rejects.toMatchObject({ code: "23503" });
  });
  it("keeps draft fields and media private until explicit publication", async () => {
    project = await saveNfcImage(store, session, project.id, project.version, Buffer.from("RIFFtestWEBP"));
    const firstImage = project.draft.imageId!;
    expect(await readNfcImage(store, { code: project.code })).toBeNull();
    expect(await readNfcImage(store, { id: firstImage, session: otherCustomer })).toBeNull();
    project = await mutateNfcProject(store, session, project.id, { action: "save", version: project.version, draft: { ...project.draft, title: "Nome publicado", email: "published@example.com" } });
    project = await mutateNfcProject(store, session, project.id, { action: "publish", version: project.version, confirmed: true });
    const publishedAt = project.publishedAt;
    expect((await publicNfcProject(store, project.code))?.document.email).toBe("published@example.com");
    expect(await readNfcImage(store, { code: project.code })).toEqual(Buffer.from("RIFFtestWEBP"));
    project = await saveNfcImage(store, session, project.id, project.version, Buffer.from("RIFFnewWEBP"));
    project = await mutateNfcProject(store, session, project.id, { action: "save", version: project.version, draft: { ...project.draft, email: "draft-only@example.com" } });
    expect(project.publishedAt).toBe(publishedAt); expect(project.hasChanges).toBe(true);
    expect((await publicNfcProject(store, project.code))?.document.email).toBe("published@example.com");
    expect(await readNfcImage(store, { code: project.code })).toEqual(Buffer.from("RIFFtestWEBP"));
    expect((await getPool().query("select count(*)::int as n from commerce_nfc_images where project_id=$1", [project.id])).rows[0].n).toBe(2);
    project = await mutateNfcProject(store, session, project.id, { action: "publish", version: project.version, confirmed: true });
    expect(await readNfcImage(store, { id: firstImage, session })).toBeNull();
    expect((await publicNfcProject(store, project.code))?.document.email).toBe("draft-only@example.com");
  });
  it("preserves URL and code through unpublish/republish and rejects stale revisions", async () => {
    const { url, code, version } = project;
    project = await mutateNfcProject(store, session, project.id, { action: "unpublish", version });
    expect(await publicNfcProject(store, code)).toBeNull(); expect(await readNfcImage(store, { code })).toBeNull();
    await expect(mutateNfcProject(store, session, project.id, { action: "publish", version, confirmed: true })).rejects.toMatchObject({ status: 409 });
    project = await mutateNfcProject(store, session, project.id, { action: "publish", version: project.version, confirmed: true });
    expect(project.url).toBe(url); expect(project.code).toBe(code);
  });
  const line = (productId: string, nfc?: CartLine["nfc"]): CartLine => cartLineSchema.parse({ id: crypto.randomUUID(), productId, quantity: 3, artworkName: "", artworkId: null, ...(nfc ? { nfc } : {}) });
  it("defaults to a blank rewriteable tag, allows checkout without a link and preserves the guide in buyer data", async () => {
    const product = (await commerceProducts(store.tenant_id))[0], lines = [line(product.id)];
    await replaceCart(store, session, 0, lines); expect(lines[0].nfc).toEqual({ mode: "home" });
    const total = calculateCart(lines, [product]).totalCents;
    const result = await createCommerceOrder(store, session, { revision: 1, expectedTotalCents: total, delivery: "pickup", address: null, billing: testCommerceBilling, deliveryAddressSameAsBilling: true, provider: "manual", acceptedTerms: true });
    const order = (await buyerOrders(store.tenant_id, session.customer_id!)).find(order => order.id === result.id)!;
    expect(order.nfcLines?.[0].nfc).toEqual({ mode: "home" }); expect(order.nfcLines?.[0].quantity).toBe(3);
  });
  it("rechecks publication and ownership at cart save and checkout, preserving distinct URLs in the order", async () => {
    const product = (await commerceProducts(store.tenant_id))[0], created = (await createBuyerSession(store.tenant_id)).session;
    created.customer_id = session.customer_id; await getPool().query("update commerce_sessions set customer_id=$2 where id=$1", [created.id, created.customer_id]);
    const pageChoice = { mode: "team", source: "page", projectId: project.id } as const;
    await expect(replaceCart(store, otherCustomer, 0, [line(product.id, pageChoice)])).rejects.toThrow("página publicada da sua conta");
    await expect(replaceCart(store, created, 0, [line(product.id, { ...pageChoice, url: "https://example.com/forged" })])).rejects.toMatchObject({ status: 409 });
    const lines = [line(product.id, pageChoice), line(product.id, { mode: "team", source: "external", url: "https://example.com/another" })];
    await replaceCart(store, created, 0, lines);
    const total = calculateCart(lines, [product]).totalCents, input = { revision: 1, expectedTotalCents: total, delivery: "pickup" as const, address: null, billing: testCommerceBilling, deliveryAddressSameAsBilling: true, provider: "manual" as const, acceptedTerms: true as const };
    project = await mutateNfcProject(store, session, project.id, { action: "unpublish", version: project.version });
    await expect(createCommerceOrder(store, created, input)).rejects.toMatchObject({ status: 409 });
    project = await mutateNfcProject(store, session, project.id, { action: "publish", version: project.version, confirmed: true });
    const result = await createCommerceOrder(store, created, input);
    const snapshot = (await getPool().query("select snapshot from commerce_orders where id=$1", [result.id])).rows[0].snapshot;
    expect(snapshot.lines).toHaveLength(2); expect(snapshot.lines[0].nfc.url).toBe(project.url); expect(snapshot.lines[1].nfc.url).toBe("https://example.com/another");
    expect(snapshot.lines.map((row: CartLine) => row.quantity)).toEqual([3, 3]);
  });
  it("disables new NFC access without deleting order snapshots and denies direct browser-role database reads", async () => {
    const disabled = { ...store, settings: { ...store.settings, nfcEnabled: false } };
    expect(await publicNfcProject(disabled, project.code)).not.toBeNull(); // The database owns the public entitlement, not an in-memory flag.
    await expect(listNfcProjects(disabled, session)).rejects.toMatchObject({ status: 404 });
    const product = (await commerceProducts(store.tenant_id))[0];
    await expect(replaceCart(disabled, otherCustomer, 0, [line(product.id)])).rejects.toMatchObject({ status: 409 });
    const client = await getPool().connect();
    try {
      await client.query("set role anon");
      await expect(client.query("select * from commerce_nfc_projects")).rejects.toMatchObject({ code: "42501" });
      await expect(client.query("select * from commerce_nfc_images")).rejects.toMatchObject({ code: "42501" });
      await expect(client.query("select commerce_claim_nfc_page($1,$2,null,true)", [store.tenant_id, project.code])).rejects.toMatchObject({ code: "42501" });
    } finally { await client.query("reset role"); client.release(); }
    expect((await buyerOrders(store.tenant_id, session.customer_id!)).some(order => order.nfcLines?.length)).toBe(true);
  });
  async function mode(test: boolean, emails = ["nfc-buyer@example.com", "nfc-other@example.com"]) {
    store = { ...store, settings: { ...store.settings, nfcTestMode: test, nfcTestEmails: emails } };
    await getPool().query("update commerce_stores set settings=$2 where tenant_id=$1", [store.tenant_id, JSON.stringify(store.settings)]);
  }
  async function buy(customer: BuyerSession, quantity: number, pageId?: string, environment: "production" | "test" = "production") {
    const fresh = (await createBuyerSession(store.tenant_id)).session; fresh.customer_id = customer.customer_id;
    await getPool().query("update commerce_sessions set customer_id=$2 where id=$1", [fresh.id, fresh.customer_id]);
    const products = await commerceProducts(store.tenant_id), item = { ...line(products[0].id, pageId ? { mode: "team", source: "page", projectId: pageId } : { mode: "home" }), quantity };
    await replaceCart(store, fresh, 0, [item]);
    const result = await createCommerceOrder(store, fresh, { revision: 1, expectedTotalCents: calculateCart([item], products).totalCents, delivery: "pickup", address: null, billing: testCommerceBilling, deliveryAddressSameAsBilling: true, provider: "manual", acceptedTerms: true });
    await getPool().query("update commerce_orders set payment_status='paid',payment_environment=$2 where id=$1", [result.id, environment]);
    return result.id;
  }
  let paidProject: Awaited<ReturnType<typeof createNfcProject>>, second: typeof paidProject, third: typeof paidProject, firstOrder: string;
  it("keeps prepared pages private until payment and automatically activates the page selected in a real NFC purchase", async () => {
    await mode(false);
    paidProject = await createNfcProject(store, otherCustomer, "card");
    paidProject = await mutateNfcProject(store, otherCustomer, paidProject.id, { action: "publish", version: paidProject.version, confirmed: true });
    expect(paidProject.published).not.toBeNull(); expect(paidProject.activation?.status).toBe("pending_purchase");
    expect(await publicNfcProject(store, paidProject.code)).toBeNull();
    firstOrder = await buy(otherCustomer, 1, paidProject.id);
    expect(await publicNfcProject(store, paidProject.code)).not.toBeNull();
    const active = (await listNfcProjects(store, otherCustomer)).find(row => row.id === paidProject.id)!;
    expect(active.activation?.status).toBe("active"); expect(active.url).toBe(paidProject.url);
    expect((await getPool().query("select activation_order_id,activation_unit from commerce_nfc_projects where id=$1", [paidProject.id])).rows[0]).toEqual({ activation_order_id: firstOrder, activation_unit: 1 });
  });
  it("allocates each purchased unit once even under concurrent publication, and excludes test payments", async () => {
    second = await createNfcProject(store, otherCustomer, "links"); third = await createNfcProject(store, otherCustomer, "message");
    await buy(otherCustomer, 5, undefined, "test");
    second = await mutateNfcProject(store, otherCustomer, second.id, { action: "publish", version: second.version, confirmed: true });
    expect(second.activation?.status).toBe("pending_purchase");
    await buy(otherCustomer, 1);
    const updated = await Promise.all([second, third].map(row => mutateNfcProject(store, otherCustomer, row.id, { action: "publish", version: row.version, confirmed: true })));
    expect(updated.filter(row => row.activation?.status === "active")).toHaveLength(1);
    expect(updated.filter(row => row.activation?.status === "pending_purchase")).toHaveLength(1);
    expect((await getPool().query("select count(*)::int as n from commerce_nfc_projects where tenant_id=$1 and customer_id=$2 and activation_order_id is not null", [store.tenant_id, otherCustomer.customer_id])).rows[0].n).toBe(2);
  });
  it("suspends a refunded activation without changing its URL", async () => {
    await getPool().query("update commerce_orders set payment_status='refunded' where id=$1", [firstOrder]);
    expect(await publicNfcProject(store, paidProject.code)).toBeNull();
    const suspended = (await listNfcProjects(store, otherCustomer)).find(row => row.id === paidProject.id)!;
    expect(suspended.activation?.status).toBe("suspended"); expect(suspended.url).toBe(paidProject.url);
    await getPool().query("update commerce_nfc_projects set test_expires_at=now()+interval '7 days' where id=$1", [paidProject.id]);
    await mode(true);
    expect(await publicNfcProject(store, paidProject.code)).toBeNull();
  });
  it("checks the test allowlist against the verified account email and never renews expired test links through republishing", async () => {
    await mode(true, ["nfc-buyer@example.com"]);
    await expect(listNfcProjects(store, otherCustomer)).rejects.toMatchObject({ status: 403 });
    await expect(createNfcProject(store, otherCustomer, "card")).rejects.toMatchObject({ status: 403 });
    expect(await publicNfcProject(store, project.code)).not.toBeNull();
    await getPool().query("update commerce_nfc_projects set test_expires_at=now()-interval '1 day' where id=$1", [project.id]);
    project = await mutateNfcProject(store, session, project.id, { action: "publish", version: project.version, confirmed: true });
    expect(project.activation?.status).toBe("test_expired"); expect(await publicNfcProject(store, project.code)).toBeNull();
    const extras = []; for (let i = 0; i < 2; i++) extras.push((await createNfcProject(store, session, "card")).id);
    await expect(createNfcProject(store, session, "card")).rejects.toThrow("até três projetos");
    await getPool().query("delete from commerce_nfc_projects where id=any($1::uuid[])", [extras]);
  });
  it("charges the NFC add-on only after explicit tenant subscription and activates it through the paid consolidated invoice", async () => {
    await requestNfcAddon(actorId, store.tenant_id, "subscribe", 15000);
    expect((await getNfcContract(store.tenant_id)).status).toBe("pending");
    const invoice = await getOrCreateOpenInvoice(actorId, store.tenant_id);
    expect(invoice.amount_cents).toBe(20000);
    expect((await getPool().query("select metadata from billing_invoices where id=$1", [invoice.id])).rows[0].metadata).toMatchObject({ base_amount_cents: 5000, nfc_amount_cents: 15000, nfc_included: true });
    await Promise.all([1, 2].map(() => applyMercadoPagoPayment({ paymentId: "nfc-addon-payment", status: "approved", externalReference: invoice.id, payload: {} })));
    const active = await getNfcContract(store.tenant_id); expect(active.entitled).toBe(true); expect(active.status).toBe("active");
    await applyMercadoPagoPayment({ paymentId: "nfc-addon-payment", status: "approved", externalReference: invoice.id, payload: {} });
    expect((await getNfcContract(store.tenant_id)).valid_until).toBe(active.valid_until);
    const overview = await getBillingOverview(actorId, store.tenant_id); expect(overview).toMatchObject({ amount_cents: 20000, nfc_amount_cents: 15000, base_amount_cents: 5000 });
    await applyMercadoPagoPayment({ paymentId: "nfc-addon-payment", status: "refunded", externalReference: invoice.id, payload: {} });
    expect((await getNfcContract(store.tenant_id)).entitled).toBe(false);
    await requestNfcAddon(actorId, store.tenant_id, "subscribe", 15000);
    const retry = await getOrCreateOpenInvoice(actorId, store.tenant_id);
    await applyMercadoPagoPayment({ paymentId: "nfc-addon-payment-retry", status: "approved", externalReference: retry.id, payload: {} });
    expect((await getNfcContract(store.tenant_id)).entitled).toBe(true);
    const simultaneous = await getOrCreateOpenInvoice(actorId, store.tenant_id);
    await Promise.all([
      applyMercadoPagoPayment({ paymentId: "nfc-concurrent-cancellation", status: "approved", externalReference: simultaneous.id, payload: {} }),
      requestNfcAddon(actorId, store.tenant_id, "cancel", 15000),
    ]);
    expect((await getNfcContract(store.tenant_id)).status).toBe("cancelled");
    await requestNfcAddon(actorId, store.tenant_id, "subscribe", 15000);
    const resumed = await getOrCreateOpenInvoice(actorId, store.tenant_id);
    await applyMercadoPagoPayment({ paymentId: "nfc-addon-resumed", status: "approved", externalReference: resumed.id, payload: {} });
  });
  it("restricts policy changes to superadmin and does not rewrite accepted purchase terms or issued invoices", async () => {
    const current = await getNfcContract(store.tenant_id);
    await expect(updateNfcContract(actorId, store.tenant_id, { amountCents: 10000, policy: DEFAULT_NFC_POLICY, trialDays: 0, revision: current.revision })).rejects.toMatchObject({ status: 403 });
    await getPool().query("update app_users set is_super_admin=true where id=$1", [actorId]);
    const snapshot = (await getPool().query("select snapshot from commerce_orders where id=$1", [firstOrder])).rows[0].snapshot;
    const open = await getOrCreateOpenInvoice(actorId, store.tenant_id);
    await updateNfcContract(actorId, store.tenant_id, { amountCents: 12000, policy: { ...DEFAULT_NFC_POLICY, hostingMonths: 12 }, trialDays: 0, revision: current.revision });
    expect((await getOrCreateOpenInvoice(actorId, store.tenant_id)).amount_cents).toBe(open.amount_cents);
    expect((await getPool().query("select snapshot from commerce_orders where id=$1", [firstOrder])).rows[0].snapshot).toEqual(snapshot);
    await expect(updateNfcContract(actorId, store.tenant_id, { amountCents: 12000, policy: DEFAULT_NFC_POLICY, trialDays: 0, revision: current.revision })).rejects.toMatchObject({ status: 409 });
  });
  it("preserves purchased public pages when the module renewal is cancelled, and renews hosting at the same URL", async () => {
    await mode(false);
    const active = (await listNfcProjects(store, otherCustomer)).find(p => p.activation?.status === "active")!;
    await requestNfcAddon(actorId, store.tenant_id, "cancel", 12000);
    expect((await getNfcContract(store.tenant_id)).status).toBe("cancelled");
    await getPool().query("update tenant_nfc_contracts set valid_until=now()-interval '1 day' where tenant_id=$1", [store.tenant_id]);
    expect((await publicNfcProject({ ...store, nfc_entitled: false }, active.code))?.url).toBe(active.url);
    await expect(createNfcProject({ ...store, nfc_entitled: false }, session, "card")).rejects.toMatchObject({ status: 404 });
    await getPool().query("update commerce_nfc_projects set hosting_expires_at=now()-interval '1 day' where id=$1", [active.id]);
    expect(await publicNfcProject(store, active.code)).toBeNull();
    await renewNfcHosting(actorId, store.tenant_id, active.id, 12);
    expect((await publicNfcProject(store, active.code))?.url).toBe(active.url);
    await moderateNfcPage(actorId, store.tenant_id, active.id, "suspend", "Conteúdo reportado, em análise pela equipe.");
    expect(await publicNfcProject(store, active.code)).toBeNull();
    await moderateNfcPage(actorId, store.tenant_id, active.id, "resume", "Revisão concluída e conteúdo liberado.");
    expect((await publicNfcProject(store, active.code))?.url).toBe(active.url);
    await expect(renewNfcHosting(actorId, otherStore.tenant_id, active.id, 12)).rejects.toMatchObject({ status: 404 });
    await getPool().query("update tenant_nfc_contracts set status='trial',valid_until=now()+interval '30 days' where tenant_id=$1", [store.tenant_id]);
  });
  it("postpones retention when SMTP fails, archives after full advance notice, and supports restoring a project", async () => {
    await mode(false);
    let draft = await createNfcProject(store, session, "links");
    await getPool().query("update commerce_nfc_projects set last_activity_at=now()-interval '100 days' where id=$1", [draft.id]);
    vi.mocked(sendStoreEmail).mockResolvedValue({ sent: false, provider: "smtp", message: "test unavailable" });
    await processNfcLifecycle(50);
    expect((await getPool().query("select archived_at from commerce_nfc_projects where id=$1", [draft.id])).rows[0].archived_at).toBeNull();
    const deadline = new Date(Date.now()-10*86400000);
    await getPool().query("update commerce_nfc_notices set sent_at=now()-interval '40 days',deadline=$2 where project_id=$1", [draft.id, (await getPool().query("select last_activity_at+interval '90 days' as deadline from commerce_nfc_projects where id=$1", [draft.id])).rows[0].deadline]);
    await processNfcLifecycle(50);
    draft = (await listNfcProjects(store, session)).find(p => p.id === draft.id)!;
    expect(draft.archivedAt).not.toBeNull(); expect(new Date(draft.purgeAfter!).getTime()).toBeGreaterThan(deadline.getTime());
    draft = await mutateNfcProject(store, session, draft.id, { action: "restore", version: draft.version });
    expect(draft.archivedAt).toBeNull();
    const kept = await mutateNfcProject(store, session, draft.id, { action: "keep", version: draft.version });
    expect(new Date(kept.inactiveDeadline!).getTime()).toBeGreaterThan(Date.now()+89*86400000);
    vi.mocked(sendStoreEmail).mockResolvedValue({ sent: true, provider: "smtp", message: "test accepted" });
  });
  it("erases abandoned content and images without reusing the code, and never erases projects with order references", async () => {
    const draft = await createNfcProject(store, session, "card");
    await getPool().query("update commerce_nfc_projects set archived_at=now()-interval '40 days',purge_after=now()-interval '1 day' where id=$1", [draft.id]);
    await getPool().query("insert into commerce_nfc_notices(tenant_id,project_id,kind,deadline,sent_at) select tenant_id,id,'archived',purge_after,now()-interval '40 days' from commerce_nfc_projects where id=$1", [draft.id]);
    await processNfcLifecycle(50);
    const tombstone = (await getPool().query("select code,draft,customer_id,deleted_at from commerce_nfc_projects where id=$1", [draft.id])).rows[0];
    expect(tombstone.code).toBe(draft.code); expect(tombstone.draft).toEqual({}); expect(tombstone.customer_id).toBeNull(); expect(tombstone.deleted_at).not.toBeNull();
    expect((await getPool().query("select deleted_at from commerce_nfc_projects where id=$1", [paidProject.id])).rows[0].deleted_at).toBeNull();
  });
  it("grants 180 trial days over a pending contract and permits enabling and publishing NFC in the store", async () => {
    const before = await getNfcContract(store.tenant_id);
    await requestNfcAddon(actorId, store.tenant_id, "subscribe", before.amount_cents);
    const invoice = await getOrCreateOpenInvoice(actorId, store.tenant_id);
    const baseOnly = (await getPool().query("insert into billing_invoices(tenant_id,subscription_id,status,amount_cents,metadata) values($1,$2,'open',5000,'{\"nfc_included\":false}') returning id", [store.tenant_id, invoice.subscription_id])).rows[0].id;
    const paidBefore = (await getPool().query("select id,amount_cents,status from billing_invoices where tenant_id=$1 and status='paid' order by id", [store.tenant_id])).rows;
    const pending = await getNfcContract(store.tenant_id);
    await updateNfcContract(actorId, store.tenant_id, { amountCents: pending.amount_cents, policy: pending.policy, trialDays: 180, revision: pending.revision });
    const trial = await getNfcContract(store.tenant_id);
    expect(trial.status).toBe("trial"); expect(trial.entitled).toBe(true);
    expect(trial.valid_until).toMatch(/T.*Z$/);
    expect(new Date(trial.valid_until!).getTime()).toBeGreaterThan(Date.now()+179*86400000);
    expect((await getPool().query("select status,metadata from billing_invoices where id=$1", [invoice.id])).rows[0]).toMatchObject({ status: "cancelled", metadata: { cancelled_by_nfc_trial_grant: true } });
    expect((await getPool().query("select status from billing_invoices where id=$1", [baseOnly])).rows[0].status).toBe("open");
    expect((await getPool().query("select id,amount_cents,status from billing_invoices where tenant_id=$1 and status='paid' order by id", [store.tenant_id])).rows).toEqual(paidBefore);
    const catalog = (await getPool().query("select snapshot from commerce_products where tenant_id=$1", [store.tenant_id])).rows;
    await saveCommerceStore(actorId, store.tenant_id, { enabled: true, status: "published", platformId: store.platform_id,
      settings: { ...store.settings, nfcEnabled: true, nfcTestMode: true, nfcTestEmails: ["nfc-buyer@example.com"] }, products: catalog.map(p => p.snapshot) });
    store = (await getCommerceStore("ground-shop"))!;
    expect(store.nfc_entitled).toBe(true); expect(store.status).toBe("published"); expect(store.settings.nfcTestMode).toBe(true);
    let demo = await createNfcProject(store, session, "links");
    demo = await mutateNfcProject(store, session, demo.id, { action: "publish", version: demo.version, confirmed: true });
    expect(demo.activation?.status).toBe("test"); expect(await publicNfcProject(store, demo.code)).not.toBeNull();
    expect((await getOrCreateOpenInvoice(actorId, store.tenant_id)).amount_cents).toBe(5000);
    // A late approval of a superseded checkout must not replace the granted trial.
    await applyMercadoPagoPayment({ paymentId: "late-nfc-checkout-after-trial", status: "approved", externalReference: invoice.id, payload: {} });
    expect((await getNfcContract(store.tenant_id)).valid_until).toBe(trial.valid_until);
  });
  it("grants an explicit trial over active paid access without rewriting paid invoices or letting an old refund revoke the grant", async () => {
    const current = await getNfcContract(store.tenant_id);
    await requestNfcAddon(actorId, store.tenant_id, "subscribe", current.amount_cents);
    const invoice = await getOrCreateOpenInvoice(actorId, store.tenant_id);
    await applyMercadoPagoPayment({ paymentId: "paid-nfc-before-explicit-trial", status: "approved", externalReference: invoice.id, payload: {} });
    const active = await getNfcContract(store.tenant_id); expect(active.status).toBe("active");
    await updateNfcContract(actorId, store.tenant_id, { amountCents: active.amount_cents, policy: active.policy, trialDays: 180, revision: active.revision });
    const trial = await getNfcContract(store.tenant_id);
    expect(trial.status).toBe("trial"); expect(trial.entitled).toBe(true);
    expect(new Date(trial.valid_until!).getTime()).toBeGreaterThanOrEqual(new Date(active.valid_until!).getTime());
    expect((await getPool().query("select status,amount_cents from billing_invoices where id=$1", [invoice.id])).rows[0]).toEqual({ status: "paid", amount_cents: invoice.amount_cents });
    await applyMercadoPagoPayment({ paymentId: "paid-nfc-before-explicit-trial", status: "refunded", externalReference: invoice.id, payload: {} });
    expect((await getNfcContract(store.tenant_id)).entitled).toBe(true);
  });
});
