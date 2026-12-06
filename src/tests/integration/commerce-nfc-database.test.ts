// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getPool } from "@/lib/db/client";
import { buyerOrders, commerceProducts, createBuyerSession, createCommerceOrder, getCommerceStore, replaceCart, saveCommerceStore, type BuyerSession, type CommerceStore } from "@/repositories/commerce";
import { createNfcProject, listNfcProjects, mutateNfcProject, publicNfcProject, readNfcImage, saveNfcImage } from "@/repositories/commerce-nfc";
import { calculateCart } from "@/domain/commerce/commerce";
import { cartLineSchema, type CartLine } from "@/domain/commerce/schemas";
import { testCommerceBilling } from "../fixtures/commerce-checkout";
import { discoverySettings } from "../fixtures/commerce-discovery";
const url = process.env.COMMERCE_TEST_DATABASE_URL;
describe.skipIf(!url)("NFC isolated PostgreSQL publication and order persistence", () => {
  let store: CommerceStore, otherStore: CommerceStore, session: BuyerSession, otherCustomer: BuyerSession, otherTenantSession: BuyerSession;
  let project: Awaited<ReturnType<typeof createNfcProject>>;
  beforeAll(async () => {
    if (!url || new URL(url).hostname !== "127.0.0.1" || !new URL(url).pathname.startsWith("/commerce_test_")) throw new Error("Only an isolated local database is permitted.");
    process.env.DATABASE_URL = url; process.env.DATABASE_SSL = "false"; process.env.COMMERCE_ENABLED = "true"; process.env.APP_URL = "https://app.example.com"; process.env.COMMERCE_CUSTOM_DOMAINS = JSON.stringify({ "groundshop.example.com": "ground-shop" });
    const pool = getPool(), tenant = (await pool.query("select id from tenants where slug='ground-shop'")).rows[0].id;
    const actor = (await pool.query("insert into app_users(email,name,password_hash,status) values('nfc-admin@example.com','NFC Admin','not-real','active') returning id")).rows[0].id;
    await pool.query("insert into tenant_members(tenant_id,user_id,role_id,status) select $1,$2,id,'active' from roles where key='owner'", [tenant, actor]);
    const platform = (await pool.query("select id from platform_rules where tenant_id=$1 limit 1", [tenant])).rows[0].id;
    const variant = (await pool.query("select id from product_variants where tenant_id=$1 limit 1", [tenant])).rows[0].id;
    await saveCommerceStore(actor, tenant, { enabled: true, status: "draft", platformId: platform, settings: { ...discoverySettings, nfcEnabled: true, nfcTestMode: true, nfcTestEmails: ["nfc-buyer@example.com", "nfc-other@example.com"], pickupEnabled: true, pickupAddress: "Local de retirada" }, products: [{ variantId: variant, active: true, nfcEnabled: true, name: "Botton NFC", description: "NFC de teste", category: "Bottons", imageUrl: "https://example.com/product.webp", minQuantity: 1, maxQuantity: 1000, maxArtworks: 10, personalized: false, pricingRule: "total" }] });
    await pool.query("insert into commerce_payment_connections(tenant_id,manual_enabled,manual_instructions) values($1,true,'Pagar na loja')", [tenant]);
    await pool.query("update commerce_stores set status='published' where tenant_id=$1", [tenant]);
    store = (await getCommerceStore("ground-shop"))!;
    const other = (await pool.query("insert into tenants(name,slug) values('NFC outra loja','nfc-other') returning id")).rows[0].id;
    await pool.query("insert into commerce_stores(tenant_id,enabled,status,settings) values($1,true,'published',$2)", [other, JSON.stringify(store.settings)]);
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
    await expect(publicNfcProject(disabled, project.code)).rejects.toMatchObject({ status: 404 });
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
});
