// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { estimatePackaging } from "@/repositories/packaging";
import { getQuotePackagingSummary } from "@/services/quotes/packaging";
import type { ShipmentPackagingSnapshot, ShipmentRow } from "@/repositories/shipments";
vi.mock("@/repositories/packaging", () => ({ estimatePackaging: vi.fn() }));
const items = [{ product_variant_id: "botton", quantity: 10 }, { product_variant_id: "botton", quantity: 10 }];
const packaging = { box: { name: "Caixa salva", widthCm: 10, lengthCm: 20, heightCm: 8, weightKg: .1 }, boxesNeeded: 1, grossWeightKg: .5 } as ShipmentPackagingSnapshot;
beforeEach(() => { vi.resetAllMocks(); vi.spyOn(console, "warn").mockImplementation(() => {}); });
afterEach(() => vi.restoreAllMocks());
describe("quote packaging source selection", () => {
  it("prefers the most recent saved shipment without recalculating historical dimensions or weight", async () => {
    const shipments = [{ packaging_snapshot: packaging, status: "quoted" }, { packaging_snapshot: { ...packaging, grossWeightKg: 9 }, status: "paid" }] as ShipmentRow[];
    expect(await getQuotePackagingSummary("user", "tenant", "quote", items, shipments)).toEqual({ packaging, estimated: false });
    expect(estimatePackaging).not.toHaveBeenCalled();
  });
  it("estimates from all current quote lots, using the same tenant-scoped packing calculation as freight", async () => {
    vi.mocked(estimatePackaging).mockResolvedValue(packaging);
    expect(await getQuotePackagingSummary("user", "tenant", "quote", items, [])).toEqual({ packaging, estimated: true });
    expect(estimatePackaging).toHaveBeenCalledWith("user", "tenant", { items: [{ productVariantId: "botton", quantity: 10 }, { productVariantId: "botton", quantity: 10 }] });
  });
  it("does not reuse a cancelled shipment", async () => {
    vi.mocked(estimatePackaging).mockResolvedValue(null);
    expect(await getQuotePackagingSummary("user", "tenant", "quote", items, [{ packaging_snapshot: packaging, status: "cancelled" } as ShipmentRow])).toEqual({ packaging: null, estimated: true });
    expect(estimatePackaging).toHaveBeenCalledOnce();
  });
  it("keeps the quote usable when dimensions are missing, no box fits or a product was removed", async () => {
    vi.mocked(estimatePackaging).mockRejectedValue(new Error("Product dimensions are required"));
    expect(await getQuotePackagingSummary("user", "tenant", "quote", items, [])).toEqual({ packaging: null, estimated: true });
    expect(console.warn).toHaveBeenCalledWith("Quote packaging summary unavailable.", expect.objectContaining({ quoteId: "quote", tenantId: "tenant" }));
    vi.mocked(estimatePackaging).mockClear();
    expect(await getQuotePackagingSummary("user", "tenant", "quote", [{ quantity: 10, product_variant_id: null }], [])).toEqual({ packaging: null, estimated: true });
    expect(estimatePackaging).not.toHaveBeenCalled();
  });
});
