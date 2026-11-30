// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/integrations/melhor-envio/services/route";
import { requireCarrierIntegrationAccess } from "@/services/melhor-envio/access";
import { withManagedMelhorEnvio } from "@/services/melhor-envio/managed-connection";
import { melhorEnvioRequest, MelhorEnvioRequestError } from "@/services/melhor-envio/melhor-envio";
import { saveMelhorEnvioServices } from "@/repositories/melhor-envio-services";
import { CommerceError } from "@/domain/commerce/commerce";
vi.mock("@/services/melhor-envio/access", () => ({ requireCarrierIntegrationAccess: vi.fn() }));
vi.mock("@/services/melhor-envio/managed-connection", () => ({ withManagedMelhorEnvio: vi.fn() }));
vi.mock("@/services/melhor-envio/melhor-envio", async original => ({ ...await original<object>(), melhorEnvioRequest: vi.fn() }));
vi.mock("@/repositories/melhor-envio-services", () => ({ saveMelhorEnvioServices: vi.fn() }));
const request = (body: unknown, origin = "https://platform.test") => new Request("https://platform.test/api/integrations/melhor-envio/services", { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify(body) });
beforeEach(() => {
  vi.clearAllMocks(); vi.stubEnv("APP_URL", "https://platform.test");
  vi.mocked(requireCarrierIntegrationAccess).mockResolvedValue({ session: { tenantId: "tenant-a", userId: "user" } } as never);
  vi.mocked(withManagedMelhorEnvio).mockImplementation(async (_tenant, operation) => operation({ environment: "production", services: ["1", "2"] }, { accessToken: "private-token" }));
  vi.mocked(melhorEnvioRequest).mockResolvedValue([{ id: 1, name: "PAC", company: { name: "Correios" } }, { id: 2, name: "SEDEX", company: { name: "Correios" } }, { id: 17, name: "Mini", company: { name: "Correios" } }]);
});
afterEach(() => vi.unstubAllEnvs());
describe("shipping service settings API", () => {
  it("loads the official catalogue and selection without exposing credentials", async () => {
    const result = await GET(), data = await result.json();
    expect(result.status).toBe(200); expect(result.headers.get("cache-control")).toBe("no-store");
    expect(requireCarrierIntegrationAccess).toHaveBeenCalledWith(true);
    expect(withManagedMelhorEnvio).toHaveBeenCalledWith("tenant-a", expect.any(Function));
    expect(melhorEnvioRequest).toHaveBeenCalledWith(expect.objectContaining({ path: "/me/shipment/services", method: "GET" }));
    expect(data.selectedServiceIds).toEqual(["1", "2"]); expect(data.services).toHaveLength(3);
    expect(JSON.stringify(data)).not.toContain("private-token");
  });
  it("saves only the authenticated tenant's selection and deduplicates IDs", async () => {
    expect((await POST(request({ services: ["1", "2", "1"] }))).status).toBe(200);
    expect(saveMelhorEnvioServices).toHaveBeenCalledWith("user", "tenant-a", ["1", "2"], "production");
  });
  it("rejects cross-origin writes, unknown services, empty selections and tenant injection", async () => {
    expect((await POST(request({ services: ["1"] }, "https://evil.test"))).status).toBe(403);
    expect((await POST(request({ services: [] }))).status).toBe(400);
    expect((await POST(request({ services: ["999"] }))).status).toBe(409);
    expect((await POST(request({ services: ["1"], tenantId: "tenant-b" }))).status).toBe(400);
    expect(saveMelhorEnvioServices).not.toHaveBeenCalled();
  });
  it("does not query the provider for unauthorized users", async () => {
    vi.mocked(requireCarrierIntegrationAccess).mockRejectedValueOnce(new CommerceError("Sem permissão", 403));
    expect((await GET()).status).toBe(403); expect(melhorEnvioRequest).not.toHaveBeenCalled();
  });
  it("signals reconnection instead of returning a generic failure", async () => {
    vi.mocked(melhorEnvioRequest).mockRejectedValueOnce(new MelhorEnvioRequestError("Unauthenticated.", 401, {}));
    const result = await GET(); expect(result.status).toBe(401);
    expect(await result.json()).toMatchObject({ reconnectRequired: true, provider: "melhor_envio" });
  });
});
