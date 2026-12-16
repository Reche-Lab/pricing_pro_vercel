// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@/services/commerce/order-access", () => ({ requireCommerceOrderAccess: vi.fn() }));
vi.mock("@/services/commerce/order-artworks", () => ({ authorizedCommerceOrder: vi.fn() }));
vi.mock("@/services/commerce/order-fiscal", () => ({ reviewOrderFiscal: vi.fn(), changeOrderFiscal: vi.fn() }));
vi.mock("@/services/commerce/company-lookup-shared", () => ({ lookupCommerceCompany: vi.fn() }));
vi.mock("@/services/commerce/olist-schedule", () => ({ scheduleCommerceOlist: vi.fn() }));
vi.mock("@/lib/security/public-rate-limit", () => ({ enforcePublicRateLimit: vi.fn() }));
import { GET, POST } from "@/app/api/commerce/admin/orders/[orderId]/fiscal/route";
import { requireCommerceOrderAccess } from "@/services/commerce/order-access";
import { authorizedCommerceOrder } from "@/services/commerce/order-artworks";
import { reviewOrderFiscal, changeOrderFiscal } from "@/services/commerce/order-fiscal";
import { lookupCommerceCompany } from "@/services/commerce/company-lookup-shared";
import { scheduleCommerceOlist } from "@/services/commerce/olist-schedule";
import { enforcePublicRateLimit } from "@/lib/security/public-rate-limit";
import { CommerceError } from "@/domain/commerce/commerce";
const orderId = "11111111-1111-4111-8111-111111111111", params = { params: Promise.resolve({ orderId }) };
const request = (body: unknown, origin = "https://app.example.test") => new Request(`https://app.example.test/api/commerce/admin/orders/${orderId}/fiscal`, { method: "POST", headers: { origin }, body: JSON.stringify(body) });
beforeEach(() => {
  vi.clearAllMocks(); process.env.APP_URL = "https://app.example.test";
  vi.mocked(requireCommerceOrderAccess).mockResolvedValue({ session: { tenantId: "tenant", userId: "actor" } } as never);
  vi.mocked(authorizedCommerceOrder).mockResolvedValue({ snapshot: { billing: { document: "11222333000181" } } } as never);
  vi.mocked(enforcePublicRateLimit).mockResolvedValue(null);
  vi.mocked(reviewOrderFiscal).mockResolvedValue({ document: "11222333000181" } as never);
  vi.mocked(lookupCommerceCompany).mockResolvedValue({ company: null, status: "unavailable" });
  vi.mocked(changeOrderFiscal).mockResolvedValue({ resumed: false, fiscalReview: {} } as never);
});
describe("admin order fiscal API", () => {
  it("requires manage access even to read the comparison and scopes the order to the session tenant", async () => {
    expect((await GET(new Request("https://app.example.test"), params)).status).toBe(200);
    expect(requireCommerceOrderAccess).toHaveBeenCalledWith("commerce:orders:manage");
    expect(authorizedCommerceOrder).toHaveBeenCalledWith("tenant", orderId, null);
    vi.mocked(requireCommerceOrderAccess).mockRejectedValueOnce(new CommerceError("Sem permissão", 403));
    expect((await POST(request({ action: "lookup" }), params)).status).toBe(403); expect(lookupCommerceCompany).not.toHaveBeenCalled();
  });
  it("rejects wrong origin, cross-tenant order access and CNPJ overrides before external calls", async () => {
    expect((await POST(request({ action: "lookup" }, "https://attacker.test"), params)).status).toBe(403);
    vi.mocked(authorizedCommerceOrder).mockRejectedValueOnce(new CommerceError("Não encontrado", 404));
    expect((await POST(request({ action: "lookup" }), params)).status).toBe(404);
    expect((await POST(request({ action: "lookup", document: "27865757000102" }), params)).status).toBe(400);
    expect(lookupCommerceCompany).not.toHaveBeenCalled();
  });
  it("looks up only the CNPJ already belonging to this order and shares the free provider service", async () => {
    const response = await POST(request({ action: "lookup" }), params);
    expect(response.status).toBe(200); expect(response.headers.get("cache-control")).toBe("no-store");
    expect(lookupCommerceCompany).toHaveBeenCalledWith("11222333000181"); expect(changeOrderFiscal).not.toHaveBeenCalled();
  });
  it("requires explicit approval and schedules emission only after the separate resume action", async () => {
    const body = { action: "update", reviewToken: "a".repeat(64), fields: { name: "Empresa LTDA", stateRegistration: "ISENTO" }, note: "Cliente confirmou", confirmed: true };
    expect((await POST(request({ ...body, confirmed: false }), params)).status).toBe(400);
    expect((await POST(request(body), params)).status).toBe(200); expect(scheduleCommerceOlist).not.toHaveBeenCalled();
    expect(changeOrderFiscal).toHaveBeenCalledWith("tenant", orderId, "actor", body);
    vi.mocked(changeOrderFiscal).mockResolvedValueOnce({ resumed: true, fiscalReview: {} } as never);
    expect((await POST(request({ action: "resume", reviewToken: body.reviewToken, note: body.note, confirmed: true }), params)).status).toBe(200);
    expect(scheduleCommerceOlist).toHaveBeenCalledWith("tenant", orderId);
  });
});
