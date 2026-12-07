import { engagementSchema } from "@/domain/commerce/engagement";
import { recordCommerceEngagement } from "@/repositories/commerce-engagement";
import { buyerContext, checkCommerceOrigin, commerceFailure, readCommerceBody } from "@/services/commerce/http";
import { enforcePublicRateLimit } from "@/lib/security/public-rate-limit";
import { getCurrentSession } from "@/lib/auth/session";
import { ignoreTraffic, trafficDevice } from "@/domain/commerce/traffic";
import { recordCommerceTrafficEvent } from "@/repositories/commerce-traffic";

export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  try {
    checkCommerceOrigin(request);
    if (ignoreTraffic(request.headers)) return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
    const { store } = await buyerContext((await params).slug);
    const staff = await getCurrentSession();
    if (staff && (staff.tenantId === store.tenant_id || staff.role === "superadmin")) return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
    const limited = await enforcePublicRateLimit(request, store.tenant_id, { action: "commerce.engagement", limit: 120, windowSeconds: 60 });
    if (limited) return limited;
    const event = await readCommerceBody(request, engagementSchema, 2048);
    if (event.eventId && (event.name === "page_view" || event.traffic)) {
      try { await recordCommerceTrafficEvent(store.tenant_id, event, trafficDevice(request.headers)); }
      catch (error) {
        if (!error || typeof error !== "object" || !("code" in error) || error.code !== "42P01") throw error;
        const anonymous = { ...event }; delete anonymous.traffic; delete anonymous.eventId;
        await recordCommerceEngagement(store.tenant_id, anonymous);
      }
    } else await recordCommerceEngagement(store.tenant_id, event);
    return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "42P01") return new Response(null, { status: 204 });
    return commerceFailure(error, "analytics.collect");
  }
}
