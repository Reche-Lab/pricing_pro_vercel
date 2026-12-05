import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PUT } from "@/app/api/commerce/admin/route";
import { saveCommerceStore } from "@/repositories/commerce";
import { requireCommerceAdmin } from "@/services/commerce/http";
import { CommerceError } from "@/domain/commerce/commerce";
import { defaultCommerceReturnPolicy } from "@/domain/commerce/return-policy";
import { discoverySettings as settings } from "../fixtures/commerce-discovery";

vi.mock("@/repositories/commerce", async original => ({ ...await original<typeof import("@/repositories/commerce")>(), saveCommerceStore: vi.fn() }));
vi.mock("@/services/commerce/http", async original => ({ ...await original<typeof import("@/services/commerce/http")>(), requireCommerceAdmin: vi.fn() }));
const policy = { ...defaultCommerceReturnPolicy(), enabled: true, confirmed: true, text: "Entre em contato para solicitar sua devolução e receber as instruções de postagem." };
const body = { enabled: false, status: "draft", platformId: "00000000-0000-4000-8000-000000000001", settings: { ...settings, returnPolicy: policy }, products: [] };
function request(value: unknown, origin = "https://panel.example.test") { return new Request("https://panel.example.test/api/commerce/admin", { method: "PUT", headers: { origin, "content-type": "application/json" }, body: JSON.stringify(value) }); }
beforeEach(() => {
  vi.stubEnv("APP_URL", "https://panel.example.test"); vi.clearAllMocks();
  vi.mocked(requireCommerceAdmin).mockResolvedValue({ session: { userId: "user-a", tenantId: "tenant-a" } } as never);
  vi.mocked(saveCommerceStore).mockResolvedValue(undefined);
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

describe("saving a tenant's return policy", () => {
  it("persists only under the authenticated tenant using the existing store save flow", async () => {
    expect((await PUT(request(body))).status).toBe(200);
    expect(saveCommerceStore).toHaveBeenCalledWith("user-a", "tenant-a", expect.objectContaining({ settings: expect.objectContaining({ returnPolicy: policy }) }));
  });
  it("rejects forged tenant selectors and unreviewed policies before persistence", async () => {
    for (const value of [{ ...body, tenantId: "tenant-b" }, { ...body, settings: { ...body.settings, returnPolicy: { ...policy, confirmed: false } } }, { ...body, settings: { ...body.settings, returnPolicy: { ...policy, mode: "details", days: 1 } } }]) expect((await PUT(request(value))).status).toBe(400);
    expect(saveCommerceStore).not.toHaveBeenCalled();
  });
  it("keeps the admin permission and same-origin restrictions", async () => {
    expect((await PUT(request(body, "https://foreign.example.test"))).status).toBe(403);
    expect(requireCommerceAdmin).not.toHaveBeenCalled();
    vi.mocked(requireCommerceAdmin).mockRejectedValueOnce(new CommerceError("Somente administradores.", 403));
    expect((await PUT(request(body))).status).toBe(403);
    expect(saveCommerceStore).not.toHaveBeenCalled();
  });
  it("lets an admin stop publishing the policy without deleting the saved text", async () => {
    const disabled = { ...policy, enabled: false, confirmed: false };
    expect((await PUT(request({ ...body, settings: { ...body.settings, returnPolicy: disabled } }))).status).toBe(200);
    expect(saveCommerceStore).toHaveBeenCalledWith("user-a", "tenant-a", expect.objectContaining({ settings: expect.objectContaining({ returnPolicy: disabled }) }));
  });
});
