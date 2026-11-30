// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/integrations/melhor-envio/route";
import { getCurrentSession } from "@/lib/auth/session";
import { getIntegrationConnection, upsertIntegrationConnection } from "@/repositories/integrations";
import { carrierIntegrationProfile } from "@/services/melhor-envio/access";
import { readCarrierHealth } from "@/repositories/melhor-envio-health";
vi.mock("@/lib/auth/session", () => ({ getCurrentSession: vi.fn() }));
vi.mock("@/services/melhor-envio/access", () => ({ carrierIntegrationProfile: vi.fn() }));
vi.mock("@/repositories/integrations", () => ({ getIntegrationConnection: vi.fn(), upsertIntegrationConnection: vi.fn(), decryptIntegrationCredentials: () => ({ clientId: "client", clientSecret: "secret", accessToken: "private-access", refreshToken: "private-refresh", accessTokenExpiresAt: "2027-01-01T12:00:00Z" }) }));
vi.mock("@/repositories/melhor-envio-health", () => ({ readCarrierHealth: vi.fn(), invalidateCarrierHealth: vi.fn() }));
beforeEach(() => {
  vi.clearAllMocks(); vi.stubEnv("APP_URL", "https://platform.test");
  vi.mocked(getCurrentSession).mockResolvedValue({ userId: "user", tenantId: "tenant" } as never);
  vi.mocked(getIntegrationConnection).mockResolvedValue({ status: "active", settings: { environment: "production" }, credentials_encrypted: "cipher" } as never);
  vi.mocked(upsertIntegrationConnection).mockResolvedValue({ credentials_encrypted: "saved-cipher" } as never);
  vi.mocked(readCarrierHealth).mockResolvedValue({ state: "unknown", enabled: true } as never);
});
afterEach(() => vi.unstubAllEnvs());
const request = (environment = "production", clientId = "client") => new Request("https://platform.test/api/integrations/melhor-envio", { method: "POST", headers: { origin: "https://platform.test", "content-type": "application/json" }, body: JSON.stringify({ environment, clientId, clientSecret: "secret" }) });
describe("carrier configuration and verified status", () => {
  it("does not label a saved token as connected or expose it", async () => {
    const data = await (await GET()).json(); expect(data.integration).toMatchObject({ authorized: true, connected: false, healthState: "unknown" });
    expect(JSON.stringify(data)).not.toContain("private-access"); expect(JSON.stringify(data)).not.toContain("private-refresh"); expect(JSON.stringify(data)).not.toContain("secret");
  });
  it("preserves token expiration metadata only for the same application and environment", async () => {
    expect((await POST(request())).status).toBe(200);
    expect(carrierIntegrationProfile).toHaveBeenCalledWith("user", "tenant", true);
    expect(upsertIntegrationConnection).toHaveBeenCalledWith("user", "tenant", expect.objectContaining({ credentials: expect.objectContaining({ accessToken: "private-access", accessTokenExpiresAt: "2027-01-01T12:00:00Z" }) }));
  });
  it("preserves selected delivery services when saving credentials again", async () => {
    vi.mocked(getIntegrationConnection).mockResolvedValue({ status: "active", settings: { environment: "production", services: ["1", "2"] }, credentials_encrypted: "cipher" } as never);
    await POST(request());
    expect(upsertIntegrationConnection).toHaveBeenCalledWith("user", "tenant", expect.objectContaining({ settings: expect.objectContaining({ services: ["1", "2"] }) }));
  });
  it.each([["sandbox", "client"], ["production", "different-client"]])("does not carry production tokens into another OAuth configuration (%s, %s)", async (environment, id) => {
    await POST(request(environment, id));
    const credentials = vi.mocked(upsertIntegrationConnection).mock.calls[0][2].credentials;
    expect(credentials).not.toHaveProperty("accessToken"); expect(credentials).not.toHaveProperty("refreshToken");
  });
});
