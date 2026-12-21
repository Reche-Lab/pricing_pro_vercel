import { z } from "zod";
import { getPool } from "@/lib/db/client";
import type { CommerceOrder } from "@/repositories/commerce";
import { studioProducts } from "@/repositories/studio";
import { requireCommerceOrderAccess } from "@/services/commerce/order-access";
import { assertCommerceProofsReady } from "@/services/commerce/order-artworks";
import { commerceFailure, commerceJson } from "@/services/commerce/http";
import { CommerceError } from "@/domain/commerce/commerce";
import { lineArtworkIds } from "@/domain/commerce/artwork-faces";
import { commercePrintExtraSources } from "@/services/artwork/print-extra-sources";
import { printExtraSourceView } from "@/services/artwork/print-extras";

export async function GET(_request: Request, { params }: { params: Promise<{ orderId: string }> }) {
  try {
    const { session } = await requireCommerceOrderAccess();
    const { orderId } = await params;
    if (!z.string().uuid().safeParse(orderId).success) throw new CommerceError("Pedido inválido.", 400);
    const pool = getPool();
    const order = (await pool.query<CommerceOrder>("select * from commerce_orders where tenant_id=$1 and id=$2 and deleted_at is null", [session.tenantId, orderId])).rows[0];
    if (!order) throw new CommerceError("Pedido não encontrado.", 404);
    if (order.payment_status !== "paid" || order.payment_environment === "test") throw new CommerceError("Os extras ficam disponíveis quando a impressão do pedido estiver liberada.", 409);
    await assertCommerceProofsReady(pool, order);
    const arts = (await pool.query("select id,storage_path from commerce_artworks where tenant_id=$1 and id=any($2::uuid[])", [session.tenantId, order.snapshot.lines.flatMap(lineArtworkIds)])).rows;
    const proofs = (await pool.query("select line_id,side,prepared_path,approved_at,production_authorized_at from commerce_artwork_proofs where tenant_id=$1 and order_id=$2", [session.tenantId, orderId])).rows;
    const sources = commercePrintExtraSources(order, arts, proofs).map(printExtraSourceView);
    return commerceJson({ sources, products: await studioProducts(session.userId, session.tenantId) });
  } catch (error) { return commerceFailure(error, "order.production_extras"); }
}
