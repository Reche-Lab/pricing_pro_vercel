// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { PDFDocument, PDFPage, PDFRawStream } from "pdf-lib";
import { writeFile } from "node:fs/promises";
import sharp from "sharp";
import { decorateCommerceProductionPdf } from "@/services/pdf/commerce-production-pdf";
import { productionPrintOptions } from "@/domain/commerce/production-print";
import { generatePrintPdf, type PrintArtwork } from "@/services/artwork/imposition";
import { DEFAULT_ARTWORK_PROFILE, mmToPoints } from "@/services/artwork/production";
import type { CommerceOrder, CommerceProduct } from "@/repositories/commerce";
import type { DeliveryAdjustment } from "@/domain/commerce/additional-delivery";

const product = { id: "product", name: "Chaveiro frente e verso", personalized: true, geometry: { shape: "circle", widthMm: 48, heightMm: 48, cornerStyle: "sharp", cornerRadiusMm: 0, rotationDegrees: 0, allowPrintRotation: true }, margins: { bleedMm: 0, safeMarginMm: 0 }, artworkOptions: { doubleSided: true } } as CommerceProduct;
const order = {
  id: "12345678-1111-4111-8111-111111111111", tenant_id: "tenant", created_at: "2026-11-29T12:00:00Z", subtotal_cents: 5700, shipping_cents: 0, total_cents: 5700,
  snapshot: {
    customer: { name: "João da Silva", email: "cliente@example.test" }, billing: { name: "Empresa Compradora", email: "financeiro@example.test", phone: "11999998888", document: "DO-NOT-PRINT-TAX-ID" },
    delivery: "pickup", address: null, artworkDiscountCents: 300,
    products: [product], lines: [{ id: "line", productId: product.id, quantity: 10, artworkName: "Campanha de conscientização", artworkId: "art", productionNotes: "Frente e verso na mesma orientação." }],
    items: [{ id: "line", name: product.name, quantity: 10, unitCents: 570, totalCents: 5700 }],
  },
} as CommerceOrder;
async function fixture() {
  const image = await sharp({ create: { width: 100, height: 100, channels: 4, background: "#169b8c" } }).png().toBuffer();
  const artworks: PrintArtwork[] = ["front", "back"].map(side => ({ id: `line:${side}`, label: `Chaveiro | ${side}`, quantity: 10, geometry: product.geometry!, bleedMm: 0, safeMarginMm: 0, preparedDataUrl: `data:image/png;base64,${image.toString("base64")}` }));
  const result = await generatePrintPdf(artworks, { ...DEFAULT_ARTWORK_PROFILE, layoutMode: "grid", drawCutLines: false });
  return { ...result, artworks, order, store: { name: "Ground Shop", logoUrl: `data:image/png;base64,${image.toString("base64")}` } };
}
const options = productionPrintOptions(new URLSearchParams("orderSheet=1"));
afterEach(() => vi.restoreAllMocks());
describe("optional commerce production sheet", () => {
  it("defaults to no order sheet, no financial information and optional page identifiers", () => {
    expect(productionPrintOptions(new URLSearchParams())).toEqual({ orderSheet: false, includeContact: false, includeValues: false, identifySheets: true });
    expect(productionPrintOptions(new URLSearchParams("includeContact=1&includeValues=1"))).toMatchObject({ includeContact: false, includeValues: false });
    expect(productionPrintOptions(new URLSearchParams("orderSheet=1&includeContact=0&includeValues=1&identifySheets=0"))).toEqual({ orderSheet: true, includeContact: false, includeValues: true, identifySheets: false });
  });
  it("returns the untouched PDF when all additions are off", async () => {
    const f = await fixture(), draw = vi.spyOn(PDFPage.prototype, "drawText");
    expect(await decorateCommerceProductionPdf({ ...f, options: { ...options, orderSheet: false, identifySheets: false } })).toBe(f.bytes);
    expect(draw).not.toHaveBeenCalled();
  });
  it("adds a separate branded sheet with face counts, guidance and checklist without prices or tax IDs", async () => {
    const f = await fixture(), draw = vi.spyOn(PDFPage.prototype, "drawText"), images = vi.spyOn(PDFPage.prototype, "drawImage");
    const result = await decorateCommerceProductionPdf({ ...f, options, editorMessage: "Centralizamos as artes para impressão." });
    if (process.env.COMMERCE_PRODUCTION_PDF_PREVIEW) await writeFile(process.env.COMMERCE_PRODUCTION_PDF_PREVIEW, result);
    const pdf = await PDFDocument.load(result), text = draw.mock.calls.map(([value]) => value).join("\n");
    expect(pdf.getPageCount()).toBe(f.plan.pageCount + 1); expect(f.plan.copyCount).toBe(20);
    expect(text).toContain("Ground Shop"); expect(text).toContain("Empresa Compradora"); expect(text).toContain("20 impressões (10 frente + 10 verso)");
    expect(text).toContain("Frente e verso na mesma orientação."); expect(text).toContain("Centralizamos as artes para impressão.");
    expect(text).toContain("Artes e faces conferidas"); expect(text).toContain("Retirada no local"); expect(text).toContain("Corte: 48 × 48 mm");
    expect(text).not.toContain("R$"); expect(text).not.toContain("DO-NOT-PRINT-TAX-ID"); expect(images).toHaveBeenCalledTimes(3);
  });
  it("uses the confirmed supplemental recipient and hides all addresses and contacts when deselected", async () => {
    const f = await fixture(), draw = vi.spyOn(PDFPage.prototype, "drawText");
    const adjustment = { address: { name: "Destinatária atual", attention: "Recepção", street: "Rua atual", number: "42", complement: "Sala 1", district: "Centro", city: "São Paulo", state: "SP", postalCode: "01001000", phone: "11888887777", document: "DESTINATION-TAX-ID" }, shipping_option: { id: "melhor_envio:2", name: "Correios SEDEX", priceCents: 2200 }, payer: "customer", amount_cents: 2200, payment_status: "pending" } as DeliveryAdjustment;
    await decorateCommerceProductionPdf({ ...f, options, adjustment, trackingCodes: ["AB123456789BR"] });
    let text = draw.mock.calls.map(([value]) => value).join("\n");
    expect(text).toContain("Destinatária atual"); expect(text).toContain("Aos cuidados de: Recepção"); expect(text).toContain("Rua atual, 42, Sala 1"); expect(text).toContain("Correios SEDEX"); expect(text).toContain("AB123456789BR"); expect(text).not.toContain("TAX-ID");
    draw.mockClear();
    await decorateCommerceProductionPdf({ ...f, options: { ...options, includeContact: false }, adjustment });
    text = draw.mock.calls.map(([value]) => value).join("\n");
    for (const value of ["Rua atual", "Destinatária atual", "Recepção", "11999998888", "financeiro@example.test", "11888887777"]) expect(text).not.toContain(value);
  });
  it("prints discounts as negative and separates supplemental freight from the original total", async () => {
    const f = await fixture(), draw = vi.spyOn(PDFPage.prototype, "drawText");
    const adjustment = { address: null, shipping_option: { name: "SEDEX" }, payer: "customer", amount_cents: 2200, payment_status: "paid" } as unknown as DeliveryAdjustment;
    await decorateCommerceProductionPdf({ ...f, options: { ...options, includeValues: true }, adjustment });
    const text = draw.mock.calls.map(([value]) => value).join("\n");
    expect(text).toContain("Produtos: R$ 60,00"); expect(text).toContain("Desconto por arte pronta: -R$ 3,00"); expect(text).toContain("Total da compra: R$ 57,00");
    expect(text).toContain("Frete adicional, separado da compra: R$ 22,00 (recebido)"); expect(order.total_cents).toBe(5700);
  });
  it("preserves every original art content stream, page size and placement when prepending the sheet", async () => {
    const f = await fixture(), original = await PDFDocument.load(f.bytes), plan = structuredClone(f.plan);
    const originalStreams = (original.getPage(0).node.normalizedEntries().Contents?.asArray() ?? []).flatMap(ref => { const stream = original.context.lookup(ref); return stream instanceof PDFRawStream ? [Buffer.from(stream.getContents())] : []; });
    const output = await PDFDocument.load(await decorateCommerceProductionPdf({ ...f, options }));
    const artPage = output.getPage(output.getPageCount() - 1);
    expect(artPage.getSize()).toEqual(original.getPage(0).getSize()); expect(f.plan).toEqual(plan);
    const streams = (artPage.node.normalizedEntries().Contents?.asArray() ?? []).flatMap(ref => { const stream = output.context.lookup(ref); return stream instanceof PDFRawStream ? [Buffer.from(stream.getContents())] : []; });
    expect(originalStreams.length).toBeGreaterThan(0);
    for (const stream of originalStreams) expect(streams.some(candidate => candidate.equals(stream))).toBe(true);
    expect(f.plan.placements).toHaveLength(20);
  });
  it("paginates long notes, repeated items and unbroken text inside safe margins", async () => {
    const f = await fixture(), draw = vi.spyOn(PDFPage.prototype, "drawText");
    const longOrder = { ...order, snapshot: { ...order.snapshot, lines: Array.from({ length: 12 }, (_, index) => ({ ...order.snapshot.lines[0], id: `line-${index}`, productionNotes: "Orientação de produção: ".repeat(45) })) } };
    const bytes = await decorateCommerceProductionPdf({ ...f, order: longOrder, options, editorMessage: "X".repeat(1500) });
    expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThan(3);
    for (const [value, settings] of draw.mock.calls) {
      expect(settings!.y).toBeGreaterThanOrEqual(mmToPoints(7));
      expect(settings!.x! + settings!.font!.widthOfTextAtSize(value, settings!.size!)).toBeLessThanOrEqual(mmToPoints(210) - 18);
    }
    expect(draw.mock.calls.some(([value]) => value === "Produção e expedição - continuação")).toBe(true);
  });
});
