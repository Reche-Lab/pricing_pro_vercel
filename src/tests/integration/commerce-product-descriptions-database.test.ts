// @vitest-environment node
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { commerceMerchantFeed } from "@/services/commerce/merchant-feed";
import { storeProductMetadata, storeProductStructuredData } from "@/services/commerce/product-seo";
import { discoveryProduct, discoverySettings } from "../fixtures/commerce-discovery";

const connectionString = process.env.COMMERCE_DESCRIPTION_TEST_DATABASE_URL;
const slugs = ["botton-2-5-cm", "botton-3-5-cm", "botton-4-5-cm", "botton-5-5-cm", "abridor-de-garrafa-com-ima-redondo-5-5cm", "chaveiro-dupla-face-3-5cm-aro-branco", "chaveiro-dupla-face-3-5cm-aro-preto", "chaveiro-uma-face-3-5cm", "espelho-5-5cm-personalizado", "ima-5-5cm-redondo"];
describe.skipIf(!connectionString)("Ground Shop editorial migration in isolated PostgreSQL", () => {
  let pool: pg.Pool, migration: string;
  const tenant = randomUUID(), other = randomUUID();
  beforeAll(async () => {
    const url = new URL(connectionString!);
    if (url.hostname !== "127.0.0.1" || !/^\/commerce_test_descriptions_[a-z0-9_]+$/.test(url.pathname)) throw new Error("Only an empty local commerce_test_descriptions_* database is allowed.");
    pool = new pg.Pool({ connectionString, max: 2 });
    if ((await pool.query("select to_regclass('public.commerce_products') as existing")).rows[0].existing) throw new Error("A new empty database is required.");
    await pool.query(`create table tenants(id uuid primary key, slug text not null unique);
      create table commerce_stores(tenant_id uuid primary key references tenants(id), revision integer not null default 1, updated_at timestamptz default now());
      create table commerce_products(id uuid primary key default gen_random_uuid(), tenant_id uuid references commerce_stores(tenant_id), slug text, snapshot jsonb not null, active boolean not null default true, updated_at timestamptz default now());
      create table audit_logs(tenant_id uuid, action text, entity_type text, entity_id uuid, metadata jsonb);
      insert into tenants values('${tenant}','ground-shop'),('${other}','another-store');
      insert into commerce_stores(tenant_id) values('${tenant}'),('${other}');`);
    migration = await readFile(new URL("../../../supabase/migrations/0103_ground_shop_product_descriptions.sql", import.meta.url), "utf8");
  });
  afterAll(async () => { await pool?.end(); });
  beforeEach(async () => {
    await pool.query("truncate commerce_products,audit_logs");
    await pool.query("update commerce_stores set revision=1");
  });
  async function insert(slug: string, description: unknown = "", tenantId = tenant, active = true) {
    return (await pool.query("insert into commerce_products(tenant_id,slug,snapshot,active) values($1,$2,$3,$4) returning *", [tenantId, slug, { name: slug, description, pricingRule: "per_art", geometry: { shape: "circle", widthMm: 35 }, unitCents: 1200 }, active])).rows[0];
  }
  it("fills every known empty description with distinct Portuguese paragraphs within the editor limit", async () => {
    for (const [index, slug] of slugs.entries()) await insert(slug, ["", null, " \n\t "][index % 3]);
    await pool.query(migration);
    const rows = (await pool.query("select slug,snapshot->>'description' as description from commerce_products order by slug")).rows;
    expect(rows).toHaveLength(10);
    expect(new Set(rows.map(row => row.description)).size).toBe(10);
    for (const row of rows) {
      expect(row.description.length).toBeGreaterThan(500); expect(row.description.length).toBeLessThanOrEqual(4000);
      expect(row.description.split("\n\n")).toHaveLength(4);
      expect(row.description).toContain("Ground Shop");
      expect(row.description).not.toMatch(/<[^>]+>|\d+%|R\$|garantia vitalícia|à prova d.água/i);
    }
  });
  it("preserves descriptions, other tenants, unknown products, inactive publications and every other snapshot field", async () => {
    const changed = await insert(slugs[1]);
    await insert(slugs[0], "Botton 2,5 cm de alta qualidade");
    await insert(slugs[1], "", other);
    await insert("novo-produto");
    await insert(slugs[2], "", tenant, false);
    const before = (await pool.query("select id,slug,snapshot,active from commerce_products order by id")).rows;
    await pool.query(migration);
    const after = (await pool.query("select id,slug,snapshot,active from commerce_products order by id")).rows;
    for (const row of before) {
      const updated = after.find(candidate => candidate.id === row.id)!;
      if (row.id !== changed.id) expect(updated).toEqual(row);
      else expect({ ...updated, snapshot: { ...updated.snapshot, description: "" } }).toEqual(row);
    }
    expect((await pool.query("select revision from commerce_stores where tenant_id=$1", [other])).rows[0].revision).toBe(1);
  });
  it("invalidates the store revision and records the exact changes only once, even when reapplied", async () => {
    await insert(slugs[1]); await insert(slugs[3]);
    await pool.query(migration);
    const before = (await pool.query("select * from commerce_products order by id")).rows;
    await pool.query(migration);
    expect((await pool.query("select * from commerce_products order by id")).rows).toEqual(before);
    expect((await pool.query("select revision from commerce_stores where tenant_id=$1", [tenant])).rows[0].revision).toBe(2);
    expect((await pool.query("select * from audit_logs")).rows).toEqual([expect.objectContaining({ tenant_id: tenant, action: "commerce.products.descriptions.seed", metadata: { migration: "0103_ground_shop_product_descriptions", productCount: 2, productSlugs: [slugs[1], slugs[3]] } })]);
  });
  it("passes the saved description through to SEO, Product schema and Merchant Center without changing offers", async () => {
    await insert(slugs[4]); await pool.query(migration);
    const description = (await pool.query("select snapshot->>'description' as description from commerce_products")).rows[0].description;
    const product = { ...discoveryProduct, slug: slugs[4], name: "Abridor de garrafa com Ímã - Redondo 5,5cm", category: "Abridor", description, merchant: { enabled: true, identifiersAbsent: true, brand: "Ground Shop", gtin: "", mpn: "" } };
    const intro = description.split("\n\n")[0];
    const metadata = storeProductMetadata("ground-shop", product, discoverySettings, true);
    expect(metadata.description).toContain("Abridor de garrafa personalizado com ímã");
    const data = storeProductStructuredData("ground-shop", product, discoverySettings)["@graph"][0];
    expect(data.description).toBe(metadata.description);
    expect(data.offers.price).toBe((product.quantityPricing!.minimumPurchase.totalCents / 100).toFixed(2));
    const feed = commerceMerchantFeed("ground-shop", discoverySettings, [product]);
    expect(feed).toContain(intro); expect(feed).toContain(description);
    expect(feed).toContain(`<g:id>${product.id}</g:id>`);
  });
});
