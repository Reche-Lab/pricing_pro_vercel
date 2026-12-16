// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@/services/commerce/order-access", () => ({ requireCommerceOrderAccess: vi.fn() }));
vi.mock("@/services/commerce/order-artworks", () => ({ authorizedCommerceOrder: vi.fn() }));
vi.mock("@/services/commerce/order-invoice-sync", () => ({ previewOrderInvoiceSync: vi.fn(), applyOrderInvoiceSync: vi.fn() }));
vi.mock("@/lib/security/public-rate-limit", () => ({ enforcePublicRateLimit: vi.fn() }));
import { POST } from "@/app/api/commerce/admin/orders/[orderId]/invoice-sync/route";
import { requireCommerceOrderAccess } from "@/services/commerce/order-access";
import { authorizedCommerceOrder } from "@/services/commerce/order-artworks";
import { previewOrderInvoiceSync, applyOrderInvoiceSync } from "@/services/commerce/order-invoice-sync";
import { enforcePublicRateLimit } from "@/lib/security/public-rate-limit";
import { CommerceError } from "@/domain/commerce/commerce";
const orderId = "11111111-1111-4111-8111-111111111111", params = { params: Promise.resolve({ orderId }) };
const request = (body: unknown, origin = "https://app.example.test") => new Request(`https://app.example.test/api/commerce/admin/orders/${orderId}/invoice-sync`, { method: "POST", headers: { origin }, body: JSON.stringify(body) });
beforeEach(() => {
  vi.clearAllMocks(); process.env.APP_URL = "https://app.example.test";
  vi.mocked(requireCommerceOrderAccess).mockResolvedValue({ session: { tenantId: "tenant", userId: "actor" } } as never);
  vi.mocked(authorizedCommerceOrder).mockResolvedValue({} as never);
  vi.mocked(enforcePublicRateLimit).mockResolvedValue(null);
  vi.mocked(previewOrderInvoiceSync).mockResolvedValue({ invoiceId: "33" } as never);
  vi.mocked(applyOrderInvoiceSync).mockResolvedValue({ updated: true, emitted: false, resumed: false } as never);
});
describe("local-only invoice synchronization boundary", () => {
  it("requires origin, manage permission and access to an order from the session tenant", async () => {
    expect((await POST(request({ action: "preview" }, "https://attacker.test"), params)).status).toBe(403);
    vi.mocked(requireCommerceOrderAccess).mockRejectedValueOnce(new CommerceError("Sem permissão", 403));
    expect((await POST(request({ action: "preview" }), params)).status).toBe(403);
    vi.mocked(authorizedCommerceOrder).mockRejectedValueOnce(new CommerceError("Pedido indisponível", 404));
    expect((await POST(request({ action: "preview" }), params)).status).toBe(404);
    expect(previewOrderInvoiceSync).not.toHaveBeenCalled(); expect(applyOrderInvoiceSync).not.toHaveBeenCalled();
  });
  it("returns a no-store comparison without performing an update", async () => {
    const response = await POST(request({ action: "preview" }), params);
    expect(response.status).toBe(200); expect(response.headers.get("cache-control")).toBe("no-store"); expect(requireCommerceOrderAccess).toHaveBeenCalledWith("commerce:orders:manage");
    expect(previewOrderInvoiceSync).toHaveBeenCalledWith("tenant", orderId); expect(applyOrderInvoiceSync).not.toHaveBeenCalled();
  });
  it("requires reason, explicit confirmation and strict fields, using the authenticated actor", async () => {
    const body = { action: "apply", reviewToken: "a".repeat(64), importBilling: false, confirmed: true, note: "Nota corrigida no Olist" };
    for (const patch of [{ confirmed: false }, { note: "" }, { actor: "someone" }, { invoiceId: "99" }]) expect((await POST(request({ ...body, ...patch }), params)).status).toBe(400);
    expect(applyOrderInvoiceSync).not.toHaveBeenCalled();
    expect((await POST(request(body), params)).status).toBe(200); expect(applyOrderInvoiceSync).toHaveBeenCalledWith("tenant", orderId, "actor", body);
  });
});
