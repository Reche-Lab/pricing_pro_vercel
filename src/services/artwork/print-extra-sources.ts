import type { CommerceOrder } from "@/repositories/commerce";
import { lineArtworkFaces, artworkSideLabel } from "@/domain/commerce/artwork-faces";
import type { ArtworkProductionRow } from "@/repositories/artwork-production";
import { loadArtworkDataUrl, downloadArtworkObject } from "@/services/storage/artwork-storage";
import { CommerceError } from "@/domain/commerce/commerce";
import { printSourceRevision, type ExtraArtworkSource } from "./print-extras";

export function quotePrintExtraSources(quoteId: string, artworks: ArtworkProductionRow[], quantities: Map<string, number>): ExtraArtworkSource[] {
  return artworks.flatMap(art => {
    if (!art.prepared_data_url && !art.prepared_storage_path) return [];
    const url = `/api/quotes/${quoteId}/items/${art.quote_item_id}/artworks/${art.id}/file`;
    const revision = printSourceRevision(["final-artwork-v1", art.prepared_at, art.prepared_storage_path, art.prepared_data_url]);
    const preparedUrl = `${url}?kind=prepared&revision=${revision}`;
    return [{
      id: art.id, label: `${art.item_description} · ${art.artwork_name || art.file_name}`, quantity: quantities.get(art.id) ?? 0,
      revision,
      imageUrl: preparedUrl, preparedUrl,
      loadPrepared: () => loadArtworkDataUrl(art.prepared_data_url, art.prepared_storage_path),
    }];
  });
}
type CommercePrintArt = { id: string; storage_path: string | null };
type CommercePrintProof = { line_id: string; side: string; prepared_path: string | null; approved_at?: unknown; production_authorized_at?: unknown };
export function commercePrintExtraSources(order: CommerceOrder, artworks: CommercePrintArt[], proofs: CommercePrintProof[]): ExtraArtworkSource[] {
  return order.snapshot.lines.flatMap(line => {
    const product = order.snapshot.products.find(row => row.id === line.productId);
    if (!product?.geometry || !line.artworkId) return [];
    return lineArtworkFaces(line, product).flatMap(face => {
      const art = artworks.find(row => row.id === face.artworkId);
      const proof = proofs.find(row => row.line_id === line.id && row.side === face.side);
      if (!art || !proof?.prepared_path) return [];
      const url = `/api/commerce/admin/orders/${order.id}/files?artworkId=${art.id}&lineId=${encodeURIComponent(line.id)}&side=${face.side}`;
      const revision = printSourceRevision(["final-artwork-v1", proof.prepared_path, proof.approved_at, proof.production_authorized_at, product.geometry, product.margins]);
      const preparedUrl = `${url}&prepared=1&revision=${revision}`;
      return [{
        id: `${line.id}:${face.side}`, label: `${product.name} · ${line.artworkName || "Arte"} · ${artworkSideLabel(face.side)}`, quantity: line.quantity,
        revision,
        imageUrl: preparedUrl, preparedUrl,
        loadPrepared: async () => {
          const file = await downloadArtworkObject(proof.prepared_path!);
          if (!file) throw new CommerceError("Arte final indisponível para o brinde.", 404);
          return `data:${file.contentType};base64,${Buffer.from(file.bytes).toString("base64")}`;
        },
      }];
    });
  });
}
