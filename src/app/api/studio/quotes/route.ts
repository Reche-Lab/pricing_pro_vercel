import { NextResponse } from "next/server";
import { z } from "zod";
import {
  addQuoteItemArtwork,
  getQuoteDetail,
  listQuotes,
} from "@/repositories/quotes";
import {
  getStudioAsset,
  StudioError,
  studioProducts,
} from "@/repositories/studio";
import { studioAccess, studioFailure } from "@/services/artwork/studio-access";
import { studioRasterSize } from "@/domain/commerce/studio-background";
import { isQuoteAdministrativeEditingOpen } from "@/domain/quotes/quotes";

export async function GET(request: Request) {
  try {
    const session = await studioAccess();
    if (session instanceof Response) return session;
    const id = new URL(request.url).searchParams.get("quoteId");
    if (!id)
      return NextResponse.json(
        { quotes: await listQuotes(session.userId, session.tenantId) },
        { headers: { "cache-control": "private, no-store" } },
      );
    const detail = await getQuoteDetail(
      session.userId,
      session.tenantId,
      z.string().uuid().parse(id),
    );
    if (!detail) throw new StudioError("Orçamento não encontrado.", 404);
    const q = detail.quote;
    const locked = Boolean(
      q.external_olist_invoice_id ||
      ((q.status === "accepted" || q.public_accepted_at) &&
        !isQuoteAdministrativeEditingOpen({
          editReopenedAt: q.edit_reopened_at,
          editRelockedAt: q.edit_relocked_at,
        })),
    );
    return NextResponse.json(
      {
        quote: { id: q.id, customer_name: q.customer_name, locked },
        items: detail.items.map((item) => ({
          id: item.id,
          variantId: item.product_variant_id,
          name: item.description,
          quantity: item.quantity,
          artworks: item.artworks
            ?.filter((a) => a.is_active !== false)
            .map((a) => ({
              id: a.id,
              name: a.artwork_name || a.file_name,
              quantity: a.production_quantity,
            })),
        })),
      },
      { headers: { "cache-control": "private, no-store" } },
    );
  } catch (error) {
    return studioFailure(error);
  }
}
export async function POST(request: Request) {
  try {
    const session = await studioAccess(true);
    if (session instanceof Response) return session;
    const input = z
      .object({
        operationId: z.string().uuid(),
        assetId: z.string().uuid(),
        variantId: z.string().uuid(),
        quoteId: z.string().uuid(),
        itemId: z.string().uuid(),
        name: z.string().trim().min(1).max(120),
        parentArtworkId: z.string().uuid().nullable(),
        quantity: z.number().int().min(1).max(100000).nullable(),
      })
      .parse(await request.json());
    const products = await studioProducts(session.userId, session.tenantId);
    const product = products.find((p) => p.id === input.variantId);
    if (!product) throw new StudioError("O produto não está disponível.");
    const asset = await getStudioAsset(
      session.userId,
      session.tenantId,
      input.assetId,
    );
    const size = studioRasterSize(
      product.geometry,
      product.margins,
      "purchase",
    );
    if (asset.width !== size.width || asset.height !== size.height)
      throw new StudioError(
        "As medidas do produto mudaram ou a imagem tem outro formato. Volte à composição e gere uma nova arte.",
      );
    if (asset.file_size > 3 * 1024 * 1024)
      throw new StudioError(
        "A imagem final excede 3 MB. Simplifique o fundo antes de enviar ao orçamento.",
      );
    const artwork = await addQuoteItemArtwork(
      session.userId,
      session.tenantId,
      input.quoteId,
      input.itemId,
      {
        artworkName: input.name,
        artworkFile: {
          fileName: asset.file_name,
          mimeType: asset.mime_type,
          fileSize: asset.file_size,
          dataUrl: asset.data_url!,
        },
        sourceKind: input.parentArtworkId ? "retouch" : "upload",
        parentArtworkId: input.parentArtworkId,
        productionQuantity: input.parentArtworkId ? null : input.quantity,
        studioTransfer: {
          operationId: input.operationId,
          variantId: input.variantId,
        },
      },
    );
    return NextResponse.json({ artworkId: artwork.id, quoteId: input.quoteId });
  } catch (error) {
    if (error instanceof StudioError) return studioFailure(error);
    if (
      error instanceof Error &&
      /Orçamento|orçamento|arte original|imagens de arte|100 artes/.test(
        error.message,
      )
    )
      return NextResponse.json({ error: error.message }, { status: 409 });
    return studioFailure(error);
  }
}
