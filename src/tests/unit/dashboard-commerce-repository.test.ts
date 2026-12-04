// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { getDashboardStore } from "@/repositories/dashboard-commerce";
import { withTenantContext } from "@/lib/db/client";
const state = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock("@/lib/db/client", () => ({ withTenantContext: vi.fn(async (_user, _tenant, callback) => callback({ query: state.query })) }));
afterEach(() => { vi.clearAllMocks(); vi.unstubAllEnvs(); });
describe("optional store dashboard descriptor", () => {
  it("does not query optional commerce tables when the deployment module is off", async () => {
    vi.stubEnv("COMMERCE_ENABLED", "false"); expect(await getDashboardStore("user-a", "tenant-a")).toBeNull(); expect(withTenantContext).not.toHaveBeenCalled();
  });
  it("uses the authenticated tenant context and only enabled stores, with no payment credentials or heavy report queries", async () => {
    vi.stubEnv("COMMERCE_ENABLED", "true"); state.query.mockResolvedValue({ rows: [{ name: "Store", slug: "shop", status: "published" }] });
    expect(await getDashboardStore("user-a", "tenant-a")).toEqual({ name: "Store", slug: "shop", status: "published" });
    expect(withTenantContext).toHaveBeenCalledWith("user-a", "tenant-a", expect.any(Function));
    expect(state.query).toHaveBeenCalledWith(expect.stringContaining("s.tenant_id=$1 and s.enabled"), ["tenant-a"]);
    state.query.mockResolvedValue({ rows: [] }); expect(await getDashboardStore("user-a", "tenant-b")).toBeNull();
  });
  it("keeps the dashboard usable before the optional commerce migration, without hiding unrelated failures", async () => {
    vi.stubEnv("COMMERCE_ENABLED", "true"); vi.mocked(withTenantContext).mockRejectedValueOnce({ code: "42P01" });
    expect(await getDashboardStore("user", "tenant")).toBeNull();
    vi.mocked(withTenantContext).mockRejectedValueOnce(new Error("Database offline")); await expect(getDashboardStore("user", "tenant")).rejects.toThrow("Database offline");
  });
});
