import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentSession } from "@/lib/auth/session";
import { getArtworkProductionData } from "@/repositories/artwork-production";
import { studioProducts } from "@/repositories/studio";
import { resolveArtworkProductionQuantities } from "@/services/artwork/imposition";
import { quotePrintExtraSources } from "@/services/artwork/print-extra-sources";
import { printExtraSourceView } from "@/services/artwork/print-extras";

export async function GET(_request: Request, { params }: { params: Promise<{ quoteId: string }> }) {
  const session = await getCurrentSession();
  if (!session) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  const parsed = z.string().uuid().safeParse((await params).quoteId);
  if (!parsed.success) return NextResponse.json({ error: "Orçamento inválido." }, { status: 400 });
  try {
    const data = await getArtworkProductionData(session.userId, session.tenantId, parsed.data);
    if (!data) return NextResponse.json({ error: "Orçamento não encontrado." }, { status: 404 });
    const approved = data.artworks.filter(art => art.approval_status === "approved" && (art.prepared_data_url || art.prepared_storage_path));
    const quantities = resolveArtworkProductionQuantities(data.items, approved);
    const sources = quotePrintExtraSources(parsed.data, approved, quantities).map(printExtraSourceView);
    return NextResponse.json({ sources, products: await studioProducts(session.userId, session.tenantId) }, { headers: { "cache-control": "no-store" } });
  } catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : "Não foi possível carregar os extras." }, { status: 422 }); }
}
