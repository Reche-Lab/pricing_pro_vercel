// @vitest-environment node
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import DashboardPage from "@/app/dashboard/page";
import { getCurrentSession } from "@/lib/auth/session";
import { getSessionProfile } from "@/repositories/users";
import { getDashboardOverview } from "@/repositories/dashboard";
import { getDashboardStore } from "@/repositories/dashboard-commerce";
import { getBillingOverview } from "@/repositories/billing";
import { dashboardFixture, dashboardStore } from "../fixtures/dashboard";
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Error(`REDIRECT:${url}`); } }));
vi.mock("@/lib/auth/session", () => ({ getCurrentSession: vi.fn() }));
vi.mock("@/repositories/users", () => ({ getSessionProfile: vi.fn() }));
vi.mock("@/repositories/dashboard", () => ({ getDashboardOverview: vi.fn() }));
vi.mock("@/repositories/dashboard-commerce", () => ({ getDashboardStore: vi.fn() }));
vi.mock("@/repositories/billing", () => ({ getBillingOverview: vi.fn() }));
vi.mock("@/components/layout/AppShell", () => ({ AppShell: ({ children }: { children: React.ReactNode }) => <main>{children}</main> }));
vi.mock("@/components/dashboard/DashboardOverview", () => ({ DashboardOverview: ({ store }: { store: typeof dashboardStore | null }) => <div>{store ? `store:${store.slug}` : "pricing-only"}</div> }));
afterEach(() => vi.resetAllMocks());
function setup(role: string, isSuperAdmin = false) {
  vi.mocked(getCurrentSession).mockResolvedValue({ userId: "user-a", tenantId: "tenant-a" } as never);
  vi.mocked(getSessionProfile).mockResolvedValue({ role, is_super_admin: isSuperAdmin, tenant_name: "Store" } as never);
  vi.mocked(getDashboardOverview).mockResolvedValue(dashboardFixture); vi.mocked(getBillingOverview).mockResolvedValue(null);
  vi.mocked(getDashboardStore).mockResolvedValue(dashboardStore);
}
describe("dashboard commerce permissions", () => {
  it.each(["owner", "admin"])("includes only the authenticated tenant's store for %s", async role => {
    setup(role); expect(renderToStaticMarkup(await DashboardPage())).toContain("store:ground-shop");
    expect(getDashboardStore).toHaveBeenCalledWith("user-a", "tenant-a");
  });
  it("preserves superadmin access within the current tenant instead of exposing other tenants", async () => {
    setup("viewer", true); await DashboardPage(); expect(getDashboardStore).toHaveBeenCalledWith("user-a", "tenant-a");
  });
  it.each(["viewer", "member", "sales"])("never loads commerce metrics or the store descriptor for %s", async role => {
    setup(role); expect(renderToStaticMarkup(await DashboardPage())).toContain("pricing-only"); expect(getDashboardStore).not.toHaveBeenCalled();
  });
  it("redirects before optional/report queries when the session or membership is invalid", async () => {
    vi.mocked(getCurrentSession).mockResolvedValue(null); await expect(DashboardPage()).rejects.toThrow("REDIRECT:/login");
    expect(getDashboardStore).not.toHaveBeenCalled(); setup("admin"); vi.mocked(getSessionProfile).mockResolvedValue(undefined as never);
    await expect(DashboardPage()).rejects.toThrow("REDIRECT:/login"); expect(getDashboardOverview).not.toHaveBeenCalled();
  });
});
