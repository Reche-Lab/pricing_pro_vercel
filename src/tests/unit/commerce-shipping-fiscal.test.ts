// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { syncCommerceShippingInvoiceKey } from "@/services/commerce/shipping-fiscal";
import { getCommerceOlistJob } from "@/repositories/commerce-olist";
import { commerceOlistRequest } from "@/services/commerce/olist-client";
const { query } = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock("@/lib/db/client", () => ({ getPool: () => ({ query }) }));
vi.mock("@/repositories/commerce-olist", () => ({ getCommerceOlistJob: vi.fn() }));
vi.mock("@/services/commerce/olist-client", () => ({ commerceOlistRequest: vi.fn() }));
const key = "1".repeat(44);
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getCommerceOlistJob).mockResolvedValue({ invoice_id: "33" } as never);
  vi.mocked(commerceOlistRequest).mockResolvedValue({ id: 33, situacao: 6, chaveAcesso: key });
  query.mockResolvedValue({ rowCount: 1 });
});
describe("shipping invoice key synchronization", () => {
  it("reads only the linked invoice and caches its full key scoped to tenant, order and current invoice", async () => {
    expect(await syncCommerceShippingInvoiceKey("tenant-a", "order-a")).toBe(key);
    expect(getCommerceOlistJob).toHaveBeenCalledWith("tenant-a", "order-a");
    expect(commerceOlistRequest).toHaveBeenCalledOnce();
    expect(commerceOlistRequest).toHaveBeenCalledWith("tenant-a", "/notas/33");
    expect(query).toHaveBeenCalledWith(expect.stringContaining("and invoice_id=$3"), ["tenant-a", "order-a", "33", key]);
  });
  it.each([{ id: 34, situacao: 6, chaveAcesso: key }, { id: 33, situacao: 4, chaveAcesso: key },
    { id: 33, situacao: 6, chaveAcesso: "123", numero: key }, { id: 33, situacao: 6, chaveAcesso: Number(key) }])("does not cache an unconfirmed or unrelated invoice %j", async invoice => {
    vi.mocked(commerceOlistRequest).mockResolvedValue(invoice);
    await expect(syncCommerceShippingInvoiceKey("tenant-a", "order-a")).rejects.toThrow();
    expect(query).not.toHaveBeenCalled();
  });
  it("rejects a concurrent invoice replacement without adopting the old key", async () => {
    query.mockResolvedValue({ rowCount: 0 });
    await expect(syncCommerceShippingInvoiceKey("tenant-a", "order-a")).rejects.toThrow("mudou");
  });
  it("does not query Olist when the tenant has no linked invoice", async () => {
    vi.mocked(getCommerceOlistJob).mockResolvedValue(null);
    await expect(syncCommerceShippingInvoiceKey("tenant-b", "order-a")).rejects.toThrow("vinculada");
    expect(commerceOlistRequest).not.toHaveBeenCalled();
  });
});
