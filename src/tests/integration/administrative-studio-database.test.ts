// @vitest-environment node
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getPool } from "@/lib/db/client";
import {
  insertStudioAsset,
  listStudioProjects,
  saveStudioProject,
  studioVersions,
} from "@/repositories/studio";
import { initialStudioArtwork } from "@/domain/artwork/creation-studio";
import { addQuoteItemArtwork } from "@/repositories/quotes";

const url = process.env.STUDIO_TEST_DATABASE_URL;
describe.skipIf(!url)("administrative studio in disposable PostgreSQL", () => {
  const tenant = randomUUID(),
    other = randomUUID(),
    actor = randomUUID(),
    variant = randomUUID(),
    foreignVariant = randomUUID(),
    project = randomUUID();
  beforeAll(async () => {
    if (
      !url ||
      new URL(url).hostname !== "127.0.0.1" ||
      !new URL(url).pathname.startsWith("/studio_test_")
    )
      throw new Error(
        "Only disposable local studio_test_* databases are allowed.",
      );
    process.env.DATABASE_URL = url;
    process.env.DATABASE_SSL = "false";
    const pool = getPool();
    await pool.query(
      "do $$ begin if not exists(select 1 from pg_roles where rolname='anon') then create role anon; end if; if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if; end $$",
    );
    for (const name of [
      "0001_multitenant_core.sql",
      "0002_rls_policies.sql",
      "0010_user_management_policies.sql",
      "0028_quote_item_artworks.sql",
      "0032_quote_edit_audit.sql",
      "0036_artwork_production.sql",
      "0037_artwork_production_workflow.sql",
      "0047_artwork_retouch_versions.sql",
      "0051_active_artwork_versions.sql",
      "0105_administrative_creation_studio.sql",
    ])
      await pool.query(await readFile(`supabase/migrations/${name}`, "utf8"));
    await pool.query(
      await readFile(
        "supabase/migrations/0105_administrative_creation_studio.sql",
        "utf8",
      ),
    );
    await pool.query(
      "insert into tenants(id,name,slug) values($1,'Studio','studio-test'),($2,'Other','other-test')",
      [tenant, other],
    );
    await pool.query(
      "insert into app_users(id,name,email,password_hash) values($1,'Author','studio@example.test','not-used')",
      [actor],
    );
    await pool.query(
      "insert into tenant_members(tenant_id,user_id,role_id) select $1,$2,id from roles where key='owner'",
      [tenant, actor],
    );
    for (const [id, owner] of [
      [variant, tenant],
      [foreignVariant, other],
    ]) {
      const p = (
        await pool.query(
          "insert into products(tenant_id,name,slug,category) values($1,'Chaveiro',$2,'Chaveiros') returning id",
          [owner, id],
        )
      ).rows[0].id;
      await pool.query(
        "insert into product_variants(id,tenant_id,product_id,name,sku,unit_cost,unit_weight_kg) values($1::uuid,$2,$3,'35mm',$1::text,1,0.01)",
        [id, owner, p],
      );
    }
  });
  afterAll(async () => {
    await getPool().end();
    globalThis.__pricingPool = undefined;
  });
  const document = () => ({
    name: "Projeto de teste",
    variantId: variant,
    recipe: initialStudioArtwork(),
    retouchedAssetId: null,
  });
  it("persists recipe, author and revisions without exposing projects to another tenant", async () => {
    const first = await saveStudioProject(
      actor,
      tenant,
      project,
      0,
      document(),
    );
    expect(first.revision).toBe(1);
    const saved = await listStudioProjects(actor, tenant);
    expect(saved[0]).toMatchObject({
      name: "Projeto de teste",
      author: "Author",
      revision: 1,
      variantId: variant,
    });
    expect(await listStudioProjects(actor, other)).toEqual([]);
  });
  it("allows only one concurrent update and retains only ten recoverable versions", async () => {
    const races = await Promise.allSettled(
      [1, 2].map((n) =>
        saveStudioProject(actor, tenant, project, 1, {
          ...document(),
          name: `Concorrência ${n}`,
        }),
      ),
    );
    expect(races.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(
      (races.find((r) => r.status === "rejected") as PromiseRejectedResult)
        .reason.status,
    ).toBe(409);
    for (let revision = 2; revision < 13; revision++)
      await saveStudioProject(actor, tenant, project, revision, document());
    const versions = await studioVersions(actor, tenant, project);
    expect(versions).toHaveLength(10);
    expect(versions[0].revision).toBe(13);
    expect(versions.at(-1)?.revision).toBe(4);
  });
  it("rejects cross-tenant assets and product references and hydrates server-owned image metadata", async () => {
    const foreign = await insertStudioAsset(actor, other, {
      file_name: "photo.webp",
      mime_type: "image/webp",
      file_size: 10,
      width: 100,
      height: 200,
      data_url: "data:image/webp;base64,AQ==",
      storage_path: null,
    });
    const doc = document();
    doc.recipe.backgroundImage = {
      asset: foreign,
      scale: 1,
      offsetX: 0,
      offsetY: 0,
      fillColor: "#ffffff",
    };
    await expect(
      saveStudioProject(actor, tenant, randomUUID(), 0, doc),
    ).rejects.toThrow(/nesta empresa/);
    await expect(
      saveStudioProject(actor, tenant, randomUUID(), 0, {
        ...document(),
        variantId: foreignVariant,
      }),
    ).rejects.toThrow(/não está disponível/);
    const own = await insertStudioAsset(actor, tenant, {
      file_name: "own.webp",
      mime_type: "image/webp",
      file_size: 10,
      width: 200,
      height: 100,
      data_url: "data:image/webp;base64,AQ==",
      storage_path: null,
    });
    doc.recipe.backgroundImage.asset = {
      ...own,
      width: 1,
      height: 1,
      fileName: "untrusted.webp",
    };
    const saved = await saveStudioProject(actor, tenant, randomUUID(), 0, doc);
    expect(saved.document.recipe.backgroundImage?.asset).toMatchObject({
      width: 200,
      height: 100,
      fileName: "own.webp",
    });
  });
  async function quoteFixture() {
    const quoteId = randomUUID(),
      itemId = randomUUID();
    await getPool().query(
      "insert into quotes(id,tenant_id,created_by,grand_total) values($1,$2,$3,100)",
      [quoteId, tenant, actor],
    );
    await getPool().query(
      "insert into quote_items(id,tenant_id,quote_id,product_variant_id,description,quantity,unit_price,total_price) values($1,$2,$3,$4,'Chaveiro',50,2,100)",
      [itemId, tenant, quoteId, variant],
    );
    return { quoteId, itemId };
  }
  const artworkFile = {
    fileName: "studio.png",
    mimeType: "image/png",
    fileSize: 1,
    dataUrl: "data:image/png;base64,AQ==",
  };
  it("attaches only once under concurrent retry and preserves quote pricing and quantities", async () => {
    const { quoteId, itemId } = await quoteFixture(),
      operationId = randomUUID();
    const command = {
      artworkName: "Studio",
      artworkFile,
      productionQuantity: 20,
      studioTransfer: { operationId, variantId: variant },
    };
    const results = await Promise.all(
      [1, 2].map(() =>
        addQuoteItemArtwork(actor, tenant, quoteId, itemId, command),
      ),
    );
    expect(results.map((result) => result.id)).toEqual([
      operationId,
      operationId,
    ]);
    const assets = await getPool().query(
      "select * from quote_item_artworks where quote_id=$1",
      [quoteId],
    );
    expect(assets.rowCount).toBe(1);
    expect(assets.rows[0]).toMatchObject({
      production_quantity: 20,
      approval_status: "pending",
    });
    const item = (
      await getPool().query(
        "select quantity,unit_price,total_price from quote_items where id=$1",
        [itemId],
      )
    ).rows[0];
    expect(item).toEqual({
      quantity: 50,
      unit_price: "2.0000",
      total_price: "100.0000",
    });
    expect(
      (
        await getPool().query("select grand_total from quotes where id=$1", [
          quoteId,
        ])
      ).rows[0].grand_total,
    ).toBe("100.0000");
  });
  it("replaces by a pending derivative, inherits copies and does not bypass an accepted quote", async () => {
    const { quoteId, itemId } = await quoteFixture();
    const original = await addQuoteItemArtwork(actor, tenant, quoteId, itemId, {
      artworkFile,
      productionQuantity: 15,
    });
    await getPool().query(
      "update quote_item_artworks set approval_status='approved' where id=$1",
      [original.id],
    );
    const derived = await addQuoteItemArtwork(actor, tenant, quoteId, itemId, {
      artworkFile,
      sourceKind: "retouch",
      parentArtworkId: original.id,
      studioTransfer: { operationId: randomUUID(), variantId: variant },
    });
    const versions = (
      await getPool().query(
        "select id,production_quantity,approval_status,is_active from quote_item_artworks where quote_id=$1",
        [quoteId],
      )
    ).rows;
    expect(versions.find((row) => row.id === original.id)).toMatchObject({
      is_active: false,
      approval_status: "approved",
    });
    expect(versions.find((row) => row.id === derived.id)).toMatchObject({
      is_active: true,
      approval_status: "pending",
      production_quantity: 15,
    });
    await getPool().query("update quotes set status='accepted' where id=$1", [
      quoteId,
    ]);
    await expect(
      addQuoteItemArtwork(actor, tenant, quoteId, itemId, {
        artworkFile,
        studioTransfer: { operationId: randomUUID(), variantId: variant },
      }),
    ).rejects.toThrow(/fechado para edição/);
  });
  it("refuses mismatched quote variants and other tenants before inserting", async () => {
    const { quoteId, itemId } = await quoteFixture();
    await expect(
      addQuoteItemArtwork(actor, tenant, quoteId, itemId, {
        artworkFile,
        studioTransfer: {
          operationId: randomUUID(),
          variantId: foreignVariant,
        },
      }),
    ).rejects.toThrow(/produto do orçamento mudou/);
    await expect(
      addQuoteItemArtwork(actor, other, quoteId, itemId, {
        artworkFile,
        studioTransfer: { operationId: randomUUID(), variantId: variant },
      }),
    ).rejects.toThrow(/não encontrado/);
    expect(
      (
        await getPool().query(
          "select count(*) from quote_item_artworks where quote_id=$1",
          [quoteId],
        )
      ).rows[0].count,
    ).toBe("0");
  });
  it("denies direct anonymous and authenticated table access", async () => {
    const client = await getPool().connect();
    try {
      for (const role of ["anon", "authenticated"]) {
        await client.query(`set role ${role}`);
        await expect(
          client.query("select * from studio_projects"),
        ).rejects.toMatchObject({ code: "42501" });
        await client.query("reset role");
      }
    } finally {
      await client.query("reset role");
      client.release();
    }
  });
});
