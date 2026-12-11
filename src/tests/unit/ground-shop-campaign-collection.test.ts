// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { libraryCommandSchema, librarySlug } from "@/domain/commerce/library";
import { getPool } from "@/lib/db/client";
import { groundShopHealthSafetyCollection as collection, prepareGroundShopCampaigns, groundShopCampaignSummary, importGroundShopCampaigns } from "@/services/commerce/ground-shop-campaign-import";

vi.mock("@/lib/db/client", () => ({ getPool: vi.fn() }));
const id = "11111111-1111-4111-8111-111111111111";
describe("Ground Shop health and safety collection", () => {
  it("has exactly the requested eight files with valid titles, descriptions, tags, categories and campaigns", () => {
    expect(collection.artworks).toHaveLength(8);
    expect(collection.campaigns).toHaveLength(6);
    expect(new Set(collection.artworks.map(a => a.file)).size).toBe(8);
    expect(new Set(collection.artworks.map(a => a.key)).size).toBe(8);
    for (const category of collection.categories) {
      expect(librarySlug(category.slug)).toBe(category.slug);
      if (category.parent) expect(collection.categories.find(c => c.slug === category.parent)?.parent).toBeNull();
    }
    for (const campaign of collection.campaigns) {
      expect(collection.artworks.some(a => a.key === campaign.cover)).toBe(true);
      expect(libraryCommandSchema.safeParse({ action: "campaign.save", name: campaign.name, slug: campaign.slug, description: campaign.description, coverUrl: "https://example.test/cover.webp", status: "draft", featured: false, startsAt: null, endsAt: null }).success).toBe(true);
    }
    for (const art of collection.artworks) {
      expect(collection.categories.some(c => c.slug === art.category)).toBe(true);
      expect(art.campaigns.every(slug => collection.campaigns.some(c => c.slug === slug))).toBe(true);
      expect(libraryCommandSchema.safeParse({ action: "artwork.save", id, revision: 1, title: art.title, description: art.description, tags: art.tags, categoryId: id, campaignIds: [id], productIds: [id], status: "draft", editable: true, licenseNote: "Arquivo fornecido pela loja para revisão." }).success).toBe(true);
      expect(art.description).not.toMatch(/cura|certificado oficial|homologado|garantido|\d+%|R\$/i);
    }
  });
  it("preserves all eight original PNGs and prepares bounded private WebP sources and small previews", async () => {
    const assets = await prepareGroundShopCampaigns("assets/commerce/ground-shop-health-safety");
    expect(assets).toHaveLength(8);
    expect(assets.every(a => a.bytes.length <= 3145728 && a.thumbnail.length < 100000)).toBe(true);
    expect(assets.find(a => a.key === "janeiro-branco")).toMatchObject({ width: 2080, height: 2080 });
    expect(assets.find(a => a.key === "brigada-incendio")).toMatchObject({ width: 1254, height: 1254 });
    const summary = groundShopCampaignSummary(assets);
    expect(summary.artworks.every(a => typeof a.bytes === "number")).toBe(true);
    expect(summary.artworks.filter(a => a.reviewRequired).map(a => a.key)).toEqual(["primeiros-socorros"]);
  }, 20000);
  it("refuses unconfirmed commercial rights and incomplete imports before opening the database", async () => {
    await expect(importGroundShopCampaigns([], { expectedTenantId: id, apply: true, publish: true, rightsConfirmed: false })).rejects.toThrow("autorização");
    await expect(importGroundShopCampaigns([], { expectedTenantId: id, apply: false, publish: false, rightsConfirmed: false })).rejects.toThrow("incompleta");
    expect(getPool).not.toHaveBeenCalled();
  });
});
