// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/store/[slug]/analytics/route";
import { buyerContext, checkCommerceOrigin } from "@/services/commerce/http";
import { recordCommerceEngagement } from "@/repositories/commerce-engagement";
import { enforcePublicRateLimit } from "@/lib/security/public-rate-limit";
import { CommerceError } from "@/domain/commerce/commerce";
import { NextResponse } from "next/server";
vi.mock("@/services/commerce/http", async original => ({ ...await original<typeof import("@/services/commerce/http")>(), buyerContext: vi.fn(), checkCommerceOrigin: vi.fn() }));
vi.mock("@/repositories/commerce-engagement", () => ({ recordCommerceEngagement: vi.fn() }));
vi.mock("@/lib/security/public-rate-limit", () => ({ enforcePublicRateLimit: vi.fn(async () => null) }));
const body = { consent: true, eventId: "00000000-0000-4000-8000-000000000001", visitId: "00000000-0000-4000-8000-000000000002", name: "page_view" };
const call = (data: unknown = body, headers = {}) => POST(new Request("https://shop.test/api/store/shop/analytics", { method: "POST", headers: { origin: "https://shop.test", "content-type": "application/json", ...headers }, body: JSON.stringify(data) }), { params: Promise.resolve({ slug: "shop" }) });
function setup() { vi.mocked(buyerContext).mockResolvedValue({ store: { tenant_id: "tenant-a" }, session: { id: "essential-session" } } as never); }
afterEach(() => { vi.resetAllMocks(); });
describe("public metrics boundary", () => {
  it("uses only the server-side tenant and an existing essential session without creating one", async () => {
    setup(); const response = await call(); expect(response.status).toBe(204); expect(response.headers.get("cache-control")).toBe("no-store");
    expect(buyerContext).toHaveBeenCalledWith("shop"); expect(recordCommerceEngagement).toHaveBeenCalledWith("tenant-a", body);
  });
  it("rejects free-form data, caller tenant IDs, invalid consent and oversized bodies", async () => {
    setup();
    for (const data of [{ ...body, tenantId: "other" }, { ...body, email: "secret@test" }, { ...body, consent: false }]) expect((await call(data)).status).toBe(400);
    expect((await call({ ...body, text: "x".repeat(2100) })).status).toBe(413); expect(recordCommerceEngagement).not.toHaveBeenCalled();
  });
  it("respects privacy headers without looking up the session or writing metrics", async () => {
    for (const header of ["sec-gpc", "dnt"]) expect((await call(body, { [header]: "1" })).status).toBe(204);
    expect(buyerContext).not.toHaveBeenCalled(); expect(recordCommerceEngagement).not.toHaveBeenCalled();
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
});
