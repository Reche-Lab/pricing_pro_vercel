import { randomUUID } from "node:crypto";
import { getPool } from "@/lib/db/client";
import { encryptTenantSecret } from "@/lib/crypto/secrets";
import { decryptIntegrationCredentials, type IntegrationConnectionRow } from "@/repositories/integrations";
import { claimHealthLease, loadMonitoredConnection, recordCarrierHealth, releaseHealthLease } from "@/repositories/melhor-envio-health";
import type { CarrierHealthState } from "@/domain/shipping/connection-health";
import { MelhorEnvioRequestError, refreshMelhorEnvioToken } from "./melhor-envio";
import { canonicalMelhorEnvioSettings, credentialsFromToken, tokenExpiresAt } from "./token-lifecycle";
import type { MelhorEnvioCredentials, MelhorEnvioSettings } from "./types";

export class CarrierAccessError extends MelhorEnvioRequestError {
  constructor(message: string, status: number, public readonly healthState: CarrierHealthState, public readonly code: string) { super(message, status, null); }
}
function failure(error: unknown, refreshing = false): { state: CarrierHealthState; code: string } | null {
  if (error instanceof CarrierAccessError) return { state: error.healthState, code: error.code };
  if (error instanceof MelhorEnvioRequestError) {
    const payload = error.data && typeof error.data === "object" ? error.data as Record<string, unknown> : {};
    const reason = `${payload.error ?? ""} ${error.message}`;
    if (refreshing && /invalid_client|unauthorized_client/i.test(reason)) return { state: "configuration_required", code: "client_rejected" };
    if (error.status === 401 || refreshing && /invalid_grant|invalid_token/i.test(reason)) return { state: "reconnect_required", code: "authorization_rejected" };
    if (error.status === 403) return { state: "permission_required", code: "permission_denied" };
    if (error.status >= 500 || [408, 429].includes(error.status)) return { state: "temporarily_unavailable", code: error.status === 429 ? "rate_limited" : "provider_unavailable" };
    if (refreshing) return { state: "configuration_required", code: "refresh_rejected" };
    return null;
  }
  return { state: "temporarily_unavailable", code: "network_or_timeout" };
}
async function remember(tenantId: string, connection: IntegrationConnectionRow, state: CarrierHealthState, code: string | null, status?: number, credentials?: MelhorEnvioCredentials) {
  try { await recordCarrierHealth(tenantId, connection.credentials_encrypted, state, code, status, credentials ? tokenExpiresAt(credentials) : null); }
  catch (error) { console.error("Melhor Envio health persistence failed.", { tenantId, state, errorType: error instanceof Error ? error.name : "unknown" }); }
}
function credentialsFor(connection: IntegrationConnectionRow) {
  try { return decryptIntegrationCredentials<MelhorEnvioCredentials>(connection); }
  catch { throw new CarrierAccessError("Confira as credenciais do Melhor Envio nas configurações.", 409, "configuration_required", "credentials_unavailable"); }
}
function requireConnection(connection: IntegrationConnectionRow | null): asserts connection is IntegrationConnectionRow {
  if (!connection || connection.status === "disabled") throw new CarrierAccessError("A integração Melhor Envio não está habilitada.", 409, "configuration_required", "integration_disabled");
}

export async function renewManagedCarrierToken(tenantId: string, initial: IntegrationConnectionRow, force = false) {
  const key = `melhor-envio-refresh:${tenantId}`, token = randomUUID(), initialCredentials = credentialsFor(initial);
  let claimed = false;
  for (let attempt = 0; attempt < 40; attempt++) {
    claimed = await claimHealthLease(key, token, 60);
    if (claimed) break;
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  if (!claimed) throw new CarrierAccessError("A renovação está em andamento. Aguarde e tente novamente.", 503, "temporarily_unavailable", "refresh_busy");
  try {
    const latest = await loadMonitoredConnection(tenantId); requireConnection(latest);
    const credentials = credentialsFor(latest);
    if (credentials.accessToken !== initialCredentials.accessToken) return { connection: latest, credentials };
    const expires = tokenExpiresAt(credentials);
    if (!force && expires && expires - Date.now() > 86400000) return { connection: latest, credentials };
    if (!credentials.refreshToken) throw new CarrierAccessError("Autorize novamente o acesso ao Melhor Envio.", 401, "reconnect_required", "refresh_token_missing");
    if (!credentials.clientId || !credentials.clientSecret) throw new CarrierAccessError("Confira o Client ID e o Client Secret do Melhor Envio.", 409, "configuration_required", "client_credentials_missing");
    let response;
    try { response = await refreshMelhorEnvioToken(canonicalMelhorEnvioSettings(latest.settings), credentials, AbortSignal.timeout(10000)); }
    catch (error) {
      const current = await loadMonitoredConnection(tenantId);
      if (current && current.status !== "disabled" && current.credentials_encrypted !== latest.credentials_encrypted) return { connection: current, credentials: credentialsFor(current) };
      const classified = failure(error, true)!;
      await remember(tenantId, latest, classified.state, classified.code, error instanceof MelhorEnvioRequestError ? error.status : undefined, credentials);
      throw new CarrierAccessError(classified.state === "reconnect_required" ? "Autorize novamente o acesso ao Melhor Envio." : classified.state === "configuration_required" ? "Revise as credenciais do aplicativo Melhor Envio." : "Não foi possível renovar o acesso agora. Tente novamente em instantes.", classified.state === "reconnect_required" ? 401 : classified.state === "configuration_required" ? 409 : 503, classified.state, classified.code);
    }
    const next = credentialsFromToken(credentials, response), encrypted = encryptTenantSecret(next);
    // A new OAuth authorization or configuration change always wins over an old refresh.
    const saved = await getPool().query(`update integration_connections set credentials_encrypted=$2,status='active',updated_at=now()
      where tenant_id=$1 and provider='melhor_envio' and status<>'disabled' and credentials_encrypted=$3 and settings=$4::jsonb returning id`, [tenantId, encrypted, latest.credentials_encrypted, JSON.stringify(latest.settings)]);
    if (!saved.rowCount) {
      const current = await loadMonitoredConnection(tenantId); requireConnection(current);
      if (current.credentials_encrypted === latest.credentials_encrypted) throw new CarrierAccessError("A configuração mudou durante a renovação. Verifique novamente.", 503, "temporarily_unavailable", "configuration_changed");
      return { connection: current, credentials: credentialsFor(current) };
    }
    console.info("Melhor Envio token renewed.", { tenantId, accessExpiresAt: next.accessTokenExpiresAt ?? null });
    return { connection: { ...latest, credentials_encrypted: encrypted }, credentials: next };
  } catch (error) {
    const classified = failure(error, true);
    if (classified) await remember(tenantId, initial, classified.state, classified.code, error instanceof MelhorEnvioRequestError ? error.status : undefined);
    throw error;
  } finally { await releaseHealthLease(key, token).catch(() => undefined); }
}

/** Server-only: callers must authorize tenant access before invoking an operation. */
export async function withManagedMelhorEnvio<T>(tenantId: string, operation: (settings: MelhorEnvioSettings, credentials: MelhorEnvioCredentials) => Promise<T>): Promise<T> {
  let connection = await loadMonitoredConnection(tenantId); requireConnection(connection);
  let credentials: MelhorEnvioCredentials;
  try {
    credentials = credentialsFor(connection);
    if (!credentials.accessToken) throw new CarrierAccessError("Autorize o acesso ao Melhor Envio.", 401, "reconnect_required", "access_token_missing");
    const expiry = tokenExpiresAt(credentials);
    if (expiry && expiry - Date.now() <= 86400000 && credentials.refreshToken) {
      try { ({ connection, credentials } = await renewManagedCarrierToken(tenantId, connection)); }
      catch (error) { if (!(error instanceof CarrierAccessError) || error.healthState !== "temporarily_unavailable" || expiry <= Date.now()) throw error; }
    }
    const send = () => operation(canonicalMelhorEnvioSettings(connection!.settings), credentials);
    let result: T;
    try { result = await send(); }
    catch (error) {
      // Replay only after a definitive 401; timeouts and ambiguous mutations are never replayed.
      if (!(error instanceof MelhorEnvioRequestError) || error.status !== 401 || !credentials.refreshToken) throw error;
      ({ connection, credentials } = await renewManagedCarrierToken(tenantId, connection, true));
      result = await send();
    }
    await remember(tenantId, connection, "connected", null, 200, credentials);
    return result;
  } catch (error) {
    const classified = failure(error);
    if (classified) await remember(tenantId, connection, classified.state, classified.code, error instanceof MelhorEnvioRequestError ? error.status : undefined);
    throw error;
  }
}

export async function checkCarrierHealth(tenantId: string, manual = false) {
  const connection = await loadMonitoredConnection(tenantId);
  if (!connection || connection.status === "disabled" || !connection.credentials_encrypted) return;
  const health = (await getPool().query("select checked_at,next_check_at from melhor_envio_connection_health where tenant_id=$1", [tenantId])).rows[0];
  if (health && (manual ? health.checked_at && new Date(health.checked_at).getTime() > Date.now() - 60000 : new Date(health.next_check_at).getTime() > Date.now())) return;
  const key = `melhor-envio-check:${tenantId}`, token = randomUUID();
  if (!await claimHealthLease(key, token, 90)) return;
  try {
    const fresh = (await getPool().query("select checked_at,next_check_at from melhor_envio_connection_health where tenant_id=$1", [tenantId])).rows[0];
    if (fresh && (manual ? fresh.checked_at && new Date(fresh.checked_at).getTime() > Date.now() - 60000 : new Date(fresh.next_check_at).getTime() > Date.now())) return;
    await withManagedMelhorEnvio(tenantId, async (settings, credentials) => {
      // cart-read is already requested by our OAuth app. Never read/log the cart body or buy anything.
      const response = await fetch(`${settings.api_base_url}/me/cart`, { method: "GET", redirect: "error", signal: AbortSignal.timeout(10000), headers: { accept: "application/json", authorization: `Bearer ${credentials.accessToken}`, "user-agent": settings.user_agent || "Pricing Pro (contato@example.com)" } });
      await response.body?.cancel();
      if (!response.ok) throw new MelhorEnvioRequestError("A verificação autenticada do Melhor Envio falhou.", response.status, null);
    });
  } catch (error) { console.warn("Melhor Envio health check completed with attention.", { tenantId, errorType: error instanceof Error ? error.name : "unknown", status: error instanceof MelhorEnvioRequestError ? error.status : undefined }); }
  finally { await releaseHealthLease(key, token).catch(() => undefined); }
}
