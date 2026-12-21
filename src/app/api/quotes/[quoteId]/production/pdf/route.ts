import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentSession } from "@/lib/auth/session";
import { getArtworkProductionData, recordArtworkPrintJob, resolveArtworkGeometry, resolveArtworkMargins } from "@/repositories/artwork-production";
import { generatePrintPdf, resolveArtworkProductionQuantities } from "@/services/artwork/imposition";
import { resolveDrawCutLines } from "@/services/artwork/production";
import { loadArtworkDataUrl, uploadArtworkObject } from "@/services/storage/artwork-storage";
import { printExtrasSchema, emptyPrintExtras, extraPrintCount } from "@/domain/artwork/print-extras";
import { buildPrintExtras } from "@/services/artwork/print-extras";
import { quotePrintExtraSources } from "@/services/artwork/print-extra-sources";
import { studioProducts } from "@/repositories/studio";
import { checkCommerceOrigin, readCommerceBody } from "@/services/commerce/http";

export const runtime = "nodejs";

export const GET = handlePdf;
export const POST = handlePdf;
async function handlePdf(request: Request, context: { params: Promise<{ quoteId: string }> }) {
  const session = await getCurrentSession();
  if (!session) return NextResponse.json({ ok: false, error: "Não autenticado." }, { status: 401 });
  const quoteId = z.string().uuid().safeParse((await context.params).quoteId);
  if (!quoteId.success) return NextResponse.json({ ok: false, error: "Orçamento inválido." }, { status: 400 });
  try {
    if (request.method === "POST") checkCommerceOrigin(request);
    const extras = request.method === "POST" ? await readCommerceBody(request, printExtrasSchema, 64 * 1024) : emptyPrintExtras();
    const production = await getArtworkProductionData(session.userId, session.tenantId, quoteId.data);
    if (!production) return NextResponse.json({ ok: false, error: "Orçamento não encontrado." }, { status: 404 });
    const approved = production.artworks.filter((artwork) => artwork.approval_status === "approved" && (artwork.prepared_data_url || artwork.prepared_storage_path));
    const coveredItems = new Set(approved.map((artwork) => artwork.quote_item_id));
    if (production.items.some((item) => !coveredItems.has(item.id))) {
      throw new Error("Prepare e aprove uma arte para cada item do orçamento.");
    }
    const quantities = resolveArtworkProductionQuantities(production.items, approved);
    const printArtworks = await Promise.all(approved.map(async (artwork) => {
      const geometry = resolveArtworkGeometry(artwork);
      if (!geometry) throw new Error(`Defina a geometria de impressão de ${artwork.item_description}.`);
      const margins = resolveArtworkMargins(artwork, production.profile);
      return {
        id: artwork.id,
        label: artwork.artwork_name || artwork.file_name,
        quantity: quantities.get(artwork.id) ?? 0,
        geometry,
        bleedMm: margins.bleedMm,
        safeMarginMm: margins.safeMarginMm,
        preparedDataUrl: await loadArtworkDataUrl(artwork.prepared_data_url, artwork.prepared_storage_path)
      };
    }));
    const searchParams = new URL(request.url).searchParams;
    const effectiveProfile = {
      ...production.profile,
      drawCutLines: resolveDrawCutLines(production.profile.drawCutLines, searchParams.get("cutLines"))
    };
    const supplemental = extraPrintCount(extras) ? await buildPrintExtras({
      extras, originals: printArtworks, sources: quotePrintExtraSources(quoteId.data, approved, quantities),
      products: extras.gifts.length ? await studioProducts(session.userId, session.tenantId) : [], profile: effectiveProfile,
    }) : [];
    const allArtworks = [...printArtworks, ...supplemental];
    const { bytes, plan } = await generatePrintPdf(allArtworks, effectiveProfile, { separateSheets: extras.separateSheets ?? false });
    const preview = searchParams.get("preview") === "1";
    if (!preview) {
      const storagePath = await uploadArtworkObject({
        path: `${session.tenantId}/quotes/${quoteId.data}/print-jobs/producao-${Date.now()}.pdf`,
        contentType: "application/pdf",
        bytes
      });
      await recordArtworkPrintJob({
        userId: session.userId,
        tenantId: session.tenantId,
        quoteId: quoteId.data,
        pageCount: plan.pageCount,
        copyCount: plan.copyCount,
        profile: effectiveProfile,
        artworks: allArtworks.map((artwork) => ({ id: artwork.id, label: artwork.label, quantity: artwork.quantity, geometry: artwork.geometry, bleedMm: artwork.bleedMm ?? effectiveProfile.bleedMm, safeMarginMm: artwork.safeMarginMm ?? effectiveProfile.safeMarginMm })),
        extras,
        storagePath
      });
    }
    console.info("Artwork production PDF generated.", { quoteId: quoteId.data, pageCount: plan.pageCount, copyCount: plan.copyCount, drawCutLines: effectiveProfile.drawCutLines });
    return new NextResponse(Buffer.from(bytes), {
      headers: { "content-type": "application/pdf", "cache-control": "no-store", "x-content-type-options": "nosniff", "content-disposition": `${preview ? "inline" : "attachment"}; filename="producao-${quoteId.data.slice(0, 8)}.pdf"`, "x-production-pages": String(plan.pageCount), "x-production-copies": String(plan.copyCount), "x-production-cut-lines": effectiveProfile.drawCutLines ? "1" : "0" }
    });
  } catch (error) {
    console.error("Artwork production PDF failed.", { quoteId: quoteId.data, message: error instanceof Error ? error.message : "Erro desconhecido" });
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : "Não foi possível gerar o PDF." }, { status: 422 });
  }
}
