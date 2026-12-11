import { describe, expect, it } from "vitest";
import {
  appendLibraryKit,
  libraryKitFingerprint,
  libraryKitLine,
  libraryKitSchema,
} from "@/domain/commerce/library-cart";
import { discoverySource } from "../fixtures/commerce-discovery";
const id = "11111111-1111-4111-8111-111111111111",
  other = "22222222-2222-4222-8222-222222222222";
const input = {
  requestId: id,
  artworkId: id,
  artworkVersion: other,
  revision: 2,
  intent: "purchase" as const,
  items: [{ productId: id, quantity: 10 }],
};
describe("campaign kit boundaries", () => {
  it("bounds models and quantities and rejects duplicate products, forged totals and missing version", () => {
    expect(libraryKitSchema.safeParse(input).success).toBe(true);
    for (const payload of [
      { ...input, items: [] },
      { ...input, items: [...input.items, ...input.items] },
      { ...input, items: [{ productId: id, quantity: 0 }] },
      { ...input, totalCents: 1 },
      { ...input, artworkVersion: undefined },
    ])
      expect(libraryKitSchema.safeParse(payload).success).toBe(false);
  });
  it("fingerprints a kit independently of product ordering, without accepting changed quantities", () => {
    const kit = {
      ...input,
      items: [...input.items, { productId: other, quantity: 20 }],
    };
    expect(libraryKitFingerprint(kit)).toBe(
      libraryKitFingerprint({ ...kit, items: [...kit.items].reverse() }),
    );
    expect(libraryKitFingerprint(kit)).not.toBe(
      libraryKitFingerprint({
        ...kit,
        items: [{ productId: other, quantity: 21 }, ...input.items],
      }),
    );
  });
  it("uses customer preparation without approving art and explicitly repeats it on double-sided products", () => {
    const product = {
      ...discoverySource,
      artworkOptions: {
        allowTeamPreparation: true,
        doubleSided: true,
        discountFixedCents: 1000,
        maxDiscountPercent: 10,
      },
    };
    expect(
      libraryKitLine(product, 10, "a".repeat(120), id, other),
    ).toMatchObject({
      artworkName: "a".repeat(100),
      artworkId: other,
      backArtworkId: other,
      preparation: "customer",
    });
    expect(() => libraryKitLine(product, 0, "Arte", id, other)).toThrow();
    expect(() => libraryKitLine(product, 2000, "Arte", id, other)).toThrow();
  });
  it("preserves cart contents and only combines matching unchanged artwork groups", () => {
    const existing = libraryKitLine(discoverySource, 20, "Arte", id, other),
      added = libraryKitLine(discoverySource, 30, "Arte", other, other);
    const next = appendLibraryKit([existing], [added]);
    expect(next.lines).toHaveLength(1);
    expect(next.lines[0].quantity).toBe(50);
    expect(next.lineIds).toEqual([id]);
    expect(existing.quantity).toBe(20);
    expect(
      appendLibraryKit(
        [{ ...existing, productionNotes: "Cor especial" }],
        [added],
      ).lines,
    ).toHaveLength(2);
    expect(
      appendLibraryKit([{ ...existing, preparation: "team" }], [added]).lines,
    ).toHaveLength(2);
    expect(
      appendLibraryKit([existing], [{ ...added, artworkId: id }]).lines,
    ).toHaveLength(2);
  });
});
