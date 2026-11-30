import { createHash } from "node:crypto";
import type { PoolClient } from "pg";
import { getPool } from "@/lib/db/client";
import { CommerceError } from "@/domain/commerce/commerce";
import type { PricingQuoteCart, PricingQuoteTerms } from "@/domain/commerce/pricing-quote";

export const pricingQuoteFingerprint = (quote: Record<string, unknown>, items: Record<string, unknown>[]) => createHash("sha256").update(JSON.stringify([
  ...["id", "subtotal", "shipping_total", "discount_total", "grand_total", "delivery_method"].map(key => String(quote[key] ?? "")),
  items.map(item => [item.id, item.product_variant_id, Number(item.quantity), String(item.unit_price), String(item.total_price)])
])).digest("hex");

export async function validatePricingQuoteTerms(tenantId: string, terms: PricingQuoteTerms, client: Pick<PoolClient, "query"> = getPool()) {
  const source = (await client.query(`select * from quotes where tenant_id=$1 and id=$2 and public_token_hash=$3
    and public_token_expires_at>now() and public_link_revoked_at is null and status not in ('cancelled','expired','rejected')
    and (valid_until is null or valid_until>=current_date)`, [tenantId, terms.quoteId, terms.tokenHash])).rows[0];
  if (!source) throw new CommerceError("O link ou as condições deste orçamento expiraram ou foram revogados. Peça um novo link à loja; o documento salvo continua na sua conta.", 409);
  if (source.external_olist_order_id || source.external_olist_invoice_id) throw new CommerceError("A loja já iniciou o atendimento deste orçamento no ERP. Confirme a cobrança com a equipe antes de continuar.", 409);
  const items = (await client.query("select id,product_variant_id,quantity,unit_price,total_price from quote_items where tenant_id=$1 and quote_id=$2 order by created_at,id", [tenantId, terms.quoteId])).rows;
  if (pricingQuoteFingerprint(source, items) !== terms.fingerprint) throw new CommerceError("A loja atualizou este orçamento. Abra o link novamente para recuperar as condições atuais antes de pagar.", 409);
  return source;
}

export async function readPricingQuoteCart(tenantId: string, sessionId: string, client: Pick<PoolClient, "query"> = getPool(), validate = true): Promise<PricingQuoteCart | null> {
  const saved = (await client.query(`select b.id,b.snapshot from commerce_pricing_quote_carts c
    join commerce_sessions s on s.tenant_id=c.tenant_id and s.id=c.session_id
    join commerce_buyer_quotes b on b.tenant_id=c.tenant_id and b.id=c.buyer_quote_id and b.customer_id=s.customer_id
    where c.tenant_id=$1 and c.session_id=$2`, [tenantId, sessionId])).rows[0];
  const terms: PricingQuoteTerms | undefined = saved?.snapshot?.pricingQuote;
  if (!terms) return null;
  if (validate) await validatePricingQuoteTerms(tenantId, terms, client);
  return { ...terms, buyerQuoteId: saved.id };
}
