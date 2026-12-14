import { CommerceError } from "@/domain/commerce/commerce";
import { buyerContext, checkCommerceOrigin, commerceFailure } from "./http";
import { requireCommerceOrderAccess } from "./order-access";
import { authorizedCommerceOrder, readCommerceProofs, mutateCommerceProof } from "./order-artworks";
import { enforcePublicRateLimit } from "@/lib/security/public-rate-limit";
import { scheduleCommerceOrderNotifications } from "./order-notification-schedule";

export async function commerceProofRequest(request: Request, params: { orderId: string; slug?: string }, admin: boolean) {
  try {
    if (request.method === "POST") checkCommerceOrigin(request);
    let tenantId: string, customerId: string | null, actorId: string | null, canEdit = !admin, canRelease = false, canOverrideApproval = false;
    if (admin) {
      const { session, access } = await requireCommerceOrderAccess(request.method === "POST" ? "commerce:artworks:write" : "commerce:orders:read"); tenantId = session.tenantId; actorId = session.userId; customerId = null; canEdit = access.artworks; canRelease = access.manage; canOverrideApproval = access.configure;
    } else {
      const { store, session } = await buyerContext(params.slug ?? "", false, true);
      if (!session.customer_id) throw new CommerceError("Entre na sua conta para visualizar as provas.", 401);
      tenantId = store.tenant_id; customerId = session.customer_id; actorId = null;
    }
    const order = await authorizedCommerceOrder(tenantId, params.orderId, customerId);
    if (request.method === "GET") return await readCommerceProofs(request, order, admin, canEdit, canRelease, canOverrideApproval);
    const blocked = await enforcePublicRateLimit(request, `${tenantId}:${params.orderId}`, { action: "commerce.order.artwork", limit: 120, windowSeconds: 600 });
    if (blocked) return blocked;
    const response = await mutateCommerceProof(request, order, actorId, canRelease, canOverrideApproval);
    scheduleCommerceOrderNotifications(tenantId, order.id);
    return response;
  } catch (error) { return commerceFailure(error, "order.artworks"); }
}
