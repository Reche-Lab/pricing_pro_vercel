import { z } from "zod";
import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { getPool } from "@/lib/db/client";
import { CommerceError } from "@/domain/commerce/commerce";
import { commerceTransaction, geometryHash, matchesOrderGeometryHash, publicCommerceProduct, type CommerceOrder } from "@/repositories/commerce";
import { normalizePublicArtworkUpload } from "@/services/artwork/public-upload";
import { prepareArtwork } from "@/services/artwork/production";
import { uploadArtworkObject, deleteArtworkObject, downloadArtworkObject } from "@/services/storage/artwork-storage";
import { commerceJson, readCommerceBody } from "./http";
import { artworkBackgroundColorSchema, type ArtworkFrame } from "@/domain/artwork/framing";
import { lineArtworkFaces, artworkSideLabel, type ArtworkSide } from "@/domain/commerce/artwork-faces";
import { artworkReviewRequestSchema, readArtworkEditorMessage, readArtworkReview, requestArtworkReview } from "./order-artwork-review";

export const proofBodySchema = z.object({
  action: z.enum(["source", "prepare", "publish", "approve", "reopen"]), lineId: z.string().uuid(), revision: z.number().int().positive(),
  side: z.enum(["front", "back"]).default("front"),
  note: z.string().trim().min(5).max(500).optional(),
  fileName: z.string().max(180).optional(), mimeType: z.enum(["image/png", "image/jpeg", "image/webp"]).optional(),
  fileSize: z.number().int().positive().max(3145728).optional(), dataUrl: z.string().max(4200000).optional(),
  scale: z.number().min(0.1).max(5).optional(), offsetX: z.number().min(-1).max(1).optional(), offsetY: z.number().min(-1).max(1).optional(), rotationDegrees: z.number().min(-180).max(180).optional(),
  backgroundColor: artworkBackgroundColorSchema,
  confirmApprovedChange: z.boolean().optional(),
}).strict();
export type CommerceProofChange = { action: string; revision: number; actorId: string; actorName: string; note: string; changedAt: string; previouslyApproved: boolean };
export type CommerceProofView = { lineId: string; side?: ArtworkSide; productionNotes?: string; artworkId?: string; revision: number; reviewedAt?: string | null; approvedAt: string | null; productionAuthorizedAt?: string | null; prepared: boolean; crop: ArtworkFrame | null; artworkName: string; quantity: number; changes?: CommerceProofChange[]; product: ReturnType<typeof publicCommerceProduct> };

export async function authorizedCommerceOrder(tenantId: string, orderId: string, customerId: string | null) {
  if (!z.string().uuid().safeParse(orderId).success) throw new CommerceError("Pedido não encontrado.", 404);
  const result = await getPool().query<CommerceOrder>("select * from commerce_orders where tenant_id=$1 and id=$2 and ($3::uuid is null or customer_id=$3::uuid) and ($3::uuid is not null or deleted_at is null)", [tenantId, orderId, customerId]);
  if (!result.rows[0]) throw new CommerceError("Pedido não encontrado.", 404);
  return result.rows[0];
}

export async function readCommerceProofs(request: Request, order: CommerceOrder, admin = false, canEdit = true, canRelease = false, canOverrideApproval = false) {
  const rows = (await getPool().query("select * from commerce_artwork_proofs where tenant_id=$1 and order_id=$2", [order.tenant_id, order.id])).rows;
  const query = new URL(request.url).searchParams;
  if (query.has("asset")) {
    const proof = rows.find(p => p.line_id === query.get("lineId") && p.side === (query.get("side") ?? "front"));
    if (!proof || !["source", "prepared"].includes(query.get("asset") ?? "")) throw new CommerceError("Arte não encontrada.", 404);
    if (!admin && !proof.published_at) throw new CommerceError("A prova ainda está em preparação.", 409);
    const path = query.get("asset") === "source" ? proof.source_path : proof.prepared_path;
    if (!path) throw new CommerceError("A equipe ainda está preparando esta arte.", 409);
    const file = await downloadArtworkObject(path);
    if (!file) throw new CommerceError("Arquivo indisponível.", 404);
    return new Response(Buffer.from(file.bytes), { headers: { "content-type": file.contentType, "cache-control": "private, no-store", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'" } });
  }
  const changes = admin ? (await getPool().query(`select e.metadata,e.created_at,u.name as actor_name from commerce_order_events e
    left join app_users u on u.id::text=e.metadata->>'actorId'
    where e.tenant_id=$1 and e.order_id=$2 and e.type in ('artwork.source','artwork.prepare','artwork.reopen')
    order by e.created_at desc,e.id desc limit 400`, [order.tenant_id, order.id])).rows : [];
  const proofs: CommerceProofView[] = [];
  for (const line of order.snapshot.lines) {
    const product = order.snapshot.products.find(p => p.id === line.productId);
    if (!product) continue;
    for (const face of lineArtworkFaces(line, product)) {
      const proof = rows.find(p => p.line_id === line.id && p.side === face.side);
      if (!proof) continue;
      proofs.push({ lineId: line.id, side: face.side, productionNotes: line.productionNotes, artworkId: proof.artwork_id, revision: proof.revision, reviewedAt: proof.reviewed_at?.toISOString() ?? null, approvedAt: proof.approved_at?.toISOString() ?? null, productionAuthorizedAt: proof.production_authorized_at?.toISOString() ?? null, prepared: Boolean(proof.prepared_path && (admin || proof.published_at)), crop: proof.crop, artworkName: line.artworkName, quantity: line.quantity, product: publicCommerceProduct(product), ...(admin ? { changes: changes.filter(event => event.metadata.lineId === line.id && (event.metadata.side ?? 'front') === face.side).slice(0, 10).map(event => ({ action: event.metadata.action ?? 'adjust', revision: event.metadata.revision, actorId: event.metadata.actorId, actorName: event.metadata.actorName ?? event.actor_name ?? 'Usuário interno', note: event.metadata.note, changedAt: event.created_at.toISOString(), previouslyApproved: Boolean(event.metadata.previouslyApproved) })) } : {}) });
    }
  }
  return commerceJson({ proofs, editorMessage: await readArtworkEditorMessage(order, rows), ...(admin ? { canOverrideApproval: canEdit && canOverrideApproval, review: await readArtworkReview(order, rows), canRelease: canRelease && order.payment_status === "paid" && order.payment_environment === "production" } : {}), editable: canEdit && !order.deleted_at && !order.cancelled_at && order.fulfillment_status === "received" && order.payment_status !== "refunded" });
}

export async function mutateCommerceProof(request: Request, order: CommerceOrder, actorId: string | null, canRelease = false, canOverrideApproval = false) {
  const input = await readCommerceBody(request, z.union([proofBodySchema, artworkReviewRequestSchema]), 4300000);
  if (!actorId && input.action !== "approve") throw new CommerceError("A preparação desta prova é feita pela equipe.", 403);
  if (actorId && input.action === "approve") throw new CommerceError("A aprovação final deve ser realizada pelo cliente na conta da loja.", 403);
  if ("proofs" in input) {
    if (input.action === "authorize_production" && !canRelease) throw new CommerceError("Seu perfil não pode liberar a produção sem a aprovação do cliente.", 403);
    return requestArtworkReview(order, actorId!, input.proofs, input.action, input.note, input.editorMessage);
  }
  if (actorId && !input.note) throw new CommerceError("Informe o motivo ou orientação deste ajuste.");
  const current = (await getPool().query("select * from commerce_artwork_proofs where tenant_id=$1 and order_id=$2 and line_id=$3 and side=$4", [order.tenant_id, order.id, input.lineId, input.side])).rows[0];
  const line = order.snapshot.lines.find(l => l.id === input.lineId);
  const product = order.snapshot.products.find(p => p.id === line?.productId);
  if (!current || !product?.geometry) throw new CommerceError("Arte não encontrada neste pedido.", 404);
  function checkApprovedChange(proof: typeof current, change: z.infer<typeof proofBodySchema>) {
    const protectedProof = Boolean(proof.approved_at || proof.production_authorized_at);
    if (change.action === 'reopen' || protectedProof && ['source', 'prepare'].includes(change.action)) {
      if (!actorId || !canOverrideApproval) throw new CommerceError("Somente um administrador pode alterar uma arte já aprovada.", 403);
      if (!change.confirmApprovedChange || !change.note || change.note.trim().length < 10) throw new CommerceError("Confirme a alteração da arte aprovada e informe o motivo (mínimo de 10 caracteres).", 400);
      if (change.action === 'reopen' && !protectedProof) throw new CommerceError("Esta arte já está aberta para edição. Atualize o pedido.", 409);
    }
  }
  checkApprovedChange(current, input);
  let uploaded: string | null = null;
  try {
    let crop = current.crop;
    if (input.action === "source") {
      if (!input.fileName || !input.mimeType || !input.fileSize || !input.dataUrl) throw new CommerceError("Envie uma imagem válida.");
      const file = await normalizePublicArtworkUpload({ dataUrl: input.dataUrl, declaredMimeType: input.mimeType, declaredSize: input.fileSize, originalFileName: input.fileName });
      uploaded = await uploadArtworkObject({ path: `${order.tenant_id}/commerce/proofs/${order.id}/${randomUUID()}.webp`, contentType: file.contentType, bytes: file.bytes });
    } else if (input.action === "prepare") {
      const file = await downloadArtworkObject(current.source_path);
      if (!file) throw new CommerceError("Original indisponível.", 404);
      crop = { scale: input.scale ?? 1, offsetX: input.offsetX ?? 0, offsetY: input.offsetY ?? 0, rotationDegrees: input.rotationDegrees ?? 0, backgroundColor: input.backgroundColor ?? null, geometryHash: geometryHash(product) };
      const prepared = await prepareArtwork({ dataUrl: `data:${file.contentType};base64,${Buffer.from(file.bytes).toString("base64")}`, geometry: product.geometry, ...product.margins, ...crop, dpi: 300 });
      uploaded = await uploadArtworkObject({ path: `${order.tenant_id}/commerce/proofs/${order.id}/${randomUUID()}.png`, contentType: "image/png", bytes: Buffer.from(prepared.dataUrl.split(",")[1], "base64") });
    }
    if (["source", "prepare"].includes(input.action) && !uploaded) throw new CommerceError("Armazenamento indisponível.", 503);
    const revision = await commerceTransaction(async client => {
      const lockedOrder = (await client.query("select payment_status,fulfillment_status,deleted_at,cancelled_at from commerce_orders where tenant_id=$1 and id=$2 for update", [order.tenant_id, order.id])).rows[0];
      if (!lockedOrder || lockedOrder.deleted_at || lockedOrder.cancelled_at || lockedOrder.fulfillment_status !== "received" || lockedOrder.payment_status === "refunded") throw new CommerceError("Este pedido não permite mais alterações de arte.", 409);
      const proof = (await client.query("select * from commerce_artwork_proofs where tenant_id=$1 and order_id=$2 and line_id=$3 and side=$4 for update", [order.tenant_id, order.id, input.lineId, input.side])).rows[0];
      if (!proof || proof.revision !== input.revision || proof.revision !== current.revision) throw new CommerceError("A prova mudou. Atualize e revise a versão mais recente.", 409);
      checkApprovedChange(proof, input);
      if (input.action === "approve" || input.action === "publish") {
        if (!proof.prepared_path || !matchesOrderGeometryHash(product, proof.crop?.geometryHash) || input.action === "approve" && !proof.published_at) throw new CommerceError("Aguarde a preparação e publicação da prova.", 409);
        if (input.action === "approve" && proof.approved_at) return proof.revision;
        await client.query(input.action === "approve" ? "update commerce_artwork_proofs set approved_at=now(),updated_at=now() where tenant_id=$1 and order_id=$2 and line_id=$3 and side=$4" : "update commerce_artwork_proofs set reviewed_at=now(),updated_at=now() where tenant_id=$1 and order_id=$2 and line_id=$3 and side=$4", [order.tenant_id, order.id, input.lineId, input.side]);
      } else {
        await client.query(`update commerce_artwork_proofs set source_path=case when $4::boolean then $5 else source_path end,
          prepared_path=case when $4::boolean then null else coalesce($5,prepared_path) end,crop=$6,approved_at=null,production_authorized_at=null,production_authorized_by=null,production_authorization_note=null,reviewed_at=null,published_at=null,revision=revision+1,prepared_by=$7::uuid,updated_at=now()
          where tenant_id=$1 and order_id=$2 and line_id=$3 and side=$8`, [order.tenant_id, order.id, input.lineId, input.action === "source", uploaded, input.action === "source" ? null : JSON.stringify(crop), actorId, input.side]);
        await client.query("update commerce_artwork_proofs set published_at=null where tenant_id=$1 and order_id=$2 and approved_at is null", [order.tenant_id, order.id]);
        await client.query("update commerce_order_notifications set status='skipped',last_error_code='artwork_revision_changed',updated_at=now() where tenant_id=$1 and order_id=$2 and event_type='artwork.review_requested' and status in ('pending','failed')", [order.tenant_id, order.id]);
      }
      const revision = ["approve", "publish"].includes(input.action) ? proof.revision : proof.revision + 1;
      const actor = actorId ? (await client.query('select name from app_users where id=$1', [actorId])).rows[0] : null;
      const metadata = { lineId: input.lineId, side: input.side, action: input.action, revision, previousRevision: proof.revision, actorId, actorName: actor?.name, note: input.note ?? "Cliente aprovou a prova.", previouslyApproved: Boolean(proof.approved_at), ...(!['approve', 'publish'].includes(input.action) ? { previous: { sourcePath: proof.source_path, preparedPath: proof.prepared_path, crop: proof.crop, approvedAt: proof.approved_at, productionAuthorizedAt: proof.production_authorized_at } } : {}) };
      await client.query("insert into commerce_order_events(tenant_id,order_id,type,metadata) values($1,$2,$3,$4)", [order.tenant_id, order.id, input.action === "publish" ? "artwork.reviewed" : `artwork.${input.action}`, JSON.stringify(metadata)]);
      if (actorId && !['approve', 'publish'].includes(input.action)) await client.query("insert into audit_logs(tenant_id,actor_user_id,action,entity_type,entity_id,metadata) values($1,$2,$3,'commerce_order',$4,$5)", [order.tenant_id, actorId, `commerce.artwork.${input.action}`, order.id, JSON.stringify({ lineId: input.lineId, side: input.side, revision, previousRevision: proof.revision, note: input.note, previouslyApproved: Boolean(proof.approved_at) })]);
      return revision;
    });
    uploaded = null;
    return commerceJson({ ok: true, revision });
  } finally { if (uploaded) await deleteArtworkObject(uploaded); }
}

export async function assertCommerceProofsReady(client: Pick<PoolClient, "query">, order: CommerceOrder) {
  const lines = order.snapshot.lines.filter(line => order.snapshot.products.find(p => p.id === line.productId)?.personalized);
  if (!lines.length) return;
  const proofs = (await client.query("select line_id,side,prepared_path,approved_at,production_authorized_at,crop from commerce_artwork_proofs where tenant_id=$1 and order_id=$2", [order.tenant_id, order.id])).rows;
  for (const line of lines) {
    const product = order.snapshot.products.find(p => p.id === line.productId)!;
    for (const face of lineArtworkFaces(line, product))
      if (!proofs.some(p => p.line_id === line.id && (p.side ?? "front") === face.side && p.prepared_path && (p.approved_at || p.production_authorized_at) && matchesOrderGeometryHash(product, p.crop?.geometryHash))) throw new CommerceError(`A produção aguarda a preparação e aprovação do cliente ou liberação interna de todas as artes (${artworkSideLabel(face.side)}).`, 409);
  }
}
