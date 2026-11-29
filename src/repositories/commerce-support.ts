import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { getPool } from "@/lib/db/client";
import { encryptTenantSecret, decryptTenantSecret } from "@/lib/crypto/secrets";
import { CommerceError } from "@/domain/commerce/commerce";
import { supportContactSchema, type SupportRequest, type SupportStatus, type SupportTicket, type SupportWorkspace, type SupportEvent, type supportUpdateSchema } from "@/domain/commerce/support";
import { commerceTransaction, type BuyerSession } from "./commerce";
import { readCheckoutDraft } from "./commerce-checkout-draft";

const iso = (value: Date | string) => new Date(value).toISOString();
type Row = { id: string; reference: string; payload_encrypted: string; status: SupportStatus; version: number; assigned_to: string | null; assignee_name: string | null; created_at: Date; updated_at: Date; order_id: string | null; context: SupportTicket["context"] };
function ticketView(row: Row): SupportTicket {
  return { ...supportContactSchema.parse(decryptTenantSecret(row.payload_encrypted)), id: row.id, reference: row.reference, status: row.status, version: row.version,
    assigneeId: row.assigned_to, assigneeName: row.assignee_name, createdAt: iso(row.created_at), updatedAt: iso(row.updated_at), orderId: row.order_id, context: row.context };
}
export async function supportPrefill(tenantId: string, session: BuyerSession) {
  if (!session.customer_id) return { name: "", email: "", whatsapp: "" };
  const buyer = (await getPool().query("select name,email::text from commerce_customers where tenant_id=$1 and id=$2", [tenantId, session.customer_id])).rows[0];
  const { draft } = await readCheckoutDraft(tenantId, session).catch(() => ({ draft: null }));
  return { name: buyer?.name ?? "", email: buyer?.email ?? "", whatsapp: draft?.billing.phone ?? "" };
}
export async function createSupportTicket(tenantId: string, session: BuyerSession, input: SupportRequest) {
  const contact = supportContactSchema.parse({ name: input.name, preferred: input.preferred, whatsapp: input.whatsapp, email: input.email, topic: input.topic, message: input.message });
  const hash = createHash("sha256").update(JSON.stringify({ ...contact, location: input.location, orderId: input.orderId, conversationId: input.conversationId })).digest("hex");
  const result = await commerceTransaction(async client => {
    const live = (await client.query<Pick<BuyerSession, "customer_id" | "cart">>("select customer_id,cart from commerce_sessions where tenant_id=$1 and id=$2 and expires_at>now() for share", [tenantId, session.id])).rows[0];
    if (!live || live.customer_id !== session.customer_id) throw new CommerceError("Sua sessão mudou. Reabra o formulário e envie novamente.", 409);
    // A broken cart must not prevent the buyer from requesting help.
    const lines = (Array.isArray(live.cart) ? live.cart : []).slice(0, 40).flatMap(line => {
      const parsed = z.object({ productId: z.string().uuid(), quantity: z.number().int().min(1).max(50000) }).safeParse(line);
      return parsed.success ? [parsed.data] : [];
    });
    const products = (await client.query<{ id: string; name: string }>("select id,snapshot->>'name' as name from commerce_products where tenant_id=$1 and id=any($2::uuid[])", [tenantId, lines.map(line => line.productId)])).rows;
    const context: SupportTicket["context"] = { location: input.location, cart: lines.map(line => ({ productId: line.productId, name: (products.find(product => product.id === line.productId)?.name ?? "Produto indisponível no catálogo").slice(0, 200), quantity: line.quantity })) };
    const orderId = input.orderId && session.customer_id ? (await client.query("select id from commerce_orders where tenant_id=$1 and customer_id=$2 and id=$3", [tenantId, session.customer_id, input.orderId])).rows[0]?.id ?? null : null;
    const conversationId = input.conversationId ? (await client.query("select id from commerce_assistant_conversations where tenant_id=$1 and session_id=$2 and id=$3 and expires_at>now() and customer_id is not distinct from $4::uuid", [tenantId, session.id, input.conversationId, session.customer_id])).rows[0]?.id ?? null : null;
    const inserted = (await client.query<{ id: string; reference: string }>(`insert into commerce_support_tickets(tenant_id,reference,request_id,request_hash,session_id,customer_id,order_id,conversation_id,payload_encrypted,context)
      values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) on conflict(tenant_id,request_id) do nothing returning id,reference`,
    [tenantId, `AT-${randomBytes(6).toString("hex").toUpperCase()}`, input.requestId, hash, session.id, session.customer_id, orderId, conversationId, encryptTenantSecret(contact), JSON.stringify(context)])).rows[0];
    if (!inserted) {
      const existing = (await client.query("select reference,request_hash from commerce_support_tickets where tenant_id=$1 and request_id=$2 and session_id=$3 and customer_id is not distinct from $4::uuid", [tenantId, input.requestId, session.id, session.customer_id])).rows[0];
      if (!existing || existing.request_hash !== hash) throw new CommerceError("Esta tentativa já foi utilizada. Reabra o formulário para enviar uma nova mensagem.", 409);
      return { reference: existing.reference, alreadyCreated: true };
    }
    await client.query("insert into commerce_support_events(tenant_id,ticket_id,status) values($1,$2,'new')", [tenantId, inserted.id]);
    if (conversationId) await client.query("update commerce_assistant_conversations set status='handoff',updated_at=now() where tenant_id=$1 and id=$2", [tenantId, conversationId]);
    return { reference: inserted.reference, alreadyCreated: false };
  });
  console.info("Commerce support request saved.", { tenantId, reference: result.reference, alreadyCreated: result.alreadyCreated });
  return result;
}
export async function supportMembers(tenantId: string) {
  return (await getPool().query<{ id: string; name: string }>(`select u.id,u.name from tenant_members tm join app_users u on u.id=tm.user_id join roles r on r.id=tm.role_id
    where tm.tenant_id=$1 and tm.status='active' and u.status='active' and (u.is_super_admin or r.key in ('owner','admin') or exists(
      select 1 from role_permissions rp join permissions p on p.id=rp.permission_id where rp.role_id=r.id and p.key='commerce:support:manage')) order by u.name,u.id`, [tenantId])).rows;
}
export async function supportSummary(tenantId: string) {
  return (await getPool().query<SupportWorkspace["summary"]>(`select count(*) filter(where status='new')::int as new,count(*) filter(where status='in_progress')::int as in_progress,
    count(*) filter(where status='resolved')::int as resolved from commerce_support_tickets where tenant_id=$1`, [tenantId])).rows[0];
}
export async function supportWorkspace(tenantId: string, status: SupportStatus | "all", page: number): Promise<SupportWorkspace> {
  const summary = await supportSummary(tenantId);
  const total = status === "all" ? summary.new + summary.in_progress + summary.resolved : summary[status];
  const rows = (await getPool().query<Row>(`select t.*,u.name as assignee_name from commerce_support_tickets t left join app_users u on u.id=t.assigned_to
    where t.tenant_id=$1 and ($2::text='all' or t.status=$2) order by case t.status when 'new' then 0 when 'in_progress' then 1 else 2 end,t.created_at desc,t.id limit 20 offset $3`, [tenantId, status, (page - 1) * 20])).rows;
  return { tickets: rows.map(ticketView), summary, total, page, members: await supportMembers(tenantId) };
}
export async function supportTicketDetails(tenantId: string, id: string) {
  const row = (await getPool().query<Row>("select t.*,u.name as assignee_name from commerce_support_tickets t left join app_users u on u.id=t.assigned_to where t.tenant_id=$1 and t.id=$2", [tenantId, id])).rows[0];
  if (!row) throw new CommerceError("Solicitação não encontrada.", 404);
  const events = (await getPool().query<{ id: string; actor: string | null; assignee: string | null; note_encrypted: string | null; status: SupportStatus; created_at: Date }>(`select e.*,a.name as actor,u.name as assignee from commerce_support_events e left join app_users a on a.id=e.actor_id left join app_users u on u.id=e.assigned_to
    where e.tenant_id=$1 and e.ticket_id=$2 order by e.created_at desc,e.id limit 100`, [tenantId, id])).rows;
  return { ticket: ticketView(row), events: events.map(event => ({ id: event.id, actor: event.actor, assignee: event.assignee, status: event.status, createdAt: iso(event.created_at), note: event.note_encrypted ? z.object({ text: z.string().max(1500) }).parse(decryptTenantSecret(event.note_encrypted)).text : "" } satisfies SupportEvent)) };
}
export async function updateSupportTicket(tenantId: string, actorId: string, id: string, input: z.infer<typeof supportUpdateSchema>) {
  if (input.assigneeId && !(await supportMembers(tenantId)).some(member => member.id === input.assigneeId)) throw new CommerceError("Selecione um responsável ativo da equipe desta loja.", 409);
  await commerceTransaction(async client => {
    const row = (await client.query<Row>("select * from commerce_support_tickets where tenant_id=$1 and id=$2 for update", [tenantId, id])).rows[0];
    if (!row) throw new CommerceError("Solicitação não encontrada.", 404);
    if (row.version !== input.version) throw new CommerceError("Outro membro da equipe atualizou este atendimento. Atualize a solicitação antes de salvar.", 409);
    if (row.status === input.status && row.assigned_to === input.assigneeId && !input.note) return;
    await client.query(`update commerce_support_tickets set status=$3::text,assigned_to=$4::uuid,version=version+1,updated_at=now(),
      resolved_at=case when $3::text='resolved' then coalesce(resolved_at,now()) else null end where tenant_id=$1 and id=$2`, [tenantId, id, input.status, input.assigneeId]);
    await client.query("insert into commerce_support_events(tenant_id,ticket_id,actor_id,status,assigned_to,note_encrypted) values($1,$2,$3,$4,$5,$6)", [tenantId, id, actorId, input.status, input.assigneeId, input.note ? encryptTenantSecret({ text: input.note }) : null]);
  });
  console.info("Commerce support request updated.", { tenantId, ticketId: id, actorId, status: input.status });
  return supportTicketDetails(tenantId, id);
}
