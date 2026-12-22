import { createHash } from "node:crypto";
import type { PoolClient } from "pg";
import { getPool } from "@/lib/db/client";
import { encryptTenantSecret, decryptTenantSecret } from "@/lib/crypto/secrets";
import { CommerceError } from "@/domain/commerce/commerce";
import { feedbackRequestSchema, type FeedbackContext, type FeedbackEntry, type FeedbackEvent, type FeedbackQuery, type FeedbackRequest, type FeedbackUpdate, type FeedbackWorkspace } from "@/domain/commerce/feedback";
import { commerceTransaction, type BuyerSession } from "./commerce";

type Db = Pick<PoolClient, "query">;
type Row = { id: string; experience: FeedbackEntry["experience"]; source: FeedbackEntry["source"]; topics: FeedbackEntry["topics"]; comment_encrypted: string | null; journey: FeedbackContext["journey"]; page: FeedbackContext["page"]; order_id: string | null; quote_id: string | null; status: FeedbackEntry["status"]; version: number; assigned_to: string | null; assignee_name: string | null; customer_name: string | null; created_at: Date; updated_at: Date };
const iso = (value: Date | string) => new Date(value).toISOString();
function text(value: string | null) { return value ? (decryptTenantSecret(value) as { text: string }).text : ""; }
function entry(row: Row): FeedbackEntry {
  return { id: row.id, experience: row.experience, source: row.source, topics: row.topics, comment: text(row.comment_encrypted),
    context: { journey: row.journey, page: row.page, ...(row.order_id ? { orderId: row.order_id } : {}), ...(row.quote_id ? { quoteId: row.quote_id } : {}) },
    status: row.status, version: row.version, assigneeId: row.assigned_to, assigneeName: row.assignee_name, customerName: row.customer_name,
    createdAt: iso(row.created_at), updatedAt: iso(row.updated_at) };
}
async function checkContext(db: Db, tenantId: string, session: BuyerSession, context: FeedbackContext) {
  if (context.journey === "general") return;
  if (!session.customer_id) throw new CommerceError("Entre na conta usada neste pedido ou orçamento.", 401);
  const found = context.journey === "order"
    ? await db.query(`select id from commerce_orders where tenant_id=$1 and customer_id=$2 and id=$3 and payment_status='paid'
        and payment_environment='production' and cancelled_at is null and deleted_at is null`, [tenantId, session.customer_id, context.orderId])
    : await db.query("select id from commerce_buyer_quotes where tenant_id=$1 and customer_id=$2 and id=$3 and environment='production'", [tenantId, session.customer_id, context.quoteId]);
  if (!found.rowCount) throw new CommerceError("Este pedido ou orçamento não está disponível para avaliação nesta conta.", 404);
}
async function preferences(db: Db, tenantId: string, session: BuyerSession, context: FeedbackContext) {
  const row = (await db.query<{ source: FeedbackEntry["source"]; answered: boolean }>(`select
    (select source from commerce_customer_feedback where tenant_id=$1 and source is not null
      and (customer_id=$3::uuid or (session_id=$2 and customer_id is null)) order by created_at,id limit 1) as source,
    exists(select 1 from commerce_customer_feedback where tenant_id=$1
      and (customer_id=$3::uuid or (session_id=$2 and customer_id is null))
      and (($4::uuid is not null and order_id=$4) or ($5::uuid is not null and quote_id=$5))) as answered`,
  [tenantId, session.id, session.customer_id, context.orderId ?? null, context.quoteId ?? null])).rows[0];
  return row ?? { source: null, answered: false };
}
export async function buyerFeedbackPreferences(tenantId: string, session: BuyerSession, context: FeedbackContext) {
  const db = getPool(); await checkContext(db, tenantId, session, context);
  return preferences(db, tenantId, session, context);
}
export async function createCustomerFeedback(tenantId: string, session: BuyerSession, raw: FeedbackRequest) {
  const input = feedbackRequestSchema.parse(raw);
  const hash = createHash("sha256").update(JSON.stringify(input)).digest("hex");
  return commerceTransaction(async db => {
    const live = (await db.query<{ customer_id: string | null }>("select customer_id from commerce_sessions where tenant_id=$1 and id=$2 and expires_at>now() for update", [tenantId, session.id])).rows[0];
    if (!live || live.customer_id !== session.customer_id) throw new CommerceError("Sua sessão mudou. Reabra a avaliação e tente novamente.", 409);
    const repeated = (await db.query("select id,request_hash,session_id,customer_id from commerce_customer_feedback where tenant_id=$1 and request_id=$2", [tenantId, input.requestId])).rows[0];
    if (repeated) {
      if (repeated.request_hash !== hash || repeated.session_id !== session.id || repeated.customer_id !== session.customer_id) throw new CommerceError("Esta tentativa já foi utilizada. Reabra a avaliação.", 409);
      return { id: repeated.id as string, alreadyCreated: true };
    }
    const mode = (await db.query("select payment_environment from commerce_payment_connections where tenant_id=$1", [tenantId])).rows[0];
    if (mode?.payment_environment === "test") throw new CommerceError("As avaliações estão desativadas no ambiente de teste.", 409);
    await checkContext(db, tenantId, session, input.context);
    const known = await preferences(db, tenantId, session, input.context);
    if (known.answered) return { alreadyCreated: true };
    const count = (await db.query("select count(*)::int as total from commerce_customer_feedback where tenant_id=$1 and session_id=$2 and created_at>now()-interval '1 day'", [tenantId, session.id])).rows[0];
    if (Number(count?.total) >= 10) throw new CommerceError("Já recebemos suas avaliações de hoje. Para ajuda, fale com a equipe da loja.", 429);
    const inserted = (await db.query<{ id: string }>(`insert into commerce_customer_feedback(tenant_id,request_id,request_hash,session_id,customer_id,order_id,quote_id,journey,page,experience,source,topics,comment_encrypted)
      values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) on conflict do nothing returning id`,
    [tenantId, input.requestId, hash, session.id, session.customer_id, input.context.orderId ?? null, input.context.quoteId ?? null,
      input.context.journey, input.context.page, input.experience, known.source ? null : input.source, input.topics, input.comment ? encryptTenantSecret({ text: input.comment }) : null])).rows[0];
    if (!inserted) {
      if ((await preferences(db, tenantId, session, input.context)).answered) return { alreadyCreated: true };
      throw new CommerceError("Não foi possível registrar esta tentativa. Reabra a avaliação.", 409);
    }
    await db.query("insert into commerce_customer_feedback_events(tenant_id,feedback_id,status) values($1,$2,'new')", [tenantId, inserted.id]);
    return { id: inserted.id, alreadyCreated: false };
  });
}
const joins = `left join app_users u on u.id=f.assigned_to left join commerce_customers c on c.tenant_id=f.tenant_id and c.id=f.customer_id`;
async function feedbackMembers(tenantId: string) {
  // Assignees must also have access to the private administrative workspace.
  return (await getPool().query<{ id: string; name: string }>(`select u.id,u.name from tenant_members tm
    join app_users u on u.id=tm.user_id join roles r on r.id=tm.role_id
    where tm.tenant_id=$1 and tm.status='active' and u.status='active'
      and (u.is_super_admin or r.key in ('owner','admin')) order by u.name,u.id`, [tenantId])).rows;
}
export async function customerFeedbackWorkspace(tenantId: string, query: FeedbackQuery): Promise<FeedbackWorkspace> {
  const params = [tenantId, Number(query.days), query.status, query.experience, query.topic, query.journey, (query.page - 1) * 20];
  const result = (await getPool().query<{ rows: Row[]; total: number; summary: FeedbackWorkspace["summary"]; sources: FeedbackWorkspace["sources"]; topics: FeedbackWorkspace["topics"] }>(`with period as (
    select * from commerce_customer_feedback where tenant_id=$1 and created_at>=now()-($2::int*interval '1 day')
  ), filtered as (
    select * from period where ($3::text='all' or status=$3) and ($4::text='all' or experience=$4)
      and ($5::text='all' or $5=any(topics)) and ($6::text='all' or journey=$6)
  ), origins as (
    select distinct on (coalesce(customer_id,session_id,id)) source,created_at from commerce_customer_feedback
      where tenant_id=$1 and source is not null order by coalesce(customer_id,session_id,id),created_at,id
  ) select
    (select count(*)::int from filtered) as total,
    (select jsonb_build_object('total',count(*),'easy',count(*) filter(where experience='easy'),'mixed',count(*) filter(where experience='mixed'),
      'difficult',count(*) filter(where experience='difficult'),'comments',count(*) filter(where comment_encrypted is not null),
      'new',count(*) filter(where status='new'),'in_progress',count(*) filter(where status='in_progress'),'resolved',count(*) filter(where status='resolved')) from period) as summary,
    coalesce((select jsonb_agg(s) from (select source,count(*)::int as count from origins where created_at>=now()-($2::int*interval '1 day') group by source order by count(*) desc,source) s),'[]'::jsonb) as sources,
    coalesce((select jsonb_agg(s) from (select topic,count(*)::int as count from period cross join lateral unnest(topics) topic group by topic order by count(*) desc,topic) s),'[]'::jsonb) as topics,
    coalesce((select jsonb_agg(r) from (select f.*,u.name as assignee_name,c.name as customer_name from filtered f ${joins}
      order by f.created_at desc,f.id limit 20 offset $7) r),'[]'::jsonb) as rows`, params)).rows[0];
  return { entries: result.rows.map(entry), total: result.total, summary: result.summary, sources: result.sources, topics: result.topics,
    members: await feedbackMembers(tenantId), page: query.page, pageSize: 20 };
}
export async function customerFeedbackDetails(tenantId: string, id: string) {
  const row = (await getPool().query<Row>(`select f.*,u.name as assignee_name,c.name as customer_name from commerce_customer_feedback f ${joins} where f.tenant_id=$1 and f.id=$2`, [tenantId, id])).rows[0];
  if (!row) throw new CommerceError("Avaliação não encontrada.", 404);
  const events = (await getPool().query<{ id: string; actor: string | null; assignee: string | null; status: FeedbackEntry["status"]; note_encrypted: string | null; created_at: Date }>(`select e.*,a.name as actor,u.name as assignee from commerce_customer_feedback_events e
    left join app_users a on a.id=e.actor_id left join app_users u on u.id=e.assigned_to where e.tenant_id=$1 and e.feedback_id=$2 order by e.created_at desc,e.id limit 100`, [tenantId, id])).rows;
  return { entry: entry(row), events: events.map(event => ({ id: event.id, actor: event.actor, assignee: event.assignee, status: event.status, note: text(event.note_encrypted), createdAt: iso(event.created_at) } satisfies FeedbackEvent)) };
}
export async function updateCustomerFeedback(tenantId: string, actorId: string, input: FeedbackUpdate) {
  if (input.assigneeId && !(await feedbackMembers(tenantId)).some(member => member.id === input.assigneeId)) throw new CommerceError("Selecione um administrador ativo desta equipe.", 409);
  await commerceTransaction(async db => {
    const row = (await db.query<Row>("select * from commerce_customer_feedback where tenant_id=$1 and id=$2 for update", [tenantId, input.id])).rows[0];
    if (!row) throw new CommerceError("Avaliação não encontrada.", 404);
    if (row.version !== input.version) throw new CommerceError("Esta avaliação foi atualizada por outra pessoa. Atualize antes de salvar.", 409);
    if (row.status === input.status && row.assigned_to === input.assigneeId && !input.note) return;
    await db.query(`update commerce_customer_feedback set status=$3,assigned_to=$4,version=version+1,updated_at=now(),
      resolved_at=case when $3::text='resolved' then coalesce(resolved_at,now()) else null end where tenant_id=$1 and id=$2`, [tenantId, input.id, input.status, input.assigneeId]);
    await db.query("insert into commerce_customer_feedback_events(tenant_id,feedback_id,actor_id,status,assigned_to,note_encrypted) values($1,$2,$3,$4,$5,$6)",
      [tenantId, input.id, actorId, input.status, input.assigneeId, input.note ? encryptTenantSecret({ text: input.note }) : null]);
  });
  return customerFeedbackDetails(tenantId, input.id);
}
