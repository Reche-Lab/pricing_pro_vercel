// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/store/[slug]/purchases/route";
import { buyerContext } from "@/services/commerce/http";
import { recentBuyerPurchases } from "@/repositories/commerce-analytics";
import { CommerceError } from "@/domain/commerce/commerce";
vi.mock("@/services/commerce/http", async original => ({ ...await original<typeof import("@/services/commerce/http")>(), buyerContext: vi.fn() }));
vi.mock("@/repositories/commerce-analytics", () => ({ recentBuyerPurchases: vi.fn() }));
afterEach(() => vi.resetAllMocks());
const params = { params: Promise.resolve({ slug: "shop" }) };
describe("buyer-scoped confirmed purchases endpoint", () => {
  it("uses only authenticated buyer/tenant scope and prevents caching", async () => {
    vi.mocked(buyerContext).mockResolvedValue({ store: { tenant_id: "tenant-a" }, session: { customer_id: "buyer-a" } } as never);
    vi.mocked(recentBuyerPurchases).mockResolvedValue([]);
    const response = await GET(new Request("https://shop.test/api/store/shop/purchases?tenantId=tenant-b&customerId=buyer-b"), params);
    expect(response.status).toBe(200); expect(response.headers.get("cache-control")).toBe("no-store");
    expect(recentBuyerPurchases).toHaveBeenCalledWith("tenant-a", "buyer-a");
    expect(buyerContext).toHaveBeenCalledWith("shop", false, true);
    expect(await response.json()).toEqual({ purchases: [] });
  });
  it("does not query purchases for guests", async () => {
    vi.mocked(buyerContext).mockResolvedValue({ store: { tenant_id: "tenant-a" }, session: { customer_id: null } } as never);
    expect((await GET(new Request("https://shop.test/api/store/shop/purchases"), params)).status).toBe(401);
    expect(recentBuyerPurchases).not.toHaveBeenCalled();
  });
  it("preserves store/session access restrictions without querying financial data", async () => {
    vi.mocked(buyerContext).mockRejectedValue(new CommerceError("Loja indisponível.", 403));
    expect((await GET(new Request("https://shop.test/api/store/shop/purchases"), params)).status).toBe(403);
    expect(recentBuyerPurchases).not.toHaveBeenCalled();
  });
});
