import { estimatePackaging } from "@/repositories/packaging";
import type { QuoteItemRow } from "@/repositories/quotes";
import type { ShipmentPackagingSnapshot, ShipmentRow } from "@/repositories/shipments";

export async function getQuotePackagingSummary(userId: string, tenantId: string, quoteId: string,
  items: Pick<QuoteItemRow, "product_variant_id" | "quantity">[], shipments: ShipmentRow[]
): Promise<{ packaging: ShipmentPackagingSnapshot | null; estimated: boolean }> {
  const saved = shipments.find(shipment => shipment.packaging_snapshot?.box && !["cancelled", "canceled", "expired"].includes(shipment.status));
  if (saved?.packaging_snapshot) return { packaging: saved.packaging_snapshot, estimated: false };
  if (!items.length || items.some(item => !item.product_variant_id || item.quantity <= 0)) return { packaging: null, estimated: true };
  try {
    const packaging = await estimatePackaging(userId, tenantId, {
      items: items.map(item => ({ productVariantId: item.product_variant_id!, quantity: item.quantity }))
    });
    return { packaging, estimated: true };
  } catch (error) {
    console.warn("Quote packaging summary unavailable.", { tenantId, quoteId, message: error instanceof Error ? error.message : "Erro desconhecido" });
    return { packaging: null, estimated: true };
  }
}
