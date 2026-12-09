// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/commerce/admin/orders/[orderId]/invoice-email/route";
import { requireCommerceOrderAccess } from "@/services/commerce/order-access";
import { commerceInvoiceEmailContext, queueCommerceInvoiceEmail } from "@/services/commerce/invoice-email";
import { scheduleCommerceOrderNotifications } from "@/services/commerce/order-notification-schedule";
import { CommerceError } from "@/domain/commerce/commerce";
vi.mock("@/services/commerce/order-access", () => ({ requireCommerceOrderAccess: vi.fn() }));
vi.mock("@/services/commerce/invoice-email", () => ({ commerceInvoiceEmailContext: vi.fn(), queueCommerceInvoiceEmail: vi.fn() }));
vi.mock("@/services/commerce/order-notification-schedule", () => ({ scheduleCommerceOrderNotifications: vi.fn() }));
const orderId = "11111111-1111-4111-8111-111111111111", context = { params: Promise.resolve({ orderId }) }, token = "a".repeat(64);
const request = (body: unknown, origin = "https://panel.test") => new Request(`https://panel.test/api/commerce/admin/orders/${orderId}/invoice-email`, { method: "POST", headers: { origin }, body: JSON.stringify(body) });
beforeEach(() => {
  vi.clearAllMocks(); vi.stubEnv("APP_URL", "https://panel.test");
  vi.mocked(requireCommerceOrderAccess).mockResolvedValue({ session: { tenantId: "tenant", userId: "actor" } } as never);
  vi.mocked(commerceInvoiceEmailContext).mockResolvedValue({ reviewToken: token } as never);
  vi.mocked(queueCommerceInvoiceEmail).mockResolvedValue({ queued: true });
});
describe("invoice email staff boundary", () => {
  it.each([401, 403])("requires order management permission for read and send (%s)", async status => {
    vi.mocked(requireCommerceOrderAccess).mockRejectedValue(new CommerceError("Acesso negado.", status));
    expect((await GET(request({}), context)).status).toBe(status);
    expect((await POST(request({ confirm: true, reviewToken: token }), context)).status).toBe(status);
    expect(commerceInvoiceEmailContext).not.toHaveBeenCalled(); expect(queueCommerceInvoiceEmail).not.toHaveBeenCalled();
  });
  it("requires explicit consent and rejects arbitrary email, sender, invoice or tenant overrides", async () => {
    for (const body of [{ reviewToken: token }, { confirm: false, reviewToken: token }, { confirm: true, reviewToken: token, recipient: "attacker@test.com" }, { confirm: true, reviewToken: token, tenantId: "another" }])
      expect((await POST(request(body), context)).status).toBe(400);
    expect((await POST(request({ confirm: true, reviewToken: token }, "https://evil.test"), context)).status).toBe(403);
    expect(queueCommerceInvoiceEmail).not.toHaveBeenCalled();
  });
  it("queues only for the authenticated tenant and schedules the existing durable worker", async () => {
    expect((await POST(request({ confirm: true, reviewToken: token }), context)).status).toBe(200);
    expect(queueCommerceInvoiceEmail).toHaveBeenCalledWith("tenant", orderId, "actor", token);
    expect(scheduleCommerceOrderNotifications).toHaveBeenCalledWith("tenant", orderId);
  });
  it("rejects non-UUID paths before accessing an order", async () => {
    expect((await GET(request({}), { params: Promise.resolve({ orderId: "installHook.js.map" }) })).status).toBe(404);
    expect(commerceInvoiceEmailContext).not.toHaveBeenCalled();
  });
});
