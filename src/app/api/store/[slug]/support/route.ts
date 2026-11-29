import { buyerContext, checkCommerceOrigin, commerceFailure, commerceJson, readCommerceBody } from "@/services/commerce/http";
import { supportRequestSchema } from "@/domain/commerce/support";
import { createSupportTicket, supportPrefill } from "@/repositories/commerce-support";
import { enforcePublicRateLimit } from "@/lib/security/public-rate-limit";
import { CommerceError } from "@/domain/commerce/commerce";
export const dynamic = "force-dynamic";
type Context = { params: Promise<{ slug: string }> };
export async function GET(request: Request, { params }: Context) {
  try {
    const { slug } = await params;
    const blocked = await enforcePublicRateLimit(request, slug, { action: "commerce.support.prefill", limit: 60, windowSeconds: 600 });
    if (blocked) return blocked;
    const { store, session } = await buyerContext(slug, true, true);
    return commerceJson({ contact: await supportPrefill(store.tenant_id, session) });
  } catch (error) { return commerceFailure(error, "support.prefill"); }
}
export async function POST(request: Request, { params }: Context) {
  try {
    checkCommerceOrigin(request);
    const { slug } = await params;
    const blocked = await enforcePublicRateLimit(request, slug, { action: "commerce.support.create", limit: 10, windowSeconds: 600 });
    if (blocked) return blocked;
    const input = await readCommerceBody(request, supportRequestSchema, 16000);
    if (input.website) throw new CommerceError("Não foi possível enviar este formulário. Reabra a ajuda e tente novamente.", 400);
    const { store, session } = await buyerContext(slug, true, true);
    const result = await createSupportTicket(store.tenant_id, session, input);
    return commerceJson({ ok: true, ...result }, result.alreadyCreated ? 200 : 201);
  } catch (error) { return commerceFailure(error, "support.create"); }
}
