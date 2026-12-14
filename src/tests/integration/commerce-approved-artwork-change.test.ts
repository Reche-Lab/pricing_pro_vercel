// @vitest-environment node
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getPool } from "@/lib/db/client";
import {
  authorizedCommerceOrder,
  assertCommerceProofsReady,
  mutateCommerceProof,
  readCommerceProofs,
} from "@/services/commerce/order-artworks";
import { geometryHash } from "@/repositories/commerce";
import { discoverySource } from "../fixtures/commerce-discovery";
const storage = vi.hoisted(
  () => new Map<string, { bytes: Uint8Array; contentType: string }>(),
);
vi.mock("@/services/storage/artwork-storage", async (original) => ({
  ...(await original<typeof import("@/services/storage/artwork-storage")>()),
  uploadArtworkObject: vi.fn(
    async (file: { path: string; bytes: Uint8Array; contentType: string }) => {
      storage.set(file.path, file);
      return file.path;
    },
  ),
  downloadArtworkObject: vi.fn(
    async (path: string) => storage.get(path) ?? null,
  ),
  deleteArtworkObject: vi.fn(async (path: string) => storage.delete(path)),
}));
const url = process.env.COMMERCE_TEST_DATABASE_URL;
describe.skipIf(!url)(
  "administrative approved artwork changes in isolated Postgres",
  () => {
    let actor: string;
    let replacement: {
      fileName: string;
      fileSize: number;
      mimeType: string;
      dataUrl: string;
    };
    beforeAll(async () => {
      if (
        !url ||
        new URL(url).hostname !== "127.0.0.1" ||
        !new URL(url).pathname.startsWith("/commerce_test_")
      )
        throw new Error("Use an isolated local database.");
      vi.stubEnv("DATABASE_URL", url);
      vi.stubEnv("DATABASE_SSL", "false");
      vi.stubEnv("COMMERCE_ENABLED", "true");
      actor = (
        await getPool().query(
          "insert into app_users(email,name,password_hash) values($1,'Maria da produção','test') returning id",
          [`proof-${randomUUID()}@example.test`],
        )
      ).rows[0].id;
      const bytes = await sharp({
        create: { width: 140, height: 100, channels: 4, background: "#00aa88" },
      })
        .png()
        .toBuffer();
      storage.set("original.webp", { bytes, contentType: "image/png" });
      storage.set("approved.png", { bytes, contentType: "image/png" });
      replacement = {
        fileName: "nova-marca.png",
        mimeType: "image/png",
        fileSize: bytes.length,
        dataUrl: `data:image/png;base64,${bytes.toString("base64")}`,
      };
    });
    afterAll(async () => {
      await getPool().end();
      globalThis.__pricingPool = undefined;
      vi.unstubAllEnvs();
    });
    async function fixture() {
      const db = getPool();
      const tenant = (
        await db.query(
          "insert into tenants(name,slug) values('Proof test',$1) returning id",
          [`proof-${randomUUID()}`],
        )
      ).rows[0].id;
      await db.query(
        "insert into commerce_stores(tenant_id,enabled,settings) values($1,true,'{}')",
        [tenant],
      );
      const customer = (
        await db.query(
          "insert into commerce_customers(tenant_id,name,email) values($1,'Cliente','cliente@example.test') returning id",
          [tenant],
        )
      ).rows[0].id;
      const session = (
        await db.query(
          "insert into commerce_sessions(tenant_id,customer_id,token_hash) values($1,$2,$3) returning id",
          [tenant, customer, randomUUID()],
        )
      ).rows[0].id;
      const parent = (
        await db.query(
          "insert into products(tenant_id,name,slug,category) values($1,'Chaveiro','chaveiro','Teste') returning id",
          [tenant],
        )
      ).rows[0].id;
      const variant = (
        await db.query(
          "insert into product_variants(tenant_id,product_id,name) values($1,$2,'35mm') returning id",
          [tenant, parent],
        )
      ).rows[0].id;
      const product = {
        ...discoverySource,
        id: randomUUID(),
        variantId: variant,
        artworkOptions: {
          doubleSided: true,
          allowTeamPreparation: true,
          discountFixedCents: 100,
          maxDiscountPercent: 10,
        },
      };
      await db.query(
        "insert into commerce_products(id,tenant_id,variant_id,snapshot) values($1,$2,$3,$4)",
        [product.id, tenant, variant, JSON.stringify(product)],
      );
      const art = (
        await db.query(
          "insert into commerce_artworks(tenant_id,session_id,product_id,storage_path,file_name,content_hash) values($1,$2,$3,'original.webp','original.png','hash') returning id",
          [tenant, session, product.id],
        )
      ).rows[0].id;
      const line = randomUUID();
      const id = (
        await db.query(
          "insert into commerce_orders(tenant_id,customer_id,session_id,cart_revision,snapshot,subtotal_cents,shipping_cents,total_cents,provider,payment_environment,payment_status) values($1,$2,$3,0,$4,5000,1000,6000,'manual','production','paid') returning id",
          [
            tenant,
            customer,
            session,
            {
              lines: [
                {
                  id: line,
                  productId: product.id,
                  artworkId: art,
                  quantity: 10,
                  artworkName: "Marca",
                },
              ],
              products: [product],
            },
          ],
        )
      ).rows[0].id;
      for (const side of ["front", "back"])
        await db.query(
          "insert into commerce_artwork_proofs(tenant_id,order_id,line_id,side,artwork_id,source_path,prepared_path,crop,approved_at,reviewed_at,published_at) values($1,$2,$3,$4,$5,'original.webp','approved.png',$6,now(),now(),now())",
          [
            tenant,
            id,
            line,
            side,
            art,
            {
              scale: 1,
              offsetX: 0,
              offsetY: 0,
              rotationDegrees: 0,
              geometryHash: geometryHash(product),
            },
          ],
        );
      const order = await authorizedCommerceOrder(tenant, id, null);
      return { tenant, id, line, customer, order };
    }
    const reason = "Cliente solicitou correção da marca por WhatsApp.";
    const call = (
      f: Awaited<ReturnType<typeof fixture>>,
      action = "reopen",
      extra = {},
      override = true,
      user: string | null = actor,
    ) =>
      mutateCommerceProof(
        new Request("https://test.local/proofs", {
          method: "POST",
          body: JSON.stringify({
            action,
            lineId: f.line,
            side: "front",
            revision: 1,
            note: reason,
            confirmApprovedChange: true,
            ...extra,
          }),
        }),
        f.order,
        user,
        false,
        override,
      );
    const proof = async (
      f: Awaited<ReturnType<typeof fixture>>,
      side = "front",
    ) =>
      (
        await getPool().query(
          "select * from commerce_artwork_proofs where tenant_id=$1 and order_id=$2 and line_id=$3 and side=$4",
          [f.tenant, f.id, f.line, side],
        )
      ).rows[0];
    it("requires an administrator, explicit confirmation and a meaningful reason, even through direct API calls", async () => {
      const f = await fixture();
      await expect(call(f, "reopen", {}, false)).rejects.toMatchObject({
        status: 403,
      });
      await expect(call(f, "reopen", {}, true, null)).rejects.toMatchObject({
        status: 403,
      });
      await expect(
        call(f, "reopen", { confirmApprovedChange: false }),
      ).rejects.toMatchObject({ status: 400 });
      await expect(call(f, "reopen", { note: "ajuste" })).rejects.toMatchObject(
        { status: 400 },
      );
      await expect(
        call(f, "source", { ...replacement }, false),
      ).rejects.toMatchObject({ status: 403 });
      expect((await proof(f)).approved_at).not.toBeNull();
      expect((await proof(f)).revision).toBe(1);
    });
    it("reopens only the selected face, preserves the previous proof and records a private audit trail", async () => {
      const f = await fixture();
      await expect(
        assertCommerceProofsReady(getPool(), f.order),
      ).resolves.toBeUndefined();
      expect(await (await call(f)).json()).toMatchObject({ revision: 2 });
      expect(await proof(f)).toMatchObject({
        revision: 2,
        source_path: "original.webp",
        prepared_path: "approved.png",
        approved_at: null,
        reviewed_at: null,
        published_at: null,
        prepared_by: actor,
      });
      expect((await proof(f, "back")).approved_at).not.toBeNull();
      await expect(
        assertCommerceProofsReady(getPool(), f.order),
      ).rejects.toMatchObject({ status: 409 });
      await expect(
        call(f, "approve", { note: undefined }, false, null),
      ).rejects.toMatchObject({ status: 409 });
      const event = (
        await getPool().query(
          "select metadata from commerce_order_events where tenant_id=$1 and order_id=$2 and type='artwork.reopen'",
          [f.tenant, f.id],
        )
      ).rows[0].metadata;
      expect(event).toMatchObject({
        actorId: actor,
        actorName: "Maria da produção",
        note: reason,
        previousRevision: 1,
        revision: 2,
        previouslyApproved: true,
        previous: { sourcePath: "original.webp", preparedPath: "approved.png" },
      });
      const admin = await (
        await readCommerceProofs(
          new Request("https://test.local/proofs"),
          f.order,
          true,
          true,
          false,
          true,
        )
      ).json();
      expect(admin.canOverrideApproval).toBe(true);
      expect(admin.proofs[0].changes[0]).toMatchObject({
        actorId: actor,
        actorName: "Maria da produção",
        note: reason,
      });
      const buyer = await (
        await readCommerceProofs(
          new Request("https://test.local/proofs"),
          f.order,
        )
      ).json();
      expect(buyer.proofs[0]).not.toHaveProperty("changes");
      expect(buyer).not.toHaveProperty("canOverrideApproval");
      const audit = (
        await getPool().query(
          "select actor_user_id,metadata from audit_logs where tenant_id=$1 and entity_id=$2 and action='commerce.artwork.reopen'",
          [f.tenant, f.id],
        )
      ).rows;
      expect(audit).toHaveLength(1);
      expect(audit[0].actor_user_id).toBe(actor);
      expect(
        (await authorizedCommerceOrder(f.tenant, f.id, null)).total_cents,
      ).toBe(6000);
    });
    it("replaces the source in one transaction and never reuses the old approval or crop", async () => {
      const f = await fixture();
      await call(f, "source", replacement);
      const next = await proof(f);
      expect(next).toMatchObject({
        revision: 2,
        approved_at: null,
        reviewed_at: null,
        published_at: null,
        prepared_path: null,
        crop: null,
      });
      expect(next.source_path).not.toBe("original.webp");
      expect(storage.has(next.source_path)).toBe(true);
      expect(storage.has("original.webp")).toBe(true);
      expect(storage.has("approved.png")).toBe(true);
      expect((await proof(f, "back")).revision).toBe(1);
      await expect(
        readCommerceProofs(
          new Request(
            `https://test.local/proofs?asset=source&lineId=${f.line}&side=front`,
          ),
          f.order,
        ),
      ).rejects.toMatchObject({ status: 409 });
      expect(
        (
          await getPool().query(
            "select count(*)::int as count from commerce_order_notifications where tenant_id=$1 and order_id=$2 and event_type='artwork.review_requested'",
            [f.tenant, f.id],
          )
        ).rows[0].count,
      ).toBe(0);
    });
    it("rejects stale concurrent edits and keeps only the winning replacement file", async () => {
      const f = await fixture();
      const before = storage.size;
      const results = await Promise.allSettled([
        call(f, "source", replacement),
        call(f, "source", replacement),
      ]);
      expect(
        results.filter((item) => item.status === "fulfilled"),
      ).toHaveLength(1);
      expect((await proof(f)).revision).toBe(2);
      expect(storage.size).toBe(before + 1);
    });
    it.each(["production", "shipped", "completed", "cancelled", "refunded"])(
      "does not reopen an order frozen by %s",
      async (status) => {
        const f = await fixture();
        if (status === "cancelled")
          await getPool().query(
            "update commerce_orders set cancelled_at=now() where id=$1",
            [f.id],
          );
        else if (status === "refunded")
          await getPool().query(
            "update commerce_orders set payment_status='refunded' where id=$1",
            [f.id],
          );
        else
          await getPool().query(
            "update commerce_orders set fulfillment_status=$2 where id=$1",
            [f.id, status],
          );
        await expect(call(f)).rejects.toMatchObject({ status: 409 });
        expect((await proof(f)).approved_at).not.toBeNull();
      },
    );
  },
);
