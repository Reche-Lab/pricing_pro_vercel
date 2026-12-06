import { z } from "zod";
import { getCurrentSession } from "@/lib/auth/session";
import { userHasPermission } from "@/repositories/users";
import { getNfcContract, requestNfcAddon } from "@/repositories/nfc-contracts";
import { checkCommerceOrigin, commerceJson, commerceFailure, readCommerceBody } from "@/services/commerce/http";
import { CommerceError } from "@/domain/commerce/commerce";
export async function GET() {
  try {
    const session = await getCurrentSession();
    if (!session) throw new CommerceError("Entre na plataforma.", 401);
    if (!await userHasPermission(session.userId, session.tenantId, "settings:manage")) throw new CommerceError("Sem permissão.", 403);
    return commerceJson({ contract: await getNfcContract(session.tenantId) });
  } catch (error) { return commerceFailure(error, "billing.nfc.read"); }
}
export async function POST(request: Request) {
  try {
    checkCommerceOrigin(request);
    const session = await getCurrentSession();
    if (!session) throw new CommerceError("Entre na plataforma.", 401);
    if (!await userHasPermission(session.userId, session.tenantId, "settings:manage")) throw new CommerceError("Sem permissão.", 403);
    const input = await readCommerceBody(request, z.object({ action: z.enum(["subscribe", "cancel"]), amountCents: z.number().int().nonnegative(), confirmed: z.literal(true) }).strict(), 2048);
    await requestNfcAddon(session.userId, session.tenantId, input.action, input.amountCents);
    return commerceJson({ contract: await getNfcContract(session.tenantId) });
  } catch (error) { return commerceFailure(error, "billing.nfc"); }
}
