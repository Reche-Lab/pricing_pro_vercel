// @vitest-environment node
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { createHash, randomUUID } from "node:crypto";
import sharp from "sharp";
import { getPool } from "@/lib/db/client";
import {
  commerceProducts,
  createBuyerSession,
  findBuyerSession,
  getCommerceStore,
  replaceCart,
  type BuyerSession,
  type CommerceProduct,
  type CommerceStore,
} from "@/repositories/commerce";
import { addLibraryKit } from "@/services/commerce/library-cart";
import { discoverySource } from "../fixtures/commerce-discovery";
import type { LibraryKitInput } from "@/domain/commerce/library-cart";
import { geometryHash } from "@/repositories/commerce";
const memory = vi.hoisted(() => ({
  files: new Map<string, { bytes: Uint8Array; contentType: string }>(),
  uploads: 0,
  failAt: 0,
  afterUpload: undefined as undefined | (() => Promise<void>),
}));
vi.mock("@/services/storage/artwork-storage", () => ({
  uploadArtworkObject: vi.fn(
    async (file: { path: string; bytes: Uint8Array; contentType: string }) => {
      memory.uploads++;
      if (memory.uploads === memory.failAt)
        throw new Error("Storage unavailable");
      memory.files.set(file.path, file);
      await memory.afterUpload?.();
      return file.path;
    },
  ),
  downloadArtworkObject: vi.fn(
    async (path: string) => memory.files.get(path) ?? null,
  ),
  deleteArtworkObject: vi.fn(async (path: string) => {
    memory.files.delete(path);
  }),
}));
const url = process.env.COMMERCE_TEST_DATABASE_URL;
describe.skipIf(!url)("atomic campaign kit in isolated Postgres", () => {
  let tenant: string,
    store: CommerceStore,
    products: CommerceProduct[],
    session: BuyerSession,
    art: { id: string; version: string },
    input: LibraryKitInput;
  beforeAll(async () => {
    if (
      !url ||
      !["127.0.0.1", "localhost"].includes(new URL(url).hostname) ||
      !new URL(url).pathname.startsWith("/commerce_test_")
    )
      throw new Error("Use an isolated commerce_test_ database.");
    process.env.DATABASE_URL = url;
    process.env.DATABASE_SSL = "false";
    process.env.COMMERCE_ENABLED = "true";
    const db = getPool(),
      slug = `kit-${randomUUID().slice(0, 8)}`;
    tenant = (
      await db.query(
        "insert into tenants(name,slug) values('Kit test',$1) returning id",
        [slug],
      )
    ).rows[0].id;
    await db.query(
      "insert into commerce_stores(tenant_id,enabled,status,art_library_enabled,settings) values($1,true,'published',true,$2)",
      [
        tenant,
        JSON.stringify({
          name: "Kit test",
          terms: "Condições do teste",
          pickupEnabled: true,
          pickupAddress: "Endereço de teste",
        }),
      ],
    );
    const parent = (
      await db.query(
        "insert into products(tenant_id,name,slug,category) values($1,'Modelos','modelos','Personalizados') returning id",
        [tenant],
      )
    ).rows[0].id;
    for (let i = 0; i < 2; i++) {
      const variant = (
        await db.query(
          "insert into product_variants(tenant_id,product_id,name) values($1,$2,$3) returning id",
          [tenant, parent, `Modelo ${i}`],
        )
      ).rows[0].id;
      await db.query(
        "insert into commerce_products(tenant_id,variant_id,active,snapshot) values($1,$2,true,$3)",
        [
          tenant,
          variant,
          JSON.stringify({
            ...discoverySource,
            id: undefined,
            variantId: variant,
            name: `Modelo ${i}`,
            slug: `modelo-${i}`,
            artworkOptions: {
              allowTeamPreparation: true,
              discountFixedCents: 100,
              maxDiscountPercent: 10,
              doubleSided: i === 1,
            },
          }),
        ],
      );
    }
    products = await commerceProducts(tenant);
    store = (await getCommerceStore(slug))!;
    const bytes = await sharp({
      create: { width: 160, height: 120, channels: 3, background: "#048568" },
    })
      .webp()
      .toBuffer();
    const path = `${tenant}/commerce/library/source.webp`;
    memory.files.set(path, { bytes, contentType: "image/webp" });
    art = (
      await db.query(
        "insert into commerce_library_artworks(tenant_id,title,search_text,status,storage_path,thumbnail_path,file_name,width,height,content_hash,license_note) values($1,'Minha campanha','minha campanha','published',$2,$2,'arte.webp',160,120,$3,'Original de teste') returning id,version",
        [tenant, path, createHash("sha256").update(bytes).digest("hex")],
      )
    ).rows[0];
    for (const product of products)
      await db.query(
        "insert into commerce_library_products(tenant_id,artwork_id,product_id) values($1,$2,$3)",
        [tenant, art.id, product.id],
      );
  });
  beforeEach(async () => {
    memory.uploads = 0;
    memory.failAt = 0;
    memory.afterUpload = undefined;
    const created = await createBuyerSession(tenant);
    session = (await findBuyerSession(tenant, created.token))!;
    input = {
      requestId: randomUUID(),
      artworkId: art.id,
      artworkVersion: art.version,
      revision: session.revision,
      intent: "purchase",
      items: products.map((product) => ({
        productId: product.id,
        quantity: 20,
      })),
    };
  });
  afterAll(async () => {
    await getPool().end();
    globalThis.__pricingPool = undefined;
  });
  async function current() {
    return (
      await getPool().query<BuyerSession>(
        "select * from commerce_sessions where tenant_id=$1 and id=$2",
        [tenant, session.id],
      )
    ).rows[0];
  }
  async function copies() {
    return (
      await getPool().query(
        "select * from commerce_artworks where tenant_id=$1 and session_id=$2",
        [tenant, session.id],
      )
    ).rows;
  }
  it("preserves existing items, attaches one pending artwork per model and repeats it on double-sided products", async () => {
    const existing = {
      id: randomUUID(),
      productId: products[0].id,
      quantity: 10,
      artworkName: "Outra arte",
      artworkId: null,
    };
    await replaceCart(store, session, 0, [existing]);
    session = await current();
    input.revision = session.revision;
    const result = await addLibraryKit(store, session, input),
      saved = await current(),
      arts = await copies();
    expect(saved.cart).toHaveLength(3);
    expect(saved.cart[0]).toEqual(existing);
    expect(result.models).toBe(2);
    expect(result.quantity).toBe(40);
    expect(result.items.every((item) => item.totalCents === 10000)).toBe(true);
    expect(arts).toHaveLength(2);
    expect(
      arts.every((row) => !row.crop && !row.prepared_path && !row.approved_at),
    ).toBe(true);
    expect(
      saved.cart.find(
        (line) =>
          line.productId ===
          products.find((p) => p.artworkOptions?.doubleSided)!.id,
      )!.backArtworkId,
    ).toBeTruthy();
    expect(arts.every((row) => memory.files.has(row.storage_path))).toBe(true);
    expect(
      (
        await getPool().query(
          "select count(*)::int as count from commerce_orders where tenant_id=$1 and session_id=$2",
          [tenant, session.id],
        )
      ).rows[0].count,
    ).toBe(0);
  });
  it("reconciles a successful retry before checking the stale cart revision and rejects changed payloads", async () => {
    const first = await addLibraryKit(store, session, input),
      uploads = memory.uploads;
    expect(await addLibraryKit(store, session, input)).toEqual({
      ...first,
      alreadyAdded: true,
    });
    expect(memory.uploads).toBe(uploads);
    expect((await current()).revision).toBe(1);
    expect(await copies()).toHaveLength(2);
    await expect(
      addLibraryKit(store, session, {
        ...input,
        items: [{ ...input.items[0], quantity: 21 }],
      }),
    ).rejects.toThrow("outros itens");
  });
  it("serializes concurrent identical requests into one kit and one receipt", async () => {
    const results = await Promise.all([
      addLibraryKit(store, session, input),
      addLibraryKit(store, session, input),
    ]);
    expect(results.filter((result) => result.alreadyAdded)).toHaveLength(1);
    expect((await current()).cart).toHaveLength(2);
    expect(await copies()).toHaveLength(2);
    expect(
      [...memory.files.keys()].filter((path) =>
        path.includes(`/${session.id}/`),
      ),
    ).toHaveLength(2);
  });
  it("rejects competing cart edits instead of overwriting them", async () => {
    const results = await Promise.allSettled([
      addLibraryKit(store, session, input),
      addLibraryKit(store, session, { ...input, requestId: randomUUID() }),
    ]);
    expect(
      results.filter((result) => result.status === "fulfilled"),
    ).toHaveLength(1);
    expect((await current()).revision).toBe(1);
    expect(await copies()).toHaveLength(2);
  });
  it("removes staged files and leaves the cart untouched if the second upload fails", async () => {
    memory.failAt = 2;
    await expect(addLibraryKit(store, session, input)).rejects.toThrow(
      "Storage unavailable",
    );
    expect((await current()).cart).toEqual([]);
    expect(await copies()).toHaveLength(0);
    expect(
      [...memory.files.keys()].filter((path) =>
        path.includes(`/${session.id}/`),
      ),
    ).toHaveLength(0);
  });
  it("reconciles a committed operation even when the connection loses its response", async () => {
    const pool = getPool(),
      connection = await pool.connect(),
      originalQuery = connection.query;
    connection.query = (async (sql: string, ...args: unknown[]) => {
      const result = await originalQuery.apply(connection, [
        sql,
        ...args,
      ] as never);
      if (sql === "commit") {
        connection.query = originalQuery;
        throw new Error("Commit response lost");
      }
      return result;
    }) as typeof connection.query;
    const connect = vi
      .spyOn(pool, "connect")
      .mockResolvedValueOnce(connection as never);
    try {
      await expect(addLibraryKit(store, session, input)).rejects.toThrow(
        "Commit response lost",
      );
      const uploaded = memory.uploads;
      expect((await current()).cart).toHaveLength(2);
      expect(
        (await copies()).every((row) => memory.files.has(row.storage_path)),
      ).toBe(true);
      expect((await addLibraryKit(store, session, input)).alreadyAdded).toBe(
        true,
      );
      expect(memory.uploads).toBe(uploaded);
    } finally {
      connection.query = originalQuery;
      connect.mockRestore();
    }
  });
  it("preserves a pending payment and removes all new staged artwork", async () => {
    const customer = (
      await getPool().query(
        "insert into commerce_customers(tenant_id,email,name) values($1,$2,'Kit buyer') returning id",
        [tenant, `${session.id}@example.test`],
      )
    ).rows[0].id;
    await getPool().query(
      "insert into commerce_orders(tenant_id,customer_id,session_id,cart_revision,snapshot,subtotal_cents,shipping_cents,total_cents,provider) values($1,$2,$3,0,'{}',100,0,100,'manual')",
      [tenant, customer, session.id],
    );
    await expect(addLibraryKit(store, session, input)).rejects.toMatchObject({
      status: 409,
      details: { code: "pending_order" },
    });
    expect((await current()).cart).toEqual([]);
    expect(await copies()).toHaveLength(0);
    expect(
      [...memory.files.keys()].filter((path) =>
        path.includes(`/${session.id}/`),
      ),
    ).toHaveLength(0);
  });
  it("merges a pristine previous selection without keeping redundant files", async () => {
    await addLibraryKit(store, session, input);
    session = await current();
    await addLibraryKit(store, session, {
      ...input,
      requestId: randomUUID(),
      revision: session.revision,
    });
    expect((await current()).cart.map((line) => line.quantity)).toEqual([
      40, 40,
    ]);
    expect(await copies()).toHaveLength(2);
    expect(
      [...memory.files.keys()].filter((path) =>
        path.includes(`/${session.id}/`),
      ),
    ).toHaveLength(2);
  });
  it("persists each product frame without approval, only merges identical frames and reconciles retries", async () => {
    const frame = {
      scale: 0.87,
      offsetX: 0,
      offsetY: 0,
      rotationDegrees: 0,
      backgroundColor: null,
    };
    input.items = input.items.map((item, index) => ({
      ...item,
      crop: { ...frame, scale: index ? 1.2 : 0.87 },
    }));
    const first = await addLibraryKit(store, session, input);
    let arts = await copies();
    for (const item of input.items) {
      const art = arts.find((row) => row.product_id === item.productId);
      expect(art.initial_crop).toEqual({
        ...item.crop,
        geometryHash: geometryHash(
          products.find((p) => p.id === item.productId)!,
        ),
      });
      expect(art.approved_at).toBeNull();
      expect(art.prepared_path).toBeNull();
      expect(art.crop).toBeNull();
    }
    expect(await addLibraryKit(store, session, input)).toEqual({
      ...first,
      alreadyAdded: true,
    });
    await expect(
      addLibraryKit(store, session, {
        ...input,
        items: [{ ...input.items[0], crop: { ...frame, scale: 1.4 } }],
      }),
    ).rejects.toThrow("outros itens");
    session = await current();
    await addLibraryKit(store, session, {
      ...input,
      requestId: randomUUID(),
      revision: session.revision,
    });
    expect((await current()).cart).toHaveLength(2);
    expect(await copies()).toHaveLength(2);
    session = await current();
    await addLibraryKit(store, session, {
      ...input,
      requestId: randomUUID(),
      revision: session.revision,
      items: [{ ...input.items[0], crop: { ...frame, scale: 1.4 } }],
    });
    arts = await copies();
    expect((await current()).cart).toHaveLength(3);
    expect(arts).toHaveLength(3);
    expect(arts.find((row) => row.initial_crop.scale === 1.4)).toBeTruthy();
    expect(
      arts
        .filter((row) => row.product_id === products[0].id)
        .map((row) => row.initial_crop.scale)
        .sort(),
    ).toEqual([0.87, 1.4]);
  });
  it("does not merge a customized selection carrying production instructions", async () => {
    await addLibraryKit(store, session, input);
    session = await current();
    const lines = session.cart.map((line) => ({
      ...line,
      productionNotes: "Manter minha revisão",
    }));
    await replaceCart(store, session, session.revision, lines);
    session = await current();
    await addLibraryKit(store, session, {
      ...input,
      requestId: randomUUID(),
      revision: session.revision,
    });
    expect((await current()).cart).toHaveLength(4);
    expect(await copies()).toHaveLength(4);
  });
  it("revalidates library publication after uploads and rolls back all staged work", async () => {
    memory.afterUpload = async () => {
      await getPool().query(
        "update commerce_library_artworks set status='draft' where tenant_id=$1 and id=$2",
        [tenant, art.id],
      );
    };
    try {
      await expect(addLibraryKit(store, session, input)).rejects.toThrow();
      expect((await current()).cart).toEqual([]);
      expect(await copies()).toHaveLength(0);
      expect(
        [...memory.files.keys()].filter((path) =>
          path.includes(`/${session.id}/`),
        ),
      ).toHaveLength(0);
    } finally {
      await getPool().query(
        "update commerce_library_artworks set status='published' where tenant_id=$1 and id=$2",
        [tenant, art.id],
      );
    }
  });
  it("blocks wrong versions, incompatible models, tenant crossover and stale cart revisions before uploading", async () => {
    await expect(
      addLibraryKit(store, session, { ...input, artworkVersion: randomUUID() }),
    ).rejects.toThrow("atualizada");
    await expect(
      addLibraryKit(store, session, {
        ...input,
        items: [{ productId: randomUUID(), quantity: 20 }],
      }),
    ).rejects.toThrow("disponível");
    await expect(
      addLibraryKit({ ...store, tenant_id: randomUUID() }, session, input),
    ).rejects.toThrow("disponível");
    await expect(
      addLibraryKit(store, session, { ...input, revision: 10 }),
    ).rejects.toThrow("carrinho mudou");
    expect(memory.uploads).toBe(0);
  });
  it("rolls back new copies when the cart limit prevents adding the whole kit", async () => {
    const lines = Array.from({ length: 40 }, () => ({
      id: randomUUID(),
      productId: products[0].id,
      quantity: 10,
      artworkId: null,
      artworkName: "Arte independente",
    }));
    await getPool().query(
      "update commerce_sessions set cart=$3 where tenant_id=$1 and id=$2",
      [tenant, session.id, JSON.stringify(lines)],
    );
    session = await current();
    await expect(
      addLibraryKit(store, session, { ...input, revision: session.revision }),
    ).rejects.toThrow("limite de grupos");
    expect((await current()).cart).toHaveLength(40);
    expect(await copies()).toHaveLength(0);
    expect(
      [...memory.files.keys()].filter((path) =>
        path.includes(`/${session.id}/`),
      ),
    ).toHaveLength(0);
  });
});
