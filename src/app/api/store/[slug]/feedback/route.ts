import { CommerceError } from "@/domain/commerce/commerce";
import { feedbackContextSchema, feedbackRequestSchema } from "@/domain/commerce/feedback";
import { buyerFeedbackPreferences, createCustomerFeedback } from "@/repositories/commerce-feedback";
import { buyerContext, checkCommerceOrigin, commerceFailure, commerceJson, readCommerceBody } from "@/services/commerce/http";
import { enforcePublicRateLimit } from "@/lib/security/public-rate-limit";
export const dynamic = "force-dynamic";
type Context = { params: Promise<{ slug: string }> };
export async function GET(request: Request, { params }: Context) {
  try {
    const slug = (await params).slug;
    const blocked = await enforcePublicRateLimit(request, slug, { action: "commerce.feedback.read", limit: 60, windowSeconds: 600 });
    if (blocked) return blocked;
    const parsed = feedbackContextSchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) throw new CommerceError("Avaliação inválida.", 400);
    const { store, session } = await buyerContext(slug, true, true);
    return commerceJson(await buyerFeedbackPreferences(store.tenant_id, session, parsed.data));
  } catch (error) { return commerceFailure(error, "feedback.preferences"); }
}
export async function POST(request: Request, { params }: Context) {
  try {
    checkCommerceOrigin(request);
    const slug = (await params).slug;
    const blocked = await enforcePublicRateLimit(request, slug, { action: "commerce.feedback.create", limit: 10, windowSeconds: 600 });
    if (blocked) return blocked;
    const input = await readCommerceBody(request, feedbackRequestSchema, 8000);
    if (input.website) throw new CommerceError("Não foi possível enviar. Reabra a avaliação.", 400);
    const { store, session } = await buyerContext(slug, true, true);
    const result = await createCustomerFeedback(store.tenant_id, session, input);
    return commerceJson({ ok: true, ...result }, result.alreadyCreated ? 200 : 201);
  } catch (error) { return commerceFailure(error, "feedback.create"); }
}
