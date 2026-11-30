import { requireCarrierIntegrationAccess } from "@/services/melhor-envio/access";
import { withManagedMelhorEnvio } from "@/services/melhor-envio/managed-connection";
import { melhorEnvioRequest, MelhorEnvioRequestError } from "@/services/melhor-envio/melhor-envio";
import { melhorEnvioErrorPayload } from "@/services/melhor-envio/errors";
import { melhorEnvioServicesSelectionSchema, parseMelhorEnvioServices } from "@/domain/shipping/melhor-envio-services";
import { saveMelhorEnvioServices } from "@/repositories/melhor-envio-services";
import { checkCommerceOrigin, commerceFailure, commerceJson, readCommerceBody } from "@/services/commerce/http";
import { CommerceError } from "@/domain/commerce/commerce";
export const dynamic = "force-dynamic";

async function catalogue(tenantId: string) {
  return withManagedMelhorEnvio(tenantId, async (settings, credentials) => {
    const services = parseMelhorEnvioServices(await melhorEnvioRequest({ method: "GET", path: "/me/shipment/services", settings, credentials, signal: AbortSignal.timeout(10000) }));
    if (!services.length) throw new CommerceError("O Melhor Envio não retornou serviços. Tente atualizar a lista novamente.", 502);
    return { services, selectedServiceIds: settings.services ?? [], environment: settings.environment ?? "production" };
  });
}
function failure(error: unknown) {
  if (error instanceof MelhorEnvioRequestError) {
    console.error("Melhor Envio services operation failed.", { status: error.status, message: error.message });
    return commerceJson(melhorEnvioErrorPayload(error), error.status === 401 ? 401 : error.status === 403 ? 403 : 502);
  }
  return commerceFailure(error, "melhor_envio.services");
}
export async function GET() {
  try {
    const { session } = await requireCarrierIntegrationAccess(true);
    return commerceJson({ ok: true, ...await catalogue(session.tenantId) });
  } catch (error) { return failure(error); }
}
export async function POST(request: Request) {
  try {
    checkCommerceOrigin(request);
    const { session } = await requireCarrierIntegrationAccess(true);
    const input = await readCommerceBody(request, melhorEnvioServicesSelectionSchema, 4096);
    const current = await catalogue(session.tenantId);
    const services = [...new Set(input.services)];
    if (services.some(id => !current.services.some(service => service.id === id))) throw new CommerceError("Um serviço não está mais disponível neste ambiente. Atualize a lista e selecione novamente.", 409);
    await saveMelhorEnvioServices(session.userId, session.tenantId, services, current.environment);
    console.info("Melhor Envio customer services saved.", { tenantId: session.tenantId, userId: session.userId, services, environment: current.environment });
    return commerceJson({ ok: true, selectedServiceIds: services });
  } catch (error) { return failure(error); }
}
