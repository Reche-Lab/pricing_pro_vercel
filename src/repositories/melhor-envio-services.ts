import { withTenantContext } from "@/lib/db/client";
import { CommerceError } from "@/domain/commerce/commerce";

export async function saveMelhorEnvioServices(userId: string, tenantId: string, services: string[], environment: "production" | "sandbox") {
  return withTenantContext(userId, tenantId, async client => {
    // Merge only the selection: a concurrent OAuth refresh must retain its fresh credentials.
    const saved = await client.query(`update integration_connections
      set settings=settings || jsonb_build_object('services',$2::jsonb),updated_at=now()
      where tenant_id=$1 and provider='melhor_envio' and status<>'disabled'
        and coalesce(settings->>'environment',case when settings->>'api_base_url' like '%sandbox%' then 'sandbox' else 'production' end)=$3
      returning id`, [tenantId, JSON.stringify(services), environment]);
    if (!saved.rows[0]) throw new CommerceError("A conexão ou o ambiente mudou. Atualize os serviços antes de salvar.", 409);
    await client.query("insert into audit_logs(tenant_id,actor_user_id,action,entity_type,entity_id,metadata) values($1,$2,'integrations.services_update','integration_connection',$3,$4)",
      [tenantId, userId, saved.rows[0].id, JSON.stringify({ provider: "melhor_envio", services, environment })]);
  });
}
