// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import { getPool } from "@/lib/db/client";
import { calculateCart } from "@/domain/commerce/commerce";
import {
  buyerOrders,
  buyerOrderConditions,
  commerceProducts,
  commercePaymentTenant,
  createBuyerSession,
  createCommerceOrder,
  findBuyerSession,
  getCommerceStore,
  replaceCart,
  saveCommerceStore,
  hashCommerceToken,
  calculateCommerceCart,
  cartView,
  geometryHash,
  getCommerceAdmin,
} from "@/repositories/commerce";
import { checkoutPayment, savePaymentConnection } from "@/services/commerce/payments";
import { buyerPaymentState, refreshDirectPayment, startDirectPayment } from "@/services/commerce/transparent-payments";
import { authorizedCommerceOrder, mutateCommerceProof, readCommerceProofs, assertCommerceProofsReady } from "@/services/commerce/order-artworks";
import { verifyBuyerCode } from "@/services/commerce/buyer-auth";
import type { StoreAdminInput } from "@/domain/commerce/schemas";
import {
  createVideoUpload,
  lockVideoUpload,
  markVideoReady,
  assertCommerceVideosReady,
} from "@/repositories/commerce-media";
import { commerceVideoPath } from "@/domain/commerce/product-media";
import { testCommerceBilling } from "../fixtures/commerce-checkout";
import { getOrderWorkspace, getOrderWorkspaceItem, markOrderSeen } from "@/repositories/commerce-orders";
import { userHasPermission } from "@/repositories/users";
import { getCurrentSession } from "@/lib/auth/session";
import { GET as orderFiles } from "@/app/api/commerce/admin/orders/[orderId]/files/route";
import { POST as orderAction } from "@/app/api/commerce/admin/orders/[orderId]/route";
import { POST as paymentWebhook } from "@/app/api/store/[slug]/payment-webhook/route";
import { createHmac } from "node:crypto";
import { PURCHASE_CONDITIONS_VERSION } from "@/domain/commerce/purchase-conditions";
import { deleteCommerceOrder } from "@/repositories/commerce-orders";
import { orderDeletionConfirmation } from "@/domain/commerce/order-deletion";
import { readCheckoutDraft, saveCheckoutDraft } from "@/repositories/commerce-checkout-draft";
import { createBuyerQuote, getBuyerQuote, listBuyerQuotes, restoreBuyerQuote } from "@/repositories/commerce-buyer-quotes";
import { emptyContact } from "@/domain/commerce/checkout-draft";
import { generateBuyerQuotePdf } from "@/services/pdf/commerce-buyer-quote-pdf";
import { changePendingOrder } from "@/services/commerce/pending-order";
import * as imposition from "@/services/artwork/imposition";
import { processCommerceOrderNotifications } from "@/services/commerce/order-notifications";
import { sendStoreEmail } from "@/services/email/store-email";
vi.mock("@/services/email/store-email", () => ({ sendStoreEmail: vi.fn(async () => ({ sent: true, provider: "test", message: "accepted" })) }));
vi.mock("@/lib/auth/session", () => ({ getCurrentSession: vi.fn() }));
const objects = vi.hoisted(() => new Map<string, { bytes: Uint8Array; contentType: string }>());
vi.mock("@/services/storage/artwork-storage", async importOriginal => ({
  ...await importOriginal<typeof import("@/services/storage/artwork-storage")>(),
  uploadArtworkObject: vi.fn(async (input: { path: string; bytes: Uint8Array; contentType: string }) => { objects.set(input.path, input); return input.path; }),
  downloadArtworkObject: vi.fn(async (path: string) => objects.get(path) ?? null),
  deleteArtworkObject: vi.fn(async (path: string) => { objects.delete(path); }),
}));
const url = process.env.COMMERCE_TEST_DATABASE_URL;
describe.skipIf(!url)("commerce isolated Postgres integration", () => {
  let tenantId: string;
  let actorId: string;
  let platformId: string;
  let variantId: string;
  let otherTenant: string;
  let published: StoreAdminInput;
  async function inviteFor(order: Awaited<ReturnType<typeof authorizedCommerceOrder>>, proofs?: Array<{ lineId: string; side: string; revision: number }>, actor: string | null = actorId) {
    const manifest = proofs ?? (await getPool().query("select line_id as \"lineId\",side,revision from commerce_artwork_proofs where tenant_id=$1 and order_id=$2", [order.tenant_id, order.id])).rows;
    return mutateCommerceProof(new Request("https://store.test/proofs", { method: "POST", body: JSON.stringify({ action: "request_review", proofs: manifest }) }), order, actor);
  }
  beforeAll(async () => {
    if (
      !url ||
      !url.includes("127.0.0.1") ||
      !new URL(url).pathname.startsWith("/commerce_test_")
    )
      throw new Error("Only the isolated test database is allowed.");
    process.env.DATABASE_URL = url;
    process.env.DATABASE_SSL = "false";
    process.env.COMMERCE_ENABLED = "true";
    const pool = getPool();
    tenantId = (
      await pool.query("select id from tenants where slug='ground-shop'")
    ).rows[0].id;
    actorId = (
      await pool.query(
        "insert into app_users(email,name,password_hash,status) values('commerce-admin@example.test','Admin teste','not-a-password','active') returning id",
      )
    ).rows[0].id;
    await pool.query(
      "insert into tenant_members(tenant_id,user_id,role_id,status) select $1,$2,id,'active' from roles where key='owner'",
      [tenantId, actorId],
    );
    platformId = (
      await pool.query(
        "select id from platform_rules where tenant_id=$1 limit 1",
        [tenantId],
      )
    ).rows[0].id;
    variantId = (
      await pool.query(
        "select id from product_variants where tenant_id=$1 limit 1",
        [tenantId],
      )
    ).rows[0].id;
    otherTenant = (
      await pool.query(
        "insert into tenants(name,slug) values('Outra loja','other-store') returning id",
      )
    ).rows[0].id;
  });
  afterAll(async () => {
    await getPool().end();
    globalThis.__pricingPool = undefined;
  });
  it("publishes explicitly without exposing another tenant", async () => {
    expect(await getCommerceStore("ground-shop")).toBeNull();
    const input: StoreAdminInput = {
      enabled: true,
      status: "published",
      platformId,
      settings: {
        name: "Ground Shop",
        description: "Produtos personalizados",
        logoUrl: "https://liaflow-calcula.vercel.app/brands/ground-shop.jpeg",
        bannerUrl: "",
        accent: "#047857",
        contactEmail: "test@example.test",
        contactPhone: "",
        pickupEnabled: true,
        pickupAddress: "Rua de teste, 100",
        deliveryEnabled: false,
        deliveryCents: 0,
        deliveryDescription: "",
        terms: "Condições do piloto de teste.",
      },
      products: [
        {
          variantId,
          name: "Botton personalizado",
          description: "Produto de teste",
          category: "Bottons",
          imageUrl:
            "https://liaflow-calcula.vercel.app/brands/ground-shop.jpeg",
          active: true,
          minQuantity: 1,
          maxQuantity: 1000,
          maxArtworks: 3,
          personalized: false,
          pricingRule: "total",
        },
      ],
    };
    await saveCommerceStore(actorId, tenantId, { ...input, status: "draft" });
    await getPool().query("insert into commerce_payment_connections(tenant_id,manual_enabled,manual_instructions) values($1,true,'Pagar na loja')", [tenantId]);
    await saveCommerceStore(actorId, tenantId, input);
    published = input;
    expect((await getCommerceStore("ground-shop"))?.tenant_id).toBe(tenantId);
    expect(await getCommerceStore("other-store")).toBeNull();
    await expect(
      saveCommerceStore(actorId, otherTenant, input),
    ).rejects.toThrow();
    await expect(
      getPool().query(
        "insert into commerce_stores(tenant_id,platform_id) values($1,$2)",
        [otherTenant, platformId],
      ),
    ).rejects.toMatchObject({ code: "23503" });
  });
  it("denies raw browser role access and scopes opaque sessions", async () => {
    const created = await createBuyerSession(tenantId);
    expect(await findBuyerSession(otherTenant, created.token)).toBeNull();
    const client = await getPool().connect();
    try {
      await client.query("set role anon");
      await expect(
        client.query("select * from commerce_orders"),
      ).rejects.toMatchObject({ code: "42501" });
    } finally {
      await client.query("reset role");
      client.release();
    }
  });
  it("persists the cart and creates only one order under concurrent checkout", async () => {
    const { session, token } = await createBuyerSession(tenantId);
    const store = (await getCommerceStore("ground-shop"))!;
    const products = await commerceProducts(tenantId);
    const customer = (
      await getPool().query(
        "insert into commerce_customers(tenant_id,email,name) values($1,'buyer@example.test','Cliente teste') returning id",
        [tenantId],
      )
    ).rows[0].id;
    await getPool().query(
      "update commerce_sessions set customer_id=$2 where id=$1",
      [session.id, customer],
    );
    session.customer_id = customer;
    await getPool().query(
      "insert into commerce_payment_connections(tenant_id,manual_enabled,manual_instructions) values($1,true,'Pagar na retirada') on conflict(tenant_id) do update set manual_enabled=true,manual_instructions=excluded.manual_instructions",
      [tenantId],
    );
    const lines = [
      {
        id: crypto.randomUUID(),
        productId: products[0].id,
        quantity: 20,
        artworkName: "",
        artworkId: null,
      },
    ];
    await replaceCart(store, session, 0, lines);
    await expect(replaceCart(store, session, 0, lines)).rejects.toThrow(
      "outra aba",
    );
    const total = calculateCart(lines, products).totalCents;
    const input = {
      revision: 1,
      expectedTotalCents: total,
      delivery: "pickup" as const,
      address: null,
      billing: testCommerceBilling,
      deliveryAddressSameAsBilling: true,
      provider: "manual" as const,
      acceptedTerms: true as const,
    };
    await expect(
      createCommerceOrder(store, session, { ...input, expectedTotalCents: 1 }),
    ).rejects.toThrow("preço mudou");
    const [a, b] = await Promise.all([
      createCommerceOrder(store, session, input),
      createCommerceOrder(store, session, input),
    ]);
    expect(a.id).toBe(b.id);
    expect(await buyerOrders(tenantId, customer)).toHaveLength(1);
    expect(await buyerOrders(otherTenant, customer)).toEqual([]);
    const order = (
      await getPool().query("select * from commerce_orders where id=$1", [a.id])
    ).rows[0];
    expect(order.total_cents).toBe(total);
    expect(order.payment_status).toBe("pending");
    const pendingCart = await cartView(store, (await findBuyerSession(tenantId, token))!);
    expect(pendingCart.pendingOrder).toMatchObject({ id: a.id, shipping_cents: 0 });
    expect(pendingCart.calculation?.totalCents).toBe(total);
    expect(order.snapshot.termsVersion).toBe(PURCHASE_CONDITIONS_VERSION);
    expect(order.snapshot.terms).toContain("Quem participa da compra");
    expect(order.snapshot.terms).toContain(store.settings.terms);
    expect(Number.isFinite(Date.parse(order.snapshot.termsAcceptedAt))).toBe(true);
    const recorded = order.snapshot.terms;
    await getPool().query("update commerce_stores set settings=jsonb_set(settings,'{terms}',to_jsonb($2::text)) where tenant_id=$1", [tenantId, "Texto alterado após a compra"]);
    expect(await buyerOrderConditions(tenantId, customer, a.id)).toBe(recorded);
    await expect(buyerOrderConditions(otherTenant, customer, a.id)).rejects.toThrow("não encontradas");
    await expect(buyerOrderConditions(tenantId, crypto.randomUUID(), a.id)).rejects.toThrow("não encontradas");
    await getPool().query("update commerce_stores set settings=jsonb_set(settings,'{terms}',to_jsonb($2::text)) where tenant_id=$1", [tenantId, store.settings.terms]);
    expect(
      (
        await getPool().query(
          "select cart from commerce_sessions where id=$1",
          [session.id],
        )
      ).rows[0].cart,
    ).toEqual(lines);
    await expect(replaceCart(store, session, 1, [])).rejects.toThrow("pedido aguardando pagamento");
    await getPool().query("update commerce_orders set payment_status='paid' where tenant_id=$1 and id=$2", [tenantId, a.id]);
    expect((await getPool().query("select cart,revision from commerce_sessions where id=$1", [session.id])).rows[0]).toMatchObject({ cart: [], revision: 2 });
  });
  it("limits login attempts, isolates challenges and rotates the session token", async () => {
    const { session, token } = await createBuyerSession(tenantId);
    const other = await createBuyerSession(tenantId);
    const store = (await getCommerceStore("ground-shop"))!;
    const insertChallenge = async () => {
      const id = crypto.randomUUID();
      await getPool().query(
        "insert into commerce_login_challenges(id,tenant_id,session_id,email,name,code_hash) values($1,$2,$3,'otp@example.test','OTP teste',$4)",
        [id, tenantId, session.id, hashCommerceToken(`${id}:123456`)],
      );
      return id;
    };
    const locked = await insertChallenge();
    await expect(
      verifyBuyerCode(store, other.session, locked, "123456"),
    ).rejects.toThrow("Código inválido");
    for (let i = 0; i < 5; i++) {
      await expect(
        verifyBuyerCode(store, session, locked, "000000"),
      ).rejects.toThrow("Código inválido");
    }
    await expect(
      verifyBuyerCode(store, session, locked, "123456"),
    ).rejects.toThrow("Código inválido");
    const valid = await insertChallenge();
    const rotated = await verifyBuyerCode(store, session, valid, "123456");
    expect(await findBuyerSession(tenantId, token)).toBeNull();
    expect(
      (await findBuyerSession(tenantId, rotated))?.customer_id,
    ).toBeTruthy();
    await expect(
      verifyBuyerCode(store, session, valid, "123456"),
    ).rejects.toThrow("Código inválido");
  });
  it("keeps signed payment reconciliation addressable when the store is disabled", async () => {
    await getPool().query(
      "update commerce_stores set enabled=false where tenant_id=$1",
      [tenantId],
    );
    expect(await getCommerceStore("ground-shop", true)).toBeNull();
    expect(await commercePaymentTenant("ground-shop")).toBe(tenantId);
    await getPool().query(
      "update commerce_stores set enabled=true where tenant_id=$1",
      [tenantId],
    );
  });
  it("persists galleries and only accepts completed video uploads from the same tenant", async () => {
    const previousUrl = process.env.SUPABASE_URL;
    process.env.SUPABASE_URL = "https://storage.example.test";
    const client = await getPool().connect();
    try {
      const upload = await createVideoUpload(tenantId, actorId, {
        fileName: "demo.mp4",
        fileSize: 100,
        mimeType: "video/mp4",
      });
      const video = {
        id: upload.id,
        kind: "video" as const,
        url: `https://storage.example.test/storage/v1/object/public/commerce-videos/${commerceVideoPath(tenantId, upload.id, "video/mp4")}`,
      };
      await expect(
        assertCommerceVideosReady(tenantId, [{ media: [video] }]),
      ).rejects.toThrow("não foi validado");
      await expect(
        lockVideoUpload(client, otherTenant, actorId, upload.id),
      ).rejects.toMatchObject({ status: 404 });
      await client.query("begin");
      const locked = await lockVideoUpload(
        client,
        tenantId,
        actorId,
        upload.id,
      );
      await markVideoReady(client, locked);
      await client.query("commit");
      await expect(
        assertCommerceVideosReady(otherTenant, [{ media: [video] }]),
      ).rejects.toThrow("outra loja");
      await expect(
        assertCommerceVideosReady(tenantId, [
          { media: [{ ...video, url: "https://attacker.test/video.mp4" }] },
        ]),
      ).rejects.toThrow();
      const media = [
        {
          id: crypto.randomUUID(),
          kind: "image" as const,
          url: published.products[0].imageUrl,
        },
        video,
      ];
      await saveCommerceStore(actorId, tenantId, {
        ...published,
        products: [{ ...published.products[0], media }],
      });
      expect((await commerceProducts(tenantId))[0].media).toEqual(media);
      await client.query("set role anon");
      await expect(
        client.query("select * from commerce_video_uploads"),
      ).rejects.toMatchObject({ code: "42501" });
      await client.query("reset role");
    } finally {
      await client.query("rollback");
      await client.query("reset role");
      client.release();
      if (previousUrl === undefined) delete process.env.SUPABASE_URL;
      else process.env.SUPABASE_URL = previousUrl;
    }
  });
  it("freezes billing separately from login identity and derives copied or custom delivery", async () => {
    await saveCommerceStore(actorId, tenantId, { ...published, settings: { ...published.settings, deliveryEnabled: true, deliveryDescription: "Entrega de teste", deliveryCents: 1200 } });
    const store = (await getCommerceStore("ground-shop"))!, products = await commerceProducts(tenantId);
    const customerId = (await getPool().query("insert into commerce_customers(tenant_id,email,name) values($1,'billing-buyer@example.test','Comprador verificado') returning id", [tenantId])).rows[0].id;
    const billing = { ...testCommerceBilling, name: "Empresa faturada", document: "11.222.333/0001-81" };
    const destination = { name: "Pessoa que recebe", phone: "11999990000", document: "", postalCode: "20040020", street: "Rua da entrega", number: "20", complement: "", district: "Centro", city: "Rio de Janeiro", state: "RJ" as const, attention: "Portaria" };
    const createdIds: string[] = [];
    for (const same of [true, false]) {
      const { session } = await createBuyerSession(tenantId);
      session.customer_id = customerId;
      await getPool().query("update commerce_sessions set customer_id=$2 where id=$1", [session.id, customerId]);
      const lines = [{ id: crypto.randomUUID(), productId: products[0].id, quantity: 10, artworkName: "", artworkId: null }];
      await replaceCart(store, session, 0, lines);
      const created = await createCommerceOrder(store, session, { revision: 1, expectedTotalCents: calculateCart(lines, products).totalCents + 1200, delivery: "delivery", address: destination, billing, deliveryAddressSameAsBilling: same, provider: "manual", acceptedTerms: true });
      createdIds.push(created.id);
      const order = await authorizedCommerceOrder(tenantId, created.id, customerId);
      expect(order.snapshot.billing).toMatchObject({ name: "Empresa faturada", document: "11222333000181", personType: "J" });
      expect(order.snapshot.customer).toMatchObject({ name: "Comprador verificado", email: "billing-buyer@example.test" });
      expect(order.snapshot.address?.name).toBe(same ? "Empresa faturada" : "Pessoa que recebe");
      expect(order.snapshot.address?.street).toBe(same ? testCommerceBilling.street : destination.street);
      expect(order.snapshot.address?.attention).toBe(same ? "" : "Portaria");
    }
    expect(await buyerOrders(otherTenant, customerId)).toEqual([]);
    const saved = await buyerOrders(tenantId, customerId);
    expect(saved).toHaveLength(2);
    expect(saved.every(order => order.billing?.name === "Empresa faturada")).toBe(true);
    await getPool().query("update commerce_orders set snapshot=snapshot-'billing'-'deliveryAddressSameAsBilling' where tenant_id=$1 and id=$2", [tenantId, createdIds[0]]);
    expect((await buyerOrders(tenantId, customerId)).find(order => order.id === createdIds[0])?.billing).toBeNull();
  });
  it("preserves staff-prepared orders, protects drafts and requires versioned buyer approval before production", async () => {
    await getPool().query("update product_variants set print_width_mm=35,print_height_mm=35 where id=$1", [variantId]);
    await saveCommerceStore(actorId, tenantId, { ...published, products: [{ ...published.products[0], personalized: true, artworkOptions: { allowTeamPreparation: true, discountFixedCents: 150, maxDiscountPercent: 10 } }] });
    const store = (await getCommerceStore("ground-shop"))!;
    const products = await commerceProducts(tenantId), product = products[0];
    const { session } = await createBuyerSession(tenantId);
    const customer = (await getPool().query("insert into commerce_customers(tenant_id,email,name) values($1,'proof-buyer@example.test','Cliente da prova') returning id", [tenantId])).rows[0].id;
    session.customer_id = customer;
    await getPool().query("update commerce_sessions set customer_id=$2 where id=$1", [session.id, customer]);
    const bytes = await sharp({ create: { width: 700, height: 700, channels: 4, background: "#159955" } }).png().toBuffer();
    objects.set("test/original.png", { bytes, contentType: "image/png" });
    const artId = (await getPool().query("insert into commerce_artworks(tenant_id,session_id,product_id,storage_path,file_name,content_hash) values($1,$2,$3,'test/original.png','arte.png','test') returning id", [tenantId, session.id, product.id])).rows[0].id;
    const line = { id: crypto.randomUUID(), productId: product.id, quantity: 20, artworkName: "Arte da equipe", artworkId: artId, preparation: "team" as const };
    expect((await calculateCommerceCart(tenantId, session.id, [line], products)).artworkDiscountCents).toBe(0);
    await replaceCart(store, session, 0, [line]);
    const created = await createCommerceOrder(store, session, { revision: 1, expectedTotalCents: calculateCart([line], products).totalCents, delivery: "pickup", address: null, billing: testCommerceBilling, deliveryAddressSameAsBilling: true, provider: "manual", acceptedTerms: true });
    const order = await authorizedCommerceOrder(tenantId, created.id, customer);
    await expect(authorizedCommerceOrder(otherTenant, order.id, customer)).rejects.toMatchObject({ status: 404 });
    await expect(authorizedCommerceOrder(tenantId, order.id, crypto.randomUUID())).rejects.toMatchObject({ status: 404 });
    await expect(assertCommerceProofsReady(getPool(), order)).rejects.toMatchObject({ status: 409 });
    const mutate = (action: string, revision: number, actor: string | null = actorId, frame: Record<string, unknown> = {}) => mutateCommerceProof(new Request("https://store.test/proof", { method: "POST", body: JSON.stringify({ action, lineId: line.id, revision, ...frame, ...(actor ? { note: "Preparação de teste da equipe." } : {}) }) }), order, actor);
    await expect(mutate("prepare", 1, null)).rejects.toMatchObject({ status: 403 });
    await expect(mutate("approve", 1)).rejects.toMatchObject({ status: 403 });
    expect(await (await mutate("prepare", 1, actorId, { scale: .5, backgroundColor: "#247a9f" })).json()).toMatchObject({ revision: 2 });
    await expect(mutate("approve", 2, null)).rejects.toMatchObject({ status: 409 });
    const view = await (await readCommerceProofs(new Request("https://store.test/proofs"), order)).json();
    expect(view.proofs[0].prepared).toBe(false);
    expect(view.proofs[0].crop.backgroundColor).toBe("#247a9f");
    await expect(readCommerceProofs(new Request(`https://store.test/proofs?lineId=${line.id}&asset=source`), order)).rejects.toMatchObject({ status: 409 });
    await mutate("publish", 2);
    await expect(readCommerceProofs(new Request(`https://store.test/proofs?lineId=${line.id}&asset=prepared`), order)).rejects.toMatchObject({ status: 409 });
    await inviteFor(order);
    expect((await readCommerceProofs(new Request(`https://store.test/proofs?lineId=${line.id}&asset=prepared`), order)).status).toBe(200);
    await expect(mutate("approve", 1, null)).rejects.toMatchObject({ status: 409 });
    await mutate("approve", 2, null);
    await mutate("approve", 2, null);
    await expect(assertCommerceProofsReady(getPool(), order)).resolves.toBeUndefined();
    expect((await getPool().query("select count(*)::integer as count from commerce_order_events where order_id=$1 and type='artwork.approve'", [order.id])).rows[0].count).toBe(1);
    expect((await authorizedCommerceOrder(tenantId, order.id, customer)).total_cents).toBe(order.total_cents);
    await expect(mutate("prepare", 2)).rejects.toMatchObject({ status: 403 });
    await mutateCommerceProof(new Request("https://store.test/proof", { method: "POST", body: JSON.stringify({ action: "reopen", lineId: line.id, revision: 2, note: "Cliente solicitou um ajuste na arte aprovada.", confirmApprovedChange: true }) }), order, actorId, false, true);
    await mutate("prepare", 3);
    await expect(assertCommerceProofsReady(getPool(), order)).rejects.toMatchObject({ status: 409 });
    await expect(mutate("approve", 2, null)).rejects.toMatchObject({ status: 409 });
    await getPool().query("update commerce_orders set fulfillment_status='production' where id=$1", [order.id]);
    const count = objects.size;
    await expect(mutate("prepare", 3)).rejects.toMatchObject({ status: 409 });
    expect(objects.size).toBe(count);
    await getPool().query("update commerce_artworks set prepared_path='test/prepared.png',crop=$2,approved_at=now() where id=$1", [artId, JSON.stringify({ geometryHash: geometryHash(product) })]);
    const self = { ...line, id: crypto.randomUUID(), preparation: "customer" as const };
    const benefit = await calculateCommerceCart(tenantId, session.id, [self], products);
    expect(benefit.artworkDiscountCents).toBeGreaterThan(0);
    expect((await calculateCommerceCart(otherTenant, session.id, [self], products)).artworkDiscountCents).toBe(0);
    expect((await calculateCommerceCart(tenantId, crypto.randomUUID(), [self], products)).artworkDiscountCents).toBe(0);
    expect((await calculateCommerceCart(tenantId, session.id, [self], [{ ...product, margins: { ...product.margins, bleedMm: product.margins.bleedMm + 1 } }])).artworkDiscountCents).toBe(0);
    const client = await getPool().connect();
    try { await client.query("set role anon"); await expect(client.query("select * from commerce_artwork_proofs")).rejects.toMatchObject({ code: "42501" }); }
    finally { await client.query("reset role"); client.release(); }
  });
  it("requests a single complete review batch, fences stale invitations and keeps customer approval mandatory", async () => {
    vi.stubEnv("APP_URL", "https://panel.example.test");
    const pool = getPool();
    const original = (await pool.query("select * from commerce_orders where tenant_id=$1 and snapshot->'customer'->>'email'='proof-buyer@example.test' limit 1", [tenantId])).rows[0];
    const source = (await pool.query("select * from commerce_artwork_proofs where tenant_id=$1 and order_id=$2 limit 1", [tenantId, original.id])).rows[0];
    const { session } = await createBuyerSession(tenantId);
    const lines = [0, 1].map(index => ({ ...original.snapshot.lines[0], id: crypto.randomUUID(), artworkName: `Arte ${index + 1}` }));
    const snapshot = { ...original.snapshot, lines, items: [...original.snapshot.items, ...original.snapshot.items] };
    const created = (await pool.query(`insert into commerce_orders(tenant_id,customer_id,session_id,cart_revision,snapshot,subtotal_cents,shipping_cents,total_cents,provider)
      values($1,$2,$3,0,$4,$5,0,$5,'manual') returning *`, [tenantId, original.customer_id, session.id, JSON.stringify(snapshot), original.subtotal_cents * 2])).rows[0];
    for (const line of lines) await pool.query(`insert into commerce_artwork_proofs(tenant_id,order_id,line_id,artwork_id,source_path,prepared_path,crop)
      values($1,$2,$3,$4,$5,$6,$7)`, [tenantId, created.id, line.id, source.artwork_id, source.source_path, source.prepared_path, source.crop]);
    const order = await authorizedCommerceOrder(tenantId, created.id, original.customer_id);
    const change = (index: number, action: string, revision = 1, actor: string | null = actorId) => mutateCommerceProof(new Request("https://store.test/proofs", { method: "POST", body: JSON.stringify({ action, lineId: lines[index].id, side: "front", revision, ...(actor ? { note: "Conferência da equipe de produção." } : {}) }) }), order, actor);
    await expect(inviteFor(order)).rejects.toMatchObject({ status: 409 });
    await change(0, "publish");
    expect((await (await readCommerceProofs(new Request("https://store.test/proofs"), order, true)).json()).review).toMatchObject({ reviewed: 1, total: 2, ready: false });
    expect((await pool.query("select count(*)::integer as count from commerce_order_notifications where order_id=$1 and event_type like 'artwork.%'", [order.id])).rows[0].count).toBe(0);
    await expect(inviteFor(order)).rejects.toMatchObject({ status: 409 });
    await change(1, "publish");
    await pool.query("update commerce_orders set payment_environment='test' where id=$1", [order.id]);
    await expect(inviteFor(order)).rejects.toMatchObject({ status: 409 });
    await pool.query("update commerce_orders set payment_environment='production' where id=$1", [order.id]);
    const oldManifest = lines.map(line => ({ lineId: line.id, side: "front", revision: 1 }));
    await expect(inviteFor(order, oldManifest.slice(0, 1))).rejects.toMatchObject({ status: 409 });
    await expect(inviteFor(order, oldManifest, null)).rejects.toMatchObject({ status: 403 });
    const requests = await Promise.all([inviteFor(order), inviteFor(order)]);
    const responses = await Promise.all(requests.map(response => response.json()));
    expect(responses.map(response => response.alreadyRequested).sort()).toEqual([false, true]);
    expect((await pool.query("select count(*)::integer as count from commerce_order_notifications where order_id=$1 and event_type='artwork.review_requested'", [order.id])).rows[0].count).toBe(1);
    await expect(assertCommerceProofsReady(pool, order)).rejects.toMatchObject({ status: 409 });
    await pool.query("update commerce_order_notifications set status='skipped' where order_id=$1 and event_type<>'artwork.review_requested'", [order.id]);
    await change(0, "prepare");
    await expect(change(1, "approve", 1, null)).rejects.toMatchObject({ status: 409 });
    vi.mocked(sendStoreEmail).mockClear();
    await processCommerceOrderNotifications(tenantId, 5, order.id);
    expect(sendStoreEmail).not.toHaveBeenCalled();
    expect((await pool.query("select status from commerce_order_notifications where order_id=$1 and event_type='artwork.review_requested'", [order.id])).rows[0].status).toBe("skipped");
    await change(0, "publish", 2);
    await expect(inviteFor(order, oldManifest)).rejects.toMatchObject({ status: 409 });
    await inviteFor(order);
    await pool.query("update commerce_order_notifications set status='failed',attempts=5,last_error_code='smtp_unavailable' where order_id=$1 and status='pending' and event_type='artwork.review_requested'", [order.id]);
    expect(await (await inviteFor(order)).json()).toMatchObject({ alreadyRequested: false, status: "pending" });
    expect((await pool.query("select count(*)::integer as count from commerce_order_notifications where order_id=$1 and event_type='artwork.review_requested'", [order.id])).rows[0].count).toBe(2);
    await processCommerceOrderNotifications(tenantId, 5, order.id);
    expect(sendStoreEmail).toHaveBeenCalledTimes(1);
    expect(vi.mocked(sendStoreEmail).mock.calls[0][1].text).toContain("frente e verso");
    expect(vi.mocked(sendStoreEmail).mock.calls[0][1].text).toContain("?artes=aprovar#artes-do-pedido");
    expect(await (await inviteFor(order)).json()).toMatchObject({ alreadyRequested: true, status: "sent" });
    await change(0, "approve", 2, null); await change(1, "approve", 1, null);
    await assertCommerceProofsReady(pool, order);
    await expect(inviteFor(order)).rejects.toMatchObject({ status: 409 });
  });
  it.each([false, true])("persists double-sided instructions, validates both artworks and prints six faces for three units (different back: %s)", async differentBack => {
    const previousProduct = (await commerceProducts(tenantId))[0];
    const configuration = { ...published, products: [{ ...published.products[0], personalized: true, artworkOptions: { allowTeamPreparation: false, doubleSided: true, rimColor: "black" as const, discountFixedCents: 0, maxDiscountPercent: 10 } }] };
    await saveCommerceStore(actorId, tenantId, configuration);
    const generator = vi.spyOn(imposition, "generatePrintPdf");
    try {
      const store = (await getCommerceStore("ground-shop"))!, products = await commerceProducts(tenantId), product = products[0];
      const { session } = await createBuyerSession(tenantId);
      const customer = (await getPool().query("insert into commerce_customers(tenant_id,email,name) values($1,$2,'Cliente duas faces') returning id", [tenantId, `faces-${crypto.randomUUID()}@example.test`])).rows[0].id;
      session.customer_id = customer;
      await getPool().query("update commerce_sessions set customer_id=$2 where id=$1", [session.id, customer]);
      const bytes = await sharp({ create: { width: 300, height: 300, channels: 4, background: "#159955" } }).png().toBuffer();
      const path = `test/${crypto.randomUUID()}.png`; objects.set(path, { bytes, contentType: "image/png" });
      const crop = { geometryHash: geometryHash(product), scale: 1, offsetX: 0, offsetY: 0, rotationDegrees: 0 };
      const createArt = async (sessionId = session.id) => (await getPool().query("insert into commerce_artworks(tenant_id,session_id,product_id,storage_path,prepared_path,file_name,content_hash,crop,approved_at) values($1,$2,$3,$4,$4,'arte.png','test',$5,now()) returning id", [tenantId, sessionId, product.id, path, JSON.stringify(crop)])).rows[0].id;
      const front = await createArt(), back = differentBack ? await createArt() : null;
      const foreign = await createArt((await createBuyerSession(tenantId)).session.id);
      const line = { id: crypto.randomUUID(), productId: product.id, quantity: 3, artworkName: "Chaveiro do evento", artworkId: front, backArtworkId: back, productionNotes: "Frente e verso na mesma orientação.", preparation: "customer" as const };
      await expect(replaceCart(store, session, 0, [{ ...line, backArtworkId: foreign }])).rejects.toMatchObject({ status: 403 });
      await replaceCart(store, session, 0, [line]);
      const input = { revision: 1, expectedTotalCents: calculateCart([line], products).totalCents, delivery: "pickup" as const, address: null, billing: testCommerceBilling, deliveryAddressSameAsBilling: true, provider: "manual" as const, acceptedTerms: true as const };
      if (back) {
        await getPool().query("update commerce_artworks set approved_at=null where id=$1", [back]);
        await expect(createCommerceOrder(store, session, input)).rejects.toMatchObject({ status: 400 });
        await getPool().query("update commerce_artworks set approved_at=now() where id=$1", [back]);
      }
      const created = await createCommerceOrder(store, session, input), order = await authorizedCommerceOrder(tenantId, created.id, customer);
      expect(order.snapshot.lines[0]).toMatchObject(line);
      const proofs = (await (await readCommerceProofs(new Request("https://store.test/proofs"), order)).json()).proofs;
      expect(proofs).toHaveLength(2);
      expect(proofs.map((proof: { artworkId: string }) => proof.artworkId)).toEqual([front, back || front]);
      expect(proofs[0].productionNotes).toBe(line.productionNotes);
      await assertCommerceProofsReady(getPool(), order);
      const action = (action: string, revision: number, actor: string | null) => mutateCommerceProof(new Request("https://store.test/proof", { method: "POST", body: JSON.stringify({ action, side: "back", lineId: line.id, revision, ...(actor ? { note: "Ajustar somente a face do verso." } : {}) }) }), order, actor);
      await action("prepare", 1, actorId);
      const frontProof = (await getPool().query("select revision,approved_at from commerce_artwork_proofs where tenant_id=$1 and order_id=$2 and side='front'", [tenantId, order.id])).rows[0];
      expect(frontProof.revision).toBe(1); expect(frontProof.approved_at).toBeTruthy();
      await expect(assertCommerceProofsReady(getPool(), order)).rejects.toMatchObject({ status: 409 });
      await action("publish", 2, actorId); await inviteFor(order); await action("approve", 2, null);
      await assertCommerceProofsReady(getPool(), order);
      expect(await getOrderWorkspaceItem(tenantId, actorId, order.id)).toMatchObject({ required_artworks: 2, prepared_artworks: 2, approved_artworks: 2 });
      await getPool().query("update commerce_orders set payment_status='paid' where id=$1", [order.id]);
      vi.mocked(getCurrentSession).mockResolvedValue({ userId: actorId, tenantId, role: "owner", email: "commerce-admin@example.test" });
      const response = await orderFiles(new Request(`https://store.test/api/commerce/admin/orders/${order.id}/files?pdf=1&cutLines=0`), { params: Promise.resolve({ orderId: order.id }) });
      expect(response.status).toBe(200); expect(response.headers.get("content-type")).toBe("application/pdf");
      expect(generator).toHaveBeenCalledTimes(1);
      expect(generator.mock.calls[0][0].map(art => [art.id, art.quantity])).toEqual([[`${line.id}:front`, 3], [`${line.id}:back`, 3]]);
      expect((await generator.mock.results[0].value).plan.copyCount).toBe(6);
      await expect(authorizedCommerceOrder(otherTenant, order.id, customer)).rejects.toMatchObject({ status: 404 });
    } finally {
      generator.mockRestore();
      await saveCommerceStore(actorId, tenantId, { ...published, products: [{ ...published.products[0], personalized: previousProduct.personalized, artworkOptions: previousProduct.artworkOptions }] });
    }
  });
  it("isolates staff worklists and persists per-user unread markers without hiding later changes", async () => {
    const viewer = (await getPool().query("insert into app_users(email,name,password_hash,status) values('worklist-viewer@example.test','Produção','unused','active') returning id")).rows[0].id;
    await getPool().query("insert into tenant_members(tenant_id,user_id,role_id,status) select $1,$2,id,'active' from roles where key='viewer'", [tenantId, viewer]);
    expect(await userHasPermission(viewer, tenantId, 'commerce:orders:read')).toBe(true);
    expect(await userHasPermission(viewer, tenantId, 'commerce:orders:manage')).toBe(false);
    expect(await userHasPermission(viewer, tenantId, 'commerce:artworks:write')).toBe(false);
    const initial = await getOrderWorkspace(tenantId, viewer);
    expect(initial.summary.unread).toBe(initial.summary.total);
    expect(initial.summary.total).toBeGreaterThan(0);
    expect((await getOrderWorkspace(otherTenant, viewer)).orders).toEqual([]);
    const row = initial.orders[0];
    expect(await getOrderWorkspaceItem(otherTenant, viewer, row.id)).toBeNull();
    expect(await markOrderSeen(otherTenant, viewer, row.id, row.activity_at)).toBe(false);
    await markOrderSeen(tenantId, viewer, row.id, row.activity_at);
    expect((await getOrderWorkspace(tenantId, viewer)).summary.unread).toBe(initial.summary.total - 1);
    expect((await getOrderWorkspace(tenantId, actorId)).summary.unread).toBe(initial.summary.total);
    await getPool().query("select pg_sleep(0.01)");
    await getPool().query("update commerce_orders set updated_at=clock_timestamp() where tenant_id=$1 and id=$2", [tenantId, row.id]);
    await markOrderSeen(tenantId, viewer, row.id, row.activity_at);
    expect((await getOrderWorkspaceItem(tenantId, viewer, row.id))?.unread).toBe(true);
    const latest = (await getOrderWorkspaceItem(tenantId, viewer, row.id))!;
    await markOrderSeen(tenantId, viewer, row.id, latest.activity_at);
    expect((await getOrderWorkspaceItem(tenantId, viewer, row.id))?.unread).toBe(false);
    expect((await getOrderWorkspace(tenantId, viewer, { filter: 'unread', pageSize: 1 })).orders).toHaveLength(1);
    const client = await getPool().connect();
    try { await client.query("set role anon"); await expect(client.query("select * from commerce_order_reads")).rejects.toMatchObject({ code: "42501" }); }
    finally { await client.query("reset role"); client.release(); }
  });
  it("validates persisted carrier quotes by tenant, session, revision, cart, CEP and expiry before creating an order", async () => {
    await getPool().query("update commerce_stores set settings=jsonb_set(settings,'{carrierEnabled}','true') where tenant_id=$1", [tenantId]);
    await getPool().query("update commerce_products set snapshot=jsonb_set(snapshot,'{personalized}','false') where tenant_id=$1", [tenantId]);
    const store = (await getCommerceStore("ground-shop"))!;
    const products = await commerceProducts(tenantId);
    const { session } = await createBuyerSession(tenantId);
    const customer = (await getPool().query("select id from commerce_customers where tenant_id=$1 limit 1", [tenantId])).rows[0].id;
    await getPool().query("update commerce_sessions set customer_id=$2 where id=$1", [session.id, customer]);
    session.customer_id = customer;
    const lines = [{ id: crypto.randomUUID(), productId: products[0].id, quantity: 10, artworkName: "", artworkId: null }];
    await replaceCart(store, session, 0, lines); session.cart = lines; session.revision = 1;
    const calculated = await calculateCommerceCart(tenantId, session.id, lines, products);
    const option = { id: "melhor_envio:2", name: "Correios - SEDEX", priceCents: 1975, description: "3 dias úteis" };
    const insert = async (t: string, s: string) => (await getPool().query("insert into commerce_shipping_quotes(tenant_id,session_id,cart_revision,store_revision,cart_hash,postal_code,option) values($1,$2,1,$3,$4,$5,$6) returning id", [t, s, store.revision, hashCommerceToken(JSON.stringify(calculated)), testCommerceBilling.postalCode, JSON.stringify(option)])).rows[0].id;
    const input = { revision: 1, expectedTotalCents: calculated.totalCents + option.priceCents, billing: testCommerceBilling, delivery: "delivery" as const, deliveryAddressSameAsBilling: true, address: null, provider: "manual" as const, acceptedTerms: true as const };
    const other = (await createBuyerSession(tenantId)).session;
    await expect(createCommerceOrder(store, session, { ...input, shippingQuoteId: await insert(tenantId, other.id) })).rejects.toThrow("frete expirou");
    const id = await insert(tenantId, session.id);
    for (const mutation of ["expires_at=now()-interval '1 second'", "cart_revision=99", "store_revision=99", "cart_hash='wrong'", "postal_code='99999999'"]) {
      await getPool().query(`update commerce_shipping_quotes set ${mutation} where id=$1`, [id]);
      await expect(createCommerceOrder(store, session, { ...input, shippingQuoteId: id })).rejects.toThrow("frete expirou");
      await getPool().query("update commerce_shipping_quotes set expires_at=now()+interval '15 minutes',cart_revision=1,store_revision=$2,cart_hash=$3,postal_code=$4 where id=$1", [id, store.revision, hashCommerceToken(JSON.stringify(calculated)), testCommerceBilling.postalCode]);
    }
    await expect(createCommerceOrder(store, session, { ...input, shippingQuoteId: id, expectedTotalCents: 1 })).rejects.toThrow("preço mudou");
    const created = await createCommerceOrder(store, session, { ...input, shippingQuoteId: id });
    expect((await getPool().query("select shipping_cents,total_cents,snapshot->'shippingOption' as option from commerce_orders where id=$1", [created.id])).rows[0]).toMatchObject({ shipping_cents: 1975, total_cents: calculated.totalCents + 1975, option });
    expect(await createCommerceOrder(store, session, { ...input, shippingQuoteId: id })).toEqual(created);
    const client = await getPool().connect();
    try { await client.query("set role anon"); await expect(client.query("select * from commerce_shipping_quotes")).rejects.toMatchObject({ code: "42501" }); }
    finally { await client.query("reset role"); client.release(); }
    await getPool().query("update commerce_products set snapshot=jsonb_set(snapshot,'{personalized}','true') where tenant_id=$1", [tenantId]);
  });
  it("persists tenant payment settings and keeps them when a later request only changes manual instructions", async () => {
    const checkoutSettings = { pix: true, credit: true, debit: false, boleto: false, maxInstallments: 4 };
    await savePaymentConnection(tenantId, actorId, { manualEnabled: true, manualInstructions: "Pagamento combinado", mpEnabled: false, checkoutSettings });
    await savePaymentConnection(tenantId, actorId, { manualEnabled: true, manualInstructions: "Novas instruções", mpEnabled: false });
    const data = await getCommerceAdmin(actorId, tenantId);
    expect(data.payments.checkout_settings).toEqual(checkoutSettings);
    expect(data.readiness.paymentReady).toBe(true);
    expect(data.urls.platform).toContain("/loja/ground-shop");
    expect(data.payments).not.toHaveProperty("encrypted_credentials");
    expect(data.payments).not.toHaveProperty("accessToken");
  });
  it("lets read-only production staff print only paid orders with all current artworks approved", async () => {
    const viewer = (await getPool().query("select id from app_users where email='worklist-viewer@example.test'")).rows[0].id;
    vi.mocked(getCurrentSession).mockResolvedValue({ userId: viewer, tenantId, role: 'viewer', email: 'worklist-viewer@example.test' });
    const order = (await getPool().query("select o.* from commerce_orders o where o.tenant_id=$1 and o.snapshot->'customer'->>'email'='proof-buyer@example.test' and exists(select 1 from commerce_artwork_proofs p where p.tenant_id=o.tenant_id and p.order_id=o.id) order by o.created_at limit 1", [tenantId])).rows[0];
    await getPool().query("update commerce_orders set payment_status='paid',fulfillment_status='received',updated_at=clock_timestamp() where tenant_id=$1 and id=$2", [tenantId, order.id]);
    const request = () => orderFiles(new Request(`http://localhost/api/commerce/admin/orders/${order.id}/files?pdf=1&cutLines=0`), { params: Promise.resolve({ orderId: order.id }) });
    expect((await getOrderWorkspace(tenantId, viewer, { filter: 'approval' })).orders.some(o => o.id === order.id)).toBe(true);
    expect((await request()).status).toBe(409);
    const catalogProduct = (await commerceProducts(tenantId))[0];
    await getPool().query("update commerce_artwork_proofs set approved_at=now(),published_at=now(),updated_at=clock_timestamp(),crop=jsonb_set(crop,'{geometryHash}',to_jsonb($3::text)) where tenant_id=$1 and order_id=$2", [tenantId, order.id, geometryHash(catalogProduct)]);
    expect((await getOrderWorkspace(tenantId, viewer, { filter: 'ready' })).orders.some(o => o.id === order.id)).toBe(true);
    const response = await request();
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/pdf');
    expect(Buffer.from(await response.arrayBuffer()).subarray(0,4).toString()).toBe('%PDF');
    vi.mocked(getCurrentSession).mockResolvedValue({ userId: viewer, tenantId: otherTenant, role: 'viewer', email: 'worklist-viewer@example.test' });
    expect((await request()).status).toBe(403);
  });
  it("persists isolated transparent payments, serializes charges and confirms only the seller's full amount", async () => {
    vi.stubEnv("APP_URL", "https://panel.example.test");
    const customerId = (await getPool().query("select id from commerce_customers where tenant_id=$1 limit 1", [tenantId])).rows[0].id;
    const { session } = await createBuyerSession(tenantId);
    const store = (await getCommerceStore("ground-shop"))!;
    const createOrder = async () => (await getPool().query("insert into commerce_orders(tenant_id,customer_id,session_id,cart_revision,snapshot,subtotal_cents,shipping_cents,total_cents,provider) values($1,$2,$3,$4,$5,12990,0,12990,'mercado_pago') returning id", [tenantId, customerId, session.id, Math.floor(Math.random() * 1000000), JSON.stringify({ customer: { email: "buyer@example.test", name: "Buyer" }, billing: { ...testCommerceBilling, personType: "F" } })])).rows[0].id;
    const orderId = await createOrder();
    const providerOrderId = "ORD01J49MMW3SSBK5PSV3DFR32959";
    let reference = "", paid = false, seller = "123", amount = "129.90";
    let release: (() => void) | undefined;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const provider = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/users/me")) return Response.json({ id: 123 });
      if (init?.method === "POST") { reference = JSON.parse(String(init.body)).external_reference; await gate; return Response.json({ id: providerOrderId }, { status: 201 }); }
      return Response.json({ id: providerOrderId, user_id: seller, country_code: "BRA", external_reference: reference, total_amount: amount, total_paid_amount: paid ? amount : "0.00", status: paid ? "processed" : "action_required", status_detail: paid ? "accredited" : "waiting_payment", transactions: { payments: [{ amount, status: paid ? "processed" : "action_required", status_detail: paid ? "accredited" : "waiting_payment", payment_method: { id: "pix", type: "bank_transfer", qr_code: "pix-test", token: "must-not-be-persisted" }, date_of_expiration: new Date(Date.now() + 1800000).toISOString() }] } });
    });
    vi.stubGlobal("fetch", provider);
    try {
      await savePaymentConnection(tenantId, actorId, { manualEnabled: true, manualInstructions: "Manual", mpEnabled: true, accessToken: "fake-private-token", webhookSecret: "fake-secret", publicKey: "APP_USR-public-test", transparentEnabled: true });
      const request = { orderId, requestId: crypto.randomUUID(), payment: { method: "pix" as const } };
      const first = startDirectPayment(tenantId, customerId, request);
      await vi.waitFor(() => expect(reference).toBeTruthy());
      await startDirectPayment(tenantId, customerId, request);
      await expect(startDirectPayment(tenantId, customerId, { ...request, requestId: crypto.randomUUID() })).rejects.toThrow("andamento");
      await expect(checkoutPayment(store, customerId, orderId)).rejects.toThrow("andamento");
      release!(); await first;
      expect(provider.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
      const pending = await buyerPaymentState(tenantId, customerId, orderId);
      expect(pending.attempt?.status).toBe("pending");
      expect(pending.attempt?.result.qrCode).toBe("pix-test");
      expect(JSON.stringify(pending)).not.toMatch(/fake-private|fake-secret|must-not-be-persisted|fingerprint/);
      await expect(buyerPaymentState(otherTenant, customerId, orderId)).rejects.toThrow("não encontrado");
      await expect(buyerPaymentState(tenantId, crypto.randomUUID(), orderId)).rejects.toThrow("não encontrado");
      paid = true; seller = "another-seller";
      await expect(refreshDirectPayment(tenantId, customerId, orderId)).rejects.toThrow("não correspondem");
      seller = "123"; amount = "1.00";
      await expect(refreshDirectPayment(tenantId, customerId, orderId)).rejects.toThrow("não correspondem");
      amount = "129.90";
      expect((await refreshDirectPayment(tenantId, customerId, orderId)).paymentStatus).toBe("paid");
      expect((await refreshDirectPayment(tenantId, customerId, orderId)).paymentStatus).toBe("paid");
      expect((await getPool().query("select count(*)::int as count from commerce_order_events where tenant_id=$1 and order_id=$2 and type='payment.paid'", [tenantId, orderId])).rows[0].count).toBe(1);
      const snapshot = (await getPool().query("select * from commerce_payment_attempts where tenant_id=$1 and order_id=$2", [tenantId, orderId])).rows[0];
      expect(JSON.stringify(snapshot)).not.toContain("must-not-be-persisted");
      const unknownOrderId = await createOrder();
      provider.mockRejectedValue(new Error("network failure"));
      const unknown = { orderId: unknownOrderId, requestId: crypto.randomUUID(), payment: { method: "pix" as const } };
      await startDirectPayment(tenantId, customerId, unknown);
      expect((await buyerPaymentState(tenantId, customerId, unknownOrderId)).attempt?.status).toBe("unknown");
      await expect(startDirectPayment(tenantId, customerId, { ...unknown, requestId: crypto.randomUUID() })).rejects.toThrow("andamento");
      const client = await getPool().connect();
      try { await client.query("set role anon"); await expect(client.query("select * from commerce_payment_attempts")).rejects.toMatchObject({ code: "42501" }); }
      finally { await client.query("reset role"); client.release(); }
    } finally { release?.(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); }
  });
  it("isolates sandbox keys and orders and reconciles test webhooks after switching back to production", async () => {
    vi.stubEnv("APP_URL", "https://panel.example.test");
    await savePaymentConnection(tenantId, actorId, { manualEnabled: false, manualInstructions: "", mpEnabled: true, transparentEnabled: true, paymentEnvironment: "test", testPublicKey: "APP_USR-sandbox-public", testAccessToken: "fake-sandbox-token", testWebhookSecret: "sandbox-signature", testSellerId: "456", testCredentialsConfirmed: true });
    await getPool().query("update commerce_products set snapshot=jsonb_set(snapshot,'{personalized}','false') where tenant_id=$1", [tenantId]);
    const store = (await getCommerceStore("ground-shop"))!, products = await commerceProducts(tenantId);
    const { session } = await createBuyerSession(tenantId);
    const customerId = (await getPool().query("select id from commerce_customers where tenant_id=$1 limit 1", [tenantId])).rows[0].id;
    await getPool().query("update commerce_sessions set customer_id=$2 where id=$1", [session.id, customerId]); session.customer_id = customerId;
    const lines = [{ id: crypto.randomUUID(), productId: products[0].id, quantity: 10, artworkName: "", artworkId: null }];
    await replaceCart(store, session, 0, lines); session.cart = lines; session.revision = 1;
    const calculated = await calculateCommerceCart(tenantId, session.id, lines, products);
    const checkout = { revision: 1, expectedTotalCents: calculated.totalCents, billing: testCommerceBilling, delivery: "pickup" as const, deliveryAddressSameAsBilling: true, address: null, provider: "mercado_pago" as const, acceptedTerms: true as const };
    await expect(createCommerceOrder(store, session, checkout)).rejects.toThrow("ambiente de pagamento");
    const order = await createCommerceOrder(store, session, { ...checkout, paymentEnvironment: "test" });
    expect((await buyerOrders(tenantId, customerId)).find(o => o.id === order.id)?.payment_environment).toBe("test");
    expect((await getCommerceAdmin(actorId, tenantId)).readiness.paymentReady).toBe(true);
    let reference = "", approved = false;
    const mpId = "ORD01J49MMW3SSBK5PSV3DFR32961";
    const provider = vi.fn(async (url: string, init?: RequestInit) => {
      expect(new Headers(init?.headers).get("authorization")).toBe("Bearer fake-sandbox-token");
      if (init?.method === "POST") {
        const payload = JSON.parse(String(init.body)); reference = payload.external_reference;
        expect(payload.payer).toEqual({ email: "test_payer@example.com", first_name: "APRO" });
        return Response.json({ id: mpId }, { status: 201 });
      }
      expect(url).toContain(`/v1/orders/${mpId}`);
      return Response.json({ id: mpId, user_id: "456", live_mode: false, country_code: "BRA", external_reference: reference, total_amount: (calculated.totalCents / 100).toFixed(2), total_paid_amount: approved ? (calculated.totalCents / 100).toFixed(2) : "0.00", status: approved ? "processed" : "action_required", status_detail: approved ? "accredited" : "waiting_transfer", transactions: { payments: [{ amount: (calculated.totalCents / 100).toFixed(2), status: approved ? "processed" : "action_required", status_detail: approved ? "accredited" : "waiting_transfer", payment_method: { id: "pix", type: "bank_transfer", qr_code: "simulated-pix" } }] } });
    });
    vi.stubGlobal("fetch", provider);
    try {
      await startDirectPayment(tenantId, customerId, { orderId: order.id, requestId: crypto.randomUUID(), payment: { method: "pix" } });
      expect((await buyerPaymentState(tenantId, customerId, order.id)).environment).toBe("test");
      expect((await getOrderWorkspace(tenantId, actorId)).orders.some(o => o.id === order.id)).toBe(false);
      expect((await getOrderWorkspace(tenantId, actorId, { filter: "test" })).orders.some(o => o.id === order.id)).toBe(true);
      await savePaymentConnection(tenantId, actorId, { manualEnabled: false, manualInstructions: "", mpEnabled: true, transparentEnabled: true, paymentEnvironment: "production" });
      approved = true;
      const state = await refreshDirectPayment(tenantId, customerId, order.id);
      expect(state).toMatchObject({ environment: "test", canStart: false, paymentStatus: "paid" });
      expect((await getPool().query("select count(*)::int as count from commerce_order_events where tenant_id=$1 and order_id=$2 and type='payment.paid'", [tenantId, order.id])).rows[0].count).toBe(0);
      expect(JSON.stringify(state)).not.toMatch(/fake-sandbox-token|sandbox-signature/);
      const signature = createHmac("sha256", "sandbox-signature").update(`id:${mpId.toLowerCase()};request-id:req-sandbox;ts:1234567890;`).digest("hex");
      const webhookRequest = (test = true) => new Request(`https://panel.example.test/api/store/ground-shop/payment-webhook?data.id=${mpId}${test ? "&environment=test" : ""}`, { method: "POST", headers: { "x-signature": `ts=1234567890,v1=${signature}`, "x-request-id": "req-sandbox" } });
      expect((await paymentWebhook(webhookRequest(), { params: Promise.resolve({ slug: "ground-shop" }) })).status).toBe(200);
      expect((await paymentWebhook(webhookRequest(false), { params: Promise.resolve({ slug: "ground-shop" }) })).status).toBe(401);
      vi.mocked(getCurrentSession).mockResolvedValue({ userId: actorId, tenantId, role: "owner", email: "commerce-admin@example.test" });
      const action = await orderAction(new Request(`https://panel.example.test/api/commerce/admin/orders/${order.id}`, { method: "POST", headers: { origin: "https://panel.example.test", "content-type": "application/json" }, body: JSON.stringify({ action: "production", note: "Test must never release real production" }) }), { params: Promise.resolve({ orderId: order.id }) });
      expect(action.status).toBe(409);
      expect((await orderFiles(new Request(`https://panel.example.test/api/commerce/admin/orders/${order.id}/files?pdf=1`), { params: Promise.resolve({ orderId: order.id }) })).status).toBe(409);
      expect((await getPool().query("select payment_environment,fulfillment_status from commerce_orders where id=$1", [order.id])).rows[0]).toMatchObject({ payment_environment: "test", fulfillment_status: "received" });
    } finally { vi.unstubAllGlobals(); vi.unstubAllEnvs(); }
  });
  it("administratively deletes only its tenant's order, retaining buyer, payment and artwork records with a single audit trail", async () => {
    const pool = getPool();
    const order = (await pool.query("select o.* from commerce_orders o where o.tenant_id=$1 and o.payment_status='paid' and o.payment_environment='production' and exists(select 1 from commerce_artwork_proofs p where p.tenant_id=o.tenant_id and p.order_id=o.id) order by o.created_at limit 1", [tenantId])).rows[0];
    expect(order).toBeTruthy();
    const input = { confirmation: orderDeletionConfirmation(order.id), reason: "Pedido duplicado removido pela administração" };
    const before = await getOrderWorkspace(tenantId, actorId);
    const proofCount = (await pool.query("select count(*)::int total from commerce_artwork_proofs where tenant_id=$1 and order_id=$2", [tenantId, order.id])).rows[0].total;
    expect(proofCount).toBeGreaterThan(0);
    await expect(deleteCommerceOrder(otherTenant, actorId, order.id, input)).rejects.toMatchObject({ status: 404 });
    await expect(deleteCommerceOrder(tenantId, actorId, order.id, { ...input, confirmation: "excluir" })).rejects.toMatchObject({ status: 400 });
    expect((await pool.query("select deleted_at from commerce_orders where id=$1", [order.id])).rows[0].deleted_at).toBeNull();
    const results = await Promise.all([deleteCommerceOrder(tenantId, actorId, order.id, input), deleteCommerceOrder(tenantId, actorId, order.id, input)]);
    expect(results.filter(result => result.alreadyDeleted)).toHaveLength(1);
    const archived = (await pool.query("select * from commerce_orders where id=$1", [order.id])).rows[0];
    expect(archived.deleted_by).toBe(actorId); expect(archived.deletion_reason).toBe(input.reason); expect(archived.deleted_at).toBeInstanceOf(Date);
    expect(archived.payment_status).toBe(order.payment_status); expect(archived.snapshot).toEqual(order.snapshot); expect(archived.total_cents).toBe(order.total_cents);
    expect((await getOrderWorkspace(tenantId, actorId)).summary.total).toBe(before.summary.total - 1);
    expect(await getOrderWorkspaceItem(tenantId, actorId, order.id)).toBeNull();
    expect((await getCommerceAdmin(actorId, tenantId)).orders.some(item => item.id === order.id)).toBe(false);
    expect(await markOrderSeen(tenantId, actorId, order.id, new Date().toISOString())).toBe(false);
    expect((await buyerOrders(tenantId, order.customer_id)).some(item => item.id === order.id)).toBe(true);
    await expect(authorizedCommerceOrder(tenantId, order.id, null)).rejects.toMatchObject({ status: 404 });
    expect((await authorizedCommerceOrder(tenantId, order.id, order.customer_id)).id).toBe(order.id);
    expect((await pool.query("select count(*)::int total from commerce_artwork_proofs where tenant_id=$1 and order_id=$2", [tenantId, order.id])).rows[0].total).toBe(proofCount);
    expect((await pool.query("select count(*)::int total from audit_logs where tenant_id=$1 and entity_id=$2 and action='commerce.order.deleted'", [tenantId, order.id])).rows[0].total).toBe(1);
    expect((await pool.query("select count(*)::int total from commerce_order_events where tenant_id=$1 and order_id=$2 and type='order.admin_deleted'", [tenantId, order.id])).rows[0].total).toBe(1);
    vi.stubEnv("APP_URL", "https://panel.example.test");
    vi.mocked(getCurrentSession).mockResolvedValue({ userId: actorId, tenantId, role: "owner", email: "commerce-admin@example.test" });
    try {
      expect((await orderAction(new Request(`https://panel.example.test/api/commerce/admin/orders/${order.id}`, { method: "POST", headers: { origin: "https://panel.example.test" }, body: JSON.stringify({ action: "production", note: "Pedido excluído não deve avançar" }) }), { params: Promise.resolve({ orderId: order.id }) })).status).toBe(404);
      expect((await orderFiles(new Request(`https://panel.example.test/api/commerce/admin/orders/${order.id}/files?pdf=1`), { params: Promise.resolve({ orderId: order.id }) })).status).toBe(404);
    } finally { vi.unstubAllEnvs(); }
  });
  it("encrypts checkout drafts, detects stale saves, expires them and isolates buyer and tenant", async () => {
    const created = await createBuyerSession(tenantId);
    const buyer = (await getPool().query("insert into commerce_customers(tenant_id,email,name) values($1,'draft@example.test','Comprador rascunho') returning id", [tenantId])).rows[0];
    await getPool().query("update commerce_sessions set customer_id=$3 where tenant_id=$1 and id=$2", [tenantId, created.session.id, buyer.id]);
    const session = { ...created.session, customer_id: buyer.id };
    const draft = { billing: { ...emptyContact(), ...testCommerceBilling }, address: emptyContact(), same: true, delivery: "delivery" as const };
    expect(await readCheckoutDraft(tenantId, session)).toEqual({ draft: null, version: 0 });
    expect(await saveCheckoutDraft(tenantId, session, draft, 0)).toEqual({ version: 1 });
    const encrypted = (await getPool().query("select payload_encrypted from commerce_checkout_drafts where tenant_id=$1 and session_id=$2", [tenantId, session.id])).rows[0].payload_encrypted;
    expect(encrypted).not.toContain(testCommerceBilling.document); expect(encrypted).not.toContain(testCommerceBilling.email);
    expect((await readCheckoutDraft(tenantId, session)).draft).toEqual(draft);
    await expect(saveCheckoutDraft(tenantId, session, draft, 0)).rejects.toMatchObject({ status: 409 });
    expect((await readCheckoutDraft(otherTenant, session)).draft).toBeNull();
    expect((await readCheckoutDraft(tenantId, { ...session, customer_id: crypto.randomUUID() })).draft).toBeNull();
    await expect(readCheckoutDraft(tenantId, { ...session, customer_id: null })).rejects.toMatchObject({ status: 401 });
    await getPool().query("update commerce_checkout_drafts set expires_at=now()-interval '1 second' where tenant_id=$1 and session_id=$2", [tenantId, session.id]);
    expect((await readCheckoutDraft(tenantId, session)).draft).toBeNull();
    expect((await saveCheckoutDraft(tenantId, session, draft, 0)).version).toBe(2);
  });
  it("creates idempotent private buyer quotes without artwork, payment, ERP or cart loss and generates the PDF", async () => {
    await saveCommerceStore(actorId, tenantId, { ...published, products: published.products.map(p => ({ ...p, personalized: true, artworkOptions: { allowTeamPreparation: true, discountFixedCents: 500, maxDiscountPercent: 15 } })) });
    const store = (await getCommerceStore("ground-shop"))!;
    const product = (await commerceProducts(tenantId))[0];
    const created = await createBuyerSession(tenantId);
    const customer = (await getPool().query("insert into commerce_customers(tenant_id,email,name) values($1,'quote-buyer@example.test','Cliente orçamento') returning id", [tenantId])).rows[0];
    await getPool().query("update commerce_sessions set customer_id=$3 where tenant_id=$1 and id=$2", [tenantId, created.session.id, customer.id]);
    const lines = [{ id: crypto.randomUUID(), productId: product.id, quantity: 301, artworkName: "Arte a definir", artworkId: null }];
    await replaceCart(store, created.session, 0, lines);
    const session = { ...created.session, customer_id: customer.id, cart: lines, revision: 1 };
    const amount = (await calculateCommerceCart(tenantId, session.id, lines, [product])).totalCents;
    const input = { requestId: crypto.randomUUID(), revision: 1, expectedTotalCents: amount, billing: testCommerceBilling, address: null, deliveryAddressSameAsBilling: true, delivery: "not_included" as const };
    const before = (await getPool().query("select count(*)::int as n from commerce_orders")).rows[0].n;
    await expect(createBuyerQuote(store, { ...session, customer_id: null }, input)).rejects.toMatchObject({ status: 401 });
    const [first, repeated] = await Promise.all([createBuyerQuote(store, session, input), createBuyerQuote(store, session, input)]);
    expect(repeated.id).toBe(first.id);
    const quote = await getBuyerQuote(tenantId, session, first.id);
    expect(quote.shipping_cents).toBeNull(); expect(quote.total_cents).toBe(amount); expect(quote.snapshot.production.productionDays).toBe(4);
    expect(quote.snapshot.artworkBenefits).toEqual([expect.objectContaining({ productId: product.id, percent: 15, limitPerArtworkCents: 500, artworkGroups: 1, additionalDiscountCents: Math.min(500, Math.floor(amount * 15 / 100)) })]);
    expect(quote.snapshot.artworkDiscountCents).toBe(0);
    expect(quote.contact.billing.document).toBe(testCommerceBilling.document);
    expect(JSON.stringify(quote)).not.toContain("contact_encrypted");
    expect((await listBuyerQuotes(tenantId, session)).some(item => item.id === first.id)).toBe(true);
    expect((await getPool().query("select count(*)::int as n from commerce_orders")).rows[0].n).toBe(before);
    expect((await findBuyerSession(tenantId, created.token))!.cart).toEqual(lines);
    await expect(getBuyerQuote(otherTenant, session, first.id)).rejects.toMatchObject({ status: 404 });
    await expect(getBuyerQuote(tenantId, { ...session, customer_id: crypto.randomUUID() }, first.id)).rejects.toMatchObject({ status: 404 });
    const pdf = await generateBuyerQuotePdf(quote, { name: store.settings.name, logo_url: null, company_phone: null, company_site: null, company_document: null });
    expect(Buffer.from(pdf).subarray(0, 5).toString()).toBe("%PDF-");
    await expect(restoreBuyerQuote(store, session, first.id, 0)).rejects.toMatchObject({ status: 409 });
    expect(await restoreBuyerQuote(store, session, first.id, 1)).toMatchObject({ ok: true });
    const restored = await findBuyerSession(tenantId, created.token);
    expect(restored!.revision).toBe(2); expect(restored!.cart[0].artworkId).toBeNull();
    expect(restored!.cart[0].id).not.toBe(lines[0].id);
    expect((await readCheckoutDraft(tenantId, session)).draft?.billing.email).toBe(testCommerceBilling.email);
  });
  it("does not expose buyer quotes or checkout drafts to raw browser SQL roles", async () => {
    const client = await getPool().connect();
    try {
      await client.query("set role anon");
      for (const table of ["commerce_checkout_drafts", "commerce_buyer_quotes"])
        await expect(client.query(`select * from ${table}`)).rejects.toMatchObject({ code: "42501" });
    } finally { await client.query("reset role"); client.release(); }
  });
  it("uses only an unexpired server freight bound to this buyer cart and rejects total or idempotency tampering", async () => {
    await getPool().query(`update commerce_stores set settings=settings || '{"carrierEnabled":true}'::jsonb where tenant_id=$1`, [tenantId]);
    const store = (await getCommerceStore("ground-shop"))!;
    const session = (await getPool().query(`select s.* from commerce_sessions s join commerce_customers c on c.tenant_id=s.tenant_id and c.id=s.customer_id where c.tenant_id=$1 and c.email='quote-buyer@example.test' order by s.created_at desc limit 1`, [tenantId])).rows[0];
    const calculation = await calculateCommerceCart(tenantId, session.id, session.cart, await commerceProducts(tenantId));
    const option = { id: "melhor_envio:1", name: "PAC teste", priceCents: 1499, transitDays: 2, insuranceValueCents: calculation.totalCents };
    const shipping = (await getPool().query(`insert into commerce_shipping_quotes(tenant_id,session_id,cart_revision,store_revision,cart_hash,postal_code,option) values($1,$2,$3,$4,$5,$6,$7) returning id`,
      [tenantId, session.id, session.revision, store.revision, hashCommerceToken(JSON.stringify(calculation)), testCommerceBilling.postalCode, JSON.stringify(option)])).rows[0];
    const input = { requestId: crypto.randomUUID(), revision: session.revision, expectedTotalCents: calculation.totalCents + 1499, billing: testCommerceBilling, address: null, deliveryAddressSameAsBilling: true, delivery: "delivery" as const, shippingQuoteId: shipping.id };
    await expect(createBuyerQuote(store, session, { ...input, shippingQuoteId: crypto.randomUUID() })).rejects.toMatchObject({ status: 409 });
    await expect(createBuyerQuote(store, session, { ...input, expectedTotalCents: 1 })).rejects.toMatchObject({ status: 409 });
    await getPool().query("update commerce_shipping_quotes set expires_at=now()-interval '1 second' where id=$1", [shipping.id]);
    await expect(createBuyerQuote(store, session, input)).rejects.toMatchObject({ status: 409 });
    await getPool().query("update commerce_shipping_quotes set expires_at=now()+interval '5 minutes' where id=$1", [shipping.id]);
    const created = await createBuyerQuote(store, session, input);
    const quote = await getBuyerQuote(tenantId, session, created.id);
    expect(quote.shipping_cents).toBe(1499); expect(quote.snapshot.production.transportDays).toBe(2);
    expect(quote.total_cents).toBe(calculation.totalCents + 1499);
    expect(quote.snapshot.shippingOption).toEqual(option);
    await expect(createBuyerQuote(store, session, { ...input, billing: { ...input.billing, name: "Outro nome" } })).rejects.toMatchObject({ status: 409 });
  });

  async function pendingFixture() {
    await saveCommerceStore(actorId, tenantId, { ...published, settings: { ...published.settings, deliveryEnabled: true, deliveryCents: 1200 }, products: published.products.map(p => ({ ...p, personalized: false })) });
    await getPool().query("update commerce_payment_connections set manual_enabled=true,payment_environment='production' where tenant_id=$1", [tenantId]);
    const store = (await getCommerceStore("ground-shop"))!;
    const product = (await commerceProducts(tenantId))[0];
    const buyer = (await getPool().query("insert into commerce_customers(tenant_id,email,name) values($1,$2,'Comprador pendente') returning id", [tenantId, `${crypto.randomUUID()}@example.test`])).rows[0];
    const created = await createBuyerSession(tenantId);
    await getPool().query("update commerce_sessions set customer_id=$3 where tenant_id=$1 and id=$2", [tenantId, created.session.id, buyer.id]);
    const lines = [{ id: crypto.randomUUID(), productId: product.id, quantity: 20, artworkName: "Campanha", artworkId: null }];
    await replaceCart(store, created.session, 0, lines);
    const session = (await findBuyerSession(tenantId, created.token))!;
    const input = { revision: 1, expectedTotalCents: calculateCart(lines, [product]).totalCents + 1200, delivery: "delivery" as const, address: null, billing: testCommerceBilling, deliveryAddressSameAsBilling: true, provider: "manual" as const, acceptedTerms: true as const };
    const order = await createCommerceOrder(store, session, input);
    return { store, session, token: created.token, order, input, lines };
  }
  it("reopens an unpaid purchase without losing its items or contacts and creates a new version only after review", async () => {
    const f = await pendingFixture();
    await changePendingOrder(tenantId, f.session, f.order.id, { action: "edit", revision: 1, confirm: true });
    const current = (await findBuyerSession(tenantId, f.token))!;
    expect(current.cart).toEqual(f.lines); expect(current.revision).toBe(2);
    expect((await readCheckoutDraft(tenantId, current)).draft?.billing.email).toBe(testCommerceBilling.email);
    const history = (await buyerOrders(tenantId, f.session.customer_id!)).find(order => order.id === f.order.id)!;
    expect(history.cancelled_at).toBeTruthy(); expect(history.cancellation_reason).toBe("edit");
    expect((await getOrderWorkspace(tenantId, actorId)).orders.some(order => order.id === f.order.id)).toBe(false);
    expect((await getOrderWorkspace(tenantId, actorId, { filter: "cancelled" })).orders.some(order => order.id === f.order.id)).toBe(true);
    await expect(createCommerceOrder(f.store, current, f.input)).rejects.toMatchObject({ status: 409 });
    const next = await createCommerceOrder(f.store, current, { ...f.input, revision: 2 });
    expect(next.id).not.toBe(f.order.id);
    expect((await findBuyerSession(tenantId, f.token))!.cart).toEqual(f.lines);
  });
  it("converts a purchase exactly once into a private quote with shipping, totals and billing, then clears the cart", async () => {
    const f = await pendingFixture();
    const [first, repeated] = await Promise.all([0, 1].map(() => changePendingOrder(tenantId, f.session, f.order.id, { action: "quote", revision: 1, confirm: true })));
    expect(first.quoteId).toBe(repeated.quoteId);
    const quote = await getBuyerQuote(tenantId, f.session, first.quoteId!);
    expect(quote.shipping_cents).toBe(1200); expect(quote.total_cents).toBe(f.input.expectedTotalCents);
    expect(quote.contact.billing.document).toBe(testCommerceBilling.document);
    expect(quote.snapshot.lines).toEqual(f.lines);
    expect(Buffer.from(await generateBuyerQuotePdf(quote, { name: f.store.settings.name, logo_url: null, company_phone: null, company_site: null, company_document: null })).subarray(0, 5).toString()).toBe("%PDF-");
    expect((await findBuyerSession(tenantId, f.token))!.cart).toEqual([]);
    expect((await findBuyerSession(tenantId, f.token))!.revision).toBe(2);
    await expect(getBuyerQuote(otherTenant, f.session, first.quoteId!)).rejects.toMatchObject({ status: 404 });
    await expect(changePendingOrder(otherTenant, f.session, f.order.id, { action: "clear", revision: 2, confirm: true })).rejects.toMatchObject({ status: 404 });
  });
  it("never clears a newer cart when a cancelled purchase gets a late payment", async () => {
    const f = await pendingFixture();
    await changePendingOrder(tenantId, f.session, f.order.id, { action: "edit", revision: 1, confirm: true });
    const edited = [{ ...f.lines[0], quantity: 30 }];
    await replaceCart(f.store, (await findBuyerSession(tenantId, f.token))!, 2, edited);
    await getPool().query("update commerce_orders set payment_status='paid' where tenant_id=$1 and id=$2", [tenantId, f.order.id]);
    const current = (await findBuyerSession(tenantId, f.token))!;
    expect(current.cart).toEqual(edited); expect(current.revision).toBe(3);
    expect((await getPool().query("select order_id from commerce_olist_orders where tenant_id=$1 and order_id=$2", [tenantId, f.order.id])).rows).toEqual([]);
  });
  it("requires a current revision and explicit action before clearing the pending cart", async () => {
    const f = await pendingFixture();
    await expect(changePendingOrder(tenantId, f.session, f.order.id, { action: "clear", revision: 0, confirm: true })).rejects.toMatchObject({ status: 409 });
    expect((await findBuyerSession(tenantId, f.token))!.cart).toEqual(f.lines);
    await changePendingOrder(tenantId, f.session, f.order.id, { action: "clear", revision: 1, confirm: true });
    expect((await findBuyerSession(tenantId, f.token))!.cart).toEqual([]);
    expect((await getPool().query("select type from commerce_order_events where tenant_id=$1 and order_id=$2", [tenantId, f.order.id])).rows.map(row => row.type)).toContain("order.buyer_closed");
  });
});
