import { createHash, randomBytes } from "node:crypto";
import type { PoolClient } from "pg";
import { getPool } from "@/lib/db/client";
import { listProductVariants } from "@/repositories/products";
import { listPlatformRules } from "@/repositories/platforms";
import { commercePriceSummary } from "@/domain/commerce/offers";
import { commerceQuantityPricing } from "@/domain/commerce/quantity-pricing";
import { commerceMerchantSchema, type CommerceMerchant } from "@/domain/commerce/merchant";
import { assertCommerceVideosReady } from "@/repositories/commerce-media";
import type { ProductMedia } from "@/domain/commerce/product-media";
import { paymentEnvironment, type PaymentEnvironment } from "@/domain/commerce/payment-settings";
import { purchaseConditionsText, PURCHASE_CONDITIONS_VERSION } from "@/domain/commerce/purchase-conditions";
import type { CommerceArtworkOptions } from "@/domain/commerce/artwork-options";
import { lineArtworkFaces, lineArtworkIds } from "@/domain/commerce/artwork-faces";
import { checkoutSchema, type CommerceBillingSnapshot } from "@/domain/commerce/schemas";
import { resolveCheckoutDelivery } from "@/domain/commerce/checkout";
import { deliveryEstimate } from "@/domain/shipping/production-lead-time";
import { commerceLaunchReadiness } from "@/repositories/commerce-launch";
import { commercePublicationIssues } from "@/domain/commerce/publication";
import { commerceDomains, commerceStoreUrl } from "@/domain/commerce/domains";
import { pricingQuoteCalculation, type CommerceCalculation } from "@/domain/commerce/pricing-quote";
import { readPricingQuoteCart } from "@/services/commerce/pricing-quote-context";
import { validateNfcCart } from "./commerce-nfc";
import { nfcCustomerAllowed } from "@/domain/commerce/nfc";
import { getNfcContract } from "./nfc-contracts";
import { nfcTerms, nfcPolicySchema, NFC_TERMS_VERSION } from "@/domain/commerce/nfc-policy";
import { TENANT_SELLER_JSON, PUBLIC_TENANT_SELLER_JSON, commerceSettingsForStorage } from "./commerce-seller";
import {
  resolvePrintGeometry,
  resolvePrintMargins,
  type PrintGeometry,
  type PrintMargins,
} from "@/domain/artwork/geometry";
import {
  CommerceError,
  calculateCart,
  type PriceProduct,
} from "@/domain/commerce/commerce";
import type {
  CartLine,
  CheckoutInput,
  StoreAdminInput,
  StoreSettings,
} from "@/domain/commerce/schemas";

export const commerceEnabled = () => process.env.COMMERCE_ENABLED === "true";
export const hashCommerceToken = (value: string) =>
  createHash("sha256").update(value).digest("hex");
export const newCommerceToken = () => randomBytes(32).toString("base64url");
export type CommerceProduct = PriceProduct & {
  slug?: string;
  variantId: string;
  description: string;
  category: string;
  imageUrl: string;
  media?: ProductMedia[];
  personalized: boolean;
  geometry: PrintGeometry | null;
  margins: PrintMargins;
  artworkOptions?: CommerceArtworkOptions;
  merchant?: CommerceMerchant;
};
export type CommerceStore = {
  nfc_entitled?: boolean;
  analytics_settings?: import("@/domain/commerce/analytics").AnalyticsSettings;
  payment_environment?: "production" | "test";
  art_library_enabled?: boolean;
  tenant_id: string;
  slug: string;
  enabled: boolean;
  status: string;
  revision: number;
  platform_id: string;
  settings: StoreSettings;
};
export type BuyerSession = {
  id: string;
  tenant_id: string;
  customer_id: string | null;
  cart: CartLine[];
  revision: number;
};
export type CommerceOrder = {
  cancelled_at?: string | Date | null;
  cancellation_reason?: string | null;
  converted_quote_id?: string | null;
  deleted_at?: string | Date | null;
  payment_environment?: PaymentEnvironment;
  id: string;
  tenant_id: string;
  customer_id: string;
  provider: "manual" | "mercado_pago";
  total_cents: number;
  shipping_cents: number;
  subtotal_cents: number;
  payment_status: string;
  fulfillment_status: string;
  checkout_url: string | null;
  provider_payment_id: string | null;
  snapshot: {
    pricingQuoteId?: string;
    pricingQuoteBuyerId?: string;
    quoteDiscountCents?: number;
    items: ReturnType<typeof calculateCart>["items"];
    lines: CartLine[];
    products: CommerceProduct[];
    address: CheckoutInput["address"];
    billing?: CommerceBillingSnapshot;
    deliveryAddressSameAsBilling?: boolean;
    delivery: string;
    shippingOption?: import("@/domain/commerce/shipping-options").StoreShippingOption | null;
    production?: ReturnType<typeof deliveryEstimate>;
    terms: string;
    termsVersion?: string;
    termsAcceptedAt?: string;
    customer: { name: string; email: string };
    storeRevision: number;
    artworkDiscountCents?: number;
  };
  created_at: string;
};

export async function commerceTransaction<T>(
  callback: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query("begin");
    const result = await callback(client);
    await client.query("commit");
    return result;
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}
export async function getCommerceStore(
  slug: string,
  allowPaused = false,
  publicView = false,
): Promise<CommerceStore | null> {
  if (!commerceEnabled() || !/^[a-z0-9][a-z0-9-]{0,99}$/.test(slug))
    return null;
  const result = await getPool().query<CommerceStore>(
    `select s.tenant_id,s.enabled,s.status,s.platform_id,s.revision,s.updated_at,s.art_library_enabled,s.analytics_settings,
      t.slug,coalesce(pc.payment_environment,'production') as payment_environment,
      commerce_nfc_entitled(s.tenant_id) as nfc_entitled,
      ((case when $3::boolean then s.settings-'nfcTestEmails' else s.settings end)-'saleAlertEmail') || jsonb_build_object('production',t.production_settings,'nfcPolicy',coalesce(nfc.policy,'{}'),'seller',${PUBLIC_TENANT_SELLER_JSON}) as settings
      from commerce_stores s join tenants t on t.id=s.tenant_id left join commerce_payment_connections pc on pc.tenant_id=s.tenant_id
      left join tenant_nfc_contracts nfc on nfc.tenant_id=s.tenant_id
      where t.slug=$1 and t.status='active' and s.enabled and (s.status='published' or ($2 and s.status='paused'))`,
    [slug, allowPaused, publicView],
  );
  return result.rows[0] ?? null;
}

export async function publishedCommerceSitemapStores() {
  if (!commerceEnabled()) return [];
  const result = await getPool().query<{ slug: string }>(
    `select t.slug from commerce_stores s join tenants t on t.id=s.tenant_id
     where t.status='active' and s.enabled and s.status='published' order by t.slug`
  );
  return result.rows;
}
export async function commercePaymentTenant(
  slug: string,
): Promise<string | null> {
  if (!commerceEnabled() || !/^[a-z0-9][a-z0-9-]{0,99}$/.test(slug))
    return null;
  // Existing orders still need reconciliation after the storefront is disabled.
  const result = await getPool().query<{ tenant_id: string }>(
    "select s.tenant_id from commerce_stores s join tenants t on t.id=s.tenant_id where t.slug=$1",
    [slug],
  );
  return result.rows[0]?.tenant_id ?? null;
}
export async function commerceProducts(
  tenantId: string,
  client: Pick<PoolClient, "query"> = getPool(),
): Promise<CommerceProduct[]> {
  const rows = await client.query<{
    id: string;
    slug: string;
    snapshot: Omit<CommerceProduct, "id">;
  }>(
    `select cp.id,cp.slug,cp.snapshot from commerce_products cp join product_variants v on v.id=cp.variant_id and v.tenant_id=cp.tenant_id join products p on p.id=v.product_id and p.tenant_id=v.tenant_id where cp.tenant_id=$1 and cp.active and v.active and p.active and v.deleted_at is null and p.deleted_at is null order by cp.snapshot->>'name'`,
    [tenantId],
  );
  return rows.rows.map((row) => ({ ...row.snapshot, id: row.id, slug: row.slug }));
}
function buildPublicCommerceProduct(product: CommerceProduct) {
  const {
    id,
    name,
    description,
    category,
    imageUrl,
    minQuantity,
    maxQuantity,
    maxArtworks,
    personalized,
    pricingRule,
    geometry,
    margins,
  } = product;
  const price = calculateCart(
    [
      {
        id: "preview",
        productId: id,
        quantity: minQuantity,
        artworkName: "",
        artworkId: null,
      },
    ],
    [product],
  );
  const offer = commercePriceSummary(product);
  const quantityPricing = commerceQuantityPricing(product, offer);
  const merchant = commerceMerchantSchema.safeParse(product.merchant);
  return {
    id,
    ...(product.slug ? { slug: product.slug } : {}),
    name,
    description,
    category,
    imageUrl,
    ...(product.media ? { media: product.media } : {}),
    minQuantity,
    maxQuantity,
    maxArtworks,
    personalized,
    pricingRule,
    geometry,
    margins,
    unitCents: price.items[0].unitCents,
    offer,
    ...(quantityPricing ? { quantityPricing } : {}),
    ...(merchant.success ? { merchant: merchant.data } : {}),
    ...(product.artworkOptions ? { artworkOptions: product.artworkOptions } : {}),
    ...(product.nfcEnabled ? { nfcEnabled: true } : {}),
  };
}
const publicProductCache = new Map<string, ReturnType<typeof buildPublicCommerceProduct>>();
export function publicCommerceProduct(product: CommerceProduct) {
  // Cache only the public projection, keyed by the full current snapshot. Reads still verify active products in SQL.
  const key = createHash("sha256").update(JSON.stringify(product)).digest("hex");
  let value = publicProductCache.get(key);
  if (value) publicProductCache.delete(key);
  else value = structuredClone(buildPublicCommerceProduct(product));
  publicProductCache.set(key, value);
  if (publicProductCache.size > 256) publicProductCache.delete(publicProductCache.keys().next().value!);
  // Callers may enrich previews; never allow one request to mutate a later request's cached prices.
  return structuredClone(value);
}
export async function getCommerceAdmin(userId: string, tenantId: string) {
  const [store, products, variants, platforms, payments, orders, readiness, olist] =
    await Promise.all([
      getPool().query(
        `select s.*,t.slug,coalesce(s.settings,'{}') || jsonb_build_object('seller',${TENANT_SELLER_JSON}) as settings from tenants t left join commerce_stores s on s.tenant_id=t.id where t.id=$1`,
        [tenantId],
      ),
      getPool().query(
        `select id,variant_id,active,snapshot from commerce_products where tenant_id=$1 order by snapshot->>'name'`,
        [tenantId],
      ),
      listProductVariants(userId, tenantId),
      listPlatformRules(userId, tenantId),
      getPool().query(
        `select manual_enabled,manual_instructions,mp_enabled,checkout_settings,public_key,transparent_enabled,payment_environment,test_public_key,test_encrypted_credentials is not null as test_configured,encrypted_credentials is not null as mp_configured from commerce_payment_connections where tenant_id=$1`,
        [tenantId],
      ),
      getPool().query(
        `select id,total_cents,payment_status,fulfillment_status,provider,payment_environment,created_at::text,snapshot->'customer' as customer from commerce_orders where tenant_id=$1 and deleted_at is null and cancelled_at is null order by created_at desc limit 100`,
        [tenantId],
      ),
      commerceLaunchReadiness(tenantId),
      getPool().query("select exists(select 1 from integration_connections where tenant_id=$1 and provider='olist' and status<>'disabled' and credentials_encrypted is not null) as configured", [tenantId]),
    ]);
  return {
    store: store.rows[0],
    products: products.rows,
    variants: variants.map((v) => ({
      id: v.variant_id,
      name: `${v.product_name} - ${v.variant_name}`,
      category: v.product_category,
      shippingReady: [v.height_cm, v.width_cm, v.length_cm, v.unit_weight_kg].every(value => Number(value) > 0),
    })),
    platforms: platforms.map((p) => ({ id: p.id, name: p.name })),
    payments: payments.rows[0] ?? null,
    orders: orders.rows,
    readiness,
    nfcContract: await getNfcContract(tenantId),
    olistConfigured: Boolean(olist.rows[0]?.configured),
    urls: {
      public: commerceStoreUrl(store.rows[0].slug),
      platform: `${new URL(process.env.APP_URL || "http://localhost:3000").origin}/loja/${store.rows[0].slug}`,
      domains: Object.keys(commerceDomains()).filter(host => commerceDomains()[host] === store.rows[0].slug),
      webhook: `${new URL(process.env.APP_URL || "http://localhost:3000").origin}/api/store/${store.rows[0].slug}/payment-webhook`,
    },
  };
}
export async function saveCommerceStore(
  userId: string,
  tenantId: string,
  input: StoreAdminInput,
) {
  if (input.settings.nfcEnabled && !(await getNfcContract(tenantId)).entitled) throw new CommerceError("Contrate o módulo Meu NFC em Assinatura ou solicite um teste ao superadmin antes de habilitá-lo.", 409);
  await assertCommerceVideosReady(tenantId, input.products);
  const [variants, platforms] = await Promise.all([
    listProductVariants(userId, tenantId),
    listPlatformRules(userId, tenantId),
  ]);
  const platform = platforms.find((p) => p.id === input.platformId);
  if (!platform) throw new CommerceError("Selecione um canal ativo do tenant.");
  if (
    new Set(input.products.map((p) => p.variantId)).size !==
    input.products.length
  )
    throw new CommerceError("Produto duplicado na publicação.");
  if (input.enabled && input.status === "published") {
    const issues = commercePublicationIssues(input, await commerceLaunchReadiness(tenantId));
    if (issues.length) throw new CommerceError(`Para publicar:\n${issues.map(issue => `• ${issue}`).join("\n")}`);
  }
  const snapshots = input.products.map((publication) => {
    const variant = variants.find(
      (v) => v.variant_id === publication.variantId,
    );
    if (!variant)
      throw new CommerceError("Produto não disponível neste tenant.");
    if (input.enabled && input.status === "published" && input.settings.carrierEnabled && publication.active &&
      ![variant.height_cm, variant.width_cm, variant.length_cm, variant.unit_weight_kg].every(value => Number(value) > 0))
      throw new CommerceError(`Complete largura, comprimento, altura e peso de ${publication.name} em Produtos antes de publicar com Melhor Envio.`);
    const curve = variant.platform_curves?.[platform.id];
    const anchors = curve?.anchors ?? variant.anchors;
    if (!anchors || !Object.keys(anchors).length)
      throw new CommerceError(`Cadastre a curva de ${publication.name}.`);
    const geometry = resolvePrintGeometry(variant);
    if (
      publication.personalized &&
      (!geometry || geometry.widthMm > 150 || geometry.heightMm > 150)
    )
      throw new CommerceError(
        "O piloto suporta artes personalizadas com área de segurança de até 150 mm.",
      );
    return {
      ...publication,
      maxArtworks: publication.personalized ? publication.maxArtworks : 1,
      geometry,
      margins: resolvePrintMargins(variant),
      curve: {
        mode:
          curve?.mode ?? variant.curve_mode ?? platform.default_pricing_mode,
        points: Object.entries(anchors).map(([quantity, unitPrice]) => ({
          quantity: Number(quantity),
          unitPrice: Number(unitPrice),
        })),
      },
      platform: {
        commissionRate: Number(platform.commission_rate),
        fixedFee: Number(platform.fixed_fee),
        sellerShippingCost: Number(platform.seller_shipping_cost),
        sellerShippingThreshold: Number(platform.seller_shipping_threshold),
      },
    };
  });
  const storedSettings = commerceSettingsForStorage(input.settings);
  await commerceTransaction(async (client) => {
    await client.query(
      `insert into commerce_stores(tenant_id,enabled,status,platform_id,settings) values($1,$2,$3,$4,$5) on conflict(tenant_id) do update set enabled=$2,status=$3,platform_id=$4,settings=$5,revision=commerce_stores.revision+1,updated_at=now()`,
      [
        tenantId,
        input.enabled,
        input.status,
        input.platformId,
        JSON.stringify(storedSettings),
      ],
    );
    await client.query(
      "update commerce_products set active=false where tenant_id=$1",
      [tenantId],
    );
    for (const snapshot of snapshots)
      await client.query(
        `insert into commerce_products(tenant_id,variant_id,active,snapshot) values($1,$2,$3,$4) on conflict(tenant_id,variant_id) do update set active=$3,snapshot=$4,updated_at=now()`,
        [
          tenantId,
          snapshot.variantId,
          snapshot.active,
          JSON.stringify(snapshot),
        ],
      );
    await client.query(
      `insert into audit_logs(tenant_id,actor_user_id,action,entity_type,entity_id,metadata) values($1,$2,'commerce.store.save','commerce_store',$1,$3)`,
      [
        tenantId,
        userId,
        JSON.stringify({
          enabled: input.enabled,
          status: input.status,
          productCount: snapshots.length,
        }),
      ],
    );
  });
}
export async function findBuyerSession(
  tenantId: string,
  token?: string,
): Promise<BuyerSession | null> {
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const result = await getPool().query<BuyerSession>(
    `select id,tenant_id,customer_id,cart,revision from commerce_sessions where tenant_id=$1 and token_hash=$2 and expires_at>now()`,
    [tenantId, hashCommerceToken(token)],
  );
  return result.rows[0] ?? null;
}
export async function createBuyerSession(tenantId: string) {
  const token = newCommerceToken();
  const result = await getPool().query<BuyerSession>(
    `insert into commerce_sessions(tenant_id,token_hash) values($1,$2) returning id,tenant_id,customer_id,cart,revision`,
    [tenantId, hashCommerceToken(token)],
  );
  return { session: result.rows[0], token };
}
export async function cartView(store: CommerceStore, session: BuyerSession) {
  const importedQuote = session.customer_id ? await readPricingQuoteCart(store.tenant_id, session.id, getPool(), false) : null;
  const pendingOrder = session.customer_id ? (await getPool().query<Pick<CommerceOrder, "id" | "total_cents" | "shipping_cents" | "subtotal_cents" | "snapshot">>(
    `select id,total_cents,shipping_cents,subtotal_cents,snapshot from commerce_orders where tenant_id=$1 and session_id=$2 and customer_id=$3 and cart_revision=$4
     and payment_status='pending' and cancelled_at is null and deleted_at is null`,
    [store.tenant_id, session.id, session.customer_id, session.revision])).rows[0] ?? null : null;
  const products = await commerceProducts(store.tenant_id);
  const customer = session.customer_id
    ? (
        await getPool().query(
          `select id,name,email from commerce_customers where tenant_id=$1 and id=$2`,
          [store.tenant_id, session.customer_id],
        )
      ).rows[0]
    : null;
  const payments = (
    await getPool().query(
      `select case when payment_environment='test' then false else manual_enabled end as manual_enabled,mp_enabled,manual_instructions,payment_environment from commerce_payment_connections where tenant_id=$1`,
      [store.tenant_id],
    )
  ).rows[0];
  const artworks = (
    await getPool().query(
      `select id,product_id,file_name,crop,initial_crop,editing_allowed,approved_at::text,prepared_path is not null as prepared from commerce_artworks where tenant_id=$1 and session_id=$2 order by created_at`,
      [store.tenant_id, session.id],
    )
  ).rows;
  let calculation: CommerceCalculation | null = null;
  let calculationError: string | null = null;
  try {
    calculation = await calculateCommerceCart(store.tenant_id, session.id, session.cart, products);
  } catch (error) {
    calculationError = error instanceof CommerceError ? error.message : "Não foi possível conferir os valores do carrinho. Tente novamente.";
    /* Keep unavailable lines removable. */
  }
  if (pendingOrder) calculation = { items: pendingOrder.snapshot.items, totalCents: pendingOrder.subtotal_cents,
    baseSubtotalCents: pendingOrder.subtotal_cents + (pendingOrder.snapshot.artworkDiscountCents ?? 0) + (pendingOrder.snapshot.quoteDiscountCents ?? 0), artworkDiscountCents: pendingOrder.snapshot.artworkDiscountCents ?? 0,
    ...(pendingOrder.snapshot.quoteDiscountCents ? { quoteDiscountCents: pendingOrder.snapshot.quoteDiscountCents } : {}) };
  return {
    ...(store.settings.nfcEnabled ? { nfcAccess: store.nfc_entitled !== false && nfcCustomerAllowed(store.settings, customer?.email) } : {}),
    ...(calculationError ? { calculationError } : {}),
    ...(importedQuote ? { pricingQuote: { quoteId: importedQuote.quoteId, buyerQuoteId: importedQuote.buyerQuoteId, discountCents: importedQuote.discountCents, shippingCents: importedQuote.shippingCents, delivery: importedQuote.delivery, postalCode: importedQuote.postalCode, validUntil: importedQuote.validUntil } } : {}),
    pendingOrder: pendingOrder ? { id: pendingOrder.id, total_cents: pendingOrder.total_cents, shipping_cents: pendingOrder.shipping_cents } : null,
    lines: session.cart,
    revision: session.revision,
    calculation,
    customer,
    artworks: artworks.map(art => {
      const product = products.find(item => item.id === art.product_id);
      return { ...art, preview_approved: Boolean(art.prepared && art.approved_at && product?.geometry && matchesOrderGeometryHash(product, art.crop?.geometryHash)) };
    }),
    payments: payments ?? {
      manual_enabled: false,
      mp_enabled: false,
      manual_instructions: "",
    },
  };
}
export async function replaceCart(
  store: CommerceStore,
  session: BuyerSession,
  revision: number,
  lines: CartLine[],
  intent?: "purchase" | "quote",
  transactionClient?: PoolClient,
) {
  const work = async (client: PoolClient) => {
    const current = (await client.query<BuyerSession>("select * from commerce_sessions where tenant_id=$1 and id=$2 and revision=$3 and expires_at>now() for update", [store.tenant_id, session.id, revision])).rows[0];
    if (!current) throw new CommerceError("O carrinho mudou em outra aba. Atualize antes de continuar.", 409);
    const pending = (await client.query("select id from commerce_orders where tenant_id=$1 and session_id=$2 and cart_revision=$3 and cancelled_at is null and deleted_at is null and payment_status='pending'", [store.tenant_id, session.id, revision])).rows[0];
    if (pending) throw new CommerceError("Seu carrinho possui um pedido aguardando pagamento. Use Editar itens para encerrar o pagamento anterior e continuar.", 409, { code: "pending_order" });
    const products = await commerceProducts(store.tenant_id, client);
    const imported = await readPricingQuoteCart(store.tenant_id, session.id, client, false);
    await validateNfcCart(client, store, current, lines, products);
    if (imported && lines.length) {
      await calculateCommerceCart(store.tenant_id, session.id, lines, products, client);
    }
    else calculateCart(lines, products);
    if (!lines.length) await client.query("delete from commerce_pricing_quote_carts where tenant_id=$1 and session_id=$2", [store.tenant_id, session.id]);
    for (const line of lines) for (const artworkId of lineArtworkIds(line)) {
      const art = await client.query(
        `select id from commerce_artworks where tenant_id=$1 and session_id=$2 and product_id=$3 and id=$4`,
        [store.tenant_id, session.id, line.productId, artworkId],
      );
      if (!art.rowCount)
        throw new CommerceError("A arte não pertence a este carrinho.", 403);
    }
    const result = await client.query(
      `update commerce_sessions set cart=$4,revision=revision+1 where tenant_id=$1 and id=$2 and revision=$3 and expires_at>now() returning id`,
      [store.tenant_id, session.id, revision, JSON.stringify(lines)],
    );
    if (!result.rowCount)
      throw new CommerceError(
        "O carrinho mudou em outra aba. Atualize antes de continuar.",
        409,
      );
    if (intent) await client.query("update commerce_sessions set cart_intent=$3 where tenant_id=$1 and id=$2", [store.tenant_id, session.id, intent]);
    if (imported && lines.length) await client.query(`update commerce_buyer_quotes set session_id=$4,snapshot=jsonb_set(snapshot,'{lines}',$5::jsonb)
      where tenant_id=$1 and customer_id=$2 and id=$3`, [store.tenant_id, current.customer_id, imported.buyerQuoteId, session.id, JSON.stringify(lines)]);
  };
  if (transactionClient) await work(transactionClient);
  else await commerceTransaction(work);
}
export async function createCommerceOrder(
  store: CommerceStore,
  session: BuyerSession,
  input: CheckoutInput & { expectedTotalCents: number },
) {
  if (!session.customer_id)
    throw new CommerceError("Entre na sua conta para concluir.", 401);
  const validated = checkoutSchema.safeParse(input);
  if (!validated.success) throw new CommerceError(validated.error.issues[0]?.message ?? "Confira os dados de faturamento e entrega.");
  input = validated.data;
  const address = resolveCheckoutDelivery(input);
  return commerceTransaction(async (client) => {
    const locked = await client.query<BuyerSession>(
      `select * from commerce_sessions where tenant_id=$1 and id=$2 and expires_at>now() for update`,
      [store.tenant_id, session.id],
    );
    const current = locked.rows[0];
    if (!current || !current.customer_id)
      throw new CommerceError("Sessão expirada.", 401);
    const previous = await client.query<{ id: string; cancelled_at: unknown; deleted_at: unknown }>(
      "select id,cancelled_at,deleted_at from commerce_orders where tenant_id=$1 and session_id=$2 and cart_revision=$3 and customer_id=$4",
      [store.tenant_id, session.id, input.revision, current.customer_id],
    );
    if (previous.rows[0]) {
      if (previous.rows[0].cancelled_at || previous.rows[0].deleted_at) throw new CommerceError("O pedido anterior foi encerrado. Atualize o carrinho antes de continuar.", 409);
      return { id: previous.rows[0].id };
    }
    if (current.revision !== input.revision)
      throw new CommerceError(
        "Carrinho alterado. Confira os valores novamente.",
        409,
      );
    const lockedStore = (
      await client.query<CommerceStore>(
        `select s.*,t.slug,commerce_nfc_entitled(s.tenant_id) as nfc_entitled,s.settings || jsonb_build_object('production',t.production_settings,'nfcPolicy',coalesce(nfc.policy,'{}'),'seller',${PUBLIC_TENANT_SELLER_JSON}) as settings from commerce_stores s join tenants t on t.id=s.tenant_id left join tenant_nfc_contracts nfc on nfc.tenant_id=s.tenant_id where s.tenant_id=$1 for share of s,t`,
        [store.tenant_id],
      )
    ).rows[0];
    if (!lockedStore.enabled || lockedStore.status !== "published")
      throw new CommerceError("A loja não está recebendo novos pedidos.", 409);
    const settings = lockedStore.settings;
    const products = await commerceProducts(store.tenant_id, client);
    await validateNfcCart(client, { ...store, settings }, current, current.cart, products);
    const imported = await readPricingQuoteCart(store.tenant_id, session.id, client, false);
    if (imported) await client.query("select id from quotes where tenant_id=$1 and id=$2 for update", [store.tenant_id, imported.quoteId]);
    const calculated = await calculateCommerceCart(store.tenant_id, session.id, current.cart, products, client);
    if (imported) {
      const existing = (await client.query("select id,customer_id from commerce_orders where tenant_id=$1 and source_pricing_quote_id=$2 and cancelled_at is null and deleted_at is null", [store.tenant_id, imported.quoteId])).rows[0];
      if (existing) {
        if (existing.customer_id !== current.customer_id) throw new CommerceError("Este orçamento já possui uma compra. Fale com a loja.", 409);
        return { id: existing.id };
      }
    }
    if (!current.cart.length || calculated.totalCents <= 0)
      throw new CommerceError("Inclua produtos no carrinho.");
    let shipping = input.delivery === "pickup" ? 0 : settings.deliveryCents;
    type ShippingOption = import("@/domain/commerce/shipping-options").StoreShippingOption;
    let shippingOption: ShippingOption | null = null;
    const negotiatedShipping = imported && imported.shippingCents !== null && input.delivery === imported.delivery && (input.delivery === "pickup" || address?.postalCode === imported.postalCode);
    if (negotiatedShipping) {
      shipping = imported.shippingCents!;
      shippingOption = imported.shippingOption ?? { id: "pricing_quote", name: "Frete do orçamento", priceCents: shipping };
    } else if (input.delivery === "delivery" && input.shippingQuoteId) {
      if (!settings.carrierEnabled || !address) throw new CommerceError("O frete automático não está disponível.", 409);
      const quote = (await client.query<{ option: ShippingOption }>(
        `select option from commerce_shipping_quotes where id=$1 and tenant_id=$2 and session_id=$3 and cart_revision=$4
         and store_revision=$5 and cart_hash=$6 and postal_code=$7 and expires_at>now()`,
        [input.shippingQuoteId, store.tenant_id, session.id, current.revision, lockedStore.revision, hashCommerceToken(JSON.stringify(calculated)), address.postalCode])).rows[0];
      if (!quote || !Number.isSafeInteger(quote.option.priceCents) || quote.option.priceCents < 0)
        throw new CommerceError("O frete expirou ou o carrinho/endereço mudou. Calcule novamente antes de confirmar.", 409);
      shipping = quote.option.priceCents;
      shippingOption = quote.option;
    }
    if (
      (input.delivery === "pickup" && !settings.pickupEnabled && !negotiatedShipping) ||
      (input.delivery === "delivery" &&
        ((!settings.deliveryEnabled && !shippingOption) || !address))
    )
      throw new CommerceError("Escolha uma opção de entrega disponível.");
    if (calculated.totalCents + shipping !== input.expectedTotalCents)
      throw new CommerceError(
        "O preço mudou. Atualize o resumo antes de confirmar.",
        409,
      );
    const connections = (
      await client.query(
        "select manual_enabled,mp_enabled,payment_environment from commerce_payment_connections where tenant_id=$1 for share",
        [store.tenant_id],
      )
    ).rows[0];
    const environment = paymentEnvironment(connections?.payment_environment);
    if ((input.paymentEnvironment ?? "production") !== environment) throw new CommerceError("O ambiente de pagamento da loja mudou. Atualize o carrinho antes de confirmar.", 409);
    if (environment === "test" && input.provider !== "mercado_pago") throw new CommerceError("Use Pix ou cartão de teste para validar o pagamento.", 409);
    if (
      !connections ||
      !(input.provider === "manual"
        ? connections.manual_enabled
        : connections.mp_enabled)
    )
      throw new CommerceError("Meio de pagamento indisponível.");
    for (const line of current.cart) {
      const product = products.find((p) => p.id === line.productId)!;
      if (!product.personalized) continue;
      if (line.preparation === "team" && !product.artworkOptions?.allowTeamPreparation)
        throw new CommerceError(`A preparação pela equipe não está disponível para ${product.name}. Revise o carrinho.`, 409);
      for (const face of lineArtworkFaces(line, product)) {
        if (line.preparation === "team" && product.artworkOptions?.allowTeamPreparation) {
          const uploaded = await client.query("select id from commerce_artworks where tenant_id=$1 and session_id=$2 and product_id=$3 and id=$4", [store.tenant_id, session.id, line.productId, face.artworkId]);
          if (!uploaded.rowCount) throw new CommerceError(`Envie a arte de ${product.name} para a equipe preparar.`, 400, { code: "artwork_pending", lineIds: [line.id] });
          continue;
        }
        const approved = await client.query(
          `select id,crop from commerce_artworks where tenant_id=$1 and session_id=$2 and product_id=$3 and id=$4 and approved_at is not null and prepared_path is not null`,
          [store.tenant_id, session.id, line.productId, face.artworkId],
        );
        if (
          !approved.rows[0] ||
          approved.rows[0].crop.geometryHash !== geometryHash(product)
        )
          throw new CommerceError(
            `Enquadre e aprove a arte de ${product.name} antes de concluir.`,
            400, { code: "artwork_pending", lineIds: [line.id] },
          );
      }
    }
    const customer = (
      await client.query(
        "select name,email from commerce_customers where tenant_id=$1 and id=$2",
        [store.tenant_id, current.customer_id],
      )
    ).rows[0];
    const snapshot = {
      ...(current.cart.some(line => products.some(p => p.id === line.productId && p.nfcEnabled)) ? { nfcTerms: { version: NFC_TERMS_VERSION, policy: nfcPolicySchema.parse(settings.nfcPolicy ?? {}), text: nfcTerms(nfcPolicySchema.parse(settings.nfcPolicy ?? {})), acceptedAt: new Date().toISOString() } } : {}),
      ...(imported ? { pricingQuoteId: imported.quoteId, pricingQuoteBuyerId: imported.buyerQuoteId, quoteDiscountCents: imported.discountCents } : {}),
      items: calculated.items,
      lines: current.cart,
      products: products.filter((p) =>
        current.cart.some((l) => l.productId === p.id),
      ),
      address,
      billing: { ...input.billing, personType: input.billing.document.length === 14 ? "J" : "F" },
      deliveryAddressSameAsBilling: input.delivery === "delivery" && input.deliveryAddressSameAsBilling,
      delivery: input.delivery,
      shippingOption,
      customer,
      terms: purchaseConditionsText(lockedStore.slug, settings),
      termsVersion: PURCHASE_CONDITIONS_VERSION,
      termsAcceptedAt: new Date().toISOString(),
      storeRevision: lockedStore.revision,
      artworkDiscountCents: calculated.artworkDiscountCents ?? 0,
      production: deliveryEstimate(current.cart.reduce((sum, line) => sum + line.quantity, 0), input.delivery === "pickup" ? 0 : shippingOption?.transitDays ?? settings.deliveryTransitDays ?? null, settings.production),
    };
    const result = await client.query<{ id: string }>(
      `insert into commerce_orders(tenant_id,customer_id,session_id,cart_revision,snapshot,subtotal_cents,shipping_cents,total_cents,provider,payment_environment,source_pricing_quote_id) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::uuid) returning id`,
      [
        store.tenant_id,
        current.customer_id,
        session.id,
        current.revision,
        JSON.stringify(snapshot),
        calculated.totalCents,
        shipping,
        calculated.totalCents + shipping,
        input.provider,
        environment,
        imported?.quoteId ?? null,
      ],
    );
    if (imported) await client.query("update quotes set status='accepted',public_accepted_at=coalesce(public_accepted_at,now()),updated_at=now() where tenant_id=$1 and id=$2 and status in ('draft','sent')", [store.tenant_id, imported.quoteId]);
    await client.query(
      "insert into commerce_order_events(tenant_id,order_id,type) values($1,$2,'order.created')",
      [store.tenant_id, result.rows[0].id],
    );
    for (const line of current.cart) {
      const product = products.find(p => p.id === line.productId);
      if (!line.artworkId || !product?.personalized) continue;
      for (const face of lineArtworkFaces(line, product)) await client.query(`insert into commerce_artwork_proofs(tenant_id,order_id,line_id,artwork_id,source_path,prepared_path,crop,approved_at,published_at,side)
        select tenant_id,$3,$4,id,storage_path,case when $5::boolean then null else prepared_path end,crop,case when $5::boolean then null else approved_at end,case when $5::boolean then null else approved_at end,$7
        from commerce_artworks where tenant_id=$1 and session_id=$2 and id=$6`,
      [store.tenant_id, session.id, result.rows[0].id, line.id, line.preparation === "team", face.artworkId, face.side]);
    }
    return result.rows[0];
  });
}
export const geometryHash = (product: Pick<CommerceProduct, "geometry" | "margins">) =>
  hashCommerceToken(
    JSON.stringify({ geometry: product.geometry, margins: product.margins }),
  );
export function matchesOrderGeometryHash(product: CommerceProduct, hash: unknown) {
  if (typeof hash !== "string") return false;
  if (hash === geometryHash(product)) return true;
  const g = product.geometry;
  // JSONB reorders keys. Accept the original catalog field order without accepting changed measurements.
  return hash === geometryHash({
    geometry: g ? { shape: g.shape, widthMm: g.widthMm, heightMm: g.heightMm, cornerStyle: g.cornerStyle, cornerRadiusMm: g.cornerRadiusMm, rotationDegrees: g.rotationDegrees, allowPrintRotation: g.allowPrintRotation } : null,
    margins: { bleedMm: product.margins.bleedMm, safeMarginMm: product.margins.safeMarginMm }
  });
}
export async function calculateCommerceCart(tenantId: string, sessionId: string | null, lines: CartLine[], products: CommerceProduct[], client: Pick<PoolClient, "query"> = getPool()): Promise<CommerceCalculation> {
  const imported = sessionId ? await readPricingQuoteCart(tenantId, sessionId, client) : null;
  if (imported) {
    if (lines.some(line => !products.some(product => product.id === line.productId))) throw new CommerceError("Um produto deste orçamento foi retirado da loja. Fale com a equipe antes de pagar.", 409);
    return pricingQuoteCalculation(imported, lines);
  }
  const keys = new Set<string>();
  if (sessionId && lines.some(line => lineArtworkIds(line).length)) {
    const ids = lines.flatMap(lineArtworkIds);
    const arts = await client.query("select id,product_id,crop,approved_at,prepared_path from commerce_artworks where tenant_id=$1 and session_id=$2 and id=any($3::uuid[])", [tenantId, sessionId, ids]);
    for (const art of arts.rows) {
      const product = products.find(p => p.id === art.product_id);
      if (product && art.approved_at && art.prepared_path && art.crop?.geometryHash === geometryHash(product)) keys.add(`${product.id}:${art.id}`);
    }
  }
  return calculateCart(lines, products, keys);
}
export async function buyerOrders(tenantId: string, customerId: string) {
  const result = await getPool().query<CommerceOrder>(
    "select *,created_at::text from commerce_orders where tenant_id=$1 and customer_id=$2 order by commerce_orders.created_at desc limit 100",
    [tenantId, customerId],
  );
  const { buyerShippingForOrders } = await import("./commerce-shipping");
  const shippingByOrder = await buyerShippingForOrders(tenantId, result.rows.map(row => row.id));
  const { buyerInvoicesForOrders } = await import("./commerce-invoices");
  const invoicesByOrder = await buyerInvoicesForOrders(tenantId, customerId, result.rows.map(row => row.id));
  const { effectiveDeliveryOrder, publicAdditionalDelivery } = await import("@/domain/commerce/additional-delivery");
  const { rows: adjustments } = await getPool().query<import("@/domain/commerce/additional-delivery").DeliveryAdjustment>("select * from commerce_order_delivery_adjustments where tenant_id=$1 and order_id=any($2::uuid[])", [tenantId, result.rows.map(row => row.id)]);
  const extra = new Map(adjustments.map(row => [row.order_id, row]));
  const originalRows = result.rows;
  result.rows = originalRows.map(order => effectiveDeliveryOrder(order, extra.get(order.id) ?? null));
  return result.rows.map(
    ({
      id,
      total_cents,
      shipping_cents,
      subtotal_cents,
      payment_status,
      fulfillment_status,
      provider,
      checkout_url,
      created_at,
      snapshot,
      payment_environment,
      cancelled_at,
      cancellation_reason,
      converted_quote_id,
    }) => ({
      id,
      total_cents,
      shipping_cents,
      subtotal_cents,
      payment_status,
      fulfillment_status,
      provider,
      checkout_url,
      created_at,
      cancelled_at: cancelled_at ? new Date(cancelled_at).toISOString() : null,
      cancellation_reason: cancellation_reason ?? null,
      converted_quote_id: converted_quote_id ?? null,
      items: snapshot.items,
      ...((snapshot.lines ?? []).some(line => line.nfc) ? { nfcLines: snapshot.lines.filter(line => line.nfc).map(line => ({ id: line.id, quantity: line.quantity, name: snapshot.items.find(item => item.id === line.id)?.name ?? "Produto NFC", nfc: line.nfc! })) } : {}),
      payment_environment: paymentEnvironment(payment_environment),
      address: snapshot.address,
      billing: snapshot.billing ?? null,
      deliveryAddressSameAsBilling: snapshot.deliveryAddressSameAsBilling ?? false,
      delivery: snapshot.delivery,
      shippingOption: snapshot.shippingOption ? { id: snapshot.shippingOption.id, name: snapshot.shippingOption.name, priceCents: snapshot.shippingOption.priceCents, description: snapshot.shippingOption.description, transitDays: snapshot.shippingOption.transitDays } : null,
      shipping: shippingByOrder.get(id) ?? null,
      ...(invoicesByOrder.has(id) ? { invoice: invoicesByOrder.get(id)! } : {}),
      ...(extra.has(id) ? { additionalDelivery: publicAdditionalDelivery(extra.get(id)!) } : {}),
      production: snapshot.production ?? null,
      artworkDiscountCents: snapshot.artworkDiscountCents ?? 0,
      ...(snapshot.quoteDiscountCents ? { quoteDiscountCents: snapshot.quoteDiscountCents } : {}),
      hasTerms: Boolean(snapshot.terms),
      termsVersion: snapshot.termsVersion ?? null,
    }),
  );
}

export async function buyerOrderConditions(tenantId: string, customerId: string, orderId: string) {
  const row = (await getPool().query<{ terms: string | null }>(
    "select snapshot->>'terms' as terms from commerce_orders where tenant_id=$1 and customer_id=$2 and id=$3",
    [tenantId, customerId, orderId],
  )).rows[0];
  if (!row?.terms) throw new CommerceError("Condições registradas não encontradas para este pedido.", 404);
  return row.terms;
}
