import { z } from "zod";
import { buyerContext, checkCommerceOrigin, commerceFailure, commerceJson, readCommerceBody } from "@/services/commerce/http";
import { importStorePricingQuote, readStorePricingQuote } from "@/repositories/commerce-pricing-quotes";
import { enforcePublicRateLimit } from "@/lib/security/public-rate-limit";
type Context = { params: Promise<{ slug: string; token: string }> };
const schema = z.object({ revision: z.number().int().nonnegative(), confirmReplace: z.boolean(), activateCart: z.boolean().default(true) }).strict();
const tokenSchema = z.string().regex(/^[A-Za-z0-9_-]{20,200}$/);
export async function GET(request: Request, { params }: Context) {
  try {
    const { slug, token: raw } = await params, token = tokenSchema.parse(raw);
    const limited = await enforcePublicRateLimit(request, "commerce", { action: "pricing_quote.read", limit: 60, windowSeconds: 60 });
    if (limited) return limited;
    const { store } = await buyerContext(slug, true);
    return commerceJson({ quote: await readStorePricingQuote(store, token) });
  } catch (error) { return commerceFailure(error, "pricing_quote.read"); }
}
export async function POST(request: Request, { params }: Context) {
  try {
    checkCommerceOrigin(request);
    const { slug, token: raw } = await params, token = tokenSchema.parse(raw);
    const { store, session } = await buyerContext(slug);
    const limited = await enforcePublicRateLimit(request, store.tenant_id, { action: "pricing_quote.save", limit: 10, windowSeconds: 600 });
    if (limited) return limited;
    const input = await readCommerceBody(request, schema, 1000);
    return commerceJson(await importStorePricingQuote(store, session, token, input.revision, input.confirmReplace, input.activateCart));
  } catch (error) { return commerceFailure(error, "pricing_quote.save"); }
}
