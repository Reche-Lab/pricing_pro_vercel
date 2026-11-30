// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { saveMelhorEnvioServices } from "@/repositories/melhor-envio-services";
import { withTenantContext } from "@/lib/db/client";
vi.mock("@/lib/db/client", () => ({ withTenantContext: vi.fn() }));
const query = vi.fn();
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(withTenantContext).mockImplementation(async (_user, _tenant, operation) => operation({ query } as never));
  query.mockResolvedValue({ rows: [{ id: "connection" }] });
});
describe("tenant service preferences persistence", () => {
  it("merges the setting atomically without replacing credentials, and audits the actor", async () => {
    await saveMelhorEnvioServices("user-a", "tenant-a", ["1", "2"], "production");
    expect(withTenantContext).toHaveBeenCalledWith("user-a", "tenant-a", expect.any(Function));
    const [sql, parameters] = query.mock.calls[0];
    expect(sql).toContain("settings=settings || jsonb_build_object");
    expect(sql).not.toContain("credentials_encrypted");
    expect(sql).toContain("where tenant_id=$1");
    expect(parameters).toEqual(["tenant-a", '["1","2"]', "production"]);
    expect(query.mock.calls[1][0]).toContain("audit_logs");
    expect(query.mock.calls[1][1].slice(0, 3)).toEqual(["tenant-a", "user-a", "connection"]);
  });
  it("does not claim success if the connection was disabled or the environment changed", async () => {
    query.mockResolvedValueOnce({ rows: [] });
    await expect(saveMelhorEnvioServices("user-a", "tenant-a", ["1"], "production")).rejects.toThrow("conexão ou o ambiente mudou");
    expect(query).toHaveBeenCalledTimes(1);
  });
});
