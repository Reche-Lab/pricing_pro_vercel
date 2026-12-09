// @vitest-environment node
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getPool } from "@/lib/db/client";
import { getCommerceStore } from "@/repositories/commerce";
import { requireCommercePreview } from "@/services/commerce/preview";
import { requireCommerceAdmin } from "@/services/commerce/http";
import { testSellerSettings, testStoreSeller } from "../fixtures/commerce-seller";

vi.mock("@/lib/db/client", () => ({ getPool: vi.fn() }));
vi.mock("@/services/commerce/http", () => ({ requireCommerceAdmin: vi.fn() }));
const socket = process.env.SELLER_TEST_PG_SOCKET;
describe.skipIf(!socket)("General seller projection in disposable PostgreSQL", () => {
  let pool: pg.Pool;
  const first = "11111111-1111-4111-8111-111111111111", second = "22222222-2222-4222-8222-222222222222";
  beforeAll(async () => {
    if (!socket || !/^\/tmp\/pricing-seller-pg\.[a-zA-Z0-9]+$/.test(socket)) throw new Error("A disposable seller-test Unix socket is required; DATABASE_URL is never used.");
    pool = new pg.Pool({ host: socket, port: 55487, user: "commerce_seller_test", database: "postgres", max: 1 });
    vi.mocked(getPool).mockReturnValue(pool);
    vi.stubEnv("COMMERCE_ENABLED", "true");
    await pool.query(`
      create table tenants(id uuid primary key,slug text,name text,status text,production_settings jsonb,
        company_document text,company_phone text,address_line text,address_number text,address_complement text,
        district text,city text,state text,postal_code text,pix_key text,billing_secret text);
      create table commerce_stores(tenant_id uuid primary key,enabled boolean,status text,platform_id uuid,
        revision int default 1,updated_at timestamptz default now(),art_library_enabled boolean default false,
        analytics_settings jsonb default '{}',settings jsonb);
      create table commerce_payment_connections(tenant_id uuid,payment_environment text);
      create table tenant_nfc_contracts(tenant_id uuid,policy jsonb);
      create function commerce_nfc_entitled(uuid) returns boolean language sql as 'select false';
    `);
    for (const [id, slug, name] of [[first, "ground-shop", testStoreSeller.companyName], [second, "another-shop", "Outro vendedor"]]) {
      const a = testStoreSeller.address;
      await pool.query("insert into tenants values($1,$2,$3,'active','{}',$4,$5,$6,$7,$8,$9,$10,$11,$12,'PRIVATE_PIX','PRIVATE_BILLING')", [id, slug, name, testStoreSeller.document, testStoreSeller.phone, a.street, a.number, a.complement, a.district, a.city, a.state, a.postalCode]);
      await pool.query("insert into commerce_stores(tenant_id,enabled,status,settings) values($1,true,'published',$2)", [id, JSON.stringify({ ...testSellerSettings, seller: { ...testStoreSeller, companyName: "FORGED_STORED_SELLER" } })]);
    }
    vi.mocked(requireCommerceAdmin).mockResolvedValue({ session: { tenantId: first } } as never);
  });
  afterAll(async () => { await pool?.end(); vi.unstubAllEnvs(); });
  it("uses General rather than a persisted projection and immediately reflects a changed address", async () => {
    const firstRead = await getCommerceStore("ground-shop", false, true);
    expect(firstRead?.settings.seller).toEqual(testStoreSeller);
    expect(JSON.stringify(firstRead)).not.toMatch(/PRIVATE_|FORGED_STORED/);
    await pool.query("update tenants set address_number='99' where id=$1", [first]);
    expect((await getCommerceStore("ground-shop"))?.settings.seller?.address.number).toBe("99");
  });
  it("omits the document/address from all public reads until another tenant explicitly enables disclosure", async () => {
    expect((await getCommerceStore("another-shop", false, true))?.settings.seller).toBeNull();
    expect((await getCommerceStore("another-shop"))?.settings.seller).toBeNull();
    await pool.query("update commerce_stores set settings=settings||'{\"publishSellerIdentity\":true}'::jsonb where tenant_id=$1", [second]);
    expect((await getCommerceStore("another-shop"))?.settings.seller?.companyName).toBe("Outro vendedor");
    await pool.query("update commerce_stores set settings=settings||'{\"publishSellerIdentity\":false}'::jsonb where tenant_id=$1", [first]);
    expect((await getCommerceStore("ground-shop", false, true))?.settings.seller).toBeNull();
  });
  it("allows review of a private draft only through the authenticated tenant-scoped preview", async () => {
    await pool.query("update commerce_stores set enabled=false,status='draft' where tenant_id=$1", [first]);
    expect(await getCommerceStore("ground-shop")).toBeNull();
    const preview = await requireCommercePreview("ground-shop");
    expect(preview.settings.seller?.companyName).toBe(testStoreSeller.companyName);
    expect(preview.settings.seller?.address.number).toBe("99");
    expect(JSON.stringify(preview)).not.toMatch(/PRIVATE_|FORGED_STORED/);
    await expect(requireCommercePreview("another-shop")).rejects.toMatchObject({ status: 404 });
  });
});
