// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/store/[slug]/library/cart/route";
import { buyerContext } from "@/services/commerce/http";
import { addLibraryKit } from "@/services/commerce/library-cart";
import { enforcePublicRateLimit } from "@/lib/security/public-rate-limit";
vi.mock("@/services/commerce/http", async (original) => ({
  ...(await original<typeof import("@/services/commerce/http")>()),
  buyerContext: vi.fn(),
}));
vi.mock("@/services/commerce/library-cart", () => ({ addLibraryKit: vi.fn() }));
vi.mock("@/lib/security/public-rate-limit", () => ({
  enforcePublicRateLimit: vi.fn(async () => null),
}));
const id = "00000000-0000-4000-8000-000000000001";
const input = {
  requestId: id,
  artworkId: id,
  artworkVersion: id,
  revision: 0,
  intent: "purchase",
  items: [{ productId: id, quantity: 10 }],
};
const store = { tenant_id: "tenant", art_library_enabled: true },
  session = { id: "session", customer_id: null, cart: [], revision: 0 };
const call = (body: unknown = input, origin = "https://app.example.test") =>
  POST(
    new Request("https://app.example.test/api/store/shop/library/cart", {
      method: "POST",
      headers: { origin },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ slug: "shop" }) },
  );
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("APP_URL", "https://app.example.test");
  vi.mocked(buyerContext).mockResolvedValue({ store, session } as never);
  vi.mocked(enforcePublicRateLimit).mockResolvedValue(null);
  vi.mocked(addLibraryKit).mockResolvedValue({
    lineIds: [],
    quantity: 10,
    models: 1,
    items: [],
    environment: "production",
  });
});
afterEach(() => vi.unstubAllEnvs());
describe("campaign quick purchase public boundary", () => {
  it("uses the tenant and guest cart from the server and never caches its receipt", async () => {
    const response = await call();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(buyerContext).toHaveBeenCalledWith("shop", true);
    expect(addLibraryKit).toHaveBeenCalledWith(store, session, input);
  });
  it("accepts a bounded pending frame without allowing a forged geometry or approval", async () => {
    const crop = {
      scale: 0.85,
      offsetX: 0,
      offsetY: 0,
      rotationDegrees: 0,
      backgroundColor: null,
    };
    const framed = { ...input, items: [{ ...input.items[0], crop }] };
    expect((await call(framed)).status).toBe(200);
    expect(addLibraryKit).toHaveBeenCalledWith(store, session, framed);
    expect(
      (
        await call({
          ...input,
          items: [
            { ...input.items[0], crop: { ...crop, geometryHash: "forged" } },
          ],
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await call({
          ...input,
          items: [{ ...input.items[0], crop: { ...crop, approved: true } }],
        })
      ).status,
    ).toBe(400);
  });
  it("rejects cross-origin requests before reading or creating a buyer session", async () => {
    expect((await call(input, "https://attacker.test")).status).toBe(403);
    expect(buyerContext).not.toHaveBeenCalled();
    expect(addLibraryKit).not.toHaveBeenCalled();
  });
  it("rejects forged totals, unknown tenant fields, invalid quantities and oversized requests", async () => {
    for (const body of [
      { ...input, totalCents: 1 },
      { ...input, tenantId: "another" },
      { ...input, items: [{ productId: id, quantity: 0 }] },
    ])
      expect((await call(body)).status).toBe(400);
    expect((await call({ ...input, data: "x".repeat(9000) })).status).toBe(413);
    expect(addLibraryKit).not.toHaveBeenCalled();
  });
  it("requires an enabled library and observes per-session rate limits", async () => {
    vi.mocked(buyerContext).mockResolvedValueOnce({
      store: { ...store, art_library_enabled: false },
      session,
    } as never);
    expect((await call()).status).toBe(404);
    vi.mocked(enforcePublicRateLimit).mockResolvedValueOnce(
      new Response(null, { status: 429 }) as never,
    );
    expect((await call()).status).toBe(429);
    expect(addLibraryKit).not.toHaveBeenCalled();
  });
});
