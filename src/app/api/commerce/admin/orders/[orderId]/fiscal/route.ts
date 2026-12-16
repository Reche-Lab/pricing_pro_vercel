import { z } from "zod";
import { fiscalActionSchema } from "@/domain/commerce/fiscal-review";
import { requireCommerceOrderAccess } from "@/services/commerce/order-access";
import { authorizedCommerceOrder } from "@/services/commerce/order-artworks";
import { checkCommerceOrigin, commerceFailure, commerceJson, readCommerceBody } from "@/services/commerce/http";
import { enforcePublicRateLimit } from "@/lib/security/public-rate-limit";
import { lookupCommerceCompany } from "@/services/commerce/company-lookup-shared";
import { companyDocumentSchema } from "@/domain/commerce/company-lookup";
import { reviewOrderFiscal, changeOrderFiscal } from "@/services/commerce/order-fiscal";
import { scheduleCommerceOlist } from "@/services/commerce/olist-schedule";
import { CommerceError } from "@/domain/commerce/commerce";
import { OlistRequestError } from "@/services/olist/olist";
import { isOlistReconnectRequired } from "@/lib/olist/oauth-errors";

export const maxDuration = 60;
type Context = { params: Promise<{ orderId: string }> };
function failure(error: unknown, operation: string) {
  if (isOlistReconnectRequired(error instanceof OlistRequestError ? { status: error.status, message: error.message } : error instanceof CommerceError ? error.details : error instanceof Error ? error.message : error))
    return commerceJson({ reconnectRequired: true, code: "olist_oauth_invalid", error: "Reconecte o Olist e consulte os dados fiscais novamente antes de repetir. Nenhuma nota foi recriada ou emitida por esta correção." }, 409);
  return commerceFailure(error, operation);
}
async function access(params: Context["params"]) {
  const { session } = await requireCommerceOrderAccess("commerce:orders:manage");
  const parsed = z.string().uuid().safeParse((await params).orderId);
  if (!parsed.success) throw new CommerceError("Pedido não encontrado.", 404);
  const orderId = parsed.data;
  const order = await authorizedCommerceOrder(session.tenantId, orderId, null);
  return { session, orderId, order };
}
export async function GET(_request: Request, { params }: Context) {
  try { const { session, orderId } = await access(params); return commerceJson({ fiscalReview: await reviewOrderFiscal(session.tenantId, orderId) }); }
  catch (error) { return failure(error, "order.fiscal.read"); }
}
export async function POST(request: Request, { params }: Context) {
  try {
    checkCommerceOrigin(request);
    const { session, orderId, order } = await access(params);
    const blocked = await enforcePublicRateLimit(request, `${session.tenantId}:${session.userId}`, { action: "commerce.order.fiscal", limit: 12, windowSeconds: 60 });
    if (blocked) return blocked;
    const input = await readCommerceBody(request, fiscalActionSchema, 4096);
    if (input.action === "lookup") {
      const document = companyDocumentSchema.parse(order.snapshot.billing?.document.replace(/\D/g, ""));
      return commerceJson(await lookupCommerceCompany(document));
    }
    const result = await changeOrderFiscal(session.tenantId, orderId, session.userId, input);
    if (result.resumed) scheduleCommerceOlist(session.tenantId, orderId);
    return commerceJson(result);
  } catch (error) { return failure(error, "order.fiscal.action"); }
}
