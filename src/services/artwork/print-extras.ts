import { createHash } from "node:crypto";
import { CommerceError } from "@/domain/commerce/commerce";
import { printExtrasSchema, type PrintExtras, type PrintExtraSource } from "@/domain/artwork/print-extras";
import type { StudioProduct } from "@/domain/artwork/creation-studio";
import type { PrintArtwork } from "./imposition";
import { createImpositionPlan } from "./imposition";
import { prepareArtwork, type ArtworkProductionProfile } from "./production";

export type ExtraArtworkSource = PrintExtraSource & { loadPrepared: () => Promise<string> };
export function printExtraSourceView(source: ExtraArtworkSource): PrintExtraSource {
  return { id: source.id, revision: source.revision, label: source.label, quantity: source.quantity, imageUrl: source.imageUrl, preparedUrl: source.preparedUrl };
}
export function printSourceRevision(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 24);
}

// This only creates supplemental PDF inputs. Never save these to order lines or approved artwork.
export async function buildPrintExtras(input: {
  extras: PrintExtras; sources: ExtraArtworkSource[]; products: StudioProduct[];
  originals: PrintArtwork[]; profile: ArtworkProductionProfile;
}): Promise<PrintArtwork[]> {
  const parsed = printExtrasSchema.safeParse(input.extras);
  if (!parsed.success) throw new CommerceError(parsed.error.issues[0]?.message ?? "Confira os extras de impressão.", 400);
  const source = (reference: { sourceId: string; revision: string }) => {
    const found = input.sources.find(row => row.id === reference.sourceId);
    if (!found || found.revision !== reference.revision)
      throw new CommerceError("Uma arte selecionada mudou ou não está mais liberada. Atualize as opções de impressão e confira os extras.", 409);
    return found;
  };
  const supplemental: PrintArtwork[] = [];
  for (const reserve of parsed.data.reserves) {
    const selected = source(reserve);
    const original = input.originals.find(row => row.id === selected.id);
    if (!original) throw new CommerceError("Arte de segurança indisponível.", 409);
    supplemental.push({ ...original, kind: "reserve", id: `reserve:${original.id}`, label: `RESERVA · ${original.label}`, quantity: reserve.quantity });
  }
  const pending: Array<{ face: PrintExtras["gifts"][number]["front"]; source: ExtraArtworkSource; artwork: PrintArtwork }> = [];
  for (const [index, gift] of parsed.data.gifts.entries()) {
    const product = input.products.find(row => row.id === gift.productId);
    if (!product) throw new CommerceError("Produto do brinde indisponível. Selecione um produto ativo com geometria de impressão.", 409);
    if (Boolean(product.doubleSided) !== Boolean(gift.back))
      throw new CommerceError("Confira as faces do brinde: produtos de duas faces precisam de frente e verso.", 400);
    for (const side of ["front", "back"] as const) {
      const face = gift[side];
      if (!face) continue;
      const selected = source(face);
      const artwork: PrintArtwork = {
        kind: "gift",
        id: `gift:${index}:${side}`, label: `BRINDE · ${product.name} · ${side === "front" ? "Frente" : "Verso"} · ${selected.label}`,
        quantity: gift.quantity, geometry: product.geometry, ...product.margins, preparedDataUrl: "",
      };
      supplemental.push(artwork); pending.push({ face, source: selected, artwork });
    }
  }
  // Reject oversized products before loading or rasterizing their source images.
  createImpositionPlan(supplemental, input.profile);
  for (const row of pending) {
    const prepared = await prepareArtwork({
      dataUrl: await row.source.loadPrepared(), geometry: row.artwork.geometry,
      bleedMm: row.artwork.bleedMm ?? input.profile.bleedMm,
      safeMarginMm: row.artwork.safeMarginMm ?? input.profile.safeMarginMm,
      dpi: input.profile.dpi, ...row.face.frame,
    });
    row.artwork.preparedDataUrl = prepared.dataUrl;
  }
  return supplemental;
}
