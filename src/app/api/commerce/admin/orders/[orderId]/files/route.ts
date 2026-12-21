import { z } from "zod";
import { getPool, withTenantContext } from "@/lib/db/client";
import type { CommerceOrder } from "@/repositories/commerce";
import {
  commerceFailure,
  checkCommerceOrigin, readCommerceBody,
} from "@/services/commerce/http";
import { CommerceError } from "@/domain/commerce/commerce";
import { downloadArtworkObject } from "@/services/storage/artwork-storage";
import {
  generatePrintPdf,
  type PrintArtwork,
} from "@/services/artwork/imposition";
import { getArtworkProductionProfile } from "@/repositories/artwork-production";
import { assertCommerceProofsReady } from "@/services/commerce/order-artworks";
import { requireCommerceOrderAccess } from "@/services/commerce/order-access";
import { lineArtworkFaces, lineArtworkIds, artworkSideLabel } from "@/domain/commerce/artwork-faces";
import { productionPrintOptions } from "@/domain/commerce/production-print";
import { decorateCommerceProductionPdf } from "@/services/pdf/commerce-production-pdf";
import { getAdditionalDelivery } from "@/repositories/commerce-additional-delivery";
import { getOrderShipment } from "@/repositories/commerce-shipping";
import { readArtworkEditorMessage } from "@/services/commerce/order-artwork-review";
import { printExtrasSchema, emptyPrintExtras, extraPrintCount } from "@/domain/artwork/print-extras";
import { buildPrintExtras } from "@/services/artwork/print-extras";
import { commercePrintExtraSources } from "@/services/artwork/print-extra-sources";
import { studioProducts } from "@/repositories/studio";
export const GET = handleFiles;
export const POST = handleFiles;
async function handleFiles(
  request: Request,
  { params }: { params: Promise<{ orderId: string }> },
) {
  try {
    const { session } = await requireCommerceOrderAccess();
    if (request.method === "POST") checkCommerceOrigin(request);
    const extras = request.method === "POST" ? await readCommerceBody(request, printExtrasSchema, 64 * 1024) : emptyPrintExtras();
    const { orderId } = await params;
    if (!z.string().uuid().safeParse(orderId).success)
      throw new CommerceError("Pedido não encontrado.", 404);
    const order = (
      await getPool().query<CommerceOrder>(
        "select * from commerce_orders where tenant_id=$1 and id=$2 and deleted_at is null",
        [session.tenantId, orderId],
      )
    ).rows[0];
    if (!order) throw new CommerceError("Pedido não encontrado.", 404);
    const query = new URL(request.url).searchParams;
    const pdf = query.get("pdf") === "1";
    if (pdf && order.payment_environment === "test") throw new CommerceError("O PDF de produção não é liberado para pedidos de teste.", 409);
    const ids = order.snapshot.lines.flatMap(lineArtworkIds);
    if (!pdf && !ids.includes(query.get("artworkId") ?? ""))
      throw new CommerceError("Arte não encontrada.", 404);
    const rows = (
      await getPool().query(
        "select id,storage_path,prepared_path from commerce_artworks where tenant_id=$1 and id=any($2::uuid[])",
        [session.tenantId, ids],
      )
    ).rows;
    const proofs = (await getPool().query("select * from commerce_artwork_proofs where tenant_id=$1 and order_id=$2", [session.tenantId, order.id])).rows;
    if (!pdf) {
      const art = rows.find((a) => a.id === query.get("artworkId"));
      if (!art) throw new CommerceError("Arte não encontrada.", 404);
      const path = query.get("prepared") === "1" ? proofs.find(p => p.artwork_id === art.id && (!query.get("lineId") || p.line_id === query.get("lineId")) && p.side === (query.get("side") ?? "front"))?.prepared_path : art.storage_path;
      if (!path) throw new CommerceError("A arte ainda está aguardando preparação.", 409);
      const file = await downloadArtworkObject(path);
      if (!file) throw new CommerceError("Arquivo indisponível.", 404);
      return new Response(Buffer.from(file.bytes), {
        headers: {
          "content-type": file.contentType,
          "content-disposition": `attachment; filename="arte-${art.id}.${file.contentType === "image/png" ? "png" : "webp"}"`,
          "cache-control": "no-store",
        },
      });
    }
    if (order.payment_status !== "paid")
      throw new CommerceError(
        "A produção aguarda a confirmação de pagamento.",
        409,
      );
    await assertCommerceProofsReady(getPool(), order);
    if (order.snapshot.lines.reduce((sum, l) => sum + l.quantity, 0) > 1000)
      throw new CommerceError(
        "O PDF síncrono do piloto permite até 1.000 unidades. Baixe as artes individuais para pedidos maiores.",
        409,
      );
    const artworks: PrintArtwork[] = [];
    for (const line of order.snapshot.lines) {
      if (!line.artworkId) continue;
      const product = order.snapshot.products.find(
        (p) => p.id === line.productId,
      );
      if (!product?.geometry) throw new CommerceError("Geometria de produção indisponível.", 409);
      for (const face of lineArtworkFaces(line, product)) {
        const art = rows.find((a) => a.id === face.artworkId);
        const preparedPath = proofs.find(p => p.line_id === line.id && p.side === face.side)?.prepared_path;
        if (!art || !preparedPath)
          throw new CommerceError("Arte de produção indisponível.", 409);
        const file = await downloadArtworkObject(preparedPath);
        if (!file) throw new CommerceError("Arquivo indisponível.", 404);
        artworks.push({
          id: `${line.id}:${face.side}`,
          label: `${product.name}${line.artworkName ? ` · ${line.artworkName}` : ""} · ${artworkSideLabel(face.side)}`,
          quantity: line.quantity,
          geometry: product.geometry,
          ...product.margins,
          preparedDataUrl: `data:${file.contentType};base64,${Buffer.from(file.bytes).toString("base64")}`,
        });
      }
    }
    const profile = await getArtworkProductionProfile(
      session.userId,
      session.tenantId,
    );
    const effectiveProfile = {
      ...profile,
      drawCutLines: query.get("cutLines") !== "0",
    };
    const supplemental = extraPrintCount(extras) ? await buildPrintExtras({
      extras, originals: artworks, sources: commercePrintExtraSources(order, rows, proofs),
      products: extras.gifts.length ? await studioProducts(session.userId, session.tenantId) : [], profile: effectiveProfile,
    }) : [];
    const allArtworks = [...artworks, ...supplemental];
    const result = await generatePrintPdf(allArtworks, effectiveProfile, { separateSheets: extras.separateSheets ?? false });
    const options = productionPrintOptions(query);
    let sheetData: Pick<Parameters<typeof decorateCommerceProductionPdf>[0], "store" | "adjustment" | "trackingCodes" | "editorMessage"> = {};
    if (options.orderSheet) {
      const brand = (await getPool().query(`select coalesce(nullif(s.settings->>'name',''),t.name) as name,
        coalesce(nullif(s.settings->>'logoUrl',''),t.logo_url) as "logoUrl"
        from tenants t left join commerce_stores s on s.tenant_id=t.id where t.id=$1`, [session.tenantId])).rows[0];
      const adjustment = await getAdditionalDelivery(session.tenantId, orderId);
      const shipment = await getOrderShipment(session.tenantId, orderId);
      const trackingCodes = [...new Set([...(shipment?.parcels ?? []).map(parcel => parcel.tracking_code), shipment?.tracking_code].filter((code): code is string => Boolean(code)))];
      sheetData = { store: brand, adjustment, trackingCodes, editorMessage: await readArtworkEditorMessage(order, proofs) };
    }
    const bytes = await decorateCommerceProductionPdf({ bytes: result.bytes, plan: result.plan, artworks: allArtworks, order, options, ...sheetData });
    if (supplemental.length && query.get("download") === "1") await withTenantContext(session.userId, session.tenantId, async client => {
      await client.query(`insert into audit_logs (tenant_id,actor_user_id,action,entity_type,entity_id,metadata)
        values ($1,$2,'commerce.production_extras.print','commerce_order',$3,$4::jsonb)`,
        [session.tenantId, session.userId, orderId, JSON.stringify({ extras, supplemental: supplemental.map(row => ({ id: row.id, label: row.label, quantity: row.quantity, geometry: row.geometry })), pageCount: result.plan.pageCount, copyCount: result.plan.copyCount })]);
    });
    console.info("Commerce production PDF generated.", { tenantId: session.tenantId, orderId, actorId: session.userId, artworkCount: allArtworks.length, extraPrints: extraPrintCount(extras), bytes: bytes.length, cutLines: query.get("cutLines") !== "0", ...options });
    return new Response(Buffer.from(bytes), {
      headers: {
        "content-type": "application/pdf",
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
        "x-production-pages": String(result.plan.pageCount),
        "x-production-copies": String(result.plan.copyCount),
        "content-disposition": `${query.get("download") === "1" ? "attachment" : "inline"}; filename="producao-${orderId}.pdf"`,
      },
    });
  } catch (error) {
    return commerceFailure(error, "order.files");
  }
}
