import { listInlineQuoteArtworks, moveArtworkToStorage } from "@/repositories/artwork-production";
import { artworkStorageConfigured, decodeDataUrl, uploadArtworkObject } from "@/services/storage/artwork-storage";

export async function persistQuoteArtworksToStorage(userId: string, tenantId: string, quoteId: string) {
  // The quote and its inline files have already committed. Storage is an optimization,
  // so a failed listing must not turn a saved quote into a failed creation response.
  let artworks: Awaited<ReturnType<typeof listInlineQuoteArtworks>>;
  try {
    if (!artworkStorageConfigured()) return;
    artworks = await listInlineQuoteArtworks(userId, tenantId, quoteId);
  } catch (error) {
    console.error("Quote artwork Storage listing failed; database fallback retained.", {
      tenantId, quoteId, message: error instanceof Error ? error.message : "Erro desconhecido"
    });
    return;
  }
  for (const artwork of artworks) {
    try {
      const decoded = decodeDataUrl(artwork.data_url);
      const path = `${tenantId}/quotes/${quoteId}/items/${artwork.quote_item_id}/original/${artwork.id}-${safeFileName(artwork.file_name)}`;
      const stored = await uploadArtworkObject({ path, contentType: artwork.mime_type, bytes: decoded.bytes });
      if (stored) await moveArtworkToStorage(userId, tenantId, artwork.id, stored);
    } catch (error) {
      console.error("Quote artwork Storage migration failed; database fallback retained.", {
        tenantId, quoteId, artworkId: artwork.id, message: error instanceof Error ? error.message : "Erro desconhecido"
      });
    }
  }
}

function safeFileName(value: string) {
  return value.normalize("NFKD").replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/-+/g, "-");
}
