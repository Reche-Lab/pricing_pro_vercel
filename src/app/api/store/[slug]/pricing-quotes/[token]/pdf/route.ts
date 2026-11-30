import { commerceFailure } from "@/services/commerce/http";
import { getCommerceStore } from "@/repositories/commerce";
import { pricingQuoteStore } from "@/repositories/commerce-pricing-quotes";
import { CommerceError } from "@/domain/commerce/commerce";
import { GET as publicPdf } from "@/app/q/[token]/pdf/route";
export async function GET(request: Request, { params }: { params: Promise<{ slug: string; token: string }> }) {
  try {
    const { slug, token } = await params;
    const store = await getCommerceStore(slug);
    if (!store || (await pricingQuoteStore(token))?.tenant_id !== store.tenant_id) throw new CommerceError("Orçamento indisponível nesta loja.", 404);
    return await publicPdf(request, { params: Promise.resolve({ token }) });
  } catch (error) { return commerceFailure(error, "pricing_quote.pdf"); }
}
