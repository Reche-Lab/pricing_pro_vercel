import { createHash } from "node:crypto";
import { z } from "zod";
import { getPool } from "@/lib/db/client";
import { CommerceError } from "@/domain/commerce/commerce";
import { lineArtworkFaces } from "@/domain/commerce/artwork-faces";
import { commerceTransaction, matchesOrderGeometryHash, type CommerceOrder } from "@/repositories/commerce";
import { commerceJson } from "./http";
import { commerceStoreUrl } from "@/domain/commerce/domains";

export const artworkReviewRequestSchema = z.object({
  action: z.enum(["request_review", "share_review", "authorize_production"]),
  proofs: z.array(z.object({ lineId: z.string().uuid(), side: z.enum(["front", "back"]), revision: z.number().int().positive() }).strict()).min(1).max(80),
  note: z.string().trim().min(10).max(500).optional(),
  editorMessage: z.string().trim().max(1500).optional(),
}).strict();
type Manifest = z.infer<typeof artworkReviewRequestSchema>["proofs"];
export type ReviewProof = {
  line_id: string; side: "front" | "back"; revision: number; prepared_path: string | null;
  crop: { geometryHash?: string } | null; reviewed_at: Date | null; published_at: Date | null; approved_at: Date | null;
  production_authorized_at?: Date | null;
};
type ReviewNotification = { status: "pending" | "sending" | "sent" | "failed" | "skipped"; sent_at: Date | null; created_at: Date };
export type CommerceArtworkReview = {
  total: number; reviewed: number; approved: number; ready: boolean; recipientEmail: string | null;
  blockedReason: string | null;
  notification: { status: ReviewNotification["status"]; sentAt: string | null; requestedAt: string } | null;
  reviewUrl?: string | null;
  released?: number;
};
function canonicalManifest(proofs: Manifest) {
  return proofs.map(proof => ({ lineId: proof.lineId.toLowerCase(), side: proof.side, revision: proof.revision })).sort((a, b) => {
    const first = `${a.lineId}:${a.side}`, second = `${b.lineId}:${b.side}`;
    return first < second ? -1 : first > second ? 1 : 0;
  });
}
export function artworkReviewBatch(order: CommerceOrder, rows: ReviewProof[]) {
  const required = order.snapshot.lines.flatMap(line => {
    const product = order.snapshot.products.find(product => product.id === line.productId);
    return product?.personalized ? lineArtworkFaces(line, product).map(face => ({
      proof: rows.find(proof => proof.line_id === line.id && proof.side === face.side), product,
    })) : [];
  });
  const valid = (entry: typeof required[number]) => Boolean(entry.product.geometry && entry.proof?.prepared_path && matchesOrderGeometryHash(entry.product, entry.proof.crop?.geometryHash));
  const reviewed = required.filter(entry => valid(entry) && (entry.proof?.reviewed_at || entry.proof?.approved_at)).length;
  const approved = required.filter(entry => valid(entry) && entry.proof?.approved_at).length;
  const released = required.filter(entry => valid(entry) && (entry.proof?.approved_at || entry.proof?.production_authorized_at)).length;
  const manifest = canonicalManifest(required.flatMap(({ proof }) => proof ? [{ lineId: proof.line_id, side: proof.side, revision: proof.revision }] : []));
  const key = `artwork.review_requested:${createHash("sha256").update(JSON.stringify(manifest)).digest("hex")}`;
  return { total: required.length, reviewed, approved, released, manifest, key, ready: required.length > 0 && reviewed === required.length && approved < required.length };
}
function blockedReason(order: CommerceOrder) {
  if (order.deleted_at || order.cancelled_at || order.payment_status === "refunded" || order.fulfillment_status !== "received") return "O pedido não permite solicitar uma nova aprovação de arte.";
  if (order.payment_environment !== "production") return "Pedido de teste: nenhum e-mail real será enviado.";
  return null;
}
export async function readArtworkReview(order: CommerceOrder, rows: ReviewProof[]): Promise<CommerceArtworkReview> {
  const batch = artworkReviewBatch(order, rows);
  const result = (await getPool().query<ReviewNotification & { email: string; slug: string }>(`select c.email::text,t.slug,n.status,n.sent_at,n.created_at
    from commerce_customers c left join commerce_order_notifications n on n.tenant_id=c.tenant_id and n.order_id=$2 and n.event_key=$3
    join tenants t on t.id=c.tenant_id
    where c.tenant_id=$1 and c.id=$4`, [order.tenant_id, order.id, batch.key, order.customer_id])).rows[0];
  const reason = blockedReason(order);
  return { total: batch.total, reviewed: batch.reviewed, approved: batch.approved, released: batch.released, ready: batch.ready && !reason,
    reviewUrl: result?.slug ? `${commerceStoreUrl(result.slug)}/pedidos/${encodeURIComponent(order.id)}?artes=aprovar#artes-do-pedido` : null,
    recipientEmail: result?.email ?? null, blockedReason: reason,
    notification: result?.status ? { status: result.status, sentAt: result.sent_at?.toISOString() ?? null, requestedAt: result.created_at.toISOString() } : null };
}

export async function readArtworkEditorMessage(order: CommerceOrder, rows: ReviewProof[]) {
  const batch = artworkReviewBatch(order, rows);
  const event = (await getPool().query(`select metadata->>'editorMessage' as message from commerce_order_events
    where tenant_id=$1 and order_id=$2 and type in ('artwork.review_requested','artwork.review_link_shared')
      and metadata ? 'editorMessage' and metadata->'proofs'=$3::jsonb
    order by created_at desc,id desc limit 1`, [order.tenant_id, order.id, JSON.stringify(batch.manifest)])).rows[0];
  const message = artworkReviewRequestSchema.shape.editorMessage.safeParse(event?.message ?? undefined);
  return message.success ? message.data || null : null;
}

export async function requestArtworkReview(order: CommerceOrder, actorId: string, manifest: Manifest, action: "request_review" | "share_review" | "authorize_production" = "request_review", note?: string, editorMessage?: string) {
  const message = artworkReviewRequestSchema.shape.editorMessage.parse(editorMessage) || null;
  const result = await commerceTransaction(async client => {
    const locked = (await client.query<CommerceOrder>("select * from commerce_orders where tenant_id=$1 and id=$2 for update", [order.tenant_id, order.id])).rows[0];
    if (!locked) throw new CommerceError("Pedido não encontrado.", 404);
    const reason = blockedReason(locked);
    if (reason) throw new CommerceError(reason, 409);
    const proofs = (await client.query<ReviewProof>("select * from commerce_artwork_proofs where tenant_id=$1 and order_id=$2 for update", [order.tenant_id, order.id])).rows;
    const batch = artworkReviewBatch(locked, proofs);
    if (JSON.stringify(canonicalManifest(manifest)) !== JSON.stringify(batch.manifest)) throw new CommerceError("As artes mudaram. Atualize o pedido e confira as versões antes de enviar o convite.", 409);
    if (action === "authorize_production") {
      if (locked.payment_status !== "paid" || locked.payment_environment !== "production") throw new CommerceError("Confirme o pagamento antes de liberar a produção.", 409);
      if (!note || note.trim().length < 10) throw new CommerceError("Registre o motivo da liberação interna (mínimo de 10 caracteres).", 400);
      if (!batch.total || batch.reviewed !== batch.total) throw new CommerceError("Prepare e conclua a revisão interna de todas as faces antes de liberar a produção.", 409);
      await client.query(`update commerce_artwork_proofs set production_authorized_at=case when approved_at is null then now() else production_authorized_at end,
        production_authorized_by=case when approved_at is null then $3::uuid else production_authorized_by end,
        production_authorization_note=case when approved_at is null then $4 else production_authorization_note end,
        published_at=coalesce(published_at,now()),updated_at=now() where tenant_id=$1 and order_id=$2`, [order.tenant_id, order.id, actorId, note.trim()]);
      await client.query("update commerce_orders set fulfillment_status='production',updated_at=now() where tenant_id=$1 and id=$2", [order.tenant_id, order.id]);
      await client.query("insert into commerce_order_events(tenant_id,order_id,type,metadata) values($1,$2,'artwork.production_authorized',$3),($1,$2,'production',$3)", [order.tenant_id, order.id, JSON.stringify({ actorId, note: note.trim(), proofs: batch.manifest, approvalSource: "staff" })]);
      await client.query("update commerce_order_notifications set status='skipped',last_error_code='production_authorized_internally',updated_at=now() where tenant_id=$1 and order_id=$2 and event_type='artwork.review_requested' and status in ('pending','failed')", [order.tenant_id, order.id]);
      return { alreadyRequested: false, status: "production" };
    }
    if (action === "share_review") {
      if (!batch.total || batch.reviewed !== batch.total) throw new CommerceError("Conclua a revisão de todas as artes antes de compartilhar o link de aprovação.", 409);
      await client.query("update commerce_artwork_proofs set published_at=coalesce(published_at,now()),updated_at=now() where tenant_id=$1 and order_id=$2", [order.tenant_id, order.id]);
      await client.query("insert into commerce_order_events(tenant_id,order_id,type,metadata) values($1,$2,'artwork.review_link_shared',$3)", [order.tenant_id, order.id, JSON.stringify({ actorId, proofs: batch.manifest, editorMessage: message })]);
      return { alreadyRequested: false, status: "shared" };
    }
    if (!batch.ready) throw new CommerceError(batch.approved === batch.total && batch.total ? "O cliente já aprovou todas as artes." : "Revise e conclua todas as artes, incluindo frente e verso, antes de solicitar a aprovação do cliente.", 409);
    const customer = (await client.query("select email::text from commerce_customers where tenant_id=$1 and id=$2", [order.tenant_id, locked.customer_id])).rows[0];
    if (!z.string().email().safeParse(customer?.email).success) throw new CommerceError("O cliente precisa ter um e-mail válido na conta da loja.", 409);
    const existing = (await client.query<ReviewNotification>("select status,sent_at,created_at from commerce_order_notifications where tenant_id=$1 and order_id=$2 and event_key=$3 for update", [order.tenant_id, order.id, batch.key])).rows[0];
    if (existing && ["pending", "sending", "sent"].includes(existing.status)) return { alreadyRequested: true, status: existing.status };
    await client.query("update commerce_artwork_proofs set reviewed_at=coalesce(reviewed_at,approved_at),published_at=coalesce(published_at,now()),updated_at=now() where tenant_id=$1 and order_id=$2", [order.tenant_id, order.id]);
    const event = (await client.query("insert into commerce_order_events(tenant_id,order_id,type,metadata) values($1,$2,'artwork.review_requested',$3) returning id", [order.tenant_id, order.id, JSON.stringify({ actorId, proofs: batch.manifest, batchKey: batch.key.split(":")[1], editorMessage: message })])).rows[0];
    if (existing) {
      await client.query(`update commerce_order_notifications set status='pending',attempts=0,next_attempt_at=now(),
        source_event_id=$4::uuid,claim_token=null,claim_expires_at=null,sent_at=null,last_error_code=null,updated_at=now() where tenant_id=$1 and order_id=$2 and event_key=$3`, [order.tenant_id, order.id, batch.key, event.id]);
    } else {
      const queued = await client.query("select id from commerce_order_notifications where tenant_id=$1 and order_id=$2 and event_key=$3", [order.tenant_id, order.id, batch.key]);
      if (!queued.rowCount) throw new CommerceError("Não foi possível registrar o convite na fila de e-mails. Verifique as migrations da plataforma antes de tentar novamente.", 503);
    }
    return { alreadyRequested: false, status: "pending" };
  });
  console.info("Commerce artwork review requested.", { tenantId: order.tenant_id, orderId: order.id, proofCount: manifest.length, ...result });
  return commerceJson({ ok: true, ...result });
}
