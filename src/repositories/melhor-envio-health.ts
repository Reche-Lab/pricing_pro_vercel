import { createHash, randomUUID } from "node:crypto";
import { getPool } from "@/lib/db/client";
import { decryptIntegrationCredentials, type IntegrationConnectionRow } from "./integrations";
import { actionableCarrierState, carrierHealthCopy, type CarrierHealthState, type CarrierHealthView } from "@/domain/shipping/connection-health";
import type { MelhorEnvioCredentials } from "@/services/melhor-envio/types";

export type CarrierHealthRow = {
  state: CarrierHealthState; checked_at: Date | null; last_success_at: Date | null;
  access_expires_at: Date | null; next_check_at: Date; incident_id: string | null; email_alerts: boolean;
  credential_fingerprint: string | null;
};
export async function loadMonitoredConnection(tenantId: string): Promise<IntegrationConnectionRow | null> {
  return (await getPool().query<IntegrationConnectionRow>(`select i.id,i.provider,i.status,i.settings,i.credentials_encrypted
    from integration_connections i join tenants t on t.id=i.tenant_id and t.status='active'
    where i.tenant_id=$1 and i.provider='melhor_envio'`, [tenantId])).rows[0] ?? null;
}
export async function ensureCarrierHealth(tenantId: string) {
  await getPool().query(`insert into melhor_envio_connection_health(tenant_id,connection_id)
    select tenant_id,id from integration_connections where tenant_id=$1 and provider='melhor_envio'
    on conflict(tenant_id) do nothing`, [tenantId]);
}
export async function invalidateCarrierHealth(tenantId: string, encrypted: string | null) {
  await ensureCarrierHealth(tenantId);
  await getPool().query(`update melhor_envio_connection_health h set state='unknown',checked_at=null,access_expires_at=null,next_check_at=now(),failure_code=null,http_status=null,updated_at=now()
    where h.tenant_id=$1 and exists(select 1 from integration_connections i where i.id=h.connection_id and i.tenant_id=h.tenant_id and i.credentials_encrypted is not distinct from $2)`, [tenantId, encrypted]);
}
export async function claimHealthLease(key: string, token: string, seconds: number) {
  return Boolean((await getPool().query(`insert into integration_health_leases(lock_key,token,expires_at) values($1,$2,now()+$3::integer*interval '1 second')
    on conflict(lock_key) do update set token=excluded.token,expires_at=excluded.expires_at
    where integration_health_leases.expires_at<now() returning token`, [key, token, seconds])).rowCount);
}
export async function releaseHealthLease(key: string, token: string) {
  await getPool().query("delete from integration_health_leases where lock_key=$1 and token=$2", [key, token]);
}
export async function recordCarrierHealth(tenantId: string, encrypted: string | null, state: CarrierHealthState, code: string | null, httpStatus?: number, expiry?: number | null) {
  await ensureCarrierHealth(tenantId);
  const client = await getPool().connect();
  try {
    await client.query("begin");
    const previous = (await client.query<CarrierHealthRow>("select * from melhor_envio_connection_health where tenant_id=$1 for update", [tenantId])).rows[0];
    if (!previous) { await client.query("rollback"); return; }
    const current = await client.query("select id from integration_connections where tenant_id=$1 and provider='melhor_envio' and status<>'disabled' and credentials_encrypted is not distinct from $2", [tenantId, encrypted]);
    if (!current.rowCount) { await client.query("rollback"); return; }
    const fingerprint = createHash("sha256").update(encrypted ?? "").digest("hex");
    // A successful quote cannot repair a rejected refresh grant or a missing permission.
    if (state === "connected" && actionableCarrierState(previous.state) && previous.credential_fingerprint === fingerprint) {
      await client.query("update melhor_envio_connection_health set last_success_at=now() where tenant_id=$1", [tenantId]);
      await client.query("commit"); return;
    }
    if (state === "temporarily_unavailable" && actionableCarrierState(previous.state)) { await client.query("commit"); return; }
    const incident = actionableCarrierState(state) ? previous.incident_id ?? randomUUID() : state === "connected" ? null : previous.incident_id;
    const delay = state === "temporarily_unavailable" ? 300 : actionableCarrierState(state) ? 21600 : expiry && expiry - Date.now() < 86400000 ? 900 : 3600;
    await client.query(`update melhor_envio_connection_health set state=$2,checked_at=now(),last_success_at=case when $2::text='connected' then now() else last_success_at end,
      access_expires_at=coalesce($3::timestamptz,access_expires_at),next_check_at=now()+$4::integer*interval '1 second',failure_code=$5,http_status=$6,incident_id=$7::uuid,credential_fingerprint=$8,updated_at=now() where tenant_id=$1`,
    [tenantId, state, expiry ? new Date(expiry).toISOString() : null, delay, code, httpStatus ?? null, incident, fingerprint]);
    if (previous.state !== state) await client.query(`insert into integration_logs(tenant_id,provider,operation,status,message,metadata)
      values($1,'melhor_envio','connection.health',$2,$3,$4)`, [tenantId, state === "connected" ? "success" : "error", carrierHealthCopy[state].title, JSON.stringify({ state, previousState: previous.state, code, httpStatus, incidentId: incident })]);
    if (incident && actionableCarrierState(state)) await queueCarrierHealthEmails(tenantId, client);
    await client.query("commit");
  } catch (error) { await client.query("rollback"); throw error; }
  finally { client.release(); }
}
export async function queueCarrierHealthEmails(tenantId: string, client: Pick<ReturnType<typeof getPool>, "query"> = getPool()) {
  await client.query(`insert into melhor_envio_health_emails(tenant_id,incident_id,user_id)
    select h.tenant_id,h.incident_id,u.id from melhor_envio_connection_health h
    join tenant_members tm on tm.tenant_id=h.tenant_id and tm.status='active'
    join roles r on r.id=tm.role_id and r.key in ('owner','admin')
    join app_users u on u.id=tm.user_id and u.status='active'
    where h.tenant_id=$1 and h.email_alerts and h.incident_id is not null and h.state in ('reconnect_required','permission_required','configuration_required')
    on conflict do nothing`, [tenantId]);
}
const iso = (value: Date | string | null | undefined) => value ? new Date(value).toISOString() : null;
export async function readCarrierHealth(tenantId: string, canManage: boolean): Promise<CarrierHealthView> {
  const connection = await loadMonitoredConnection(tenantId);
  let configured = false;
  if (connection?.credentials_encrypted) {
    try { const credentials = decryptIntegrationCredentials<MelhorEnvioCredentials>(connection); configured = Boolean(credentials.clientId && credentials.clientSecret || credentials.accessToken); } catch { configured = true; }
  }
  const health = connection ? (await getPool().query<CarrierHealthRow>("select * from melhor_envio_connection_health where tenant_id=$1 and connection_id=$2", [tenantId, connection.id])).rows[0] : null;
  const history = canManage && connection ? (await getPool().query<{ metadata: { state: CarrierHealthState }; created_at: Date }>("select metadata,created_at from integration_logs where tenant_id=$1 and provider='melhor_envio' and operation='connection.health' order by created_at desc limit 10", [tenantId])).rows : [];
  const stale = health?.state === "connected" && (!health.checked_at || new Date(health.checked_at).getTime() < Date.now() - 2 * 3600000);
  return { configured, enabled: Boolean(connection && connection.status !== "disabled"), state: stale ? "unknown" : health?.state ?? "unknown", checkedAt: iso(health?.checked_at), lastSuccessAt: iso(health?.last_success_at), accessExpiresAt: iso(health?.access_expires_at), emailAlerts: health?.email_alerts ?? false, canManage,
    history: history.filter(entry => entry.metadata?.state in carrierHealthCopy).map(entry => ({ state: entry.metadata.state, at: iso(entry.created_at)! })) };
}
