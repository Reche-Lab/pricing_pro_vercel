import { CommerceError } from "@/domain/commerce/commerce";
import { recentBuyerPurchases } from "@/repositories/commerce-analytics";
import { buyerContext, commerceFailure, commerceJson } from "@/services/commerce/http";

export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  try {
    const { store, session } = await buyerContext((await params).slug, false, true);
    if (!session.customer_id) throw new CommerceError("Entre na sua conta.", 401);
    return commerceJson({ purchases: await recentBuyerPurchases(store.tenant_id, session.customer_id) });
  } catch (error) { return commerceFailure(error, "purchases.read"); }
}
