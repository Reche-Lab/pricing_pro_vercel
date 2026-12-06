// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/billing/nfc/route";
import { PATCH, POST as manage } from "@/app/api/superadmin/tenants/[tenantId]/nfc/route";
import { getCurrentSession } from "@/lib/auth/session";
import { userHasPermission } from "@/repositories/users";
import { isSuperAdmin } from "@/repositories/superadmin";
import { getNfcContract, requestNfcAddon, updateNfcContract, renewNfcHosting } from "@/repositories/nfc-contracts";
import { DEFAULT_NFC_POLICY } from "@/domain/commerce/nfc-policy";
vi.mock("@/lib/auth/session", () => ({ getCurrentSession: vi.fn() }));
vi.mock("@/repositories/users", () => ({ userHasPermission: vi.fn() }));
vi.mock("@/repositories/superadmin", () => ({ isSuperAdmin: vi.fn() }));
vi.mock("@/repositories/nfc-contracts", () => ({ getNfcContract: vi.fn(), requestNfcAddon: vi.fn(), updateNfcContract: vi.fn(), renewNfcHosting: vi.fn(), moderateNfcPage: vi.fn() }));
const tenantId = "11111111-1111-4111-8111-111111111111";
const props = { params: Promise.resolve({ tenantId }) };
const request = (body: unknown, origin = "https://app.example.com") => new Request("https://app.example.com/api/billing/nfc", { method: "POST", headers: { origin }, body: JSON.stringify(body) });
beforeEach(() => {
  vi.clearAllMocks(); process.env.APP_URL = "https://app.example.com";
  vi.mocked(getCurrentSession).mockResolvedValue({ userId: "actor", tenantId } as never);
  vi.mocked(userHasPermission).mockResolvedValue(true); vi.mocked(isSuperAdmin).mockResolvedValue(true);
  vi.mocked(getNfcContract).mockResolvedValue({ tenant_id: tenantId, status: "pending", amount_cents: 15000, valid_until: null, revision: 1, policy: DEFAULT_NFC_POLICY, entitled: false });
});
describe("NFC contract HTTP boundaries", () => {
  it("returns fresh access for the session tenant without caching or changing the subscription", async () => {
    vi.mocked(getCurrentSession).mockResolvedValueOnce(null);
    expect((await GET()).status).toBe(401);
    vi.mocked(userHasPermission).mockResolvedValueOnce(false);
    expect((await GET()).status).toBe(403);
    expect(getNfcContract).not.toHaveBeenCalled();
    const response = await GET();
    expect(response.status).toBe(200); expect(response.headers.get("cache-control")).toBe("no-store");
    expect(getNfcContract).toHaveBeenCalledWith(tenantId); expect(requestNfcAddon).not.toHaveBeenCalled();
  });
  it("requires the logged tenant admin and explicit confirmation without accepting tenant identity in the body", async () => {
    vi.mocked(getCurrentSession).mockResolvedValueOnce(null);
    expect((await POST(request({}))).status).toBe(401);
    vi.mocked(userHasPermission).mockResolvedValueOnce(false);
    expect((await POST(request({}))).status).toBe(403);
    expect((await POST(request({ action: "subscribe", amountCents: 15000 }))).status).toBe(400);
    expect((await POST(request({ action: "subscribe", amountCents: 15000, confirmed: true, tenantId: "forged" }))).status).toBe(400);
    expect(requestNfcAddon).not.toHaveBeenCalled();
    expect((await POST(request({ action: "subscribe", amountCents: 15000, confirmed: true }))).status).toBe(200);
    expect(requestNfcAddon).toHaveBeenCalledWith("actor", tenantId, "subscribe", 15000);
  });
  it("rejects foreign origins and restricts retention/price editing to the superadmin", async () => {
    expect((await POST(request({}, "https://attacker.example.com"))).status).toBe(403);
    vi.mocked(isSuperAdmin).mockResolvedValue(false);
    expect((await PATCH(request({}), props)).status).toBe(403); expect(updateNfcContract).not.toHaveBeenCalled();
    vi.mocked(isSuperAdmin).mockResolvedValue(true);
    expect((await PATCH(request({ amountCents: 15000, policy: DEFAULT_NFC_POLICY, trialDays: 0, revision: 1 }), props)).status).toBe(200);
    expect(updateNfcContract).toHaveBeenCalledWith("actor", tenantId, expect.objectContaining({ amountCents: 15000 }));
  });
  it("requires a valid policy, confirmed renewal and an explanation for moderation", async () => {
    expect((await PATCH(request({ amountCents: -1, policy: {}, trialDays: 0, revision: 1 }), props)).status).toBe(400);
    expect((await manage(request({ action: "renew", projectId: tenantId, months: 24 }), props)).status).toBe(400);
    expect((await manage(request({ action: "suspend", projectId: tenantId, note: "", confirmed: true }), props)).status).toBe(400);
    expect(renewNfcHosting).not.toHaveBeenCalled();
  });
});
