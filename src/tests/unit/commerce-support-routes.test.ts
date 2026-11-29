// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/store/[slug]/support/route";
import { GET as staffGet, POST as staffPost } from "@/app/api/commerce/admin/support/route";
import { buyerContext } from "@/services/commerce/http";
import { createSupportTicket, supportPrefill, supportSummary, supportWorkspace, supportTicketDetails, updateSupportTicket } from "@/repositories/commerce-support";
import { requireCommerceSupportAccess } from "@/services/commerce/support-access";
import { enforcePublicRateLimit } from "@/lib/security/public-rate-limit";
import { CommerceError } from "@/domain/commerce/commerce";
vi.mock("@/repositories/commerce-support", () => ({ createSupportTicket: vi.fn(), supportPrefill: vi.fn(), supportSummary: vi.fn(), supportWorkspace: vi.fn(), supportTicketDetails: vi.fn(), updateSupportTicket: vi.fn() }));
vi.mock("@/services/commerce/support-access", () => ({ requireCommerceSupportAccess: vi.fn() }));
vi.mock("@/services/commerce/http", async original => ({ ...await original<typeof import("@/services/commerce/http")>(), buyerContext: vi.fn() }));
vi.mock("@/lib/security/public-rate-limit", () => ({ enforcePublicRateLimit: vi.fn() }));
const context = { params: Promise.resolve({ slug: "ground-shop" }) };
const input = { requestId: crypto.randomUUID(), name: "Pessoa", preferred: "whatsapp", whatsapp: "11999990000", email: "", message: "Não consegui pagar o pedido.", topic: "payment", consent: true, location: "checkout" };
function req(body: unknown = input, path = "/api/store/ground-shop/support") { return new Request(`https://app.example.test${path}`, { method: "POST", headers: { origin: "https://app.example.test", "content-type": "application/json" }, body: JSON.stringify(body) }); }
beforeEach(() => {
  vi.clearAllMocks(); vi.stubEnv("APP_URL", "https://app.example.test");
  vi.mocked(buyerContext).mockResolvedValue({ store: { tenant_id: "tenant" }, session: { id: "visitor", customer_id: null, cart: [] } } as never);
  vi.mocked(enforcePublicRateLimit).mockResolvedValue(null);
  vi.mocked(createSupportTicket).mockResolvedValue({ reference: "AT-TEST", alreadyCreated: false });
  vi.mocked(requireCommerceSupportAccess).mockResolvedValue({ session: { userId: "staff", tenantId: "tenant" } } as never);
  vi.mocked(updateSupportTicket).mockResolvedValue({ ticket: {}, events: [] } as never);
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });
describe("public help without login or AI", () => {
  it("accepts a guest, uses the server tenant and returns a protocol only after persistence", async () => {
    const response = await POST(req(), context);
    expect(response.status).toBe(201); expect(await response.json()).toMatchObject({ ok: true, reference: "AT-TEST" });
    expect(buyerContext).toHaveBeenCalledWith("ground-shop", true, true);
    expect(createSupportTicket).toHaveBeenCalledWith("tenant", expect.objectContaining({ customer_id: null }), expect.objectContaining({ whatsapp: "+5511999990000" }));
  });
  it("supports retrying an already persisted message without creating a new ticket", async () => {
    vi.mocked(createSupportTicket).mockResolvedValue({ reference: "AT-TEST", alreadyCreated: true });
    expect((await POST(req(), context)).status).toBe(200);
  });
  it.each([{ consent: false }, { whatsapp: "" }, { email: "wrong" }, { tenantId: "other" }, { website: "spam.example" }])("refuses invalid fields or honeypot: %j", async patch => {
    expect((await POST(req({ ...input, ...patch }), context)).status).toBe(400); expect(createSupportTicket).not.toHaveBeenCalled();
  });
  it("checks origin and rate limits before creating a visitor session", async () => {
    const foreign = req(); foreign.headers.set("origin", "https://evil.example");
    expect((await POST(foreign, context)).status).toBe(403); expect(buyerContext).not.toHaveBeenCalled();
    vi.mocked(enforcePublicRateLimit).mockResolvedValue(Response.json({ error: "Aguarde" }, { status: 429 }) as never);
    expect((await POST(req(), context)).status).toBe(429); expect(buyerContext).not.toHaveBeenCalled();
  });
  it("does not pretend success when the database is unavailable and logs no form contents", async () => {
    vi.mocked(createSupportTicket).mockRejectedValue(new Error("Database unavailable"));
    const response = await POST(req(), context); expect(response.status).toBe(500); expect(await response.json()).toMatchObject({ ok: false });
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(input.message);
  });
  it("prefills only the current visitor's verified account", async () => {
    vi.mocked(supportPrefill).mockResolvedValue({ name: "Cliente", email: "cliente@example.test", whatsapp: "" });
    expect((await GET(new Request("https://app.example.test/api/store/ground-shop/support"), context)).status).toBe(200);
    expect(supportPrefill).toHaveBeenCalledWith("tenant", expect.objectContaining({ id: "visitor" }));
  });
});
describe("internal help inbox access", () => {
  it("requires permission even for badges or a guessed ticket ID", async () => {
    vi.mocked(requireCommerceSupportAccess).mockRejectedValue(new CommerceError("Sem acesso", 403));
    expect((await staffGet(new Request("https://app.example.test/api/commerce/admin/support?summary=1"))).status).toBe(403);
    expect(supportSummary).not.toHaveBeenCalled(); expect(supportTicketDetails).not.toHaveBeenCalled();
  });
  it("scopes summaries and lists to the authenticated tenant", async () => {
    vi.mocked(supportSummary).mockResolvedValue({ new: 2, in_progress: 1, resolved: 0 });
    await staffGet(new Request("https://app.example.test/api/commerce/admin/support?summary=1&tenantId=foreign"));
    expect(supportSummary).toHaveBeenCalledWith("tenant");
    await staffGet(new Request("https://app.example.test/api/commerce/admin/support?status=resolved&page=2"));
    expect(supportWorkspace).toHaveBeenCalledWith("tenant", "resolved", 2);
  });
  it("rejects invalid ticket IDs before querying PostgreSQL", async () => {
    expect((await staffGet(new Request("https://app.example.test/api/commerce/admin/support?id=installHook.js.map"))).status).toBe(400);
    expect(supportTicketDetails).not.toHaveBeenCalled();
  });
  it("updates only the scoped ticket using the authenticated actor", async () => {
    const update = { id: crypto.randomUUID(), version: 2, status: "in_progress", assigneeId: null, note: "Cliente contatado." };
    expect((await staffPost(req(update, "/api/commerce/admin/support"))).status).toBe(200);
    expect(updateSupportTicket).toHaveBeenCalledWith("tenant", "staff", update.id, update);
  });
});
