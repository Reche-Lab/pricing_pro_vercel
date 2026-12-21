// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import { PDFDocument, PDFPage } from "pdf-lib";
import { writeFile } from "node:fs/promises";
import { emptyPrintExtras, printExtrasSchema } from "@/domain/artwork/print-extras";
import { buildPrintExtras, type ExtraArtworkSource } from "@/services/artwork/print-extras";
import { createImpositionPlan, generatePrintPdf, type PrintArtwork } from "@/services/artwork/imposition";
import { DEFAULT_ARTWORK_PROFILE, mmToPixels } from "@/services/artwork/production";
import type { StudioProduct } from "@/domain/artwork/creation-studio";

const geometry = { shape: "circle", widthMm: 35, heightMm: 35, cornerStyle: "sharp", cornerRadiusMm: 0, rotationDegrees: 0, allowPrintRotation: true } as const;
const product: StudioProduct = { id: "11111111-1111-4111-8111-111111111111", name: "Chaveiro", geometry: { ...geometry, widthMm: 48, heightMm: 48 }, margins: { bleedMm: 2, safeMarginMm: 1 } };
const frame = { scale: 1, offsetX: 0, offsetY: 0, rotationDegrees: 0 };
const ref = { sourceId: "line:front", revision: "current" };
const gift = { productId: product.id, quantity: 2, front: { ...ref, frame } };
async function fixture() {
  const png = await sharp({ create: { width: 400, height: 200, channels: 4, background: "#ee0044" } }).png().toBuffer();
  const dataUrl = `data:image/png;base64,${png.toString("base64")}`;
  const original: PrintArtwork = Object.freeze({ id: ref.sourceId, label: "Botton · Campanha", quantity: 10, geometry, bleedMm: 0, safeMarginMm: 0, preparedDataUrl: dataUrl });
  const source: ExtraArtworkSource = { id: ref.sourceId, revision: ref.revision, label: "Campanha", quantity: 10, imageUrl: "/prepared", preparedUrl: "/prepared", loadPrepared: vi.fn(async () => dataUrl) };
  return { originals: [original], sources: [source], products: [product], profile: { ...DEFAULT_ARTWORK_PROFILE, dpi: 72 }, extras: emptyPrintExtras() };
}
describe("print-only reserves and gifts", () => {
  it("keeps shared sheets as the default and accepts only a boolean separation preference", () => {
    expect(emptyPrintExtras().separateSheets).toBe(false);
    expect(printExtrasSchema.safeParse({ reserves: [], gifts: [] }).success).toBe(true);
    expect(printExtrasSchema.safeParse({ ...emptyPrintExtras(), separateSheets: "false" }).success).toBe(false);
  });
  it.each([-1, .5, 501, NaN, Infinity])("rejects invalid reserve quantity %s", quantity => {
    expect(printExtrasSchema.safeParse({ reserves: [{ ...ref, quantity }], gifts: [] }).success).toBe(false);
  });
  it("counts both gift faces towards the bounded extra total and rejects duplicate reserve IDs", () => {
    expect(printExtrasSchema.safeParse({ reserves: [{ ...ref, quantity: 1 }], gifts: [{ ...gift, quantity: 250, back: gift.front }] }).success).toBe(false);
    expect(printExtrasSchema.safeParse({ reserves: [{ ...ref, quantity: 1 }, { ...ref, quantity: 2 }] }).success).toBe(false);
    expect(printExtrasSchema.safeParse({ reserves: [], gifts: [{ ...gift, price: 100 }] }).success).toBe(false);
  });
  it("copies the exact prepared artwork for reserves without touching bought quantity or reloading images", async () => {
    const f = await fixture(), before = structuredClone(f.originals);
    const result = await buildPrintExtras({ ...f, extras: { reserves: [{ ...ref, quantity: 3 }], gifts: [] } });
    expect(result[0]).toMatchObject({ kind: "reserve", quantity: 3, preparedDataUrl: before[0].preparedDataUrl, geometry });
    expect(f.originals).toEqual(before); expect(f.sources[0].loadPrepared).not.toHaveBeenCalled();
  });
  it.each([{ ...ref, sourceId: "another-order" }, { ...ref, revision: "obsolete" }])("rejects missing, foreign or changed sources before loading images: %j", async reference => {
    const f = await fixture();
    await expect(buildPrintExtras({ ...f, extras: { reserves: [], gifts: [{ ...gift, front: { ...reference, frame } }] } })).rejects.toThrow(/mudou|liberada/);
    expect(f.sources[0].loadPrepared).not.toHaveBeenCalled();
  });
  it("requires exactly the product's printed faces and only active tenant catalog products", async () => {
    const f = await fixture();
    await expect(buildPrintExtras({ ...f, products: [], extras: { reserves: [], gifts: [gift] } })).rejects.toThrow(/indisponível/);
    await expect(buildPrintExtras({ ...f, extras: { reserves: [], gifts: [{ ...gift, back: gift.front }] } })).rejects.toThrow(/faces/);
    await expect(buildPrintExtras({ ...f, products: [{ ...product, doubleSided: true }], extras: { reserves: [], gifts: [gift] } })).rejects.toThrow(/faces/);
    expect(f.sources[0].loadPrepared).not.toHaveBeenCalled();
  });
  it("preflights oversized gift geometry before image IO", async () => {
    const f = await fixture();
    await expect(buildPrintExtras({ ...f, products: [{ ...product, geometry: { ...geometry, widthMm: 500, heightMm: 500 } }], extras: { reserves: [], gifts: [gift] } })).rejects.toThrow(/não cabe/);
    expect(f.sources[0].loadPrepared).not.toHaveBeenCalled();
  });
  it("renders gifts from the final prepared image at the new physical size with independent face framing", async () => {
    const f = await fixture(), before = structuredClone(f.originals);
    const result = await buildPrintExtras({ ...f, products: [{ ...product, doubleSided: true }], extras: { reserves: [], gifts: [{ ...gift, back: { ...gift.front, frame: { ...frame, scale: .1, backgroundColor: "#00ff00" } } }] } });
    expect(result.map(row => row.quantity)).toEqual([2, 2]); expect(result.map(row => row.id)).toEqual(["gift:0:front", "gift:0:back"]);
    const image = Buffer.from(result[1].preparedDataUrl.split(",")[1], "base64");
    expect(await sharp(image).metadata()).toMatchObject({ width: mmToPixels(54, 72), height: mmToPixels(54, 72) });
    const pixel = await sharp(image).extract({ left: 60, top: 25, width: 1, height: 1 }).raw().toBuffer();
    expect([...pixel]).toEqual([0, 255, 0, 255]);
    expect(result[0].preparedDataUrl).not.toBe(result[1].preparedDataUrl); expect(f.originals).toEqual(before);
  });
  it("shares sheets across purchased art, reserves and different-sized gifts without changing purchased counts", async () => {
    const f = await fixture(), before = structuredClone(f.originals);
    const extras = await buildPrintExtras({ ...f, extras: { reserves: [{ ...ref, quantity: 2 }], gifts: [gift] } });
    const draw = vi.spyOn(PDFPage.prototype, "drawText");
    try {
      const result = await generatePrintPdf([...f.originals, ...extras], f.profile);
      if (process.env.PRINT_EXTRAS_PDF_PREVIEW) await writeFile(process.env.PRINT_EXTRAS_PDF_PREVIEW, result.bytes);
      expect(result.plan.copyCount).toBe(14); expect(result.plan.pageCount).toBe(1);
      expect(result.plan).toEqual(createImpositionPlan([...f.originals, ...extras], f.profile));
      expect(result.plan.placements.filter(row => row.artworkId === ref.sourceId)).toHaveLength(10);
      expect(result.plan.placements.filter(row => row.artworkId === "reserve:line:front")).toHaveLength(2);
      expect(result.plan.placements.filter(row => row.artworkId === "gift:0:front")).toHaveLength(2);
      expect((await PDFDocument.load(result.bytes)).getPageCount()).toBe(1);
      expect(draw.mock.calls.map(([text]) => text).join("\n")).toContain("EXTRAS FORA DA COMPRA | Reservas: 2 | Brindes: 2");
      expect(f.originals).toEqual(before);
    } finally { draw.mockRestore(); }
  });
  it.each(["grid", "auto", "hex"] as const)("fills the current sheet before opening another in %s mode", async layoutMode => {
    const f = await fixture();
    const profile = { ...f.profile, pageWidthMm: 100, pageHeightMm: 100, layoutMode };
    const original = { ...f.originals[0], quantity: 3 };
    const reserve: PrintArtwork = { ...original, id: "reserve:line:front", kind: "reserve", quantity: 1 };
    const gift: PrintArtwork = { ...original, id: "gift:0:front", kind: "gift", quantity: 1 };
    const full = await generatePrintPdf([original, reserve], profile);
    expect(full.plan.pageCount).toBe(1);
    expect(full.plan.placements.map(row => row.pageIndex)).toEqual([0, 0, 0, 0]);
    const overflow = await generatePrintPdf([original, reserve, gift], profile);
    expect(overflow.plan.pageCount).toBe(2);
    expect(overflow.plan.placements.map(row => row.pageIndex)).toEqual([0, 0, 0, 0, 1]);
    expect((await PDFDocument.load(overflow.bytes)).getPageCount()).toBe(2);
    expect(original.quantity).toBe(3);
  });
  it("optionally separates purchases, reserves and gifts while preserving all quantities and purchased placements", async () => {
    const f = await fixture(), before = structuredClone(f.originals);
    const extras = await buildPrintExtras({ ...f, extras: { reserves: [{ ...ref, quantity: 2 }], gifts: [gift], separateSheets: true } });
    const all = [...f.originals, ...extras];
    const shared = await generatePrintPdf(all, f.profile, { separateSheets: false });
    const separate = await generatePrintPdf(all, f.profile, { separateSheets: true });
    if (process.env.PRINT_EXTRAS_SEPARATE_PDF_PREVIEW) await writeFile(process.env.PRINT_EXTRAS_SEPARATE_PDF_PREVIEW, separate.bytes);
    expect(shared.plan.pageCount).toBe(1);
    expect(separate.plan.pageCount).toBe(3);
    expect(separate.plan.copyCount).toBe(shared.plan.copyCount);
    expect((await PDFDocument.load(separate.bytes)).getPageCount()).toBe(3);
    expect(separate.plan.placements.filter(row => row.artworkId === ref.sourceId)).toEqual(createImpositionPlan(f.originals, f.profile).placements);
    expect(separate.plan.placements.filter(row => row.artworkId === "reserve:line:front").map(row => row.pageIndex)).toEqual([1, 1]);
    expect(separate.plan.placements.filter(row => row.artworkId === "gift:0:front").map(row => row.pageIndex)).toEqual([2, 2]);
    expect(f.originals).toEqual(before);
  });
  it.each([undefined, "reserve", "gift"] as const)("does not insert blank separator pages when only %s artwork is present", async kind => {
    const f = await fixture();
    const result = await generatePrintPdf([{ ...f.originals[0], kind, quantity: 1 }], f.profile, { separateSheets: true });
    expect(result.plan.pageCount).toBe(1);
    expect(result.plan.placements[0].pageIndex).toBe(0);
    expect((await PDFDocument.load(result.bytes)).getPageCount()).toBe(1);
  });
});
