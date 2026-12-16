import { z } from "zod";
import { invoiceSyncActionSchema } from "@/domain/commerce/invoice-sync";
import { CommerceError } from "@/domain/commerce/commerce";
import { requireCommerceOrderAccess } from "@/services/commerce/order-access";
import { authorizedCommerceOrder } from "@/services/commerce/order-artworks";
import { checkCommerceOrigin, commerceFailure, commerceJson, readCommerceBody } from "@/services/commerce/http";
import { enforcePublicRateLimit } from "@/lib/security/public-rate-limit";
import { previewOrderInvoiceSync, applyOrderInvoiceSync } from "@/services/commerce/order-invoice-sync";
import { OlistRequestError } from "@/services/olist/olist";
import { isOlistReconnectRequired } from "@/lib/olist/oauth-errors";

export const maxDuration = 60;
export async function POST(request: Request, { params }: { params: Promise<{ orderId: string }> }) {
  try {
    checkCommerceOrigin(request);
    const { session } = await requireCommerceOrderAccess("commerce:orders:manage");
    const parsed = z.string().uuid().safeParse((await params).orderId);
    if (!parsed.success) throw new CommerceError("Pedido não encontrado.", 404);
    const orderId = parsed.data;
    await authorizedCommerceOrder(session.tenantId, orderId, null);
    const blocked = await enforcePublicRateLimit(request, `${session.tenantId}:${session.userId}`, { action: "commerce.invoice.sync", limit: 12, windowSeconds: 60 });
    if (blocked) return blocked;
    const input = await readCommerceBody(request, invoiceSyncActionSchema, 4096);
    if (input.action === "preview") return commerceJson({ invoiceReview: await previewOrderInvoiceSync(session.tenantId, orderId) });
    return commerceJson(await applyOrderInvoiceSync(session.tenantId, orderId, session.userId, input));
  } catch (error) {
    if (isOlistReconnectRequired(error instanceof OlistRequestError ? { status: error.status, message: error.message } : error instanceof Error ? error.message : error))
      return commerceJson({ reconnectRequired: true, code: "olist_oauth_invalid", error: "Reconecte o Olist e consulte a nota novamente. Nenhuma emissão foi solicitada." }, 409);
    return commerceFailure(error, "order.invoice.sync_from_olist");
  }
}
