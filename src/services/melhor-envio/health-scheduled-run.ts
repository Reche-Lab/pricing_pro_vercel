import { createHash, randomUUID } from "node:crypto";
import type { ScheduleMetadata } from "@vercel/schedules";
import { getPool } from "@/lib/db/client";
import { claimHealthLease, releaseHealthLease } from "@/repositories/melhor-envio-health";
import { checkCarrierHealth } from "./managed-connection";
import { processCarrierHealthEmails } from "./health-emails";
export async function runScheduledCarrierHealth(metadata: ScheduleMetadata) {
  if (metadata.name !== "melhor-envio-health" || metadata.namespace !== "default" || metadata.source !== "static") throw new Error("Unexpected integration health schedule target");
  if (process.env.VERCEL_ENV !== "production" || Date.now() - metadata.scheduledAt.getTime() > 90 * 60000) return;
  const key = `carrier-health-run:${createHash("sha256").update(metadata.executionId).digest("hex")}`, token = randomUUID();
  if (!await claimHealthLease(key, token, 180)) return;
  const started = Date.now();
  try {
    const tenants = (await getPool().query<{ tenant_id: string }>(`select i.tenant_id from integration_connections i
      join tenants t on t.id=i.tenant_id and t.status='active'
      left join melhor_envio_connection_health h on h.tenant_id=i.tenant_id and h.connection_id=i.id
      where i.provider='melhor_envio' and i.status<>'disabled' and i.credentials_encrypted is not null
        and (h.tenant_id is null or h.next_check_at<=now()) order by h.next_check_at nulls first,i.tenant_id limit 8`)).rows;
    let checked = 0;
    for (const tenant of tenants) { if (Date.now() - started > 75000) break; await checkCarrierHealth(tenant.tenant_id); checked++; }
    await processCarrierHealthEmails(1);
    await getPool().query("update integration_health_leases set expires_at=now()+interval '7 days' where lock_key=$1 and token=$2", [key, token]);
    await getPool().query("delete from integration_health_leases where expires_at<now()");
    console.info("Melhor Envio health schedule completed.", { executionId: metadata.executionId, checked, durationMs: Date.now() - started });
  } catch (error) { await releaseHealthLease(key, token); throw error; }
}
