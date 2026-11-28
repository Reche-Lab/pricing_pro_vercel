import type { CartLine } from "./schemas";
import type { CommerceArtworkOptions } from "./artwork-options";
import { lineArtworkFaces, artworkSideLabel } from "./artwork-faces";

export function pendingCartArtworks(lines: CartLine[], products: { id: string; personalized: boolean; name: string; artworkOptions?: CommerceArtworkOptions }[], artworks: { id: string; approved_at: unknown; crop?: unknown }[]) {
  return lines.flatMap(line => {
    const product = products.find(product => product.id === line.productId);
    if (!product?.personalized) return [];
    return lineArtworkFaces(line, product).flatMap(face => {
      const artwork = artworks.find(art => art.id === face.artworkId);
      const reason = !artwork ? "Enviar arte" : line.preparation !== "team" && (!artwork.approved_at || !artwork.crop) ? "Enquadrar e aprovar arte" : null;
      return reason ? [{ lineId: line.id, name: product.name, artworkName: line.artworkName, reason: product.artworkOptions?.doubleSided ? `${reason} · ${artworkSideLabel(face.side)}` : reason }] : [];
    });
  });
}
