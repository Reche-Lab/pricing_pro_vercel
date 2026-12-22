import { z } from "zod";
import { CommerceError } from "@/domain/commerce/commerce";
import { feedbackQuerySchema, feedbackUpdateSchema } from "@/domain/commerce/feedback";
import { customerFeedbackDetails, customerFeedbackWorkspace, updateCustomerFeedback } from "@/repositories/commerce-feedback";
import { checkCommerceOrigin, commerceFailure, commerceJson, readCommerceBody, requireCommerceAdmin } from "@/services/commerce/http";
export const dynamic = "force-dynamic";
function failure(error: unknown, operation: string) {
  const code = error && typeof error === "object" && "code" in error ? error.code : null;
  return commerceFailure(["42P01", "42703"].includes(String(code)) ? new CommerceError("Aplique a migration 0108_commerce_customer_feedback.sql para habilitar a Voz do cliente.", 503) : error, operation);
}
export async function GET(request: Request) {
  try {
    const { session } = await requireCommerceAdmin();
    const query = Object.fromEntries(new URL(request.url).searchParams);
    if ("id" in query) {
      const parsed = z.object({ id: z.string().uuid() }).strict().safeParse(query);
      if (!parsed.success) throw new CommerceError("Avaliação inválida.", 400);
      return commerceJson(await customerFeedbackDetails(session.tenantId, parsed.data.id));
    }
    const parsed = feedbackQuerySchema.safeParse(query);
    if (!parsed.success) throw new CommerceError("Confira os filtros das avaliações.", 400);
    return commerceJson(await customerFeedbackWorkspace(session.tenantId, parsed.data));
  } catch (error) { return failure(error, "feedback.workspace"); }
}
export async function POST(request: Request) {
  try {
    checkCommerceOrigin(request);
    const { session } = await requireCommerceAdmin();
    return commerceJson(await updateCustomerFeedback(session.tenantId, session.userId, await readCommerceBody(request, feedbackUpdateSchema, 8000)));
  } catch (error) { return failure(error, "feedback.update"); }
}
