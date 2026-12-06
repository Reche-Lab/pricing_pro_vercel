import { getPool, withTenantContext } from "@/lib/db/client";
import { CommerceError } from "@/domain/commerce/commerce";
import { DEFAULT_NFC_POLICY, nfcPolicySchema, type NfcPolicy } from "@/domain/commerce/nfc-policy";

export type NfcContract = { tenant_id: string; status: "disabled" | "trial" | "pending" | "active" | "cancelled"; amount_cents: number; valid_until: string | null; revision: number; policy: NfcPolicy; entitled: boolean };
export async function getNfcContract(tenant: string): Promise<NfcContract> {
  const row = (await getPool().query<Omit<NfcContract, "valid_until"> & { valid_until: Date | null }>(`select tenant_id,status,amount_cents,valid_until,revision,policy,commerce_nfc_entitled(tenant_id) as entitled from tenant_nfc_contracts where tenant_id=$1`, [tenant])).rows[0];
  return row ? { ...row, valid_until: row.valid_until?.toISOString() ?? null, policy: nfcPolicySchema.parse(row.policy) } : { tenant_id: tenant, status: "disabled", amount_cents: 15000, valid_until: null, revision: 0, policy: DEFAULT_NFC_POLICY, entitled: false };
}
export async function updateNfcContract(actor: string, tenant: string, input: { amountCents: number; policy: NfcPolicy; trialDays: number; revision: number }) {
  return withTenantContext(actor, tenant, async client => {
    if (!(await client.query("select id from app_users where id=$1 and status='active' and is_super_admin", [actor])).rowCount) throw new CommerceError("Sem permissão.", 403);
    if (!(await client.query("select id from tenants where id=$1 for key share", [tenant])).rowCount) throw new CommerceError("Tenant não encontrado.", 404);
    // Match checkout/webhook lock order before superseding unpaid NFC invoices.
    await client.query("select id from tenant_subscriptions where tenant_id=$1 for update", [tenant]);
    const created = await client.query("insert into tenant_nfc_contracts(tenant_id) values($1) on conflict do nothing returning tenant_id", [tenant]);
    const previous = (await client.query<NfcContract>("select * from tenant_nfc_contracts where tenant_id=$1 for update", [tenant])).rows[0];
    if (input.revision === 0 ? !created.rowCount : previous.revision !== input.revision) throw new CommerceError("Configuração alterada em outra aba. Atualize a página.", 409);
    await client.query(`update tenant_nfc_contracts set amount_cents=$2,policy=$3,revision=revision+1,updated_at=now(),
      status=case when $4::int>0 then 'trial' else status end,
      valid_until=case when $4::int>0 then greatest(valid_until,now()+make_interval(days=>$4::int)) else valid_until end,
      activated_invoice_id=case when $4::int>0 then null else activated_invoice_id end where tenant_id=$1`, [tenant, input.amountCents, JSON.stringify(nfcPolicySchema.parse(input.policy)), input.trialDays]);
    if (input.trialDays > 0) await client.query(`update billing_invoices set status='cancelled',updated_at=now(),
      metadata=metadata||'{"cancelled_by_nfc_trial_grant":true}'::jsonb
      where tenant_id=$1 and status in ('open','pending') and metadata->>'nfc_included'='true'`, [tenant]);
    console.info("Tenant NFC policy saved.", { tenantId: tenant, trialDays: input.trialDays, previousStatus: previous.status });
    // A price/policy edit alone never changes invoices; an explicit trial supersedes only unpaid NFC checkouts.
    await client.query(`insert into audit_logs(tenant_id,actor_user_id,action,entity_type,entity_id,metadata) values($1,$2,'nfc.policy_update','tenant',$1,$3)`, [tenant, actor, JSON.stringify({ previous, next: input })]);
    return { ok: true };
  });
}
export async function renewNfcHosting(actor: string, tenant: string, projectId: string, months: number) {
  return withTenantContext(actor, tenant, async client => {
    if (!(await client.query("select id from app_users where id=$1 and is_super_admin and status='active'", [actor])).rowCount) throw new CommerceError("Sem permissão.", 403);
    const updated = (await client.query(`update commerce_nfc_projects p set hosting_expires_at=greatest(hosting_expires_at,now())+make_interval(months=>$3::int)
      where tenant_id=$1 and id=$2 and deleted_at is null and activation_order_id is not null and exists(select 1 from commerce_orders o
      where o.id=p.activation_order_id and o.tenant_id=p.tenant_id and o.payment_status='paid' and o.cancelled_at is null and o.payment_environment<>'test') returning id,hosting_expires_at`, [tenant, projectId, months])).rows[0];
    if (!updated) throw new CommerceError("Página de compra paga não encontrada neste tenant.", 404);
    await client.query("insert into audit_logs(tenant_id,actor_user_id,action,entity_type,entity_id,metadata) values($1,$2,'nfc.hosting_renew','nfc_project',$3,$4)", [tenant, actor, projectId, JSON.stringify({ months, expiresAt: updated.hosting_expires_at })]);
    return updated;
  });
}
export async function moderateNfcPage(actor: string, tenant: string, projectId: string, action: "suspend" | "resume", note: string) {
  return withTenantContext(actor, tenant, async client => {
    if (!(await client.query("select id from app_users where id=$1 and is_super_admin and status='active'", [actor])).rowCount) throw new CommerceError("Sem permissão.", 403);
    if (!(await client.query("update commerce_nfc_projects set suspended_at=case when $3='suspend' then now() else null end,suspension_note=$4 where tenant_id=$1 and id=$2 and deleted_at is null", [tenant, projectId, action, note])).rowCount) throw new CommerceError("Projeto não encontrado neste tenant.", 404);
    await client.query("insert into audit_logs(tenant_id,actor_user_id,action,entity_type,entity_id,metadata) values($1,$2,$3,'nfc_project',$4,$5)", [tenant, actor, `nfc.${action}`, projectId, JSON.stringify({ note })]);
  });
}
export async function requestNfcAddon(actor: string, tenant: string, action: "subscribe" | "cancel", expectedAmount: number) {
  return withTenantContext(actor, tenant, async client => {
    if (action === "subscribe" && (process.env.COMMERCE_ENABLED !== "true" || !(await client.query("select tenant_id from commerce_stores where tenant_id=$1 and enabled", [tenant])).rowCount))
      throw new CommerceError("Configure, habilite e salve a loja online antes de contratar o módulo NFC.", 409);
    await client.query("select id from tenant_subscriptions where tenant_id=$1 for update", [tenant]);
    await client.query("insert into tenant_nfc_contracts(tenant_id) values($1) on conflict do nothing", [tenant]);
    const row = (await client.query<NfcContract>("select * from tenant_nfc_contracts where tenant_id=$1 for update", [tenant])).rows[0];
    if (row.amount_cents !== expectedAmount) throw new CommerceError("O preço foi atualizado. Recarregue antes de confirmar.", 409);
    if (action === "subscribe" && row.status === "active") return;
    await client.query("update tenant_nfc_contracts set status=$2,revision=revision+1,updated_at=now() where tenant_id=$1", [tenant, action === "subscribe" ? "pending" : "cancelled"]);
    await client.query(`update billing_invoices set status='cancelled',updated_at=now(),metadata=metadata||'{"nfc_contract_changed":true}' where tenant_id=$1 and status in ('open','pending')`, [tenant]);
    await client.query(`insert into audit_logs(tenant_id,actor_user_id,action,entity_type,entity_id,metadata) values($1,$2,$3,'tenant',$1,$4)`, [tenant, actor, `nfc.addon_${action}`, JSON.stringify({ amountCents: row.amount_cents, previousStatus: row.status })]);
  });
}
