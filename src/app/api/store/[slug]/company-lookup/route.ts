import { z } from "zod";
import { createHash } from "node:crypto";
import { companyDocumentSchema } from "@/domain/commerce/company-lookup";
import { CommerceError } from "@/domain/commerce/commerce";
import { getPool } from "@/lib/db/client";
import { enforcePublicRateLimit } from "@/lib/security/public-rate-limit";
import { buyerContext, checkCommerceOrigin, commerceFailure, commerceJson, readCommerceBody } from "@/services/commerce/http";
import { createCompanyLookup } from "@/services/commerce/company-lookup";

const lookup = createCompanyLookup({
  async reservePrimary() {
    // One shared, durable slot every 21 seconds, including across serverless instances.
    const result = await getPool().query(`
      insert into public_request_limits(key_hash,action,window_started_at,request_count,expires_at)
      values($1,'commerce.company.provider',to_timestamp(0),1,now()+interval '21 seconds')
      on conflict(key_hash,action,window_started_at) do update set expires_at=excluded.expires_at
      where public_request_limits.expires_at<=now() returning request_count
    `, [createHash("sha256").update("commerce-public-cnpj-ws").digest("hex")]);
    return Boolean(result.rowCount);
  },
});

export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  try {
    checkCommerceOrigin(request);
    const { store, session } = await buyerContext((await params).slug);
    if (!session.customer_id) throw new CommerceError("Entre na sua conta para consultar os dados de faturamento.", 401);
    const blocked = await enforcePublicRateLimit(request, `${store.tenant_id}:${session.id}`, { action: "commerce.company.lookup", limit: 6, windowSeconds: 60 });
    if (blocked) return blocked;
    const input = await readCommerceBody(request, z.object({ document: companyDocumentSchema }).strict(), 256);
    return commerceJson(await lookup(input.document));
  } catch (error) { return commerceFailure(error, "checkout.company.lookup"); }
}
