import { createHash, randomUUID } from "node:crypto";
import { getPool } from "@/lib/db/client";
import { encryptTenantSecret } from "@/lib/crypto/secrets";
import { CommerceError } from "@/domain/commerce/commerce";
import { invoiceStatusLabels, safeInvoiceUrl, type InvoiceSyncReview } from "@/domain/commerce/invoice-sync";
import { stateRegistrationSchema, olistInvoiceFiscal } from "@/domain/shipping/fiscal";
import { isValidCpfOrCnpj } from "@/lib/validation/documents";
import type { CommerceOlistJob } from "@/domain/commerce/olist";
import { commerceTransaction, type CommerceOrder } from "@/repositories/commerce";
import { acquireCommerceOlistLease } from "./olist-lease";
import { commerceOlistRequest } from "./olist-client";
import { OlistRequestError } from "@/services/olist/olist";

type Row = Record<string, unknown>;
const row = (value: unknown): Row => value && typeof value === "object" && !Array.isArray(value) ? value as Row : {};
const text = (value: unknown) => typeof value === "string" ? value.trim() : "";
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
// pg rows return Date; to_jsonb(job) returns an offset string. Compare the same instant.
const timestamp = (value: unknown) => { if (value == null) return null; const date = value instanceof Date ? value : new Date(String(value)); return Number.isFinite(date.getTime()) ? date.toISOString() : String(value); };
const fingerprint = (order: CommerceOrder, job: CommerceOlistJob) => hash({ billing: order.snapshot.billing, total: order.total_cents, environment: order.payment_environment, deleted: order.deleted_at,
  customerId: job.customer_id, invoiceId: job.invoice_id, status: job.status, invoiceStatus: job.invoice_status, number: job.invoice_number, series: job.invoice_series, key: job.invoice_key, link: job.invoice_link,
  attempt: job.attempt_stage, attempts: job.attempts, authorization: timestamp(job.authorization_requested_at), error: job.error_code, message: job.last_error });

function validate(order: CommerceOrder | undefined, job: CommerceOlistJob | null | undefined) {
  if (!order || order.deleted_at) throw new CommerceError("Pedido não encontrado.", 404);
  if (order.payment_environment !== "production") throw new CommerceError("Pedidos de teste não consultam notas reais do Olist.", 409);
  const document = order.snapshot.billing?.document.replace(/\D/g, "") ?? "";
  if (![11, 14].includes(document.length) || !isValidCpfOrCnpj(document)) throw new CommerceError("Confira o CPF/CNPJ de faturamento deste pedido.", 409);
  if (!job?.invoice_id || !/^[1-9]\d{0,14}$/.test(job.invoice_id) || !job.customer_id || !/^[1-9]\d{0,14}$/.test(job.customer_id))
    throw new CommerceError("O pedido ainda não possui uma nota e um cliente vinculados para consultar no Olist.", 409);
  return { order, job, document };
}
async function context(tenantId: string, orderId: string) {
  const result = (await getPool().query<CommerceOrder & { job: CommerceOlistJob | null }>(`select o.*,to_jsonb(j) as job from commerce_orders o
    left join commerce_olist_orders j on j.tenant_id=o.tenant_id and j.order_id=o.id where o.tenant_id=$1 and o.id=$2 and o.deleted_at is null`, [tenantId, orderId])).rows[0];
  return validate(result, result?.job);
}

export async function readInvoiceSyncSnapshot(order: CommerceOrder, job: CommerceOlistJob, request: (path: string) => Promise<Row>) {
  const { document } = validate(order, job), billing = order.snapshot.billing!;
  // This workflow has no ERP write capability. Only the already-linked invoice is read.
  const { data: invoice, key } = olistInvoiceFiscal(await request(`/notas/${job.invoice_id}`));
  const customer = row(invoice.cliente), receivedDocument = text(customer.cpfCnpj).replace(/\D/g, "");
  const amount = typeof invoice.valor === "number" || typeof invoice.valor === "string" && invoice.valor.trim() ? Number(invoice.valor) : NaN;
  if (String(invoice.id) !== job.invoice_id || receivedDocument !== document || (customer.id != null && String(customer.id) !== job.customer_id) || !Number.isFinite(amount) || Math.round(amount * 100) !== order.total_cents)
    throw new CommerceError("A nota do Olist não corresponde ao cliente, documento ou total deste pedido. Nenhum dado será importado.", 409);
  const status = Number(invoice.situacao);
  if (!Number.isInteger(status) || !invoiceStatusLabels[status]) throw new CommerceError("O Olist retornou uma situação fiscal desconhecida. Nenhum dado será importado.", 409);
  const warnings: string[] = [];
  let link = safeInvoiceUrl(invoice.linkAcesso);
  if ([6, 7].includes(status)) {
    if (!link) {
      try { link = safeInvoiceUrl((await request(`/notas/${job.invoice_id}/link`)).link); }
      catch (error) { if (error instanceof OlistRequestError && error.status === 401) throw error; }
    }
    if (!link) warnings.push("O link do documento não está disponível no Olist. A situação e os demais dados podem ser atualizados; consulte novamente para obter o link.");
    if (!key) warnings.push("A chave de acesso não foi disponibilizada pelo Olist nesta consulta.");
  } else link = null;
  const registration = stateRegistrationSchema.safeParse(text(customer.inscricaoEstadual));
  const name = text(customer.nome), state = text(row(customer.endereco).uf).toUpperCase();
  const canImportBilling = document.length === 14 && name.length >= 2 && name.length <= 100 && registration.success && Boolean(registration.data) && state === billing.state;
  if (document.length === 14 && !canImportBilling) warnings.push("A razão social, IE ou UF da nota exige conferência. Apenas a situação e os dados do documento podem ser importados; o faturamento será preservado.");
  const olistBilling = { name, stateRegistration: registration.success ? registration.data : text(customer.inscricaoEstadual), state };
  const currentBilling = { name: billing.name, stateRegistration: billing.stateRegistration ?? "", state: billing.state };
  const billingDifferences: InvoiceSyncReview["billingDifferences"] = [];
  if (currentBilling.name !== olistBilling.name) billingDifferences.push("name");
  if (currentBilling.stateRegistration !== olistBilling.stateRegistration) billingDifferences.push("stateRegistration");
  const olist = { status, number: invoice.numero == null ? null : String(invoice.numero).slice(0, 30), series: invoice.serie == null ? null : String(invoice.serie).slice(0, 20), key, link };
  const review: InvoiceSyncReview = { invoiceId: job.invoice_id!, document, totalCents: order.total_cents, checkedAt: new Date().toISOString(),
    local: { status: job.invoice_status, number: job.invoice_number, series: job.invoice_series, key: job.invoice_key ?? null, link: safeInvoiceUrl(job.invoice_link) },
    olist, billing: currentBilling, olistBilling, canImportBilling, billingDifferences, warnings,
    // Links can be signed/renewed per read; approval is bound to fiscal identity and values.
    reviewToken: hash({ local: fingerprint(order, job), olist: { ...olist, link: undefined }, olistBilling }),
  };
  return review;
}

export async function previewOrderInvoiceSync(tenantId: string, orderId: string) {
  const { order, job } = await context(tenantId, orderId), signal = AbortSignal.timeout(20000);
  return readInvoiceSyncSnapshot(order, job, path => commerceOlistRequest(tenantId, path, "GET", undefined, signal));
}

export async function applyOrderInvoiceSync(tenantId: string, orderId: string, actorId: string, input: { reviewToken: string; importBilling: boolean; note: string }) {
  const original = await context(tenantId, orderId), debugId = randomUUID(), pool = getPool();
  const keys = [`commerce-olist:${tenantId}:${orderId}`, `commerce-olist-customer:${tenantId}:${createHash("sha256").update(`${tenantId}:${original.document}`).digest("hex")}`], locks: string[] = [];
  try {
    for (const key of keys) {
      if (!await acquireCommerceOlistLease(pool, key, debugId)) throw new CommerceError("O pedido ou cliente está sendo processado. Aguarde e consulte a nota novamente.", 409);
      locks.push(key);
    }
    const signal = AbortSignal.timeout(20000);
    const review = await readInvoiceSyncSnapshot(original.order, original.job, path => commerceOlistRequest(tenantId, path, "GET", undefined, signal));
    if (review.reviewToken !== input.reviewToken) throw new CommerceError("Os dados da nota ou do pedido mudaram desde a consulta. Confira a situação atual no Olist novamente antes de confirmar.", 409);
    if (input.importBilling && !review.canImportBilling) throw new CommerceError("Os dados fiscais da nota não podem ser importados. Atualize somente a situação e o documento, preservando o faturamento.", 409);
    const authorized = [6, 7].includes(review.olist.status!);
    await commerceTransaction(async client => {
      const currentOrder = (await client.query<CommerceOrder>("select * from commerce_orders where tenant_id=$1 and id=$2 for update", [tenantId, orderId])).rows[0];
      const currentJob = (await client.query<CommerceOlistJob>("select * from commerce_olist_orders where tenant_id=$1 and order_id=$2 for update", [tenantId, orderId])).rows[0];
      validate(currentOrder, currentJob);
      if (fingerprint(currentOrder, currentJob) !== fingerprint(original.order, original.job) ||
        (await client.query("select lock_key from commerce_olist_leases where lock_key=any($1::text[]) and token=$2 and expires_at>now() for update", [keys, debugId])).rowCount !== 2)
        throw new CommerceError("O pedido mudou ou a consulta expirou. Confira os dados novamente.", 409);
      if (input.importBilling) {
        const billing = { ...currentOrder.snapshot.billing!, name: review.olistBilling.name, stateRegistration: review.olistBilling.stateRegistration };
        await client.query("update commerce_orders set snapshot=jsonb_set(snapshot,'{billing}',$3::jsonb),updated_at=now() where tenant_id=$1 and id=$2", [tenantId, orderId, JSON.stringify(billing)]);
      }
      const fiscalAttempt = currentJob.attempt_stage === "invoice_authorize" || currentJob.attempt_stage === "invoice_status";
      const fiscalError = fiscalAttempt || /^olist_(?:fiscal|invoice|email)/.test(currentJob.error_code ?? "") || /nota.*(?:rejeitada|cancelada|denegada)|inscrição estadual/i.test(currentJob.last_error ?? "");
      const preserveError = Boolean(currentJob.error_code && !fiscalError);
      const status = currentJob.status === "stopped" ? "stopped" : preserveError ? ["pending", "processing"].includes(currentJob.status) ? "blocked" : currentJob.status : authorized ? currentJob.status === "done" ? "done" : "waiting" : "blocked";
      const errorCode = preserveError ? currentJob.error_code : authorized ? null : "olist_invoice_sync_review";
      const message = preserveError ? currentJob.last_error : authorized ? null : `Situação atual da nota no Olist: ${invoiceStatusLabels[review.olist.status!]}. O pedido foi atualizado sem retomar a integração ou solicitar emissão.`;
      await client.query(`update commerce_olist_orders set invoice_status=$3,invoice_number=$4,invoice_series=$5,invoice_key=$6,invoice_link=$7,
        status=$8,error_code=$9,last_error=$10,attempt_stage=case when $11::boolean then null else attempt_stage end,debug_id=$12,updated_at=now()
        where tenant_id=$1 and order_id=$2`, [tenantId, orderId, review.olist.status, review.olist.number, review.olist.series, review.olist.key, review.olist.link, status, errorCode, message, authorized && fiscalAttempt, debugId]);
      await client.query("insert into commerce_order_events(tenant_id,order_id,type,metadata) values($1,$2,'olist.invoice_synced_from_olist',$3)", [tenantId, orderId, JSON.stringify({ actor: actorId, debugId, note: input.note, source: "olist", invoice_id: review.invoiceId, invoice_status: review.olist.status,
        rejected_invoice_confirmed: currentJob.invoice_status === 5, authorization_attempts: currentJob.attempts, authorization_requested_at: timestamp(currentJob.authorization_requested_at),
        importedBilling: input.importBilling, changes_encrypted: encryptTenantSecret({ previous: review.local, current: review.olist, previousBilling: review.billing, currentBilling: input.importBilling ? review.olistBilling : review.billing }) })]);
    });
    return { updated: true, emitted: false, resumed: false, importedBilling: input.importBilling, invoiceStatus: review.olist.status, warnings: review.warnings };
  } finally { if (locks.length) await pool.query("delete from commerce_olist_leases where lock_key=any($1::text[]) and token=$2", [locks, debugId]); }
}
