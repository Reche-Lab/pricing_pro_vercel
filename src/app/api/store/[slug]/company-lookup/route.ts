import { z } from "zod";
import { companyDocumentSchema } from "@/domain/commerce/company-lookup";
import { CommerceError } from "@/domain/commerce/commerce";
import { enforcePublicRateLimit } from "@/lib/security/public-rate-limit";
import { buyerContext, checkCommerceOrigin, commerceFailure, commerceJson, readCommerceBody } from "@/services/commerce/http";
import { lookupCommerceCompany } from "@/services/commerce/company-lookup-shared";

export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  try {
    checkCommerceOrigin(request);
    const { store, session } = await buyerContext((await params).slug);
    if (!session.customer_id) throw new CommerceError("Entre na sua conta para consultar os dados de faturamento.", 401);
    const blocked = await enforcePublicRateLimit(request, `${store.tenant_id}:${session.id}`, { action: "commerce.company.lookup", limit: 6, windowSeconds: 60 });
    if (blocked) return blocked;
    const input = await readCommerceBody(request, z.object({ document: companyDocumentSchema }).strict(), 256);
    return commerceJson(await lookupCommerceCompany(input.document));
  } catch (error) { return commerceFailure(error, "checkout.company.lookup"); }
}
