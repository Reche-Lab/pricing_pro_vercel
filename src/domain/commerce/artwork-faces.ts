import type { CartLine } from "./schemas";
import type { CommerceArtworkOptions } from "./artwork-options";

export type ArtworkSide = "front" | "back";
export const artworkSideLabel = (side: ArtworkSide) => side === "front" ? "Frente" : "Verso";
export function lineArtworkFaces(line: Pick<CartLine, "artworkId" | "backArtworkId">, product: { artworkOptions?: CommerceArtworkOptions }) {
  const front = { side: "front" as const, artworkId: line.artworkId };
  return product.artworkOptions?.doubleSided ? [front, { side: "back" as const, artworkId: line.backArtworkId || line.artworkId }] : [front];
}
export function lineArtworkIds(line: Pick<CartLine, "artworkId" | "backArtworkId">) {
  return [...new Set([line.artworkId, line.backArtworkId].filter((id): id is string => Boolean(id)))];
}
export function withBackArtwork(line: CartLine, artworkId: string | null): CartLine {
  return { ...line, artworkId: line.artworkId || artworkId, backArtworkId: artworkId };
}
