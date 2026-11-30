// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";
import { GET } from "@/app/api/store/[slug]/auth/route";
import { buyerContext } from "@/services/commerce/http";
import { getStoreEmailSender } from "@/services/email/store-email";
import { enforcePublicRateLimit } from "@/lib/security/public-rate-limit";
vi.mock("@/services/commerce/http", async original => ({ ...await original<object>(), buyerContext: vi.fn() }));
vi.mock("@/services/email/store-email", () => ({ getStoreEmailSender: vi.fn() }));
vi.mock("@/lib/security/public-rate-limit", () => ({ enforcePublicRateLimit: vi.fn() }));
const request = new Request("https://shop.example.com/api/store/ground-shop/auth");
const params = { params: Promise.resolve({ slug: "ground-shop" }) };
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(buyerContext).mockResolvedValue({ store: { tenant_id: "tenant-one" } } as never);
  vi.mocked(getStoreEmailSender).mockResolvedValue("codigo@groundshop.com.br");
});
describe("public store login sender", () => {
  it("uses the requested store's buyer context and exposes only a sender email with no caching", async () => {
    const response = await GET(request, params);
    expect(response.status).toBe(200); expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ senderEmail: "codigo@groundshop.com.br" });
    expect(buyerContext).toHaveBeenCalledWith("ground-shop", false, true);
    expect(getStoreEmailSender).toHaveBeenCalledWith("tenant-one");
  });
  it("does not load sender settings when rate-limited", async () => {
    vi.mocked(enforcePublicRateLimit).mockResolvedValue(NextResponse.json({ ok: false, error: "Slow down" }, { status: 429 }));
    expect((await GET(request, params)).status).toBe(429);
    expect(getStoreEmailSender).not.toHaveBeenCalled();
  });
});
