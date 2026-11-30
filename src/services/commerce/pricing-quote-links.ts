import { getPool } from "@/lib/db/client";
import { commerceEnabled } from "@/repositories/commerce";
import { commerceStoreUrl } from "@/domain/commerce/domains";

export async function pricingQuotePublicLinks(tenantId: string, token: string) {
  if (commerceEnabled()) {
    const store = (await getPool().query("select t.slug from commerce_stores s join tenants t on t.id=s.tenant_id where s.tenant_id=$1 and s.enabled and s.status='published' and t.status='active'", [tenantId])).rows[0];
    if (store) {
      const base = commerceStoreUrl(store.slug);
      return { url: `${base}/proposta/${encodeURIComponent(token)}`, pdfUrl: `${new URL(base).origin}/api/store/${encodeURIComponent(store.slug)}/pricing-quotes/${encodeURIComponent(token)}/pdf` };
    }
  }
  const url = `${(process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "")}/q/${encodeURIComponent(token)}`;
  return { url, pdfUrl: `${url}/pdf` };
}
export async function pricingQuotePublicUrl(tenantId: string, token: string) { return (await pricingQuotePublicLinks(tenantId, token)).url; }
