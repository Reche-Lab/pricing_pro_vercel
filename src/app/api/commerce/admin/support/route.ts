import { z } from "zod";
import { requireCommerceSupportAccess } from "@/services/commerce/support-access";
import { checkCommerceOrigin, commerceFailure, commerceJson, readCommerceBody } from "@/services/commerce/http";
import { supportSummary, supportWorkspace, supportTicketDetails, updateSupportTicket } from "@/repositories/commerce-support";
import { supportUpdateSchema } from "@/domain/commerce/support";
import { CommerceError } from "@/domain/commerce/commerce";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  try {
    const { session } = await requireCommerceSupportAccess();
    const query = new URL(request.url).searchParams;
    if (query.get("summary") === "1") return commerceJson({ summary: await supportSummary(session.tenantId) });
    if (query.has("id")) { const id = z.string().uuid().safeParse(query.get("id")); if (!id.success) throw new CommerceError("Solicitação inválida.", 400); return commerceJson(await supportTicketDetails(session.tenantId, id.data)); }
    const filter = z.enum(["all", "new", "in_progress", "resolved"]).catch("new").parse(query.get("status"));
    const page = z.coerce.number().int().min(1).max(100000).catch(1).parse(query.get("page") ?? 1);
    return commerceJson(await supportWorkspace(session.tenantId, filter, page));
  } catch (error) { return commerceFailure(error, "support.workspace"); }
}
export async function POST(request: Request) {
  try {
    checkCommerceOrigin(request);
    const { session } = await requireCommerceSupportAccess();
    const body = await readCommerceBody(request, supportUpdateSchema.extend({ id: z.string().uuid() }), 8000);
    return commerceJson(await updateSupportTicket(session.tenantId, session.userId, body.id, body));
  } catch (error) { return commerceFailure(error, "support.update"); }
}
