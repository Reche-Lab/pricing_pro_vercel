// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST, PUT } from "@/app/api/store/[slug]/nfc/[[...path]]/route";
import { getCommerceStore } from "@/repositories/commerce";
import { assertNfcCustomer, createNfcProject, listNfcProjects, mutateNfcProject, publicNfcProject, readNfcImage } from "@/repositories/commerce-nfc";
import { buyerContext } from "@/services/commerce/http";
import { enforcePublicRateLimit } from "@/lib/security/public-rate-limit";
import { newNfcDocument } from "@/domain/commerce/nfc";
import { discoverySettings } from "../fixtures/commerce-discovery";
import { CommerceError } from "@/domain/commerce/commerce";
import { NextResponse } from "next/server";
import QRCode from "qrcode";
vi.mock("@/repositories/commerce", async original => ({ ...await original<typeof import("@/repositories/commerce")>(), getCommerceStore: vi.fn() }));
vi.mock("@/repositories/commerce-nfc", async original => ({ ...await original<typeof import("@/repositories/commerce-nfc")>(), assertNfcCustomer: vi.fn(), createNfcProject: vi.fn(), listNfcProjects: vi.fn(), mutateNfcProject: vi.fn(), publicNfcProject: vi.fn(), readNfcImage: vi.fn(), saveNfcImage: vi.fn() }));
vi.mock("@/services/commerce/http", async original => ({ ...await original<typeof import("@/services/commerce/http")>(), buyerContext: vi.fn() }));
vi.mock("@/lib/security/public-rate-limit", () => ({ enforcePublicRateLimit: vi.fn() }));
const id = "11111111-1111-4111-8111-111111111111", code = "abcdefghijklmnop";
const store = { tenant_id: "tenant-a", slug: "shop", enabled: true, status: "published", revision: 1, platform_id: id, settings: { ...discoverySettings, nfcEnabled: true } };
const session = { id, tenant_id: store.tenant_id, customer_id: "customer-a", revision: 0, cart: [] };
const props = (...path: string[]) => ({ params: Promise.resolve({ slug: "shop", path }) });
const request = (method = "GET", body?: unknown, origin = "https://app.example.com") => new Request("https://app.example.com/api/store/shop/nfc", { method, headers: { origin }, ...(body ? { body: JSON.stringify(body) } : {}) });
beforeEach(() => {
  vi.stubEnv("APP_URL", "https://app.example.com"); vi.stubEnv("COMMERCE_CUSTOM_DOMAINS", "");
  vi.mocked(getCommerceStore).mockResolvedValue(store); vi.mocked(buyerContext).mockResolvedValue({ store, session });
  vi.mocked(enforcePublicRateLimit).mockResolvedValue(null); vi.mocked(listNfcProjects).mockResolvedValue([]);
  vi.mocked(assertNfcCustomer).mockResolvedValue(undefined);
  vi.mocked(publicNfcProject).mockResolvedValue(null);
});
afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks(); });
describe("NFC HTTP permissions, publication and downloads", () => {
  it("enforces the beta customer guard for reads and every write, regardless of body email", async () => {
    vi.mocked(assertNfcCustomer).mockRejectedValue(new CommerceError("E-mail não autorizado para teste.", 403));
    expect((await GET(request(), props())).status).toBe(403);
    expect((await POST(request("POST", { template: "card", email: "beta@example.com" }), props())).status).toBe(403);
    expect((await PUT(request("PUT", { action: "publish", version: 1, confirmed: true }), props(id))).status).toBe(403);
    expect(listNfcProjects).not.toHaveBeenCalled(); expect(createNfcProject).not.toHaveBeenCalled(); expect(mutateNfcProject).not.toHaveBeenCalled();
  });
  it("blocks a definitive QR before purchase but allows an authenticated private preview QR", async () => {
    const project = { id, code, url: `https://example.com/n/${code}`, version: 1, draft: newNfcDocument("card"), published: newNfcDocument("card"), hasChanges: false, publishedAt: "2026-12-06T12:00:00Z", updatedAt: "2026-12-06T12:00:00Z", activation: { status: "pending_purchase" as const, testExpiresAt: null } };
    vi.mocked(listNfcProjects).mockResolvedValue([project]);
    expect((await GET(request(), props(id, "qr"))).status).toBe(409);
    const response = await GET(new Request("https://app.example.com/api/store/shop/nfc?preview=1"), props(id, "qr"));
    expect(response.status).toBe(200); expect(response.headers.get("content-disposition")).toContain("nfc-previa-privada.png");
    expect(Buffer.from(await response.arrayBuffer())).toEqual(await QRCode.toBuffer(`https://app.example.com/loja/shop/nfc/meus?projeto=${id}`, { width: 1024, margin: 4, errorCorrectionLevel: "M" }));
  });
  it("blocks new management while the feature is off, but still checks purchased public entitlements", async () => {
    const disabled = { ...store, settings: { ...store.settings, nfcEnabled: false } };
    vi.mocked(getCommerceStore).mockResolvedValue(disabled); vi.mocked(buyerContext).mockResolvedValue({ store: disabled, session });
    expect((await GET(request(), props("public", code, "contact"))).status).toBe(404);
    expect((await POST(request("POST", { template: "card" }), props())).status).toBe(404);
    expect(publicNfcProject).toHaveBeenCalledWith(disabled, code); expect(createNfcProject).not.toHaveBeenCalled();
  });
  it("requires the existing buyer account and denies cross-origin writes", async () => {
    vi.mocked(buyerContext).mockRejectedValueOnce(new CommerceError("Entre na conta.", 401));
    expect((await GET(request(), props())).status).toBe(401);
    expect((await POST(request("POST", { template: "card" }, "https://attacker.example.com"), props())).status).toBe(403);
    expect(createNfcProject).not.toHaveBeenCalled();
  });
  it("derives tenant and customer from the session and rejects identity fields in the body", async () => {
    expect((await POST(request("POST", { template: "card", tenantId: "other", customerId: "other" }), props())).status).toBe(400);
    expect(createNfcProject).not.toHaveBeenCalled();
    await POST(request("POST", { template: "card" }), props());
    expect(createNfcProject).toHaveBeenCalledWith(store, session, "card");
    await PUT(request("PUT", { action: "publish", version: 1, confirmed: true }), props(id));
    expect(mutateNfcProject).toHaveBeenCalledWith(store, session, id, { action: "publish", version: 1, confirmed: true });
  });
  it("serves only the published vCard without login and never serves an unpublished image", async () => {
    vi.mocked(publicNfcProject).mockResolvedValue({ code, url: `https://example.com/n/${code}`, document: { ...newNfcDocument("card"), email: "published@example.com" } });
    const response = await GET(request(), props("public", code, "contact"));
    expect(response.status).toBe(200); expect(response.headers.get("content-type")).toContain("text/vcard");
    expect(response.headers.get("cache-control")).toBe("no-store"); expect(await response.text()).toContain("published@example.com");
    expect(buyerContext).not.toHaveBeenCalled();
    vi.mocked(publicNfcProject).mockResolvedValue(null);
    expect((await GET(request(), props("public", code, "image"))).status).toBe(404);
    expect(readNfcImage).not.toHaveBeenCalled();
  });
  it("generates a real QR PNG for the stable published URL and blocks private drafts", async () => {
    const project = { id, code, url: `https://example.com/n/${code}`, version: 1, draft: newNfcDocument("card"), published: null, hasChanges: true, publishedAt: null, updatedAt: "2026-12-05T12:00:00Z" };
    vi.mocked(listNfcProjects).mockResolvedValue([project]);
    expect((await GET(request(), props(id, "qr"))).status).toBe(409);
    vi.mocked(listNfcProjects).mockResolvedValue([{ ...project, published: project.draft }]);
    const response = await GET(request(), props(id, "qr"));
    expect(response.status).toBe(200); expect(response.headers.get("content-disposition")).toContain("meu-nfc.png");
    const bytes = Buffer.from(await response.arrayBuffer());
    expect(bytes.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
    expect(bytes).toEqual(await QRCode.toBuffer(project.url, { width: 1024, margin: 4, errorCorrectionLevel: "M" }));
  });
  it("honors rate limits before writes and rejects malformed project paths", async () => {
    vi.mocked(enforcePublicRateLimit).mockResolvedValueOnce(NextResponse.json({ ok: false, error: "Muitas solicitações." }, { status: 429 }));
    expect((await POST(request("POST", { template: "card" }), props())).status).toBe(429);
    expect(createNfcProject).not.toHaveBeenCalled();
    expect((await PUT(request("PUT", { action: "publish", version: 1, confirmed: true }), props("hook.js"))).status).toBe(404);
    expect(mutateNfcProject).not.toHaveBeenCalled();
  });
  it("exports only the owner's project and its private image as an attachment", async () => {
    expect((await GET(request(), props(id, "export"))).status).toBe(404);
    const imageId = "22222222-2222-4222-8222-222222222222";
    vi.mocked(listNfcProjects).mockResolvedValue([{ id, code, url: `https://example.com/n/${code}`, version: 1, draft: { ...newNfcDocument("card"), imageId }, published: null, hasChanges: true, publishedAt: null, updatedAt: "2026-12-06T12:00:00Z" }]);
    vi.mocked(readNfcImage).mockResolvedValue(Buffer.from("private-webp"));
    const response = await GET(request(), props(id, "export"));
    expect(response.status).toBe(200); expect(response.headers.get("content-disposition")).toContain("meu-nfc.json");
    expect((await response.json()).images[imageId]).toBe(`data:image/webp;base64,${Buffer.from("private-webp").toString("base64")}`);
    expect(readNfcImage).toHaveBeenCalledWith(store, { id: imageId, session });
  });
});
