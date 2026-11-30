import { createHash, randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { getPool } from "@/lib/db/client";
import { encryptTenantSecret } from "@/lib/crypto/secrets";
import { CommerceError } from "@/domain/commerce/commerce";
import { emptyContact, type CheckoutDraft } from "@/domain/commerce/checkout-draft";
import { pricingQuoteCalculation, type PricingQuoteTerms } from "@/domain/commerce/pricing-quote";
import { deliveryEstimate } from "@/domain/shipping/production-lead-time";
import { getPublicQuoteByToken, type QuoteItemArtworkRow } from "./quotes";
import { commerceEnabled, commerceProducts, commerceTransaction, geometryHash, hashCommerceToken, type CommerceStore, type BuyerSession, type CommerceProduct } from "./commerce";
import { pricingQuoteFingerprint, validatePricingQuoteTerms } from "@/services/commerce/pricing-quote-context";
import { decodeDataUrl, downloadArtworkObject, uploadArtworkObject, deleteArtworkObject } from "@/services/storage/artwork-storage";
import type { CartLine } from "@/domain/commerce/schemas";

export async function pricingQuoteStore(token: string) {
  if (!commerceEnabled() || !/^[A-Za-z0-9_-]{20,200}$/.test(token)) return null;
  return (await getPool().query(`select t.slug,s.tenant_id from quotes q join commerce_stores s on s.tenant_id=q.tenant_id join tenants t on t.id=s.tenant_id
    where q.public_token_hash=$1 and q.public_token_expires_at>now() and q.public_link_revoked_at is null
    and q.status not in ('cancelled','expired','rejected') and s.enabled and s.status='published' and t.status='active'`, [hashCommerceToken(token)])).rows[0] as { slug: string; tenant_id: string } | undefined ?? null;
}
async function sourceQuote(tenantId: string, tokenHash: string, client: Pick<PoolClient, "query"> = getPool()) {
  const row = (await client.query(`select q.*,c.name as customer_name,c.email::text as customer_email,c.phone as customer_phone,
    c.document as customer_document,c.postal_code as customer_postal_code,c.address_line as customer_address_line,
    c.address_number as customer_address_number,c.address_complement as customer_address_complement,
    c.district as customer_district,c.city as customer_city,c.state as customer_state
    from quotes q left join customers c on c.tenant_id=q.tenant_id and c.id=q.customer_id
    where q.tenant_id=$1 and q.public_token_hash=$2 and q.public_token_expires_at>now() and q.public_link_revoked_at is null
    and q.status not in ('cancelled','expired','rejected') and (q.valid_until is null or q.valid_until>=current_date)`, [tenantId, tokenHash])).rows[0];
  if (!row) throw new CommerceError("Este orçamento não está mais disponível. Peça um novo link à loja.", 410);
  return row;
}
export async function readStorePricingQuote(store: CommerceStore, token: string) {
  const destination = await pricingQuoteStore(token);
  if (destination?.tenant_id !== store.tenant_id) throw new CommerceError("Orçamento indisponível nesta loja.", 404);
  const detail = await getPublicQuoteByToken(token);
  if (!detail) throw new CommerceError("Este link expirou ou foi revogado.", 410);
  const products = await commerceProducts(store.tenant_id);
  return { id: detail.quote.id, status: detail.quote.status, expiresAt: detail.quote.public_token_expires_at,
    subtotalCents: cents(detail.quote.subtotal), discountCents: cents(detail.quote.discount_total), shippingCents: cents(detail.quote.shipping_total), totalCents: cents(detail.quote.grand_total),
    customerName: detail.quote.customer_name, customerEmail: detail.quote.customer_email, notes: detail.quote.notes,
    items: detail.items.map(item => ({ id: item.id, name: item.description, quantity: item.quantity, artworkName: item.artwork_name, unitCents: cents(item.unit_price), totalCents: cents(item.total_price), personalized: Boolean(products.find(product => product.variantId === item.product_variant_id)?.personalized), hasArtwork: Boolean(item.artworks?.some(art => art.is_active !== false)) })) };
}
function cents(value: unknown) {
  const result = Math.round(Number(value) * 100);
  if (!Number.isSafeInteger(result) || result < 0 || result > 100000000) throw new CommerceError("Confira os valores do orçamento com a loja.", 409);
  return result;
}
function contact(source: Record<string, unknown>, buyer: { name: string; email: string }): CheckoutDraft {
  // An authenticated matching e-mail is necessary to reveal stored fiscal and address data.
  const verified = typeof source.customer_email === "string" && source.customer_email.toLowerCase() === buyer.email.toLowerCase();
  const billing = { ...emptyContact(), name: buyer.name, email: buyer.email };
  if (verified) {
    const fields = { name: "name", phone: "phone", document: "document", postalCode: "postal_code", street: "address_line", number: "address_number", complement: "address_complement", district: "district", city: "city", state: "state" } as const;
    for (const [key, field] of Object.entries(fields)) billing[key as keyof typeof billing] = String(source[`customer_${field}`] ?? "");
    billing.document = billing.document.replace(/\D/g, ""); billing.postalCode = billing.postalCode.replace(/\D/g, "");
  }
  const attention = verified ? String(source.delivery_attention_to ?? "") : "";
  return { billing, address: { ...billing, email: "", attention }, same: !attention, delivery: source.delivery_method === "pickup" ? "pickup" : "delivery" };
}

function reusablePreparedArtwork(art: QuoteItemArtworkRow, product: CommerceProduct) {
  const g = product.geometry;
  return Boolean(g && art.approval_status === "approved" && art.approved_at
    && (art.target_shape || "circle") === g.shape
    && Number(art.target_width_mm ?? art.target_diameter_mm) === g.widthMm && Number(art.target_height_mm ?? art.target_diameter_mm) === g.heightMm
    && (art.target_corner_style || "sharp") === g.cornerStyle && Number(art.target_corner_radius_mm ?? 0) === g.cornerRadiusMm
    && Number(art.target_shape_rotation_degrees ?? 0) === g.rotationDegrees
    && Number(art.bleed_mm) === product.margins.bleedMm && Number(art.safe_margin_mm) === product.margins.safeMarginMm);
}
export async function importStorePricingQuote(store: CommerceStore, session: BuyerSession, token: string, revision: number, confirmReplace: boolean, activateCart = true) {
  if (!session.customer_id) throw new CommerceError("Valide seu e-mail para salvar este orçamento na sua conta.", 401);
  const destination = await pricingQuoteStore(token);
  if (destination?.tenant_id !== store.tenant_id) throw new CommerceError("Orçamento indisponível nesta loja.", 404);
  const hash = hashCommerceToken(token), source = await sourceQuote(store.tenant_id, hash);
  const buyer = (await getPool().query("select name,email::text from commerce_customers where tenant_id=$1 and id=$2", [store.tenant_id, session.customer_id])).rows[0];
  if (!buyer || source.customer_email && source.customer_email.toLowerCase() !== buyer.email.toLowerCase()) throw new CommerceError("Entre com o e-mail cadastrado neste orçamento. Se ele estiver incorreto, peça à loja para atualizar o cadastro antes de continuar.", 403);
  if (source.external_olist_order_id || source.external_olist_invoice_id) throw new CommerceError("Este orçamento já possui pedido ou nota no ERP. Fale com a loja para confirmar a cobrança e evitar uma compra duplicada.", 409);
  const rawItems = (await getPool().query("select id,product_variant_id,quantity,unit_price,total_price from quote_items where tenant_id=$1 and quote_id=$2 order by created_at,id", [store.tenant_id, source.id])).rows;
  const shipment = (await getPool().query("select service_code,service_name,status from shipments where tenant_id=$1 and quote_id=$2 and provider='melhor_envio' order by created_at desc,id desc limit 1", [store.tenant_id, source.id])).rows[0];
  if (shipment && ["paid", "label_generated", "posted", "delivered"].includes(shipment.status)) throw new CommerceError("O envio deste orçamento já foi contratado. Fale com a equipe antes de iniciar outra compra.", 409);
  const detail = await getPublicQuoteByToken(token), products = await commerceProducts(store.tenant_id);
  if (!detail || !rawItems.length || rawItems.length > 40) throw new CommerceError("A loja precisa revisar os itens deste orçamento.", 409);
  const fingerprint = pricingQuoteFingerprint(source, rawItems);
  const previous = (await getPool().query("select id from commerce_buyer_quotes where tenant_id=$1 and customer_id=$2 and source_pricing_quote_id=$3 and request_hash=$4", [store.tenant_id, session.customer_id, source.id, fingerprint])).rows[0];
  if (previous) { if (activateCart) await restoreStorePricingQuote(store, session, previous.id, revision, confirmReplace); return { quoteId: previous.id }; }
  if (activateCart && session.cart.length && !confirmReplace) throw new CommerceError("Confirme a substituição dos itens atuais do carrinho.", 409);
  const sourceArtworks = (await getPool().query<QuoteItemArtworkRow>("select * from quote_item_artworks where tenant_id=$1 and quote_id=$2 and is_active=true order by created_at,id", [store.tenant_id, source.id])).rows;
  const paths: string[] = [];
  const lines: CartLine[] = [];
  const items: PricingQuoteTerms["items"] = [];
  const artworks: { id: string; productId: string; path: string; fileName: string; hash: string; preparedPath: string | null; crop: Record<string, unknown> | null; approvedAt: string | null }[] = [];
  try {
    for (const row of rawItems) {
      const item = detail.items.find(item => item.id === row.id)!;
      const product = products.find(product => product.variantId === row.product_variant_id);
      if (!item || !product) throw new CommerceError(`O produto ${item?.description ?? "do orçamento"} ainda não foi disponibilizado na loja. Peça à equipe para publicar o produto.`, 409);
      const line: CartLine = { id: randomUUID(), productId: product.id, quantity: row.quantity, artworkName: item.artwork_name ?? "", artworkId: null, preparation: product.artworkOptions?.allowTeamPreparation ? "team" : "customer" };
      const active = sourceArtworks.filter(art => art.quote_item_id === row.id);
      if (active.length > (product.artworkOptions?.doubleSided ? 2 : 1)) throw new CommerceError(`Peça à loja para distribuir as artes de ${product.name} em grupos separados antes de continuar.`, 409);
      if (product.personalized) for (const [index, art] of active.entries()) {
        const file = art.data_url ? decodeDataUrl(art.data_url) : art.storage_path ? await downloadArtworkObject(art.storage_path) : null;
        if (!file || !["image/png", "image/jpeg", "image/webp"].includes(file.contentType) || file.bytes.length > 5242880)
          throw new CommerceError(`A arte de ${product.name} precisa ser enviada como PNG, JPEG ou WebP para continuar na loja.`, 409);
        const id = randomUUID(), path = await uploadArtworkObject({ path: `${store.tenant_id}/commerce/${session.id}/${id}`, contentType: file.contentType, bytes: file.bytes });
        if (!path) throw new CommerceError("O armazenamento de artes da loja está indisponível. Avise a equipe.", 503);
        paths.push(path);
        let preparedPath: string | null = null, crop: Record<string, unknown> | null = null;
        if (reusablePreparedArtwork(art, product)) {
          const prepared = art.prepared_data_url ? decodeDataUrl(art.prepared_data_url) : art.prepared_storage_path ? await downloadArtworkObject(art.prepared_storage_path) : null;
          if (prepared) {
            preparedPath = await uploadArtworkObject({ path: `${store.tenant_id}/commerce/${session.id}/${id}-prepared`, ...prepared });
            if (!preparedPath) throw new CommerceError("Não foi possível recuperar a arte aprovada. Tente novamente.", 503);
            paths.push(preparedPath);
            crop = { scale: Number(art.crop_scale ?? 1), offsetX: Number(art.crop_offset_x ?? 0), offsetY: Number(art.crop_offset_y ?? 0), rotationDegrees: Number(art.rotation_degrees ?? 0), backgroundColor: art.crop_background_color ?? null, geometryHash: geometryHash(product) };
          }
        }
        artworks.push({ id, productId: product.id, path, fileName: art.file_name, hash: createHash("sha256").update(file.bytes).digest("hex"), preparedPath, crop, approvedAt: preparedPath ? art.approved_at! : null });
        if (index === 0) line.artworkId = id; else line.backArtworkId = id;
      }
      if (active.length && artworks.filter(art => art.id === line.artworkId || art.id === line.backArtworkId).every(art => art.approvedAt)) line.preparation = "customer";
      lines.push(line);
      items.push({ id: line.id, productId: product.id, name: item.description, quantity: row.quantity, artworkName: line.artworkName, unitCents: cents(row.unit_price), totalCents: cents(row.total_price), artworkDiscountCents: 0 });
    }
    const draft = contact(source, buyer), subtotal = items.reduce((sum, item) => sum + item.totalCents, 0);
    if (subtotal !== cents(source.subtotal) || subtotal - cents(source.discount_total) + cents(source.shipping_total) !== cents(source.grand_total)) throw new CommerceError("Os totais do orçamento precisam ser revisados pela loja.", 409);
    const validUntil = new Date(source.public_token_expires_at).toISOString();
    const terms: PricingQuoteTerms = { quoteId: source.id, tokenHash: hash, fingerprint, validUntil, items, discountCents: cents(source.discount_total), shippingCents: draft.delivery === "pickup" ? 0 : cents(source.shipping_total) || null, delivery: draft.delivery, postalCode: draft.billing.postalCode, notes: source.notes };
    if (terms.shippingCents !== null && shipment?.service_code) terms.shippingOption = { id: `melhor_envio:${shipment.service_code}`, name: shipment.service_name || "Entrega do orçamento", priceCents: terms.shippingCents };
    pricingQuoteCalculation(terms, lines);
    const result = await commerceTransaction(async client => {
      await client.query("select pg_advisory_xact_lock(hashtextextended($1,0))", [`pricing-quote:${store.tenant_id}:${session.customer_id}:${source.id}`]);
      const existing = (await client.query("select id from commerce_buyer_quotes where tenant_id=$1 and customer_id=$2 and source_pricing_quote_id=$3 and request_hash=$4", [store.tenant_id, session.customer_id, source.id, fingerprint])).rows[0];
      if (existing) return { quoteId: existing.id as string, reused: true };
      if (activateCart) await lockCart(client, store.tenant_id, session, revision, confirmReplace);
      else if (!(await client.query("select id from commerce_sessions where tenant_id=$1 and id=$2 and customer_id=$3 and expires_at>now() for update", [store.tenant_id, session.id, session.customer_id])).rowCount) throw new CommerceError("Entre novamente na sua conta.", 401);
      await validatePricingQuoteTerms(store.tenant_id, terms, client);
      for (const art of artworks) await client.query("insert into commerce_artworks(id,tenant_id,session_id,product_id,storage_path,file_name,content_hash,prepared_path,crop,approved_at) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::timestamptz)", [art.id, store.tenant_id, session.id, art.productId, art.path, art.fileName, art.hash, art.preparedPath, art.crop ? JSON.stringify(art.crop) : null, art.approvedAt]);
      const quoteId = randomUUID();
      const snapshot = { items, lines, pricingQuote: terms, shippingOption: terms.shippingOption ?? (terms.shippingCents !== null ? { id: "pricing_quote", name: "Frete do orçamento", priceCents: terms.shippingCents } : null), delivery: terms.delivery === "pickup" ? "pickup" : terms.shippingCents === null ? "not_included" : "delivery", production: deliveryEstimate(lines.reduce((sum, l) => sum + l.quantity, 0), null, store.settings.production), storeName: store.settings.name, artworkDiscountCents: 0 };
      await client.query(`insert into commerce_buyer_quotes(id,tenant_id,customer_id,session_id,request_id,request_hash,snapshot,contact_encrypted,subtotal_cents,shipping_cents,total_cents,valid_until,source_pricing_quote_id)
        values($1,$2,$3,$4,$1,$5,$6,$7,$8,$9,$10,$11,$12)`, [quoteId, store.tenant_id, session.customer_id, session.id, fingerprint, JSON.stringify(snapshot), encryptTenantSecret({ billing: draft.billing, address: draft.address, deliveryAddressSameAsBilling: draft.same }), subtotal, terms.shippingCents, cents(source.grand_total), validUntil, source.id]);
      if (activateCart) await bindCart(client, store.tenant_id, session, quoteId, lines, draft);
      return { quoteId, reused: false };
    });
    if (result.reused) {
      if (activateCart) await restoreStorePricingQuote(store, session, result.quoteId, revision, confirmReplace);
    } else paths.length = 0;
    console.info("Commerce pricing quote saved to buyer account.", { tenantId: store.tenant_id, sourceQuoteId: source.id, buyerQuoteId: result.quoteId, activateCart, itemCount: lines.length, reused: result.reused });
    return { quoteId: result.quoteId };
  } finally { for (const path of paths) await deleteArtworkObject(path); }
}

async function lockCart(client: PoolClient, tenantId: string, session: BuyerSession, revision: number, confirmReplace: boolean) {
  const current = (await client.query("select * from commerce_sessions where tenant_id=$1 and id=$2 and customer_id=$3 and revision=$4 and expires_at>now() for update", [tenantId, session.id, session.customer_id, revision])).rows[0];
  if (!current) throw new CommerceError("Seu carrinho mudou. Atualize antes de continuar.", 409);
  if (current.cart.length && !confirmReplace) throw new CommerceError("Confirme a substituição do carrinho atual.", 409);
  if ((await client.query("select id from commerce_orders where tenant_id=$1 and session_id=$2 and cart_revision=$3 and cancelled_at is null and deleted_at is null", [tenantId, session.id, revision])).rowCount) throw new CommerceError("Conclua ou encerre o pedido atual antes de substituir o carrinho.", 409);
}
async function bindCart(client: PoolClient, tenantId: string, session: BuyerSession, quoteId: string, lines: CartLine[], draft: CheckoutDraft) {
  await client.query("update commerce_sessions set cart=$3,revision=revision+1,cart_intent='purchase' where tenant_id=$1 and id=$2", [tenantId, session.id, JSON.stringify(lines)]);
  await client.query("insert into commerce_pricing_quote_carts(tenant_id,session_id,buyer_quote_id) values($1,$2,$3) on conflict(tenant_id,session_id) do update set buyer_quote_id=excluded.buyer_quote_id", [tenantId, session.id, quoteId]);
  await client.query("update commerce_buyer_quotes set session_id=$4,snapshot=jsonb_set(snapshot,'{lines}',$5::jsonb) where tenant_id=$1 and customer_id=$2 and id=$3", [tenantId, session.customer_id, quoteId, session.id, JSON.stringify(lines)]);
  await client.query(`insert into commerce_checkout_drafts(tenant_id,session_id,customer_id,payload_encrypted) values($1,$2,$3,$4)
    on conflict(tenant_id,session_id,customer_id) do update set payload_encrypted=excluded.payload_encrypted,version=commerce_checkout_drafts.version+1,updated_at=now(),expires_at=now()+interval '14 days'`, [tenantId, session.id, session.customer_id, encryptTenantSecret(draft)]);
}

export async function restoreStorePricingQuote(store: CommerceStore, session: BuyerSession, quoteId: string, revision: number, confirmReplace = true) {
  const { getBuyerQuote } = await import("./commerce-buyer-quotes");
  const saved = await getBuyerQuote(store.tenant_id, session, quoteId), terms = saved.snapshot.pricingQuote;
  if (!terms) throw new CommerceError("Orçamento indisponível.", 404);
  const paths: string[] = [];
  try {
    const copies: { id: string; source: string; path: string; preparedPath: string | null }[] = [];
    const lines = saved.snapshot.lines.map(line => ({ ...line }));
    if (saved.session_id !== session.id) {
      const ids = [...new Set(lines.flatMap(line => [line.artworkId, line.backArtworkId]).filter(Boolean))];
      for (const sourceId of ids) {
        const art = (await getPool().query("select id,storage_path,prepared_path from commerce_artworks where tenant_id=$1 and session_id=$2 and id=$3", [store.tenant_id, saved.session_id, sourceId])).rows[0];
        if (!art) throw new CommerceError("Uma arte salva não está mais disponível. Peça à loja um novo link.", 409);
        const file = await downloadArtworkObject(art.storage_path);
        if (!file) throw new CommerceError("A arte salva está temporariamente indisponível.", 503);
        const id = randomUUID(), path = await uploadArtworkObject({ path: `${store.tenant_id}/commerce/${session.id}/${id}`, ...file });
        if (!path) throw new CommerceError("O armazenamento de artes está indisponível.", 503);
        paths.push(path);
        let preparedPath: string | null = null;
        if (art.prepared_path) {
          const prepared = await downloadArtworkObject(art.prepared_path);
          if (prepared) preparedPath = await uploadArtworkObject({ path: `${store.tenant_id}/commerce/${session.id}/${id}-prepared`, ...prepared });
          if (!preparedPath) throw new CommerceError("Não foi possível recuperar a versão aprovada da arte. Tente novamente.", 503);
          paths.push(preparedPath);
        }
        copies.push({ id, source: art.id, path, preparedPath });
        for (const line of lines) { if (line.artworkId === sourceId) line.artworkId = id; if (line.backArtworkId === sourceId) line.backArtworkId = id; }
      }
    }
    await commerceTransaction(async client => {
      await lockCart(client, store.tenant_id, session, revision, confirmReplace);
      await validatePricingQuoteTerms(store.tenant_id, terms, client);
      for (const copy of copies) await client.query(`insert into commerce_artworks(id,tenant_id,session_id,product_id,storage_path,file_name,content_hash,prepared_path,crop,approved_at)
        select $1,tenant_id,$3,product_id,$4,file_name,content_hash,$6,crop,approved_at from commerce_artworks where tenant_id=$2 and id=$5`, [copy.id, store.tenant_id, session.id, copy.path, copy.source, copy.preparedPath]);
      const draft = { billing: { ...emptyContact(), ...saved.contact.billing }, address: { ...emptyContact(), ...saved.contact.address }, same: saved.contact.deliveryAddressSameAsBilling, delivery: terms.delivery };
      await bindCart(client, store.tenant_id, session, quoteId, lines, draft);
    });
    paths.length = 0;
    return { ok: true, message: "Orçamento e dados recuperados com as condições negociadas. Confira as artes antes de pagar." };
  } finally { for (const path of paths) await deleteArtworkObject(path); }
}
