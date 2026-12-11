// @vitest-environment node
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { libraryCommandSchema, librarySlug } from "@/domain/commerce/library";
import {
  groundShopWorldFlagsCollection as collection,
  groundShopHealthSafetyCollection,
  prepareGroundShopCampaigns,
  groundShopCampaignSummary,
} from "@/services/commerce/ground-shop-campaign-import";
const id = "11111111-1111-4111-8111-111111111111";
describe("Ground Shop world flags collection", () => {
  it("groups exactly the eleven supplied countries into one campaign and four regions", () => {
    expect(collection.artworks.map((art) => art.file)).toEqual([
      "bandeira-japao.png",
      "bandeira-reino-unido.png",
      "bandeira-alemanha.png",
      "bandeira-franca.png",
      "bandeira-italia.png",
      "bandeira-espanha.png",
      "bandeira-portugal.png",
      "bandeira-canada.png",
      "bandeira-estados-unidos.png",
      "bandeira-argentina.png",
      "bandeira-brasil.png",
    ]);
    expect(collection.campaigns).toHaveLength(1);
    expect(collection.categories).toHaveLength(5);
    expect(
      collection.artworks.every(
        (art) =>
          art.campaigns.length === 1 &&
          art.campaigns[0] === "bandeiras-do-mundo",
      ),
    ).toBe(true);
    expect(
      collection.artworks.filter((art) => art.category === "bandeiras-europa"),
    ).toHaveLength(6);
    expect(
      collection.artworks.filter(
        (art) => art.category === "bandeiras-america-norte",
      ),
    ).toHaveLength(2);
    expect(
      collection.artworks.filter(
        (art) => art.category === "bandeiras-america-sul",
      ),
    ).toHaveLength(2);
    expect(
      collection.artworks.filter((art) => art.category === "bandeiras-asia"),
    ).toHaveLength(1);
    expect(groundShopHealthSafetyCollection.artworks).toHaveLength(8);
  });
  it("uses unique descriptive content, bounded search terms and valid catalog commands", () => {
    expect(new Set(collection.artworks.map((art) => art.title)).size).toBe(11);
    expect(
      new Set(collection.artworks.map((art) => art.description)).size,
    ).toBe(11);
    for (const category of collection.categories) {
      expect(librarySlug(category.slug)).toBe(category.slug);
      if (category.parent)
        expect(
          collection.categories.find(
            (parent) => parent.slug === category.parent,
          )?.parent,
        ).toBeNull();
    }
    for (const campaign of collection.campaigns) {
      expect(
        libraryCommandSchema.safeParse({
          action: "campaign.save",
          name: campaign.name,
          slug: campaign.slug,
          description: campaign.description,
          coverUrl: "https://example.test/cover.webp",
          status: "draft",
          featured: false,
          startsAt: null,
          endsAt: null,
        }).success,
      ).toBe(true);
      expect(
        collection.artworks.some((art) => art.key === campaign.cover),
      ).toBe(true);
      expect(campaign.description).toContain("não bandeiras de tecido");
    }
    for (const art of collection.artworks) {
      expect(
        collection.categories.some(
          (category) => category.slug === art.category,
        ),
      ).toBe(true);
      expect(art.description.length).toBeGreaterThan(300);
      expect(art.description).not.toMatch(/frete grátis|oficial da|\d+%|R\$/i);
      expect(
        libraryCommandSchema.safeParse({
          action: "artwork.save",
          id,
          revision: 1,
          title: art.title,
          description: art.description,
          tags: art.tags,
          categoryId: id,
          campaignIds: [id],
          productIds: [id],
          status: "published",
          editable: true,
          licenseNote: "Imagem enviada pela loja para esta coleção.",
        }).success,
      ).toBe(true);
    }
    expect(
      collection.artworks.find((art) => art.key === "bandeira-reino-unido")
        ?.title,
    ).not.toMatch(/Inglaterra/);
  });
  it("preserves source resolution, transparency and black ink while preparing private files and thumbnails", async () => {
    const assets = await prepareGroundShopCampaigns(
      "assets/commerce/ground-shop-world-flags",
      collection,
    );
    expect(assets).toHaveLength(11);
    expect(
      assets.every(
        (art) =>
          art.width === 2080 &&
          art.height === 2080 &&
          art.bytes.length <= 3145728 &&
          art.thumbnail.length < 100000,
      ),
    ).toBe(true);
    for (const art of assets) {
      const original = await readFile(
        `assets/commerce/ground-shop-world-flags/${art.file}`,
      );
      expect(art.originalHash).toBe(
        createHash("sha256").update(original).digest("hex"),
      );
      const before = await sharp(original).ensureAlpha().raw().toBuffer();
      const after = await sharp(art.bytes).ensureAlpha().raw().toBuffer();
      // WebP may discard RGB hidden by full transparency; visible pixels and alpha must match.
      for (let index = 0; index < before.length; index += 4) {
        if (before[index + 3] === 0 && after[index + 3] === 0) {
          before.fill(0, index, index + 3);
          after.fill(0, index, index + 3);
        }
      }
      expect(before.equals(after)).toBe(true);
    }
    const summary = groundShopCampaignSummary(assets, collection);
    expect(summary.collection).toBe("ground-shop-world-flags-v1");
    expect(summary.artworks).toHaveLength(11);
    expect(
      summary.artworks.every(
        (art) => typeof art.bytes === "number" && !art.reviewRequired,
      ),
    ).toBe(true);
  }, 30000);
});
