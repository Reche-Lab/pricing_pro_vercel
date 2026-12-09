import { createHash } from "node:crypto";
import type { PoolClient } from "pg";
import { z } from "zod";
import { getPool } from "@/lib/db/client";
import { CommerceError } from "@/domain/commerce/commerce";
import type { CommerceInvoiceEmailContext } from "@/domain/commerce/invoice-email";
import { emailHttpsUrl } from "@/services/email/email-layout";
import { commerceTransaction } from "@/repositories/commerce";
import { commerceOlistRequest } from "./olist-client";

type ContextRow = {
  payment_status: string; payment_environment: string; cancelled_at: unknown; store_enabled: boolean; tenant_status: string;
  store_name: string; recipient_email: string | null; invoice_id: string | null; invoice_status: number | null;
  invoice_number: string | null; invoice_series: string | null; invoice_link: string | null; email_requested_at: string | null;
  sender_email: string | null; sender_enabled: boolean | null; sender_revision: number | null;
  sender_tested_revision: number | null; sender_tested_at: string | null;
};
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
async function readContext(tenantId: string, orderId: string, client: Pick<PoolClient, "query"> = getPool(), lock = false) {
  const row = (await client.query<ContextRow>(`select o.payment_status,o.payment_environment,o.cancelled_at,s.enabled as store_enabled,t.status as tenant_status,
    coalesce(nullif(s.settings->>'name',''),t.name) as store_name,o.snapshot->'billing'->>'email' as recipient_email,
    j.invoice_id,j.invoice_status,j.invoice_number,j.invoice_series,j.invoice_link,j.email_requested_at::text,
    e.from_email as sender_email,e.enabled as sender_enabled,e.revision as sender_revision,e.tested_revision as sender_tested_revision,e.tested_at::text as sender_tested_at
    from commerce_orders o join commerce_stores s on s.tenant_id=o.tenant_id join tenants t on t.id=o.tenant_id
    left join commerce_olist_orders j on j.tenant_id=o.tenant_id and j.order_id=o.id
    left join commerce_email_connections e on e.tenant_id=o.tenant_id
    where o.tenant_id=$1 and o.id=$2 and o.deleted_at is null ${lock ? "for update of o" : ""}`, [tenantId, orderId])).rows[0];
  if (!row) throw new CommerceError("Pedido não encontrado.", 404);
  if (row.cancelled_at || row.payment_status !== "paid" || row.payment_environment !== "production" || !row.store_enabled || row.tenant_status !== "active")
    throw new CommerceError("Este pedido não permite envio de nota fiscal por e-mail.", 409);
  if (!row.invoice_id || !/^[1-9]\d{0,14}$/.test(row.invoice_id) || ![6, 7].includes(row.invoice_status ?? 0))
    throw new CommerceError("Aguarde a autorização da nota fiscal antes de enviá-la por e-mail.", 409);
  const email = z.string().trim().email().max(254).safeParse(row.recipient_email);
  if (!email.success) throw new CommerceError("Confira o e-mail de faturamento da compra antes de enviar a nota.", 409);
  const senderReady = Boolean(row.sender_enabled && row.sender_revision === row.sender_tested_revision && row.sender_tested_at && z.string().email().safeParse(row.sender_email).success);
  const recipientEmail = email.data.toLowerCase();
  const reviewToken = hash(JSON.stringify([tenantId, orderId, row.invoice_id, recipientEmail, row.sender_email, row.sender_revision]));
  const notification = (await client.query<{ status: NonNullable<CommerceInvoiceEmailContext["notification"]>["status"]; sent_at: string | null }>(`select status,sent_at::text from commerce_order_notifications
    where tenant_id=$1 and order_id=$2 and event_key=$3 ${lock ? "for update" : ""}`, [tenantId, orderId, `invoice.store_email:${row.invoice_id}`])).rows[0];
  const alreadyQueued = notification && ["pending", "sending", "sent"].includes(notification.status);
  const context: CommerceInvoiceEmailContext = {
    storeName: row.store_name, senderEmail: row.sender_email, recipientEmail, invoiceNumber: row.invoice_number,
    invoiceSeries: row.invoice_series, olistEmailRequestedAt: row.email_requested_at, reviewToken,
    canSend: senderReady && !alreadyQueued,
    disabledReason: !senderReady ? "Configure, teste e ative o e-mail da empresa em Loja online > E-mail da empresa." : alreadyQueued ? notification.status === "sent" ? "Esta nota já foi enviada pelo e-mail da loja." : "O envio desta nota já está na fila. Não é necessário solicitar novamente." : null,
    notification: notification ? { status: notification.status, sentAt: notification.sent_at } : null,
  };
  return { row, context, senderReady };
}
export async function commerceInvoiceEmailContext(tenantId: string, orderId: string) {
  return (await readContext(tenantId, orderId)).context;
}
export async function queueCommerceInvoiceEmail(tenantId: string, orderId: string, actorId: string, reviewToken: string) {
  const before = await readContext(tenantId, orderId);
  if (before.context.reviewToken !== reviewToken) throw new CommerceError("Os dados da nota ou dos e-mails mudaram. Confira novamente antes de enviar.", 409);
  if (!before.senderReady) throw new CommerceError(before.context.disabledReason!, 409);
  if (!before.context.canSend) return { queued: false };
  if (!emailHttpsUrl(before.row.invoice_link)) {
    const document = await commerceOlistRequest(tenantId, `/notas/${before.row.invoice_id}/link`);
    const link = emailHttpsUrl(document.link);
    if (!link) throw new CommerceError("O Olist ainda não disponibilizou um link válido para a nota. Consulte novamente antes de enviar.", 409);
    await getPool().query("update commerce_olist_orders set invoice_link=$4 where tenant_id=$1 and order_id=$2 and invoice_id=$3", [tenantId, orderId, before.row.invoice_id, link]);
  }
  return commerceTransaction(async client => {
    const current = await readContext(tenantId, orderId, client, true);
    if (current.context.reviewToken !== reviewToken || !current.senderReady || !emailHttpsUrl(current.row.invoice_link))
      throw new CommerceError("Os dados do envio mudaram. Confira novamente antes de enviar.", 409);
    if (!current.context.canSend) return { queued: false };
    const event = (await client.query<{ id: string }>(`insert into commerce_order_events(tenant_id,order_id,type,metadata)
      values($1,$2,'invoice.store_email_requested',$3::jsonb) returning id`, [tenantId, orderId, JSON.stringify({ actor: actorId,
      note: "Envio adicional da nota fiscal solicitado pelo e-mail da loja.", invoiceId: current.row.invoice_id,
      recipientHash: hash(current.context.recipientEmail), senderRevision: current.row.sender_revision })])).rows[0];
    const notification = (await client.query<{ id: string }>(`insert into commerce_order_notifications(tenant_id,order_id,event_type,event_key,source_event_id)
      values($1,$2,'invoice.store_email_requested',$3,$4)
      on conflict(tenant_id,order_id,event_key) do update set status='pending',attempts=0,next_attempt_at=now(),
        source_event_id=excluded.source_event_id,claim_token=null,claim_expires_at=null,sent_at=null,last_error_code=null,updated_at=now()
      where commerce_order_notifications.status in ('failed','skipped') returning id`, [tenantId, orderId, `invoice.store_email:${current.row.invoice_id}`, event.id])).rows[0];
    console.info("Commerce invoice email queued.", { tenantId, orderId, actorId, invoiceId: current.row.invoice_id, notificationId: notification.id });
    return { queued: true };
  });
}
