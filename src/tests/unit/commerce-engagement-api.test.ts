// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/store/[slug]/analytics/route";
import { buyerContext, checkCommerceOrigin } from "@/services/commerce/http";
import { recordCommerceEngagement } from "@/repositories/commerce-engagement";
import { enforcePublicRateLimit } from "@/lib/security/public-rate-limit";
import { CommerceError } from "@/domain/commerce/commerce";
import { NextResponse } from "next/server";
import { getCurrentSession } from "@/lib/auth/session";
import { recordCommerceTrafficEvent } from "@/repositories/commerce-traffic";
vi.mock("@/lib/auth/session", () => ({ getCurrentSession: vi.fn(async () => null) }));
vi.mock("@/repositories/commerce-traffic", () => ({ recordCommerceTrafficEvent: vi.fn() }));
vi.mock("@/services/commerce/http", async original => ({ ...await original<typeof import("@/services/commerce/http")>(), buyerContext: vi.fn(), checkCommerceOrigin: vi.fn() }));
vi.mock("@/repositories/commerce-engagement", () => ({ recordCommerceEngagement: vi.fn() }));
vi.mock("@/lib/security/public-rate-limit", () => ({ enforcePublicRateLimit: vi.fn(async () => null) }));
const body = { name: "page_view" };
const call = (data: unknown = body, headers = {}) => POST(new Request("https://shop.test/api/store/shop/analytics", { method: "POST", headers: { origin: "https://shop.test", "content-type": "application/json", ...headers }, body: JSON.stringify(data) }), { params: Promise.resolve({ slug: "shop" }) });
function setup() { vi.mocked(buyerContext).mockResolvedValue({ store: { tenant_id: "tenant-a" }, session: { id: "essential-session" } } as never); }
afterEach(() => { vi.resetAllMocks(); });
describe("public metrics boundary", () => {
  it("uses only the server-side tenant and an existing essential session without creating one", async () => {
    setup(); const response = await call(); expect(response.status).toBe(204); expect(response.headers.get("cache-control")).toBe("no-store");
    expect(buyerContext).toHaveBeenCalledWith("shop"); expect(recordCommerceEngagement).toHaveBeenCalledWith("tenant-a", body);
  });
  it("rejects free-form data, caller tenant/visitor IDs, obsolete consent fields and oversized bodies", async () => {
    setup();
    for (const data of [{ ...body, tenantId: "other" }, { ...body, visitId: "other" }, { ...body, email: "secret@test" }, { ...body, consent: false }]) expect((await call(data)).status).toBe(400);
    expect((await call({ ...body, text: "x".repeat(2100) })).status).toBe(413); expect(recordCommerceEngagement).not.toHaveBeenCalled();
  });
  it("respects privacy headers without looking up the session or writing metrics", async () => {
    for (const header of ["sec-gpc", "dnt"]) expect((await call(body, { [header]: "1" })).status).toBe(204);
    expect(buyerContext).not.toHaveBeenCalled(); expect(recordCommerceEngagement).not.toHaveBeenCalled();
  });
  it("filters known robots, speculative loading and authenticated staff", async () => {
    setup();
    for (const headers of [{ "user-agent": "Googlebot" }, { "sec-purpose": "prefetch" }]) expect((await call(body, headers)).status).toBe(204);
    expect(buyerContext).not.toHaveBeenCalled();
    vi.mocked(getCurrentSession).mockResolvedValueOnce({ tenantId: "tenant-a" } as never);
    expect((await call()).status).toBe(204); expect(recordCommerceEngagement).not.toHaveBeenCalled();
  });
  it("derives device and tenant on the server and passes only strictly validated consent", async () => {
    setup(); const data = { ...body, eventId: "00000000-0000-4000-8000-000000000001", traffic: { consent: true, browserId: "00000000-0000-4000-8000-000000000002" } };
    expect((await call(data, { "user-agent": "iPhone Mobile" })).status).toBe(204);
    expect(recordCommerceTrafficEvent).toHaveBeenCalledWith("tenant-a", data, "mobile");
    expect((await call({ ...data, traffic: { ...data.traffic, consent: false } })).status).toBe(400);
    expect((await call({ ...data, device: "mobile" })).status).toBe(400);
  });
  it("enforces origin, authentication and rate limits before any write", async () => {
    setup(); vi.mocked(checkCommerceOrigin).mockImplementationOnce(() => { throw new CommerceError("Origem inválida", 403); });
    expect((await call()).status).toBe(403);
    vi.mocked(buyerContext).mockRejectedValueOnce(new CommerceError("Sessão ausente", 401)); expect((await call()).status).toBe(401);
    vi.mocked(enforcePublicRateLimit).mockResolvedValueOnce(NextResponse.json({ ok: false, error: "Limite" }, { status: 429 })); expect((await call()).status).toBe(429);
    expect(recordCommerceEngagement).not.toHaveBeenCalled();
  });
  it("keeps shopping unaffected while rollout is missing the optional event table", async () => {
    setup(); vi.mocked(recordCommerceEngagement).mockRejectedValue({ code: "42P01" }); expect((await call()).status).toBe(204);
  });
  it("falls back to the anonymous counter without persisting identity if traffic tables are not deployed yet", async () => {
    setup(); vi.mocked(recordCommerceTrafficEvent).mockRejectedValueOnce({ code: "42P01" });
    expect((await call({ ...body,eventId: "00000000-0000-4000-8000-000000000001",traffic: { consent: true,browserId: "00000000-0000-4000-8000-000000000002" } })).status).toBe(204);
    expect(recordCommerceEngagement).toHaveBeenCalledWith("tenant-a",body);
  });
});
