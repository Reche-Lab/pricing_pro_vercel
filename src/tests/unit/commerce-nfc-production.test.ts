// @vitest-environment node
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/commerce/admin/orders/[orderId]/nfc/route";
import { requireCommerceOrderAccess } from "@/services/commerce/order-access";
import { commerceTransaction } from "@/repositories/commerce";
import { CommerceError } from "@/domain/commerce/commerce";
import type { PoolClient } from "pg";
vi.mock("@/services/commerce/order-access", () => ({ requireCommerceOrderAccess: vi.fn() }));
vi.mock("@/repositories/commerce", async original => ({ ...await original<typeof import("@/repositories/commerce")>(), commerceTransaction: vi.fn() }));
const id = "11111111-1111-4111-8111-111111111111", query = vi.fn();
const snapshot = { lines: [{ id: "line-a", quantity: 3, nfc: { mode: "team", source: "external", url: "https://example.com/a" } }] };
let order: Record<string, unknown>;
beforeEach(() => {
  vi.stubEnv("APP_URL", "https://app.example.com"); vi.stubEnv("COMMERCE_CUSTOM_DOMAINS", "");
  order = { id, tenant_id: "tenant-a", payment_status: "paid", payment_environment: "production", fulfillment_status: "production", snapshot };
  vi.mocked(requireCommerceOrderAccess).mockResolvedValue({ session: { tenantId: "tenant-a", userId: "staff" } } as Awaited<ReturnType<typeof requireCommerceOrderAccess>>);
  vi.mocked(commerceTransaction).mockImplementation(async callback => callback({ query } as unknown as PoolClient));
  query.mockImplementation(async (sql: string) => sql.startsWith("select *") ? { rows: [order], rowCount: 1 } : { rows: [], rowCount: 0 });
});
afterEach(() => { vi.unstubAllEnvs(); vi.resetAllMocks(); });
const call = (body: unknown = { confirmed: true, note: "Links gravados e conferidos fisicamente." }) => POST(new Request("https://app.example.com/api/commerce/admin/orders/nfc", { method: "POST", headers: { origin: "https://app.example.com" }, body: JSON.stringify(body) }), { params: Promise.resolve({ orderId: id }) });
describe("NFC physical verification audit", () => {
  it("requires staff permission and explicit confirmation without accepting an automatic success claim", async () => {
    vi.mocked(requireCommerceOrderAccess).mockRejectedValueOnce(new CommerceError("Sem permissão.", 403));
    expect((await call()).status).toBe(403); expect(query).not.toHaveBeenCalled();
    expect((await call({ note: "Teste", confirmed: false })).status).toBe(400); expect(query).not.toHaveBeenCalled();
    expect(requireCommerceOrderAccess).toHaveBeenCalledWith("commerce:orders:manage");
  });
  it.each([{ payment_status: "pending" }, { payment_environment: "test" }, { fulfillment_status: "received" }, { cancelled_at: "2026-12-05" }])("blocks physical verification outside a paid production order: %j", async patch => {
    Object.assign(order, patch); expect((await call()).status).toBe(409); expect(query.mock.calls.some(([sql]) => sql.startsWith("insert"))).toBe(false);
  });
  it("writes a tenant-scoped staff event with the exact instructions fingerprint, without changing order status", async () => {
    expect((await call()).status).toBe(200);
    expect(query.mock.calls[0][1]).toEqual(["tenant-a", id]);
    const insertion = query.mock.calls.find(([sql]) => sql.startsWith("insert"));
    expect(insertion?.[0]).toContain("'nfc.checked'");
    expect(JSON.parse(insertion![1][2])).toMatchObject({ actorId: "staff", fingerprint: expect.stringMatching(/^[a-f0-9]{64}$/) });
    expect(query.mock.calls.some(([sql]) => sql.startsWith("update"))).toBe(false);
  });
  it("does not duplicate an already recorded check", async () => {
    query.mockImplementation(async (sql: string) => sql.startsWith("select *") ? { rows: [order], rowCount: 1 } : { rows: [{ exists: 1 }], rowCount: 1 });
    expect((await call()).status).toBe(200); expect(query.mock.calls.some(([sql]) => sql.startsWith("insert"))).toBe(false);
  });
});
