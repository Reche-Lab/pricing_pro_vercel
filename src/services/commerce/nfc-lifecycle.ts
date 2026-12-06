import { randomUUID } from "node:crypto";
import { getPool } from "@/lib/db/client";
import { commerceTransaction } from "@/repositories/commerce";
import { nfcPolicySchema } from "@/domain/commerce/nfc-policy";
import { commerceStoreUrl } from "@/domain/commerce/domains";
import { sendStoreEmail } from "@/services/email/store-email";
import { renderTransactionalEmail } from "@/services/email/email-layout";

const day = 86400000;
const orderReference = `exists(select 1 from commerce_orders o where o.tenant_id=p.tenant_id and o.customer_id=p.customer_id
  and exists(select 1 from jsonb_array_elements(o.snapshot->'lines') l where l->'nfc'->>'projectId'=p.id::text))`;
type Candidate = { id: string; tenant_id: string; code: string; customer_id: string; activation_order_id: string | null; hosting_expires_at: Date | null;
  hosting_policy: unknown; retention_policy: unknown; last_activity_at: Date; archived_at: Date | null; purge_after: Date | null; policy: unknown; linked: boolean };

async function prepare(id: string) {
  await commerceTransaction(async client => {
    let row = (await client.query<Candidate>(`select p.*,c.policy,${orderReference} as linked from commerce_nfc_projects p
      left join tenant_nfc_contracts c on c.tenant_id=p.tenant_id where p.id=$1 and p.deleted_at is null for update of p skip locked`, [id])).rows[0];
    if (!row) return;
    // Payment can arrive without an editor visit. Reconcile before any retention decision.
    await client.query("select commerce_claim_nfc_page($1,$2,$3,true)", [row.tenant_id, row.code, row.customer_id]);
    row = (await client.query<Candidate>(`select p.*,c.policy,${orderReference} as linked from commerce_nfc_projects p left join tenant_nfc_contracts c on c.tenant_id=p.tenant_id where p.id=$1`, [id])).rows[0];
    const policy = nfcPolicySchema.parse(row.activation_order_id ? row.hosting_policy ?? {} : row.retention_policy ?? row.policy ?? {});
    if (row.activation_order_id) {
      if (!row.hosting_expires_at) return;
      for (const days of policy.hostingWarnings) if (Date.now() >= row.hosting_expires_at.getTime()-days*day)
        await client.query("insert into commerce_nfc_notices(tenant_id,project_id,kind,deadline) values($1,$2,$3,$4) on conflict do nothing", [row.tenant_id, id, `hosting:${days}`, row.hosting_expires_at]);
      return; // Purchased content is never deleted by the draft cleanup.
    }
    if (row.linked) return; // Preserve pending and historical order references as well.
    if (row.archived_at) {
      if (row.purge_after && row.purge_after.getTime() <= Date.now() && (await client.query("select id from commerce_nfc_notices where project_id=$1 and kind='archived' and date_trunc('milliseconds',deadline)=$2 and sent_at is not null", [id, row.purge_after])).rowCount) {
        await client.query("delete from commerce_nfc_images where tenant_id=$1 and project_id=$2", [row.tenant_id, id]);
        // A minimal tombstone reserves the code forever without retaining the customer's content or identity.
        await client.query("update commerce_nfc_projects set draft='{}',published=null,draft_hash='',published_hash=null,customer_id=null,deleted_at=now(),version=version+1 where id=$1", [id]);
        console.info("Commerce NFC abandoned content removed.", { tenantId: row.tenant_id, projectId: id });
      }
      return;
    }
    const deadline = new Date(row.last_activity_at.getTime()+policy.inactiveDays*day);
    if (Date.now() < deadline.getTime()-Math.max(...policy.draftWarnings)*day) return;
    await client.query("update commerce_nfc_projects set retention_policy=coalesce(retention_policy,$2) where id=$1", [id, JSON.stringify(policy)]);
    for (const days of policy.draftWarnings) if (Date.now() >= deadline.getTime()-days*day)
      await client.query("insert into commerce_nfc_notices(tenant_id,project_id,kind,deadline) values($1,$2,$3,$4) on conflict do nothing", [row.tenant_id, id, `draft:${days}`, deadline]);
    const sent = (await client.query<{ kind: string; sent_at: Date }>("select kind,sent_at from commerce_nfc_notices where project_id=$1 and deadline=$2 and sent_at is not null", [id, deadline])).rows;
    // SMTP outages must postpone archiving, not silently shorten the promised advance notice.
    if (Date.now() >= deadline.getTime() && policy.draftWarnings.every(days => sent.some(n => n.kind === `draft:${days}` && n.sent_at.getTime()+days*day <= Date.now()))) {
      const purge = new Date(Date.now()+policy.recoveryDays*day);
      await client.query("update commerce_nfc_projects set archived_at=now(),purge_after=$2,version=version+1 where id=$1", [id, purge]);
      await client.query("insert into commerce_nfc_notices(tenant_id,project_id,kind,deadline) values($1,$2,'archived',$3) on conflict do nothing", [row.tenant_id, id, purge]);
    }
  });
}

async function deliverOne() {
  const pool = getPool(), token = randomUUID();
  const notice = (await pool.query<{ id: string; project_id: string; tenant_id: string; kind: string; deadline: Date }>(`with next as (
    select id from commerce_nfc_notices where sent_at is null and next_attempt_at<=now() and (claim_until is null or claim_until<now())
    order by next_attempt_at,id limit 1 for update skip locked)
    update commerce_nfc_notices n set claim_token=$1,claim_until=now()+interval '2 minutes',attempts=attempts+1 from next where n.id=next.id returning n.*`, [token])).rows[0];
  if (!notice) return false;
  const row = (await pool.query<Candidate & { email: string; slug: string; settings: { name: string; contactEmail?: string; logoUrl?: string }; deleted_at: Date | null; paid: boolean }>(`
    select p.*,c.email::text,t.slug,s.settings,${orderReference} as linked,
      exists(select 1 from commerce_orders o where o.id=p.activation_order_id and o.tenant_id=p.tenant_id and o.payment_status='paid' and o.cancelled_at is null and o.payment_environment<>'test') as paid
    from commerce_nfc_projects p left join commerce_customers c on c.id=p.customer_id and c.tenant_id=p.tenant_id
    join tenants t on t.id=p.tenant_id join commerce_stores s on s.tenant_id=p.tenant_id where p.id=$1`, [notice.project_id])).rows[0];
  const policy = nfcPolicySchema.parse(row?.hosting_policy ?? row?.retention_policy ?? {});
  const expected = notice.kind.startsWith("hosting:") ? row?.hosting_expires_at : notice.kind === "archived" ? row?.purge_after : row ? new Date(row.last_activity_at.getTime()+policy.inactiveDays*day) : null;
  if (!row || row.deleted_at || !row.email || !expected || expected.getTime() !== notice.deadline.getTime() ||
    (notice.kind.startsWith("hosting:") ? !row.paid : row.activation_order_id || row.linked || (notice.kind.startsWith("draft:") && row.archived_at))) {
    await pool.query("delete from commerce_nfc_notices where id=$1 and claim_token=$2", [notice.id, token]); return true;
  }
  const date = notice.deadline.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
  const hosting = notice.kind.startsWith("hosting:"), archived = notice.kind === "archived";
  const title = hosting ? "Confira a validade da sua página NFC" : archived ? "Seu projeto NFC foi arquivado" : "Quer manter seu projeto NFC?";
  const text = hosting ? `A hospedagem incluída na sua compra vence em ${date}. O link e o QR permanecem os mesmos ao renovar. ${policy.renewal === "free" ? "Solicite a renovação sem custo à loja." : "Fale com a loja para conhecer as condições antes de renovar; nada será cobrado automaticamente."}` : archived ? `Seu projeto sem compra foi arquivado. Você pode restaurá-lo até ${date}; depois, o conteúdo e as imagens poderão ser excluídos. Pedidos e registros com retenção própria não são excluídos por essa rotina.` : `Seu projeto sem compra está sem atividade e está previsto para arquivamento a partir de ${date}. Abra sua conta e escolha Manter meu projeto, edite-o ou exclua agora se não precisar mais.`;
  let sent = false;
  try { sent = (await sendStoreEmail(row.tenant_id, { to: row.email, subject: `${title} · ${row.settings.name}`, ...renderTransactionalEmail({ brand: { name: row.settings.name, url: commerceStoreUrl(row.slug), logoUrl: row.settings.logoUrl, contactEmail: row.settings.contactEmail }, title, preheader: title, paragraphs: [text], action: { label: "Abrir minhas páginas NFC", url: `${commerceStoreUrl(row.slug)}/nfc/meus?projeto=${row.id}` } }) })).sent; }
  catch { console.warn("Commerce NFC notice delivery deferred.", { tenantId: row.tenant_id, noticeId: notice.id }); }
  await commerceTransaction(async client => {
    let deadline = notice.deadline;
    if (sent && archived) {
      const updated = (await client.query<{ purge_after: Date }>(`update commerce_nfc_projects set purge_after=greatest(purge_after,now()+make_interval(days=>$3::int))
        where id=$1 and date_trunc('milliseconds',purge_after)=$2 and archived_at is not null and deleted_at is null returning purge_after`, [row.id, notice.deadline, policy.recoveryDays])).rows[0];
      if (updated) deadline = updated.purge_after;
    }
    await client.query(`update commerce_nfc_notices set sent_at=case when $3 then now() else null end,claim_token=null,claim_until=null,
      deadline=$4,next_attempt_at=now()+interval '1 day' where id=$1 and claim_token=$2`, [notice.id, token, sent, deadline]);
  });
  return true;
}

export async function processNfcLifecycle(limit = 20) {
  if (process.env.COMMERCE_ENABLED !== "true") return { checked: 0, notices: 0 };
  const bounded = Math.max(1, Math.min(50, limit));
  // Fair rotation prevents one inactive tenant from starving the rest of the batch.
  const rows = (await getPool().query<{ id: string }>(`select id from commerce_nfc_projects where deleted_at is null
    and (archived_at is not null or last_activity_at<now()-interval '1 day' or hosting_expires_at<now()+interval '731 days')
    order by lifecycle_checked_at nulls first,id limit $1`, [bounded])).rows;
  for (const row of rows) { await prepare(row.id); await getPool().query("update commerce_nfc_projects set lifecycle_checked_at=now() where id=$1", [row.id]); }
  let notices = 0; for (; notices < 3; notices++) if (!await deliverOne()) break;
  console.info("Commerce NFC lifecycle completed.", { checked: rows.length, notices });
  return { checked: rows.length, notices };
}
