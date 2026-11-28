// @vitest-environment node
import { describe, expect, it } from "vitest";
import { cartLineSchema } from "@/domain/commerce/schemas";
import { calculateCart } from "@/domain/commerce/commerce";
import { lineArtworkFaces, lineArtworkIds, withBackArtwork } from "@/domain/commerce/artwork-faces";
import { commerceArtworkOptionsSchema, defaultArtworkOptions, defaultMockup, mockupSourcePoint } from "@/domain/commerce/artwork-options";
import { pendingCartArtworks } from "@/domain/commerce/artwork-readiness";
import { discoverySource } from "../fixtures/commerce-discovery";
import { createImpositionPlan } from "@/services/artwork/imposition";
import { DEFAULT_ARTWORK_PROFILE } from "@/services/artwork/production";

const front = "11111111-1111-4111-8111-111111111111", back = "22222222-2222-4222-8222-222222222222";
const line = { id: "33333333-3333-4333-8333-333333333333", productId: discoverySource.id, quantity: 3, artworkName: "Evento", artworkId: front };
const product = { ...discoverySource, minQuantity: 1, artworkOptions: { ...defaultArtworkOptions(), doubleSided: true, rimColor: "black" as const, discountFixedCents: 100 } };
describe("two printed product faces", () => {
  it("is opt-in and accepts bounded production instructions", () => {
    expect(defaultArtworkOptions().doubleSided).toBeUndefined();
    expect(commerceArtworkOptionsSchema.safeParse(product.artworkOptions).success).toBe(true);
    expect(cartLineSchema.parse({ ...line, backArtworkId: back, productionNotes: "  Manter a orientação.  " }).productionNotes).toBe("Manter a orientação.");
    expect(cartLineSchema.safeParse({ ...line, productionNotes: "x".repeat(1001) }).success).toBe(false);
    expect(cartLineSchema.safeParse({ ...line, backArtworkId: "another-tenant" }).success).toBe(false);
  });
  it("repeats the front when no back is selected and supports two independent artworks", () => {
    expect(lineArtworkFaces(line, product)).toEqual([{ side: "front", artworkId: front }, { side: "back", artworkId: front }]);
    expect(lineArtworkFaces({ ...line, backArtworkId: back }, product)[1].artworkId).toBe(back);
    expect(lineArtworkFaces(line, discoverySource)).toHaveLength(1);
    expect(lineArtworkIds({ ...line, backArtworkId: front })).toEqual([front]);
    expect(withBackArtwork({ ...line, artworkId: null }, back)).toMatchObject({ artworkId: back, backArtworkId: back });
    expect(withBackArtwork(line, back)).toMatchObject({ artworkId: front, backArtworkId: back });
  });
  it("does not double the purchased quantity or price and rewards only when both faces are approved", () => {
    const both = { ...line, backArtworkId: back };
    const base = calculateCart([line], [{ ...product, artworkOptions: defaultArtworkOptions() }]);
    expect(calculateCart([both], [product]).totalCents).toBe(base.totalCents);
    expect(calculateCart([both], [product], new Set([`${product.id}:${front}`])).artworkDiscountCents).toBe(0);
    const ready = calculateCart([both], [product], new Set([`${product.id}:${front}`, `${product.id}:${back}`]));
    expect(ready.artworkDiscountCents).toBeGreaterThan(0); expect(ready.items[0].quantity).toBe(3);
    expect(() => calculateCart([both], [discoverySource])).toThrow(/não permite/);
  });
  it("marks an unapproved back as pending and does not require a second upload for repeating artwork", () => {
    const arts = [{ id: front, approved_at: new Date(), crop: {} }];
    expect(pendingCartArtworks([line], [product], arts)).toEqual([]);
    expect(pendingCartArtworks([{ ...line, backArtworkId: back }], [product], arts)[0].reason).toMatch(/Verso/);
  });
  it("uses full upright images on both sides, never a mirrored folded back", () => {
    const model = { ...defaultMockup(), doubleSided: true };
    expect(mockupSourcePoint(0, 0, "back", 0.8, model)).toEqual({ x: 0.5, y: 0.5 });
    expect(mockupSourcePoint(0.8, 0, "back", 0.8, model)).toEqual(mockupSourcePoint(0.8, 0, "front", 0.8, model));
    expect(mockupSourcePoint(0, 0, "back", 0.8, defaultMockup())).toBeNull();
  });
  it("prints six images for three double-sided products with either one or two artwork files", () => {
    const artworks = lineArtworkFaces(line, product).map(face => ({ id: `${line.id}:${face.side}`, label: face.side, quantity: line.quantity, geometry: product.geometry!, preparedDataUrl: "unused" }));
    const plan = createImpositionPlan(artworks, DEFAULT_ARTWORK_PROFILE);
    expect(plan.copyCount).toBe(6);
    expect(plan.placements.filter(p => p.artworkId.endsWith(":front"))).toHaveLength(3);
    expect(plan.placements.filter(p => p.artworkId.endsWith(":back"))).toHaveLength(3);
  });
});
