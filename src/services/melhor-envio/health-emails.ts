import { randomUUID } from "node:crypto";
import { getPool } from "@/lib/db/client";
import { getServerEnv } from "@/lib/env/server";
import { renderTransactionalEmail } from "@/services/email/email-layout";
import { sendEmail } from "@/services/email/invite-email";
import { carrierHealthCopy, type CarrierHealthState } from "@/domain/shipping/connection-health";
import { z } from "zod";
export async function processCarrierHealthEmails(limit = 5) {
  await getPool().query(`update melhor_envio_health_emails n set status='skipped',claim_token=null,claim_expires_at=null
    where status in ('pending','sending') and (claim_expires_at is null or claim_expires_at<now()) and not exists(
      select 1 from melhor_envio_connection_health h join integration_connections i on i.id=h.connection_id and i.status<>'disabled'
      where h.tenant_id=n.tenant_id and h.email_alerts and h.incident_id=n.incident_id and h.state in ('reconnect_required','permission_required','configuration_required'))`);
  for (let index = 0; index < Math.min(5, limit); index++) {
    const token = randomUUID();
    const row = (await getPool().query<{ tenant_id: string; incident_id: string; user_id: string; attempts: number; email: string; name: string; state: CarrierHealthState }>(`with candidate as (
      select n.tenant_id,n.incident_id,n.user_id from melhor_envio_health_emails n
      join melhor_envio_connection_health h on h.tenant_id=n.tenant_id and h.incident_id=n.incident_id and h.email_alerts
      join tenants t on t.id=n.tenant_id and t.status='active'
      join integration_connections i on i.id=h.connection_id and i.status<>'disabled'
      join app_users u on u.id=n.user_id and u.status='active'
      join tenant_members tm on tm.tenant_id=n.tenant_id and tm.user_id=n.user_id and tm.status='active'
      join roles r on r.id=tm.role_id and r.key in ('owner','admin')
      where h.state in ('reconnect_required','permission_required','configuration_required') and n.attempts<5 and n.next_attempt_at<=now()
        and (n.status='pending' or n.status='sending' and n.claim_expires_at<now())
      order by n.next_attempt_at for update of n skip locked limit 1
    ), claimed as (update melhor_envio_health_emails n set status='sending',attempts=attempts+1,claim_token=$1::uuid,claim_expires_at=now()+interval '2 minutes'
      from candidate c where n.tenant_id=c.tenant_id and n.incident_id=c.incident_id and n.user_id=c.user_id returning n.*)
    select c.*,u.email::text,t.name,h.state from claimed c join app_users u on u.id=c.user_id join tenants t on t.id=c.tenant_id join melhor_envio_connection_health h on h.tenant_id=c.tenant_id`, [token])).rows[0];
    if (!row) break;
    let sent = false;
    try {
      if (z.string().email().safeParse(row.email).success) {
        const url = new URL("/settings?section=melhor-envio", getServerEnv().APP_URL).toString(), copy = carrierHealthCopy[row.state];
        sent = (await sendEmail({ to: row.email, subject: `Melhor Envio precisa de atenção - ${row.name}`.replace(/[\r\n]/g, " "), messageId: `<carrier-health-${row.incident_id}-${row.user_id}@integration-alerts.invalid>`,
          ...renderTransactionalEmail({ brand: { name: "Pricing Pro" }, title: copy.title, preheader: "Confira a integração de frete da sua empresa.", paragraphs: [`Empresa: ${row.name}`, copy.message], action: { label: "Conferir integração na plataforma", url }, notice: "Acesse com sua conta de administrador e autorize a conta Melhor Envio da empresa. Nenhuma compra de etiqueta será repetida automaticamente." }) }, { timeoutMs: 10000 })).sent;
      }
    } catch { console.warn("Melhor Envio health email deferred.", { tenantId: row.tenant_id, incidentId: row.incident_id }); }
    await getPool().query(`update melhor_envio_health_emails set status=$5,sent_at=case when $5::text='sent' then now() else null end,
      next_attempt_at=now()+interval '1 hour',claim_token=null,claim_expires_at=null
      where tenant_id=$1 and incident_id=$2 and user_id=$3 and claim_token=$4::uuid`, [row.tenant_id, row.incident_id, row.user_id, token, sent ? "sent" : row.attempts >= 5 ? "failed" : "pending"]);
  }
}
