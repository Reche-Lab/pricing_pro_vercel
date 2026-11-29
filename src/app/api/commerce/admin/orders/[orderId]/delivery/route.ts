import { z } from "zod";
import { requireCommerceOrderAccess } from "@/services/commerce/order-access";
import { checkCommerceOrigin, commerceFailure, commerceJson, readCommerceBody } from "@/services/commerce/http";
import { additionalDeliveryState, performAdditionalDelivery } from "@/services/commerce/additional-delivery";
import { additionalDeliverySchema } from "@/domain/commerce/additional-delivery";
import { MelhorEnvioRequestError } from "@/services/melhor-envio/melhor-envio";
import { melhorEnvioErrorPayload } from "@/services/melhor-envio/errors";
import { scheduleCommerceOlist } from "@/services/commerce/olist-schedule";
export const dynamic = "force-dynamic";
type Context = { params: Promise<{ orderId: string }> };
export async function GET(_request: Request, { params }: Context) {
  try { const { session } = await requireCommerceOrderAccess(); const id = z.string().uuid().parse((await params).orderId); return commerceJson(await additionalDeliveryState(session.tenantId, id)); }
  catch (error) { return commerceFailure(error, "order.delivery.read"); }
}
export async function POST(request: Request, { params }: Context) {
  try {
    checkCommerceOrigin(request); const { session } = await requireCommerceOrderAccess("commerce:orders:manage");
    const id = z.string().uuid().parse((await params).orderId), input = await readCommerceBody(request, additionalDeliverySchema, 8000);
    const result = await performAdditionalDelivery(session.tenantId, id, session.userId, input);
    if ("olistQueued" in result && result.olistQueued) scheduleCommerceOlist(session.tenantId, id);
    return commerceJson({ ok: true, ...result, ...(await additionalDeliveryState(session.tenantId, id)) });
  } catch (error) {
    if (error instanceof MelhorEnvioRequestError) return commerceJson(melhorEnvioErrorPayload(error), error.status === 401 ? 409 : 502);
    return commerceFailure(error, "order.delivery.action");
  }
}
