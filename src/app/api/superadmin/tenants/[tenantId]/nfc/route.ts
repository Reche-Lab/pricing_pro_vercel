import { z } from "zod";
import { getCurrentSession } from "@/lib/auth/session";
import { isSuperAdmin } from "@/repositories/superadmin";
import { getNfcContract, updateNfcContract, renewNfcHosting, moderateNfcPage } from "@/repositories/nfc-contracts";
import { nfcPolicySchema } from "@/domain/commerce/nfc-policy";
import { checkCommerceOrigin, commerceFailure, commerceJson, readCommerceBody } from "@/services/commerce/http";
import { CommerceError } from "@/domain/commerce/commerce";
async function context(params: Promise<{ tenantId: string }>) {
  const session = await getCurrentSession();
  if (!session || !await isSuperAdmin(session.userId)) throw new CommerceError("Acesso exclusivo do superadmin.", 403);
  return { actor: session.userId, tenant: z.string().uuid().parse((await params).tenantId) };
}
export async function GET(_: Request, { params }: { params: Promise<{ tenantId: string }> }) {
  try { const { tenant } = await context(params); return commerceJson({ contract: await getNfcContract(tenant) }); }
  catch (error) { return commerceFailure(error, "superadmin.nfc.read"); }
}
export async function PATCH(request: Request, { params }: { params: Promise<{ tenantId: string }> }) {
  try {
    checkCommerceOrigin(request); const { actor, tenant } = await context(params);
    const input = await readCommerceBody(request, z.object({ amountCents: z.number().int().min(0).max(10000000), policy: nfcPolicySchema, trialDays: z.number().int().min(0).max(365), revision: z.number().int().nonnegative() }).strict(), 10000);
    await updateNfcContract(actor, tenant, input); return commerceJson({ contract: await getNfcContract(tenant) });
  } catch (error) { return commerceFailure(error, "superadmin.nfc.update"); }
}
export async function POST(request: Request, { params }: { params: Promise<{ tenantId: string }> }) {
  try { checkCommerceOrigin(request); const { actor, tenant } = await context(params);
    const input = await readCommerceBody(request, z.discriminatedUnion("action", [
      z.object({ action: z.literal("renew"), projectId: z.string().uuid(), months: z.number().int().min(1).max(120), confirmed: z.literal(true) }).strict(),
      z.object({ action: z.literal("suspend"), projectId: z.string().uuid(), note: z.string().trim().min(10).max(1000), confirmed: z.literal(true) }).strict(),
      z.object({ action: z.literal("resume"), projectId: z.string().uuid(), note: z.string().trim().min(10).max(1000), confirmed: z.literal(true) }).strict(),
    ]), 4096);
    if (input.action === "renew") return commerceJson({ project: await renewNfcHosting(actor, tenant, input.projectId, input.months) });
    await moderateNfcPage(actor, tenant, input.projectId, input.action, input.note); return commerceJson({ ok: true });
  } catch (error) { return commerceFailure(error, "superadmin.nfc.renew"); }
}
