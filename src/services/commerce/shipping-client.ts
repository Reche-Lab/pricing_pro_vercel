import { getPool } from "@/lib/db/client";
import { type IntegrationConnectionRow } from "@/repositories/integrations";
import { CommerceError } from "@/domain/commerce/commerce";
import { isProductionCommerceCarrier } from "@/domain/commerce/carrier-settings";
import { melhorEnvioRequest } from "@/services/melhor-envio/melhor-envio";
import type { MelhorEnvioSettings } from "@/services/melhor-envio/types";
import { withManagedMelhorEnvio } from "@/services/melhor-envio/managed-connection";

export async function commerceShippingConnection(tenantId: string) {
  const connection = (await getPool().query<IntegrationConnectionRow>("select id,provider,status,settings,credentials_encrypted from integration_connections where tenant_id=$1 and provider='melhor_envio'", [tenantId])).rows[0];
  if (!connection || connection.status === "disabled" || !connection.credentials_encrypted) throw new CommerceError("Conecte o Melhor Envio nas configurações para preparar a etiqueta.", 409);
  if (!isProductionCommerceCarrier(connection.settings)) throw new CommerceError("A etiqueta da loja exige uma conexão Melhor Envio de produção.", 409);
  return { ...connection, settings: { ...connection.settings, api_base_url: "https://www.melhorenvio.com.br/api/v2", app_base_url: "https://www.melhorenvio.com.br" } as MelhorEnvioSettings };
}
export async function commerceShippingRequest<T = unknown>(tenantId: string, path: string, method: "GET" | "POST" = "GET", body?: unknown): Promise<T> {
  if (!path.startsWith("/") || path.startsWith("//") || path.includes("\\")) throw new CommerceError("Caminho de envio inválido.", 400);
  await commerceShippingConnection(tenantId);
  return withManagedMelhorEnvio(tenantId, (settings, credentials) => melhorEnvioRequest<T>({ method, path, body, settings, credentials, signal: AbortSignal.timeout(15000) }));
}
