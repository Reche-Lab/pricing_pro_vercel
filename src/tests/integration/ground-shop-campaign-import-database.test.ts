// @vitest-environment node
import { beforeAll, beforeEach, afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { getPool } from "@/lib/db/client";
import { importGroundShopCampaigns, prepareGroundShopCampaigns, groundShopWorldFlagsCollection } from "@/services/commerce/ground-shop-campaign-import";
import { uploadArtworkObject, deleteArtworkObject } from "@/services/storage/artwork-storage";
import { uploadCommerceImage } from "@/services/commerce/media";
import { readCommerceLibrary } from "@/repositories/commerce-library";
import { libraryQuerySchema } from "@/domain/commerce/library";
import { discoverySource } from "../fixtures/commerce-discovery";

vi.mock("@/services/storage/artwork-storage", async original => ({ ...await original<typeof import("@/services/storage/artwork-storage")>(), artworkStorageConfigured: () => true, uploadArtworkObject: vi.fn(async ({ path }: { path: string }) => path), deleteArtworkObject: vi.fn(async () => {}) }));
vi.mock("@/services/commerce/media", () => ({ uploadCommerceImage: vi.fn(async () => ({ url: `https://media.example.test/${randomUUID()}.webp` })) }));
const url = process.env.COMMERCE_CAMPAIGN_TEST_DATABASE_URL;
describe.skipIf(!url)("Ground Shop campaign import in isolated PostgreSQL", () => {
  let tenant: string, assets: Awaited<ReturnType<typeof prepareGroundShopCampaigns>>, flags: Awaited<ReturnType<typeof prepareGroundShopCampaigns>>;
  beforeAll(async () => {
    if (!url || new URL(url).hostname !== "127.0.0.1" || !new URL(url).pathname.startsWith("/commerce_test_campaign_")) throw new Error("An isolated commerce_test_campaign_* database is required.");
    vi.stubEnv("DATABASE_URL", url); vi.stubEnv("DATABASE_SSL", "false");
    tenant = (await getPool().query("select id from tenants where slug='ground-shop'")).rows[0].id;
    await getPool().query("insert into commerce_stores(tenant_id) values($1) on conflict(tenant_id) do nothing", [tenant]);
    const variants = (await getPool().query("select v.id from product_variants v join products p on p.id=v.product_id and p.tenant_id=v.tenant_id where v.tenant_id=$1 order by v.name limit 2", [tenant])).rows;
    expect(variants).toHaveLength(2);
    for (const [index, variant] of variants.entries()) await getPool().query("insert into commerce_products(tenant_id,variant_id,active,snapshot,slug) values($1,$2,true,$3,$4) on conflict(tenant_id,variant_id) do update set snapshot=excluded.snapshot,active=true", [tenant, variant.id, { ...discoverySource, variantId: variant.id }, index ? "botton-3-5-cm" : "botton-2-5-cm"]);
    assets = await prepareGroundShopCampaigns("assets/commerce/ground-shop-health-safety");
    flags = await prepareGroundShopCampaigns("assets/commerce/ground-shop-world-flags", groundShopWorldFlagsCollection);
  }, 20000);
  afterAll(async () => { await getPool().end(); globalThis.__pricingPool = undefined; vi.unstubAllEnvs(); });
  beforeEach(async () => {
    for (const table of ["commerce_library_products", "commerce_library_campaign_artworks", "commerce_library_artworks", "commerce_art_campaigns", "commerce_art_categories", "audit_logs"]) await getPool().query(`delete from ${table} where tenant_id=$1`, [tenant]);
    await getPool().query("update commerce_stores set art_library_enabled=false,revision=1 where tenant_id=$1", [tenant]);
    await getPool().query("insert into commerce_art_categories(tenant_id,name,slug) values($1,'Conscientização existente','conscientizacao')", [tenant]);
    vi.clearAllMocks();
  });
  afterEach(() => { vi.restoreAllMocks(); });
  const run = (apply = true, publish = false) => importGroundShopCampaigns(assets, { expectedTenantId: tenant, apply, publish, rightsConfirmed: apply });
  const runFlags = (apply = true, publish = false) => importGroundShopCampaigns(flags, { expectedTenantId: tenant, apply, publish, rightsConfirmed: apply }, groundShopWorldFlagsCollection);
  it("plans flags without mutation and publishes the eleven countries with product bindings and searchable regional categories", async () => {
    expect(await runFlags(false)).toMatchObject({ applied: false, collection: "ground-shop-world-flags-v1", newArtworks: expect.arrayContaining(["bandeira-brasil", "bandeira-japao"]) });
    expect(uploadArtworkObject).not.toHaveBeenCalled();
    await runFlags(true, true);
    const result = await readCommerceLibrary(tenant, libraryQuerySchema.parse({}));
    expect(result.total).toBe(11); expect(result.campaigns).toHaveLength(1);
    expect(result.campaigns[0].slug).toBe("bandeiras-do-mundo");
    expect(result.artworks.every(art => art.product_ids.length === 2 && art.status === "published")).toBe(true);
    expect((await readCommerceLibrary(tenant, libraryQuerySchema.parse({ q: "Japao" }))).total).toBe(1);
    expect((await readCommerceLibrary(tenant, libraryQuerySchema.parse({ q: "Reino Unido" }))).total).toBe(1);
    expect((await readCommerceLibrary(tenant, libraryQuerySchema.parse({ q: "Canada" }))).total).toBe(1);
    const europe = result.categories.find(category => category.slug === "bandeiras-europa")!;
    expect((await readCommerceLibrary(tenant, libraryQuerySchema.parse({ category: europe.id }))).total).toBe(6);
    expect(uploadArtworkObject).toHaveBeenCalledTimes(22); expect(uploadCommerceImage).toHaveBeenCalledOnce();
    expect(await runFlags(true, true)).toMatchObject({ applied: false, newArtworks: [] });
    expect(uploadArtworkObject).toHaveBeenCalledTimes(22);
  });
  it("keeps the existing health collection, its draft emblem and edited campaign descriptions unchanged", async () => {
    await run(true, true);
    await getPool().query("update commerce_art_campaigns set description='Texto revisado pela equipe' where tenant_id=$1 and slug='janeiro-branco'", [tenant]);
    const previous = (await getPool().query("select id,status,version from commerce_library_artworks where tenant_id=$1 order by id", [tenant])).rows;
    await runFlags(true, true);
    const all = (await getPool().query("select id,status,version from commerce_library_artworks where tenant_id=$1 order by id", [tenant])).rows;
    expect(all.filter(art => previous.some(original => original.id === art.id))).toEqual(previous);
    expect(all).toHaveLength(19);
    expect((await readCommerceLibrary(tenant, libraryQuerySchema.parse({}))).total).toBe(18);
    expect((await getPool().query("select description from commerce_art_campaigns where tenant_id=$1 and slug='janeiro-branco'", [tenant])).rows[0].description).toBe("Texto revisado pela equipe");
    expect(await run(true, true)).toMatchObject({ applied: false, newArtworks: [] });
  });
  it("plans the eight new arts without writing data, uploading images or enabling the library", async () => {
    expect(await run(false)).toMatchObject({ applied: false, newArtworks: expect.any(Array), reviewRequired: ["primeiros-socorros"] });
    expect(uploadArtworkObject).not.toHaveBeenCalled(); expect(uploadCommerceImage).not.toHaveBeenCalled();
    expect((await getPool().query("select count(*)::int as count from commerce_art_campaigns where tenant_id=$1", [tenant])).rows[0].count).toBe(0);
    expect((await getPool().query("select art_library_enabled from commerce_stores where tenant_id=$1", [tenant])).rows[0].art_library_enabled).toBe(false);
  });
  it("saves drafts and compatible product bindings while preserving the existing category", async () => {
    expect(await run()).toMatchObject({ applied: true, imported: expect.any(Array) });
    expect((await getPool().query("select status,count(*)::int as count from commerce_library_artworks where tenant_id=$1 group by status", [tenant])).rows).toEqual([{ status: "draft", count: 8 }]);
    expect((await getPool().query("select count(*)::int as count from commerce_library_products where tenant_id=$1", [tenant])).rows[0].count).toBe(16);
    expect((await getPool().query("select name from commerce_art_categories where tenant_id=$1 and slug='conscientizacao'", [tenant])).rows[0].name).toBe("Conscientização existente");
    expect((await getPool().query("select art_library_enabled from commerce_stores where tenant_id=$1", [tenant])).rows[0].art_library_enabled).toBe(false);
  });
  it("publishes seven arts and five campaigns, keeps the restricted emblem private, supports search and is idempotent", async () => {
    await run(true, true);
    const first = (await getPool().query("select id,status,version from commerce_library_artworks where tenant_id=$1 order by id", [tenant])).rows;
    expect(first.filter(a => a.status === "published")).toHaveLength(7);
    expect(first.filter(a => a.status === "draft")).toHaveLength(1);
    const visible = await readCommerceLibrary(tenant, libraryQuerySchema.parse({}));
    expect(visible.total).toBe(7); expect(visible.campaigns).toHaveLength(5);
    expect(visible.campaigns.some(c => c.slug === "primeiros-socorros")).toBe(false);
    expect((await readCommerceLibrary(tenant, libraryQuerySchema.parse({ q: "saude mental" }))).total).toBe(2);
    expect((await readCommerceLibrary(tenant, libraryQuerySchema.parse({ q: "CIPA" }))).total).toBe(1);
    expect(uploadArtworkObject).toHaveBeenCalledTimes(16); expect(uploadCommerceImage).toHaveBeenCalledTimes(5);
    expect(await run(true, true)).toMatchObject({ applied: false, newArtworks: [], preservedArtworks: expect.any(Array) });
    expect(uploadArtworkObject).toHaveBeenCalledTimes(16);
    expect((await getPool().query("select id,status,version from commerce_library_artworks where tenant_id=$1 order by id", [tenant])).rows).toEqual(first);
    expect((await getPool().query("select count(*)::int as count from audit_logs where tenant_id=$1", [tenant])).rows[0].count).toBe(1);
  });
  it("does not write to a tenant other than the explicitly expected Ground Shop", async () => {
    await expect(importGroundShopCampaigns(assets, { expectedTenantId: randomUUID(), apply: true, publish: true, rightsConfirmed: true })).rejects.toThrow("destino esperado");
    expect(uploadArtworkObject).not.toHaveBeenCalled();
    expect((await getPool().query("select count(*)::int as count from commerce_library_artworks where tenant_id=$1", [tenant])).rows[0].count).toBe(0);
  });
  it("cleans a failed private upload without publishing or creating catalog records", async () => {
    vi.mocked(uploadArtworkObject).mockRejectedValueOnce(new Error("Storage unavailable"));
    await expect(run(true, true)).rejects.toThrow("Storage unavailable");
    expect(deleteArtworkObject).toHaveBeenCalledOnce();
    expect((await getPool().query("select count(*)::int as count from commerce_library_artworks where tenant_id=$1", [tenant])).rows[0].count).toBe(0);
  });
  it("keeps the files when the commit result is uncertain instead of deleting a possibly committed collection", async () => {
    const pool = getPool(), client = await pool.connect(), originalQuery = client.query.bind(client);
    const querySpy = vi.spyOn(client, "query").mockImplementation((async (sql: string, values?: unknown[]) => {
      const result = await originalQuery(sql, values);
      if (sql === "commit") throw new Error("Connection lost after commit");
      return result;
    }) as never);
    const connectSpy = vi.spyOn(pool, "connect").mockResolvedValue(client as never);
    try { await expect(run(true, true)).rejects.toThrow("Connection lost after commit"); }
    finally { querySpy.mockRestore(); connectSpy.mockRestore(); }
    expect(deleteArtworkObject).not.toHaveBeenCalled();
    expect((await pool.query("select count(*)::int as count from commerce_library_artworks where tenant_id=$1", [tenant])).rows[0].count).toBe(8);
  });
});
