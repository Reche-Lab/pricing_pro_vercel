import { requireCarrierIntegrationAccess } from "@/services/melhor-envio/access";
import { loadMonitoredConnection, invalidateCarrierHealth } from "@/repositories/melhor-envio-health";
import { renewManagedCarrierToken, checkCarrierHealth } from "@/services/melhor-envio/managed-connection";
import { checkCommerceOrigin, commerceFailure, commerceJson } from "@/services/commerce/http";
import { melhorEnvioErrorPayload } from "@/services/melhor-envio/errors";
import { MelhorEnvioRequestError } from "@/services/melhor-envio/melhor-envio";
export async function POST(request: Request) {
  try {
    checkCommerceOrigin(request);
    const { session } = await requireCarrierIntegrationAccess(true), connection = await loadMonitoredConnection(session.tenantId);
    if (!connection || connection.status === "disabled") return commerceJson({ ok: false, error: "Habilite a integração Melhor Envio antes de renovar." }, 409);
    const renewed = await renewManagedCarrierToken(session.tenantId, connection, true);
    await invalidateCarrierHealth(session.tenantId, renewed.connection.credentials_encrypted);
    await checkCarrierHealth(session.tenantId, true);
    // Credentials never leave the server, including in administrative responses.
    return commerceJson({ ok: true });
  } catch (error) {
    if (error instanceof MelhorEnvioRequestError) return commerceJson(melhorEnvioErrorPayload(error), 502);
    return commerceFailure(error, "melhor_envio.token.refresh");
  }
}
