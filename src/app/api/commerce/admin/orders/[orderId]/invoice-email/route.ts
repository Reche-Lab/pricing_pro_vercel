import { z } from "zod";
import { CommerceError } from "@/domain/commerce/commerce";
import { requireCommerceOrderAccess } from "@/services/commerce/order-access";
import { checkCommerceOrigin, commerceFailure, commerceJson, readCommerceBody } from "@/services/commerce/http";
import { commerceInvoiceEmailContext, queueCommerceInvoiceEmail } from "@/services/commerce/invoice-email";
import { scheduleCommerceOrderNotifications } from "@/services/commerce/order-notification-schedule";
import { OlistRequestError } from "@/services/olist/olist";
import { isOlistReconnectRequired } from "@/lib/olist/oauth-errors";

export const maxDuration = 60;
export const dynamic = "force-dynamic";
type Context = { params: Promise<{ orderId: string }> };
const schema = z.object({ confirm: z.literal(true), reviewToken: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
function parseId(value: string) {
  if (!z.string().uuid().safeParse(value).success) throw new CommerceError("Pedido não encontrado.", 404);
  return value;
}
export async function GET(_request: Request, context: Context) {
  try {
    const { session } = await requireCommerceOrderAccess("commerce:orders:manage");
    return commerceJson(await commerceInvoiceEmailContext(session.tenantId, parseId((await context.params).orderId)));
  } catch (error) { return commerceFailure(error, "invoice.email.read"); }
}
export async function POST(request: Request, context: Context) {
  try {
    checkCommerceOrigin(request);
    const { session } = await requireCommerceOrderAccess("commerce:orders:manage");
    const orderId = parseId((await context.params).orderId);
    const input = await readCommerceBody(request, schema, 2048);
    const result = await queueCommerceInvoiceEmail(session.tenantId, orderId, session.userId, input.reviewToken);
    scheduleCommerceOrderNotifications(session.tenantId, orderId);
    return commerceJson({ ...result, context: await commerceInvoiceEmailContext(session.tenantId, orderId) });
  } catch (error) {
    if (error instanceof OlistRequestError && isOlistReconnectRequired({ status: error.status, message: error.message }))
      return commerceJson({ code: "olist_oauth_invalid", reconnectRequired: true, error: "Reconecte o Olist para obter o link da nota. Nenhum e-mail foi enviado." }, 409);
    return commerceFailure(error, "invoice.email.queue");
  }
}
