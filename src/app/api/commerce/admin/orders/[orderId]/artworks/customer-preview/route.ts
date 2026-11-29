import { requireCommerceOrderAccess } from "@/services/commerce/order-access";
import { authorizedCommerceOrder, readCommerceProofs } from "@/services/commerce/order-artworks";
import { commerceFailure } from "@/services/commerce/http";
export const dynamic = "force-dynamic";
export async function GET(request: Request, context: { params: Promise<{ orderId: string }> }) {
  try {
    const { session } = await requireCommerceOrderAccess();
    const order = await authorizedCommerceOrder(session.tenantId, (await context.params).orderId, null);
    return await readCommerceProofs(request, order, false, false);
  } catch (error) { return commerceFailure(error, "order.artworks.customer_preview"); }
}
