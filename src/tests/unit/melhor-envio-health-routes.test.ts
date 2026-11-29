// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/integrations/melhor-envio/health/route";
import { requireCarrierIntegrationAccess } from "@/services/melhor-envio/access";
import { checkCarrierHealth } from "@/services/melhor-envio/managed-connection";
import { readCarrierHealth, queueCarrierHealthEmails } from "@/repositories/melhor-envio-health";
import { getPool } from "@/lib/db/client";
import { CommerceError } from "@/domain/commerce/commerce";
vi.mock("next/server", async original => ({ ...await original<object>(), after: vi.fn() }));
vi.mock("@/services/melhor-envio/access", () => ({ requireCarrierIntegrationAccess: vi.fn() }));
vi.mock("@/services/melhor-envio/managed-connection", () => ({ checkCarrierHealth: vi.fn() }));
vi.mock("@/repositories/melhor-envio-health", () => ({ readCarrierHealth: vi.fn(), ensureCarrierHealth: vi.fn(), queueCarrierHealthEmails: vi.fn() }));
vi.mock("@/lib/db/client", () => ({ getPool: vi.fn() }));
const query = vi.fn();
const request = (body: unknown, origin = "https://platform.test") => new Request("https://platform.test/api/integrations/melhor-envio/health", { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify(body) });
beforeEach(() => {
  vi.clearAllMocks(); vi.stubEnv("APP_URL", "https://platform.test"); vi.stubEnv("VERCEL_ENV", "development");
  vi.mocked(requireCarrierIntegrationAccess).mockResolvedValue({ session: { tenantId: "tenant-a", userId: "user" }, canManage: true } as never);
  vi.mocked(readCarrierHealth).mockResolvedValue({ state: "connected", configured: true, enabled: true } as never);
  vi.mocked(getPool).mockReturnValue({ query } as never);
});
afterEach(() => vi.unstubAllEnvs());
describe("tenant-scoped carrier health API", () => {
  it("returns only the authenticated tenant's sanitized health", async () => {
    expect((await GET()).status).toBe(200); expect(readCarrierHealth).toHaveBeenCalledWith("tenant-a", true); expect(checkCarrierHealth).not.toHaveBeenCalled();
  });
  it("requires management permission for manual checks and preferences", async () => {
    await POST(request({ action: "check" })); expect(requireCarrierIntegrationAccess).toHaveBeenCalledWith(true); expect(checkCarrierHealth).toHaveBeenCalledWith("tenant-a", true);
    await POST(request({ action: "preferences", emailAlerts: true })); expect(query).toHaveBeenCalledWith(expect.stringContaining("where tenant_id=$1"), ["tenant-a", true]); expect(queueCarrierHealthEmails).toHaveBeenCalledWith("tenant-a");
  });
  it("rejects cross-origin requests and client-supplied tenant identifiers", async () => {
    expect((await POST(request({ action: "check" }, "https://evil.test"))).status).toBe(403); expect(checkCarrierHealth).not.toHaveBeenCalled();
    expect((await POST(request({ action: "check", tenantId: "tenant-b" }))).status).toBe(400); expect(checkCarrierHealth).not.toHaveBeenCalled();
  });
  it("does not execute provider checks for an unauthorized account", async () => {
    vi.mocked(requireCarrierIntegrationAccess).mockRejectedValueOnce(new CommerceError("Sem permissão", 403));
    expect((await POST(request({ action: "check" }))).status).toBe(403); expect(checkCarrierHealth).not.toHaveBeenCalled();
  });
});
