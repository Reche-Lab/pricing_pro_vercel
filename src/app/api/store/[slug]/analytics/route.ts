import { engagementSchema } from "@/domain/commerce/engagement";
import { recordCommerceEngagement } from "@/repositories/commerce-engagement";
import { buyerContext, checkCommerceOrigin, commerceFailure, readCommerceBody } from "@/services/commerce/http";
import { enforcePublicRateLimit } from "@/lib/security/public-rate-limit";

export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  try {
    checkCommerceOrigin(request);
    if (request.headers.get("sec-gpc") === "1" || request.headers.get("dnt") === "1") return new Response(null, { status: 204 });
    const { store } = await buyerContext((await params).slug);
    const limited = await enforcePublicRateLimit(request, store.tenant_id, { action: "commerce.engagement", limit: 120, windowSeconds: 60 });
    if (limited) return limited;
    await recordCommerceEngagement(store.tenant_id, await readCommerceBody(request, engagementSchema, 2048));
    return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "42P01") return new Response(null, { status: 204 });
    return commerceFailure(error, "analytics.collect");
  }
}
