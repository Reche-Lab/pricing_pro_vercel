// @vitest-environment node
import { randomUUID, randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getPool } from "@/lib/db/client";
import { getCommerceStore, calculateCommerceCart, cartView, createCommerceOrder, replaceCart, hashCommerceToken, type BuyerSession } from "@/repositories/commerce";
import { importStorePricingQuote, readStorePricingQuote, restoreStorePricingQuote } from "@/repositories/commerce-pricing-quotes";
import { getBuyerQuote, listBuyerQuotes } from "@/repositories/commerce-buyer-quotes";
import { readCheckoutDraft, saveCheckoutDraft } from "@/repositories/commerce-checkout-draft";
import { readPricingQuoteCart } from "@/services/commerce/pricing-quote-context";
import { pricingQuotePublicLinks, pricingQuotePublicUrl } from "@/services/commerce/pricing-quote-links";
import { changePendingOrder } from "@/services/commerce/pending-order";
import { testCommerceBilling } from "../fixtures/commerce-checkout";
import { discoverySource, discoverySettings } from "../fixtures/commerce-discovery";
const url = process.env.COMMERCE_TEST_DATABASE_URL;
vi.mock("@/services/storage/artwork-storage", async importOriginal => ({
  ...await importOriginal<typeof import("@/services/storage/artwork-storage")>(),
  downloadArtworkObject: vi.fn(async () => ({ contentType: "image/png", bytes: Buffer.from("fixture-image") })),
  uploadArtworkObject: vi.fn(async ({ path }: { path: string }) => path),
  deleteArtworkObject: vi.fn(async () => {}),
}));
describe.skipIf(!url)("precificador to store checkout in isolated PostgreSQL", () => {
  beforeAll(() => {
    if (!url || new URL(url).hostname !== "127.0.0.1" || !new URL(url).pathname.startsWith("/commerce_test_")) throw new Error("Isolated test database required");
    vi.stubEnv("DATABASE_URL", url); vi.stubEnv("DATABASE_SSL", "false"); vi.stubEnv("COMMERCE_ENABLED", "true"); vi.stubEnv("COMMERCE_CUSTOM_DOMAINS", "{}"); vi.stubEnv("APP_URL", "https://platform.test");
  });
  afterAll(async () => { await getPool().end(); globalThis.__pricingPool = undefined; vi.unstubAllEnvs(); });
  async function fixture() {
    const db = getPool(), slug = `source-${randomUUID()}`;
    const tenantId = (await db.query("insert into tenants(name,slug) values('Loja Teste',$1) returning id", [slug])).rows[0].id;
    const actor = (await db.query("insert into app_users(email,name,password_hash) values($1,'Admin','fake') returning id", [`${randomUUID()}@example.test`])).rows[0].id;
    const product = (await db.query("insert into products(tenant_id,name,slug,category) values($1,'Botton','botton','Personalizados') returning id", [tenantId])).rows[0].id;
    const variant = (await db.query("insert into product_variants(tenant_id,product_id,name) values($1,$2,'3,5 cm') returning id", [tenantId, product])).rows[0].id;
    const settings = { ...discoverySettings, deliveryEnabled: false, carrierEnabled: false, pickupEnabled: true, pickupAddress: "Loja" };
    await db.query("insert into commerce_stores(tenant_id,enabled,status,settings) values($1,true,'published',$2)", [tenantId, JSON.stringify(settings)]);
    const snapshot = { ...discoverySource, variantId: variant, artworkOptions: { allowTeamPreparation: true, discountFixedCents: 0, maxDiscountPercent: 0 } };
    const cp = (await db.query("insert into commerce_products(tenant_id,variant_id,active,snapshot) values($1,$2,true,$3) returning id", [tenantId, variant, JSON.stringify(snapshot)])).rows[0].id;
    await db.query("insert into commerce_payment_connections(tenant_id,manual_enabled) values($1,true)", [tenantId]);
    const customer = (await db.query("insert into customers(tenant_id,name,email,phone,document,postal_code,address_line,address_number,address_complement,district,city,state) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) returning id", [tenantId, testCommerceBilling.name, testCommerceBilling.email, testCommerceBilling.phone, testCommerceBilling.document, testCommerceBilling.postalCode, testCommerceBilling.street, testCommerceBilling.number, "", testCommerceBilling.district, testCommerceBilling.city, testCommerceBilling.state])).rows[0].id;
    const buyer = (await db.query("insert into commerce_customers(tenant_id,name,email) values($1,'Comprador',$2) returning id", [tenantId, testCommerceBilling.email])).rows[0].id;
    const session: BuyerSession = (await db.query("insert into commerce_sessions(tenant_id,customer_id,token_hash) values($1,$2,$3) returning *", [tenantId, buyer, randomUUID()])).rows[0];
    const token = randomBytes(32).toString("base64url");
    const sourceId = (await db.query("insert into quotes(tenant_id,customer_id,created_by,status,subtotal,discount_total,shipping_total,grand_total,public_token_hash,public_token_expires_at,valid_until) values($1,$2,$3,'sent',45,5,12,52,$4,now()+interval '3 days',current_date+3) returning id", [tenantId, customer, actor, hashCommerceToken(token)])).rows[0].id;
    await db.query("insert into quote_items(tenant_id,quote_id,product_variant_id,description,quantity,unit_price,total_price,artwork_name) values($1,$2,$3,'Botton personalizado',20,2.25,45,'Equipe')", [tenantId, sourceId, variant]);
    const store = (await getCommerceStore(slug))!;
    return { tenantId, sourceId, token, session, store, cp, buyer };
  }
  async function fresh(f: Awaited<ReturnType<typeof fixture>>) { return (await getPool().query<BuyerSession>("select * from commerce_sessions where tenant_id=$1 and id=$2", [f.tenantId, f.session.id])).rows[0]; }

  it("links to the tenant's store, saves to the buyer account without replacing an existing cart and is idempotent", async () => {
    const f = await fixture();
    const original = [{ id: randomUUID(), productId: f.cp, quantity: 10, artworkName: "Anterior", artworkId: null }];
    await getPool().query("update commerce_sessions set cart=$2 where id=$1", [f.session.id, JSON.stringify(original)]);
    const session = await fresh(f);
    expect(await pricingQuotePublicUrl(f.tenantId, f.token)).toBe(`https://platform.test/loja/${f.store.slug}/proposta/${f.token}`);
    const view = await readStorePricingQuote(f.store, f.token);
    expect(view.customerEmail).not.toBe(testCommerceBilling.email);
    expect(JSON.stringify(view)).not.toContain(testCommerceBilling.document);
    const result = await importStorePricingQuote(f.store, session, f.token, session.revision, false, false);
    expect((await fresh(f)).cart).toEqual(original);
    expect((await listBuyerQuotes(f.tenantId, session))).toHaveLength(1);
    expect((await importStorePricingQuote(f.store, session, f.token, session.revision, false, false)).quoteId).toBe(result.quoteId);
    const saved = await getBuyerQuote(f.tenantId, session, result.quoteId);
    expect(saved.contact.billing).toMatchObject({ document: testCommerceBilling.document, street: testCommerceBilling.street });
    await expect(importStorePricingQuote(f.store, session, f.token, session.revision, false)).rejects.toThrow("Confirme");
  });

  it("keeps negotiated prices, discount, destination and freight, rejects missing artwork and creates only one order", async () => {
    const f = await fixture();
    await importStorePricingQuote(f.store, f.session, f.token, 0, true);
    let current = await fresh(f);
    const products = [{ ...discoverySource, id: f.cp }];
    expect(await calculateCommerceCart(f.tenantId, current.id, current.cart, products)).toMatchObject({ totalCents: 4000, quoteDiscountCents: 500 });
    expect((await readCheckoutDraft(f.tenantId, current)).draft?.billing.document).toBe(testCommerceBilling.document);
    const input = { revision: current.revision, expectedTotalCents: 5200, provider: "manual" as const, delivery: "delivery" as const, acceptedTerms: true as const, billing: testCommerceBilling, address: null, deliveryAddressSameAsBilling: true };
    await expect(createCommerceOrder(f.store, current, input)).rejects.toThrow("Envie a arte");
    await expect(replaceCart(f.store, current, current.revision, [{ ...current.cart[0], quantity: 21 }])).rejects.toThrow("condições negociadas");
    const artId = (await getPool().query("insert into commerce_artworks(tenant_id,session_id,product_id,storage_path,file_name,content_hash) values($1,$2,$3,'private/test','arte.png','hash') returning id", [f.tenantId, current.id, f.cp])).rows[0].id;
    await replaceCart(f.store, current, current.revision, [{ ...current.cart[0], artworkId: artId }]);
    current = await fresh(f);
    const created = await createCommerceOrder(f.store, current, { ...input, revision: current.revision });
    const order = (await getPool().query("select * from commerce_orders where id=$1", [created.id])).rows[0];
    expect(order).toMatchObject({ total_cents: 5200, shipping_cents: 1200, subtotal_cents: 4000, source_pricing_quote_id: f.sourceId });
    expect(order.snapshot.quoteDiscountCents).toBe(500);
    expect(order.snapshot.items[0].quoteDiscountCents).toBe(500);
    expect((await createCommerceOrder(f.store, current, { ...input, revision: current.revision })).id).toBe(created.id);
    expect((await getPool().query("select status from quotes where id=$1", [f.sourceId])).rows[0].status).toBe("accepted");
    await changePendingOrder(f.tenantId, current, created.id, { action: "edit", revision: current.revision, confirm: true });
    current = await fresh(f);
    expect((await cartView(f.store, current)).calculation).toMatchObject({ totalCents: 4000, quoteDiscountCents: 500 });
    const retry = await createCommerceOrder(f.store, current, { ...input, revision: current.revision });
    const converted = await changePendingOrder(f.tenantId, current, retry.id, { action: "quote", revision: current.revision, confirm: true });
    expect(converted.quoteId).toBe(order.snapshot.pricingQuoteBuyerId);
    expect(await listBuyerQuotes(f.tenantId, current)).toHaveLength(1);
    expect((await fresh(f)).cart).toHaveLength(0);
  });

  it("restores the saved proposal in another authenticated session and survives closing the browser", async () => {
    const f = await fixture(), saved = await importStorePricingQuote(f.store, f.session, f.token, 0, true);
    let first = await fresh(f);
    const artId = (await getPool().query("insert into commerce_artworks(tenant_id,session_id,product_id,storage_path,file_name,content_hash) values($1,$2,$3,'private/persisted-art','arte.png','hash') returning id", [f.tenantId, first.id, f.cp])).rows[0].id;
    await replaceCart(f.store, first, first.revision, [{ ...first.cart[0], artworkId: artId }]);
    first = await fresh(f);
    const draft = await readCheckoutDraft(f.tenantId, first);
    await saveCheckoutDraft(f.tenantId, first, { ...draft.draft!, billing: { ...draft.draft!.billing, number: "999" } }, draft.version);
    const second: BuyerSession = (await getPool().query("insert into commerce_sessions(tenant_id,customer_id,token_hash) values($1,$2,$3) returning *", [f.tenantId, f.buyer, randomUUID()])).rows[0];
    await restoreStorePricingQuote(f.store, second, saved.quoteId, 0);
    const restored = (await getPool().query<BuyerSession>("select * from commerce_sessions where id=$1", [second.id])).rows[0];
    expect((await cartView(f.store, restored)).calculation?.totalCents).toBe(4000);
    expect((await readCheckoutDraft(f.tenantId, restored)).draft?.billing.street).toBe(testCommerceBilling.street);
    expect((await readCheckoutDraft(f.tenantId, restored)).draft?.billing.number).toBe("999");
    expect(restored.cart[0].artworkId).toBeTruthy();
    expect(restored.cart[0].artworkId).not.toBe(artId);
    expect((await getPool().query("select session_id from commerce_artworks where id=$1", [restored.cart[0].artworkId])).rows[0].session_id).toBe(second.id);
    expect((await listBuyerQuotes(f.tenantId, second))[0].id).toBe(saved.quoteId);
    await restoreStorePricingQuote(f.store, restored, saved.quoteId, restored.revision);
    expect((await getPool().query("select cart from commerce_sessions where id=$1", [second.id])).rows[0].cart[0].artworkId).toBe(restored.cart[0].artworkId);
  });

  it("blocks a different verified email, cross-tenant token use, revoked links and edited prices", async () => {
    const f = await fixture(), other = await fixture();
    await expect(readStorePricingQuote(other.store, f.token)).rejects.toMatchObject({ status: 404 });
    await getPool().query("update commerce_customers set email='different@example.test' where id=$1", [f.buyer]);
    await expect(importStorePricingQuote(f.store, f.session, f.token, 0, true)).rejects.toMatchObject({ status: 403 });
    await getPool().query("update commerce_customers set email=$2 where id=$1", [f.buyer, testCommerceBilling.email]);
    await importStorePricingQuote(f.store, f.session, f.token, 0, true);
    const current = await fresh(f);
    await getPool().query("update quotes set discount_total=6,grand_total=51 where id=$1", [f.sourceId]);
    await expect(readPricingQuoteCart(f.tenantId, current.id)).rejects.toThrow("atualizou");
    await getPool().query("update quotes set public_link_revoked_at=now() where id=$1", [f.sourceId]);
    await expect(readPricingQuoteCart(f.tenantId, current.id)).rejects.toThrow("revogados");
    await replaceCart(f.store, current, current.revision, []);
    expect(await readPricingQuoteCart(f.tenantId, current.id)).toBeNull();
  });

  it("saves only one account document when two authenticated sessions open the same proposal simultaneously", async () => {
    const f = await fixture();
    const second: BuyerSession = (await getPool().query("insert into commerce_sessions(tenant_id,customer_id,token_hash) values($1,$2,$3) returning *", [f.tenantId, f.buyer, randomUUID()])).rows[0];
    const results = await Promise.all([importStorePricingQuote(f.store, f.session, f.token, 0, false, false), importStorePricingQuote(f.store, second, f.token, 0, false, false)]);
    expect(results[0].quoteId).toBe(results[1].quoteId);
    expect(await listBuyerQuotes(f.tenantId, second)).toHaveLength(1);
  });

  it("preserves the account document when the original quote is deleted, but blocks a new checkout", async () => {
    const f = await fixture(), saved = await importStorePricingQuote(f.store, f.session, f.token, 0, false, false);
    await getPool().query("delete from quotes where tenant_id=$1 and id=$2", [f.tenantId, f.sourceId]);
    expect((await getBuyerQuote(f.tenantId, f.session, saved.quoteId)).total_cents).toBe(5200);
    await expect(restoreStorePricingQuote(f.store, f.session, saved.quoteId, 0)).rejects.toThrow("revogados");
  });

  it("uses the authorized custom domain and keeps the legacy URL for an unpublished store", async () => {
    const f = await fixture();
    vi.stubEnv("COMMERCE_CUSTOM_DOMAINS", JSON.stringify({ "store.example.test": f.store.slug }));
    try {
      expect(await pricingQuotePublicLinks(f.tenantId, f.token)).toEqual({ url: `https://store.example.test/proposta/${f.token}`, pdfUrl: `https://store.example.test/api/store/${f.store.slug}/pricing-quotes/${f.token}/pdf` });
      await getPool().query("update commerce_stores set status='draft' where tenant_id=$1", [f.tenantId]);
      expect(await pricingQuotePublicUrl(f.tenantId, f.token)).toBe(`https://platform.test/q/${f.token}`);
    } finally { vi.stubEnv("COMMERCE_CUSTOM_DOMAINS", "{}"); }
  });
});
