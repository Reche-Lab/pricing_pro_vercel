// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ lookup: vi.fn(), query: vi.fn(), reserve: null as (() => Promise<boolean>) | null }));
vi.mock("@/services/commerce/company-lookup", () => ({ createCompanyLookup: (options: { reservePrimary: () => Promise<boolean> }) => { mocks.reserve = options.reservePrimary; return mocks.lookup; } }));
vi.mock("@/lib/db/client", () => ({ getPool: () => ({ query: mocks.query }) }));
vi.mock("@/lib/security/public-rate-limit", () => ({ enforcePublicRateLimit: vi.fn() }));
vi.mock("@/services/commerce/http", async original => ({ ...await original<typeof import("@/services/commerce/http")>(), buyerContext: vi.fn() }));
import { POST } from "@/app/api/store/[slug]/company-lookup/route";
import { buyerContext } from "@/services/commerce/http";
import { enforcePublicRateLimit } from "@/lib/security/public-rate-limit";
import { CommerceError } from "@/domain/commerce/commerce";
const context = { params: Promise.resolve({ slug: "shop" }) };
const request = (body: unknown, origin = "https://shop.example.test") => new Request("https://shop.example.test/api/store/shop/company-lookup", { method: "POST", headers: { origin }, body: JSON.stringify(body) });
beforeEach(() => {
  vi.stubEnv("APP_URL", "https://shop.example.test");
  vi.mocked(buyerContext).mockResolvedValue({ store: { tenant_id: "tenant" }, session: { id: "session", customer_id: "buyer" } } as never);
  vi.mocked(enforcePublicRateLimit).mockResolvedValue(null);
  mocks.lookup.mockResolvedValue({ company: null, status: "unavailable" });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => { vi.clearAllMocks(); vi.restoreAllMocks(); vi.unstubAllEnvs(); });
describe("store company lookup boundary", () => {
  it("requires the store session, login and same origin before provider access", async () => {
    expect((await POST(request({ document: "11222333000181" }, "https://attacker.test"), context)).status).toBe(403);
    vi.mocked(buyerContext).mockRejectedValueOnce(new CommerceError("Sessão ausente", 401));
    expect((await POST(request({ document: "11222333000181" }), context)).status).toBe(401);
    vi.mocked(buyerContext).mockResolvedValueOnce({ store: { tenant_id: "tenant" }, session: { id: "session", customer_id: null } } as never);
    expect((await POST(request({ document: "11222333000181" }), context)).status).toBe(401);
    expect(mocks.lookup).not.toHaveBeenCalled();
  });
  it("rejects invalid documents, URLs, tenant overrides and oversized requests", async () => {
    for (const body of [{ document: "11111111111111" }, { document: "https://internal/" }, { document: "11222333000181", tenantId: "other" }, { document: "1".repeat(300) }])
      expect([400, 413]).toContain((await POST(request(body), context)).status);
    expect(mocks.lookup).not.toHaveBeenCalled();
  });
  it("rate limits per store session and returns no-store responses", async () => {
    const response = await POST(request({ document: "11222333000181" }), context);
    expect(response.status).toBe(200); expect(response.headers.get("cache-control")).toBe("no-store");
    expect(enforcePublicRateLimit).toHaveBeenCalledWith(expect.any(Request), "tenant:session", { action: "commerce.company.lookup", limit: 6, windowSeconds: 60 });
    vi.mocked(enforcePublicRateLimit).mockResolvedValueOnce(new Response("blocked", { status: 429 }) as never);
    expect((await POST(request({ document: "11222333000181" }), context)).status).toBe(429);
    expect(mocks.lookup).toHaveBeenCalledTimes(1);
  });
  it("reserves the same atomic 21-second provider slot across all tenants", async () => {
    mocks.query.mockResolvedValueOnce({ rowCount: 1 }).mockResolvedValueOnce({ rowCount: 0 });
    expect(await mocks.reserve!()).toBe(true); expect(await mocks.reserve!()).toBe(false);
    expect(mocks.query.mock.calls[0][0]).toContain("interval '21 seconds'");
    expect(mocks.query.mock.calls[0][0]).toContain("where public_request_limits.expires_at<=now()");
    expect(mocks.query.mock.calls[0][1]).toEqual(mocks.query.mock.calls[1][1]);
  });
});
