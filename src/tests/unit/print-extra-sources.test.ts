// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import type { CommerceOrder } from "@/repositories/commerce";
import type { ArtworkProductionRow } from "@/repositories/artwork-production";
import { commercePrintExtraSources, quotePrintExtraSources } from "@/services/artwork/print-extra-sources";
import { buildPrintExtras, printSourceRevision } from "@/services/artwork/print-extras";
import { downloadArtworkObject, loadArtworkDataUrl } from "@/services/storage/artwork-storage";
import { DEFAULT_ARTWORK_PROFILE } from "@/services/artwork/production";

vi.mock("@/services/storage/artwork-storage", () => ({ downloadArtworkObject: vi.fn(), loadArtworkDataUrl: vi.fn() }));
const geometry = { shape: "circle", widthMm: 35, heightMm: 35, cornerStyle: "sharp", cornerRadiusMm: 0, rotationDegrees: 0, allowPrintRotation: true } as const;
const margins = { bleedMm: 0, safeMarginMm: 0 };
const frame = { scale: 1, offsetX: 0, offsetY: 0, rotationDegrees: 0 };
const productId = "11111111-1111-4111-8111-111111111111";
const order = {
  id: "order", snapshot: {
    lines: [{ id: "line", productId, artworkId: "art", artworkName: "Campanha", quantity: 10 }],
    products: [{ id: productId, name: "Chaveiro", geometry, margins, artworkOptions: { doubleSided: true } }],
  },
} as unknown as CommerceOrder;
let original: string, finalFront: string, finalBack: string;
async function png(color: string) {
  const bytes = await sharp({ create: { width: 80, height: 80, channels: 4, background: color } }).png().toBuffer();
  return `data:image/png;base64,${bytes.toString("base64")}`;
}
function quoteArt(patch: Partial<ArtworkProductionRow> = {}): ArtworkProductionRow {
  return {
    id: "art", quote_item_id: "item", artwork_name: "Campanha", file_name: "arte.png", item_description: "Botton",
    data_url: original, storage_path: "original.png", prepared_data_url: finalFront, prepared_storage_path: null, prepared_at: "2026-12-21",
    crop_scale: "3", crop_offset_x: ".7", crop_offset_y: ".3", rotation_degrees: "90", ...patch,
  } as ArtworkProductionRow;
}
beforeEach(async () => {
  vi.clearAllMocks();
  original = await png("#ff0000"); finalFront = await png("#00cc44"); finalBack = await png("#2244ff");
  vi.mocked(loadArtworkDataUrl).mockImplementation(async (inline, path) => {
    if (inline) return inline;
    if (path === "quote-final.png") return finalFront;
    throw new Error("Arte final indisponível.");
  });
  vi.mocked(downloadArtworkObject).mockImplementation(async path => {
    const dataUrl = path === "original.png" ? original : path === "final-front.png" ? finalFront : path === "final-back.png" ? finalBack : null;
    return dataUrl ? { bytes: Buffer.from(dataUrl.split(",")[1], "base64"), contentType: "image/png" } : null;
  });
});
describe("final product artwork used by extras", () => {
  it("uses the inline final quote artwork for both preview and server loading, never the original", async () => {
    const art = quoteArt(), before = structuredClone(art);
    const [source] = quotePrintExtraSources("quote", [art], new Map([["art", 10]]));
    const url = new URL(source.imageUrl, "https://panel.test");
    expect(url.searchParams.get("kind")).toBe("prepared");
    expect(url.searchParams.get("revision")).toBe(source.revision);
    expect(source.imageUrl).toBe(source.preparedUrl);
    expect(await source.loadPrepared()).toBe(finalFront);
    expect(loadArtworkDataUrl).toHaveBeenCalledWith(finalFront, null);
    expect(art).toEqual(before);
  });
  it("uses the stored final quote artwork and omits sources without a final version", async () => {
    const art = quoteArt({ prepared_data_url: null, prepared_storage_path: "quote-final.png" });
    const [source] = quotePrintExtraSources("quote", [art], new Map());
    expect(await source.loadPrepared()).toBe(finalFront);
    expect(loadArtworkDataUrl).toHaveBeenCalledWith(null, "quote-final.png");
    expect(quotePrintExtraSources("quote", [quoteArt({ prepared_data_url: null, prepared_storage_path: null })], new Map())).toEqual([]);
  });
  it("selects the correct prepared proof per face even when both faces share one original artwork", async () => {
    const sources = commercePrintExtraSources(order, [{ id: "art", storage_path: "original.png" }], [
      { line_id: "line", side: "front", prepared_path: "final-front.png" },
      { line_id: "line", side: "back", prepared_path: "final-back.png" },
    ]);
    expect(sources.map(source => source.id)).toEqual(["line:front", "line:back"]);
    expect(await sources[0].loadPrepared()).toBe(finalFront);
    expect(await sources[1].loadPrepared()).toBe(finalBack);
    expect(vi.mocked(downloadArtworkObject).mock.calls.map(([path]) => path)).toEqual(["final-front.png", "final-back.png"]);
    for (const [index, source] of sources.entries()) {
      const url = new URL(source.imageUrl, "https://panel.test");
      expect(url.searchParams.get("prepared")).toBe("1");
      expect(url.searchParams.get("side")).toBe(index === 0 ? "front" : "back");
      expect(source.imageUrl).toBe(source.preparedUrl);
    }
  });
  it("does not require an original file when a final version exists and never falls back if the final file is missing", async () => {
    const sources = commercePrintExtraSources(order, [{ id: "art", storage_path: null }], [{ line_id: "line", side: "front", prepared_path: "final-front.png" }]);
    expect(sources).toHaveLength(1); expect(await sources[0].loadPrepared()).toBe(finalFront);
    const [missing] = commercePrintExtraSources(order, [{ id: "art", storage_path: "original.png" }], [{ line_id: "line", side: "front", prepared_path: "missing.png" }]);
    await expect(missing.loadPrepared()).rejects.toThrow("Arte final indisponível");
    expect(vi.mocked(downloadArtworkObject).mock.calls.some(([path]) => path === "original.png")).toBe(false);
    expect(commercePrintExtraSources(order, [{ id: "art", storage_path: "original.png" }], [{ line_id: "line", side: "front", prepared_path: null }])).toEqual([]);
  });
  it("invalidates selections made against the previous original-image source", () => {
    const art = quoteArt();
    const [source] = quotePrintExtraSources("quote", [art], new Map());
    expect(source.revision).not.toBe(printSourceRevision([art.prepared_at, art.prepared_storage_path, art.prepared_data_url, art.storage_path, art.data_url]));
    const [updated] = quotePrintExtraSources("quote", [quoteArt({ prepared_data_url: finalBack })], new Map());
    expect(updated.revision).not.toBe(source.revision); expect(updated.imageUrl).not.toBe(source.imageUrl);
  });
  it("renders each gift face from its final pixels without reapplying the source framing", async () => {
    const sources = commercePrintExtraSources(order, [{ id: "art", storage_path: "original.png" }], [
      { line_id: "line", side: "front", prepared_path: "final-front.png" },
      { line_id: "line", side: "back", prepared_path: "final-back.png" },
    ]);
    const reference = (index: number) => ({ sourceId: sources[index].id, revision: sources[index].revision, frame });
    const result = await buildPrintExtras({
      sources, originals: [], products: [{ id: productId, name: "Brinde", geometry, margins, doubleSided: true }], profile: { ...DEFAULT_ARTWORK_PROFILE, dpi: 72 },
      extras: { reserves: [], gifts: [{ productId, quantity: 2, front: reference(0), back: reference(1) }] },
    });
    for (const [index, art] of result.entries()) {
      const { data, info } = await sharp(Buffer.from(art.preparedDataUrl.split(",")[1], "base64")).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      const offset = (Math.floor(info.height / 2) * info.width + Math.floor(info.width / 2)) * 4;
      expect([...data.subarray(offset, offset + 4)]).toEqual(index === 0 ? [0, 204, 68, 255] : [34, 68, 255, 255]);
      expect(art.quantity).toBe(2);
    }
    expect(vi.mocked(downloadArtworkObject).mock.calls.some(([path]) => path === "original.png")).toBe(false);
  });
});
