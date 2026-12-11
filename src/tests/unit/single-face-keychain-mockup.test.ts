// @vitest-environment node
import { readFile, stat } from "node:fs/promises";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { commerceArtworkOptionsSchema, defaultArtworkOptions, mockupSourcePoint } from "@/domain/commerce/artwork-options";
import { circularMockupPresets } from "@/domain/commerce/mockup-presets";
import { renderPdfProductMockup } from "@/services/pdf/product-mockup";
const preset = circularMockupPresets.find(item => item.id === "chaveiro-uma-face")!;
const model = preset.model, root = new URL("../../../public/", import.meta.url);
const geometry = { shape: "circle" as const, widthMm: 35, heightMm: 35, cornerStyle: "sharp" as const, cornerRadiusMm: 0, rotationDegrees: 0, allowPrintRotation: true };
describe("single-face keychain model", () => {
  it("validates the model without enabling duplex printing and keeps the legacy wrap projection", () => {
    const parsed = commerceArtworkOptionsSchema.parse({ ...defaultArtworkOptions(), mockup: model });
    expect(parsed.doubleSided).toBeUndefined(); expect(parsed.mockup).toMatchObject({ showFrontBase: true, hideBackArtwork: true });
    expect(mockupSourcePoint(0, 0, "front", .8, model)).toEqual({ x: .5, y: .5 });
    expect(mockupSourcePoint(.95, 0, "back", .8, model)).toBeNull();
    expect(mockupSourcePoint(.95, 0, "back", .8, circularMockupPresets[0].model)).not.toBeNull();
    expect(mockupSourcePoint(0, 0, "back", .8, { ...model, doubleSided: true })).toEqual({ x: .5, y: .5 });
  });
  it("ships bounded transparent photographs, aligned masks and a reproducible kit", async () => {
    for (const [side, face] of [["front", model.front], ["back", model.back]] as const) {
      for (const path of [face.baseUrl, face.maskUrl, face.overlayUrl]) {
        const bytes = await readFile(new URL(path.slice(1), root));
        expect(await sharp(bytes).metadata()).toMatchObject({ width: 1254, height: 1254, hasAlpha: true, format: "png" });
        expect(bytes.length).toBeLessThanOrEqual(3 * 1024 * 1024);
      }
      const mask = await sharp(await readFile(new URL(face.maskUrl.slice(1), root))).ensureAlpha().raw().toBuffer();
      const cx = Math.round((face.x + face.width / 2) * 1254), cy = Math.round((face.y + face.height / 2) * 1254);
      expect(mask[(cy * 1254 + cx) * 4 + 3]).toBe(side === "front" ? 255 : 0);
      expect(mask[3]).toBe(0);
      const original = await readFile(new URL(`../../../assets/mockup-sources/chaveiro-uma-face-v1/${side === "front" ? "frente" : "verso"}.png`, import.meta.url));
      expect(original.equals(await readFile(new URL(face.baseUrl.slice(1), root)))).toBe(true);
    }
    expect((await readFile(new URL(preset.downloadUrl.slice(1), root))).subarray(0, 2).toString()).toBe("PK");
    expect((await stat(new URL(preset.downloadUrl.slice(1), root))).size).toBeLessThan(6 * 1024 * 1024);
  });
  it("keeps the front ring and chain visible, fills the face and never prints customer art on the metal back", async () => {
    const source = async (color: string) => `data:image/png;base64,${(await sharp({ create: { width: 256, height: 256, channels: 4, background: color } }).png().toBuffer()).toString("base64")}`;
    const green = await source("#18b97b"), red = await source("#ef3340");
    const front = await renderPdfProductMockup(green, geometry, { safeMarginMm: 2, bleedMm: 3 }, model, "front");
    const back = await renderPdfProductMockup(green, geometry, { safeMarginMm: 2, bleedMm: 3 }, model, "back");
    const redBack = await renderPdfProductMockup(red, geometry, { safeMarginMm: 2, bleedMm: 3 }, model, "back");
    expect(back!.equals(redBack!)).toBe(true);
    const a = await sharp(front!).ensureAlpha().raw().toBuffer(), b = await sharp(back!).ensureAlpha().raw().toBuffer();
    const at = (data: Buffer, x: number, y: number) => [...data.subarray((Math.round(y) * 480 + Math.round(x)) * 4, (Math.round(y) * 480 + Math.round(x)) * 4 + 4)];
    const face = model.front;
    expect(at(a, (face.x + face.width / 2) * 480, (face.y + face.height / 2) * 480)).toEqual([24, 185, 123, 255]);
    let hardware = 0; for (let y = 0; y < 210; y++) for (let x = 0; x < 480; x++) if (a[(y * 480 + x) * 4 + 3] > 100) hardware++;
    expect(hardware).toBeGreaterThan(1000); expect(at(a, 0, 0)[3]).toBe(0); expect(at(b, 0, 0)[3]).toBe(0);
    const metal = at(b, (model.back.x + model.back.width / 2) * 480, (model.back.y + model.back.height / 2) * 480);
    expect(Math.max(...metal.slice(0, 3)) - Math.min(...metal.slice(0, 3))).toBeLessThan(15);
    expect(metal[3]).toBeGreaterThan(245);
  });
});
