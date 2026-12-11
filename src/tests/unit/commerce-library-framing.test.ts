import { describe, expect, it } from "vitest";
import {
  sameLibraryFrame,
  suggestLibraryFrame,
} from "@/domain/commerce/library-framing";
import {
  libraryKitFingerprint,
  libraryKitSchema,
} from "@/domain/commerce/library-cart";
import { artworkImagePlacement } from "@/domain/artwork/framing";
import { calculatePrintGuideDimensions } from "@/domain/artwork/geometry";
import { discoverySource } from "../fixtures/commerce-discovery";
const geometry = discoverySource.geometry!,
  margins = discoverySource.margins;
describe("campaign kit frame", () => {
  it.each([
    [100, 100],
    [400, 100],
    [100, 400],
  ])(
    "centers the complete %s x %s original in the visible face",
    (width, height) => {
      const frame = suggestLibraryFrame(width, height, geometry, margins);
      const size = calculatePrintGuideDimensions({
        safeWidthMm: geometry.widthMm,
        safeHeightMm: geometry.heightMm,
        sangriaIncrementMm: margins.safeMarginMm,
        cutIncrementMm: margins.bleedMm,
      });
      const placed = artworkImagePlacement(
        width,
        height,
        size.cutWidthMm,
        size.cutHeightMm,
        frame,
      );
      expect(placed.width).toBeLessThanOrEqual(size.sangriaWidthMm + 0.01);
      expect(placed.height).toBeLessThanOrEqual(size.sangriaHeightMm + 0.01);
      expect(placed.x + placed.width / 2).toBeCloseTo(size.cutWidthMm / 2);
      expect(placed.y + placed.height / 2).toBeCloseTo(size.cutHeightMm / 2);
    },
  );
  it("compares the saved frame, not JSON key order, and keeps old unframed requests compatible", () => {
    const frame = suggestLibraryFrame(100, 100, geometry, margins);
    expect(sameLibraryFrame({ geometryHash: "hash", ...frame }, frame)).toBe(
      true,
    );
    expect(sameLibraryFrame({ ...frame, scale: 2 }, frame)).toBe(false);
    expect(sameLibraryFrame(null, frame)).toBe(false);
    expect(sameLibraryFrame(null, undefined)).toBe(true);
  });
  it("validates frames and includes framing in the idempotency fingerprint", () => {
    const id = "11111111-1111-4111-8111-111111111111";
    const input = {
      requestId: id,
      artworkId: id,
      artworkVersion: id,
      revision: 0,
      intent: "purchase",
      items: [
        {
          productId: id,
          quantity: 10,
          crop: suggestLibraryFrame(100, 100, geometry, margins),
        },
      ],
    };
    const parsed = libraryKitSchema.parse(input);
    expect(
      libraryKitSchema.safeParse({
        ...input,
        items: [
          { ...input.items[0], crop: { ...input.items[0].crop, scale: 10 } },
        ],
      }).success,
    ).toBe(false);
    expect(
      libraryKitSchema.safeParse({
        ...input,
        items: [
          {
            ...input.items[0],
            crop: { ...input.items[0].crop, approved: true },
          },
        ],
      }).success,
    ).toBe(false);
    expect(libraryKitFingerprint(parsed)).not.toBe(
      libraryKitFingerprint({
        ...parsed,
        items: [
          {
            ...parsed.items[0],
            crop: { ...parsed.items[0].crop!, scale: 1.3 },
          },
        ],
      }),
    );
  });
});
