import { createHash, randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { getPool } from "@/lib/db/client";
import { encryptTenantSecret } from "@/lib/crypto/secrets";
import { CommerceError } from "@/domain/commerce/commerce";
import { companyDocumentSchema } from "@/domain/commerce/company-lookup";
import { fiscalFieldsSchema, type CommerceFiscalReview, type FiscalFields, type FiscalParty } from "@/domain/commerce/fiscal-review";
import type { CommerceOlistJob } from "@/domain/commerce/olist";
import { stateRegistrationSchema } from "@/domain/shipping/fiscal";
import { commerceTransaction, type CommerceOrder } from "@/repositories/commerce";
import { commerceOlistRequest } from "./olist-client";
import { acquireCommerceOlistLease } from "./olist-lease";
import { buildOlistContactFiscalUpdate, OlistContactUpdateValidationError } from "./olist-contact-update";
import { OlistRequestError } from "@/services/olist/olist";

type Row = Record<string, unknown>;
const row = (value: unknown): Row => value && typeof value === "object" && !Array.isArray(value) ? value as Row : {};
const text = (value: unknown) => typeof value === "string" ? value.trim() : "";
const digits = (value: unknown) => text(value).replace(/\D/g, "");
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const timestamp = (value: unknown) => { if (value == null) return null; const date = value instanceof Date ? value : new Date(String(value)); return Number.isFinite(date.getTime()) ? date.toISOString() : String(value); };
function party(source: Row): FiscalParty {
  const parsed = stateRegistrationSchema.safeParse(source.inscricaoEstadual);
  return { name: text(source.nome).slice(0, 100), stateRegistration: parsed.success ? parsed.data : "", state: text(row(source.endereco).uf).toUpperCase() };
}
const same = (left: FiscalParty, right: FiscalParty) => left.name.toUpperCase() === right.name.toUpperCase() && left.stateRegistration === right.stateRegistration && left.state === right.state;

function validate(order: CommerceOrder | undefined, job: CommerceOlistJob | null | undefined) {
  if (!order || order.deleted_at) throw new CommerceError("Pedido não encontrado.", 404);
  const document = companyDocumentSchema.safeParse(digits(order.snapshot.billing?.document));
  if (!document.success || !order.snapshot.billing) throw new CommerceError("Esta consulta fiscal exige um CNPJ de faturamento válido no pedido.", 409);
  if (!job) throw new CommerceError("Inicie a integração do pedido antes de conferir os dados fiscais no Olist.", 409);
  return { order, job, document: document.data };
}
async function context(tenantId: string, orderId: string) {
  const result = (await getPool().query<CommerceOrder & { job: CommerceOlistJob | null }>(`select o.*,to_jsonb(j) as job from commerce_orders o
    left join commerce_olist_orders j on j.tenant_id=o.tenant_id and j.order_id=o.id where o.tenant_id=$1 and o.id=$2 and o.deleted_at is null`, [tenantId, orderId])).rows[0];
  const current = validate(result, result?.job);
  let rejectedInvoiceConfirmed = false;
  if (current.job.invoice_id && current.job.invoice_status === 1 && (current.job.attempt_stage || current.job.authorization_requested_at)) {
    // A local-only sync may have replaced cached status 5 with current status 1.
    // The rejection proof must belong to this invoice and this authorization attempt.
    rejectedInvoiceConfirmed = Boolean((await getPool().query<{ confirmed: boolean }>(`select exists(select 1 from commerce_order_events
      where tenant_id=$1 and order_id=$2 and type='olist.invoice_synced_from_olist'
      and metadata->>'invoice_id'=$3 and metadata->>'invoice_status'='1' and metadata->>'rejected_invoice_confirmed'='true'
      and metadata->>'authorization_attempts'=$4::text and coalesce(metadata->>'authorization_requested_at','')=$5) as confirmed`,
    [tenantId, orderId, current.job.invoice_id, String(current.job.attempts), timestamp(current.job.authorization_requested_at) ?? ""])).rows[0]?.confirmed);
  }
  return { ...current, rejectedInvoiceConfirmed };
}

export async function readOrderFiscalSnapshot(order: CommerceOrder, job: CommerceOlistJob, request: (path: string) => Promise<Row>, rejectedInvoiceConfirmed = false) {
  const { document } = validate(order, job), billing = order.snapshot.billing!;
  let contact: Row | null = null, invoice: Row | null = null;
  if (job.customer_id) {
    if (!/^[1-9]\d{0,14}$/.test(job.customer_id)) throw new CommerceError("Vínculo do cliente inválido.", 409);
    contact = await request(`/contatos/${job.customer_id}`);
    if (String(contact.id) !== job.customer_id || digits(contact.cpfCnpj) !== document || ["I", "E"].includes(String(contact.situacao)))
      throw new CommerceError("O cliente Olist não corresponde ao CNPJ do pedido ou está inativo. Confira o vínculo antes de corrigir dados fiscais.", 409);
  }
  if (job.invoice_id) {
    if (!/^[1-9]\d{0,14}$/.test(job.invoice_id)) throw new CommerceError("Vínculo da nota inválido.", 409);
    invoice = await request(`/notas/${job.invoice_id}`);
    const client = row(invoice.cliente);
    if (String(invoice.id) !== job.invoice_id || digits(client.cpfCnpj) !== document || (client.id != null && String(client.id) !== job.customer_id) || Math.round(Number(invoice.valor) * 100) !== order.total_cents)
      throw new CommerceError("O cliente ou o total da nota diverge desta compra. Nenhuma alteração será enviada.", 409);
  }
  const invoiceStatus = invoice ? Number(invoice.situacao) : null;
  let blockedReason = "";
  if (order.cancelled_at || order.payment_status !== "paid" || order.payment_environment !== "production") blockedReason = "A correção exige um pedido ativo e pago de produção.";
  else if (!["blocked", "review", "waiting"].includes(job.status) || job.expedition_id) blockedReason = "A integração está em andamento ou já foi concluída. Aguarde a conferência da etapa fiscal.";
  else if ([6, 7].includes(job.invoice_status ?? 0) || (invoice && ![1, 5].includes(invoiceStatus!))) blockedReason = "A nota não está pendente ou rejeitada. Notas autorizadas, canceladas, denegadas ou em processamento não podem ser alteradas por aqui.";
  else if ((job.attempt_stage || job.authorization_requested_at) && !(invoice && (invoiceStatus === 5 || invoiceStatus === 1 && (job.invoice_status === 5 || rejectedInvoiceConfirmed)) && (!job.attempt_stage || job.attempt_stage === "invoice_authorize"))) blockedReason = "Há uma operação fiscal com resultado incerto. Confira sua situação no Olist antes de alterar o cadastro.";
  else if (contact && party(contact).state !== billing.state) blockedReason = "A UF do cadastro Olist difere do faturamento. Corrija o endereço no Olist antes de atualizar a IE.";
  const bill = { name: billing.name, stateRegistration: billing.stateRegistration ?? "", state: billing.state };
  const currentContact = contact ? party(contact) : null;
  const currentInvoice = invoice ? { id: job.invoice_id!, number: invoice.numero != null ? String(invoice.numero) : null, status: invoiceStatus!, party: party(row(invoice.cliente)) } : null;
  const editable = !blockedReason;
  const matches = fiscalFieldsSchema.safeParse({ name: bill.name, stateRegistration: bill.stateRegistration }).success && (!currentContact || same(bill, currentContact)) && (!currentInvoice || same(bill, currentInvoice.party));
  const review: CommerceFiscalReview = {
    document, billing: bill, contact: currentContact, customerId: job.customer_id, invoice: currentInvoice,
    editable, blockedReason, canResume: editable && matches && (!currentInvoice || currentInvoice.status === 1),
    // Bind approval to both local state and the complete remote contact, which PUT preserves.
    reviewToken: hash({ billing, contact, invoice, total: order.total_cents, rejectedInvoiceConfirmed, job: [job.status, job.customer_id, job.invoice_id, job.invoice_status, job.attempt_stage, job.attempts, timestamp(job.authorization_requested_at)] }),
  };
  return { review, contact };
}

export async function reviewOrderFiscal(tenantId: string, orderId: string) {
  const { order, job, rejectedInvoiceConfirmed } = await context(tenantId, orderId), signal = AbortSignal.timeout(20000);
  return (await readOrderFiscalSnapshot(order, job, path => commerceOlistRequest(tenantId, path, "GET", undefined, signal), rejectedInvoiceConfirmed)).review;
}

export async function changeOrderFiscal(tenantId: string, orderId: string, actorId: string, input: { action: "update" | "resume"; reviewToken: string; note: string; fields?: FiscalFields }) {
  const original = await context(tenantId, orderId), debugId = randomUUID(), pool = getPool();
  const keys = [`commerce-olist:${tenantId}:${orderId}`, `commerce-olist-customer:${tenantId}:${createHash("sha256").update(`${tenantId}:${original.document}`).digest("hex")}`], locks: string[] = [];
  let intentRecorded = false;
  const assertCurrent = async (client: PoolClient, expectedBilling = original.order.snapshot.billing) => {
    const order = (await client.query<CommerceOrder>("select * from commerce_orders where tenant_id=$1 and id=$2 for update", [tenantId, orderId])).rows[0];
    const job = (await client.query<CommerceOlistJob>("select * from commerce_olist_orders where tenant_id=$1 and order_id=$2 for update", [tenantId, orderId])).rows[0];
    validate(order, job);
    if (order.cancelled_at || order.payment_status !== "paid" || order.payment_environment !== "production" || !["blocked", "review", "waiting"].includes(job.status) || [6, 7].includes(job.invoice_status ?? 0) || job.expedition_id ||
      hash(order.snapshot.billing) !== hash(expectedBilling) || order.total_cents !== original.order.total_cents || job.customer_id !== original.job.customer_id || job.invoice_id !== original.job.invoice_id || job.attempt_stage !== original.job.attempt_stage || job.attempts !== original.job.attempts || timestamp(job.authorization_requested_at) !== timestamp(original.job.authorization_requested_at))
      throw new CommerceError("O pedido ou a etapa fiscal mudou. Consulte os dados novamente antes de confirmar.", 409);
    const enabled = (await client.query("select settings from commerce_olist_settings where tenant_id=$1 for share", [tenantId])).rows[0]?.settings?.enabled;
    if (!enabled || (await client.query("select lock_key from commerce_olist_leases where lock_key=any($1::text[]) and token=$2 and expires_at>now() for update", [keys, debugId])).rowCount !== 2)
      throw new CommerceError("A integração mudou ou a conferência expirou. Consulte novamente.", 409);
  };
  try {
    for (const key of keys) {
      if (!await acquireCommerceOlistLease(pool, key, debugId)) throw new CommerceError("Outro processo está conferindo o pedido ou cliente. Aguarde e tente novamente.", 409);
      locks.push(key);
    }
    const signal = AbortSignal.timeout(40000);
    const request = (path: string) => commerceOlistRequest(tenantId, path, "GET", undefined, signal);
    const { review: before, contact } = await readOrderFiscalSnapshot(original.order, original.job, request, original.rejectedInvoiceConfirmed);
    if (before.reviewToken !== input.reviewToken) throw new CommerceError("Os dados fiscais mudaram desde a consulta. Confira novamente antes de salvar.", 409);
    if (!before.editable) throw new CommerceError(before.blockedReason, 409);
    if (input.action === "resume") {
      if (!before.canResume) throw new CommerceError("Confira a IE e a razão social no cadastro e nessa mesma nota do Olist. A nota deve estar pendente para retomar; nenhuma nota será recriada.", 409);
      await commerceTransaction(async client => {
        await assertCurrent(client);
        await client.query(`update commerce_olist_orders set status='pending',attempt_stage=null,authorization_requested_at=null,email_requested_at=null,
          invoice_status=case when invoice_id is null then invoice_status else 1 end,error_code=null,last_error=null,debug_id=$3,next_attempt_at=now(),updated_at=now() where tenant_id=$1 and order_id=$2`, [tenantId, orderId, debugId]);
        await client.query("insert into commerce_order_events(tenant_id,order_id,type,metadata) values($1,$2,'olist.fiscal_resume_confirmed',$3)", [tenantId, orderId, JSON.stringify({ actor: actorId, debugId, note: input.note, invoice_id: before.invoice?.id ?? null })]);
      });
      return { resumed: true, fiscalReview: before };
    }
    const fields = fiscalFieldsSchema.parse(input.fields), nextBilling = { ...original.order.snapshot.billing!, ...fields };
    const payload = contact && (!before.contact || !same({ ...fields, state: before.billing.state }, before.contact)) ? buildOlistContactFiscalUpdate(contact, fields) : null;
    await commerceTransaction(async client => {
      await assertCurrent(client);
      await client.query("update commerce_orders set snapshot=jsonb_set(snapshot,'{billing}', $3::jsonb),updated_at=now() where tenant_id=$1 and id=$2", [tenantId, orderId, JSON.stringify(nextBilling)]);
      await client.query(`update commerce_olist_orders set status='blocked',error_code='olist_fiscal_review_required',
        last_error='Dados fiscais em conferência. Confira o cadastro e a mesma nota no Olist antes de retomar.',
        invoice_status=case when $4::int=5 then 5 else invoice_status end,debug_id=$3,updated_at=now() where tenant_id=$1 and order_id=$2`, [tenantId, orderId, debugId, before.invoice?.status ?? null]);
      await client.query("insert into commerce_order_events(tenant_id,order_id,type,metadata) values($1,$2,'olist.fiscal_update_requested',$3)", [tenantId, orderId, JSON.stringify({ actor: actorId, debugId, note: input.note, invoice_id: before.invoice?.id ?? null, changes_encrypted: encryptTenantSecret({ before: before.billing, after: { ...fields, state: before.billing.state }, previousContact: before.contact }) })]);
    });
    intentRecorded = true;
    if (payload) await commerceOlistRequest(tenantId, `/contatos/${original.job.customer_id}`, "PUT", payload, signal);
    const current = await context(tenantId, orderId);
    const after = (await readOrderFiscalSnapshot(current.order, current.job, request, current.rejectedInvoiceConfirmed)).review;
    await commerceTransaction(async client => {
      await assertCurrent(client, nextBilling);
      await client.query("insert into commerce_order_events(tenant_id,order_id,type,metadata) values($1,$2,'olist.fiscal_update_checked',$3)", [tenantId, orderId, JSON.stringify({ actor: actorId, debugId, note: input.note, contactConfirmed: !after.contact || same(after.billing, after.contact), invoice_id: after.invoice?.id ?? null, invoiceConfirmed: !after.invoice || same(after.billing, after.invoice.party), resumed: false })]);
    });
    return { resumed: false, fiscalReview: after };
  } catch (error) {
    const validationFields = error instanceof OlistContactUpdateValidationError ? error.validationFields : error instanceof OlistRequestError && Array.isArray(row(error.data).detalhes) ? (row(error.data).detalhes as unknown[]).flatMap(item => typeof row(item).campo === "string" ? [String(row(item).campo).slice(0, 80)] : []) : [];
    console.error("Commerce order fiscal correction failed.", { tenantId, orderId, actorId, debugId, intentRecorded, action: input.action, errorType: error instanceof Error ? error.name : "Unknown", httpStatus: error instanceof OlistRequestError || error instanceof CommerceError ? error.status : undefined, validationFields });
    if (intentRecorded) throw new CommerceError(`Os dados foram salvos no pedido, mas a atualização completa no Olist não foi confirmada. Consulte o cadastro e a nota novamente antes de repetir. Referência: ${debugId}`, 409, error instanceof OlistRequestError && error.status === 401 ? { code: "olist_oauth_invalid" } : undefined);
    throw error;
  } finally { if (locks.length) await pool.query("delete from commerce_olist_leases where lock_key=any($1::text[]) and token=$2", [locks, debugId]); }
}
