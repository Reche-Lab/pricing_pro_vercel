// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/store/[slug]/feedback/route";
import { GET as adminGet, POST as adminPost } from "@/app/api/commerce/admin/feedback/route";
import { buyerContext, requireCommerceAdmin } from "@/services/commerce/http";
import { buyerFeedbackPreferences, createCustomerFeedback, customerFeedbackDetails, customerFeedbackWorkspace, updateCustomerFeedback } from "@/repositories/commerce-feedback";
import { enforcePublicRateLimit } from "@/lib/security/public-rate-limit";
import { CommerceError } from "@/domain/commerce/commerce";
vi.mock("@/services/commerce/http", async original => ({ ...await original<typeof import("@/services/commerce/http")>(), buyerContext: vi.fn(), requireCommerceAdmin: vi.fn() }));
vi.mock("@/repositories/commerce-feedback", () => ({ buyerFeedbackPreferences: vi.fn(), createCustomerFeedback: vi.fn(), customerFeedbackDetails: vi.fn(), customerFeedbackWorkspace: vi.fn(), updateCustomerFeedback: vi.fn() }));
vi.mock("@/lib/security/public-rate-limit", () => ({ enforcePublicRateLimit: vi.fn() }));
const id = "11111111-1111-4111-8111-111111111111", route = "https://app.example.test/api/store/shop/feedback";
const params = { params: Promise.resolve({ slug: "shop" }) };
const input = { requestId: id, experience: "easy", context: { journey: "general", page: "product" } };
const req = (body: unknown = input, url = route) => new Request(url, { method: "POST", headers: { origin: "https://app.example.test", "content-type": "application/json" }, body: JSON.stringify(body) });
beforeEach(() => {
  vi.resetAllMocks(); vi.stubEnv("APP_URL", "https://app.example.test");
  vi.mocked(buyerContext).mockResolvedValue({ store: { tenant_id: "tenant-a" }, session: { id: "session-a", customer_id: null } } as never);
  vi.mocked(requireCommerceAdmin).mockResolvedValue({ session: { tenantId: "tenant-a", userId: "staff-a" } } as never);
  vi.mocked(enforcePublicRateLimit).mockResolvedValue(null);
  vi.mocked(createCustomerFeedback).mockResolvedValue({ id, alreadyCreated: false });
  vi.mocked(buyerFeedbackPreferences).mockResolvedValue({ source: null, answered: false });
  vi.mocked(updateCustomerFeedback).mockResolvedValue({ entry: {}, events: [] } as never);
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });
describe("private feedback public endpoints", () => {
  it("accepts voluntary guest feedback scoped by the server and returns no cached data", async () => {
    const response = await POST(req(), params);
    expect(response.status).toBe(201); expect(response.headers.get("cache-control")).toBe("no-store");
    expect(buyerContext).toHaveBeenCalledWith("shop", true, true);
    expect(createCustomerFeedback).toHaveBeenCalledWith("tenant-a", expect.objectContaining({ id: "session-a" }), expect.objectContaining({ experience: "easy", source: null, comment: "" }));
    expect(await response.json()).toMatchObject({ ok: true, id });
  });
  it("returns only the current visitor's declared origin and reference answer status", async () => {
    vi.mocked(buyerFeedbackPreferences).mockResolvedValue({ source: "google", answered: true });
    const response = await GET(new Request(`${route}?journey=order&page=order&orderId=${id}`), params);
    expect(await response.json()).toEqual({ source: "google", answered: true });
    expect(buyerFeedbackPreferences).toHaveBeenCalledWith("tenant-a", expect.objectContaining({ id: "session-a" }), { journey: "order", page: "order", orderId: id });
    expect((await GET(new Request(`${route}?tenantId=tenant-b`), params)).status).toBe(400);
  });
  it.each([{ website: "bot" }, { tenantId: id }, { experience: "bad" }, { comment: "x".repeat(501) }, { context: { journey: "order" } }])("rejects invalid/spam input before persistence: %j", async patch => {
    expect((await POST(req({ ...input, ...patch }), params)).status).toBe(400); expect(createCustomerFeedback).not.toHaveBeenCalled();
  });
  it("enforces origin and rate limiting before creating a session and accepts idempotent retries", async () => {
    const request = req(); request.headers.set("origin", "https://foreign.example.test");
    expect((await POST(request, params)).status).toBe(403); expect(buyerContext).not.toHaveBeenCalled();
    vi.mocked(enforcePublicRateLimit).mockResolvedValueOnce(new Response(null, { status: 429 }));
    expect((await POST(req(), params)).status).toBe(429); expect(buyerContext).not.toHaveBeenCalled();
    vi.mocked(createCustomerFeedback).mockResolvedValue({ id, alreadyCreated: true });
    expect((await POST(req(), params)).status).toBe(200);
  });
});
describe("administrative feedback endpoints", () => {
  it("takes tenant/actor exclusively from the authenticated administrator", async () => {
    vi.mocked(customerFeedbackWorkspace).mockResolvedValue({ entries: [] } as never);
    expect((await adminGet(new Request("https://app.example.test/api/commerce/admin/feedback?days=7&status=new"))).status).toBe(200);
    expect(customerFeedbackWorkspace).toHaveBeenCalledWith("tenant-a", expect.objectContaining({ days: "7", status: "new" }));
    const update = { id, version: 1, status: "resolved", assigneeId: null, note: "Ajuste revisado." };
    expect((await adminPost(req(update, "https://app.example.test/api/commerce/admin/feedback"))).status).toBe(200);
    expect(updateCustomerFeedback).toHaveBeenCalledWith("tenant-a", "staff-a", update);
  });
  it("rejects non-admin access, spoofed tenant filters, invalid IDs and unknown update fields", async () => {
    expect((await adminGet(new Request("https://app.example.test/api/commerce/admin/feedback?tenantId=tenant-b"))).status).toBe(400);
    expect((await adminGet(new Request("https://app.example.test/api/commerce/admin/feedback?id=invalid"))).status).toBe(400);
    expect(customerFeedbackDetails).not.toHaveBeenCalled();
    vi.mocked(requireCommerceAdmin).mockRejectedValue(new CommerceError("Somente administradores.", 403));
    expect((await adminGet(new Request("https://app.example.test/api/commerce/admin/feedback"))).status).toBe(403);
    expect(customerFeedbackWorkspace).not.toHaveBeenCalled();
  });
  it("explains a missing migration instead of leaking a database error", async () => {
    vi.mocked(customerFeedbackWorkspace).mockRejectedValue({ code: "42P01" });
    const response = await adminGet(new Request("https://app.example.test/api/commerce/admin/feedback"));
    expect(response.status).toBe(503); expect((await response.json()).error).toContain("0108_commerce_customer_feedback.sql");
  });
});
