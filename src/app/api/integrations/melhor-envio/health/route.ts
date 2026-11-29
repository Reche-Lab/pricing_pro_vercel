import { after } from "next/server";
import { z } from "zod";
import { getPool } from "@/lib/db/client";
import { requireCarrierIntegrationAccess } from "@/services/melhor-envio/access";
import { checkCarrierHealth } from "@/services/melhor-envio/managed-connection";
import { ensureCarrierHealth, queueCarrierHealthEmails, readCarrierHealth } from "@/repositories/melhor-envio-health";
import { checkCommerceOrigin, commerceFailure, commerceJson, readCommerceBody } from "@/services/commerce/http";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
const schema = z.discriminatedUnion("action", [z.object({ action: z.literal("check") }).strict(), z.object({ action: z.literal("preferences"), emailAlerts: z.boolean() }).strict()]);
export async function GET() {
  try {
    const { session, canManage } = await requireCarrierIntegrationAccess();
    const health = await readCarrierHealth(session.tenantId, canManage);
    if (health.configured && health.enabled && process.env.VERCEL_ENV === "production") after(async () => { try { await checkCarrierHealth(session.tenantId); } catch { console.error("Melhor Envio background check deferred.", { tenantId: session.tenantId }); } });
    return commerceJson({ ok: true, health });
  } catch (error) { return commerceFailure(error, "melhor_envio.health.read"); }
}
export async function POST(request: Request) {
  try {
    checkCommerceOrigin(request);
    const { session, canManage } = await requireCarrierIntegrationAccess(true), input = await readCommerceBody(request, schema, 1000);
    if (input.action === "check") await checkCarrierHealth(session.tenantId, true);
    else {
      await ensureCarrierHealth(session.tenantId);
      await getPool().query("update melhor_envio_connection_health set email_alerts=$2,updated_at=now() where tenant_id=$1", [session.tenantId, input.emailAlerts]);
      if (input.emailAlerts) await queueCarrierHealthEmails(session.tenantId);
    }
    return commerceJson({ ok: true, health: await readCarrierHealth(session.tenantId, canManage) });
  } catch (error) { return commerceFailure(error, "melhor_envio.health.action"); }
}
