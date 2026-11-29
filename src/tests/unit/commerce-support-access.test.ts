// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { canManageCommerceSupport, requireCommerceSupportAccess } from "@/services/commerce/support-access";
import { getSessionProfile, userHasPermission } from "@/repositories/users";
import { getCurrentSession } from "@/lib/auth/session";
import { commerceEnabled } from "@/repositories/commerce";
vi.mock("@/repositories/users", () => ({ getSessionProfile: vi.fn(), userHasPermission: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({ getCurrentSession: vi.fn() }));
vi.mock("@/repositories/commerce", () => ({ commerceEnabled: vi.fn() }));
const profile = { user_id: "staff", tenant_id: "tenant", role: "support", is_super_admin: false };
beforeEach(() => { vi.clearAllMocks(); vi.mocked(commerceEnabled).mockReturnValue(true); vi.mocked(userHasPermission).mockResolvedValue(false); });
afterEach(() => vi.restoreAllMocks());
describe("support team permissions", () => {
  it.each(["owner", "admin"])("allows %s without granting unrelated roles automatically", async role => {
    expect(await canManageCommerceSupport({ ...profile, role } as never)).toBe(true); expect(userHasPermission).not.toHaveBeenCalled();
  });
  it("requires the dedicated tenant permission for other team members", async () => {
    expect(await canManageCommerceSupport(profile as never)).toBe(false);
    vi.mocked(userHasPermission).mockResolvedValue(true); expect(await canManageCommerceSupport(profile as never)).toBe(true);
    expect(userHasPermission).toHaveBeenCalledWith("staff", "tenant", "commerce:support:manage");
  });
  it("refuses unauthenticated or inactive users and disabled commerce", async () => {
    vi.mocked(getCurrentSession).mockResolvedValue(null); await expect(requireCommerceSupportAccess()).rejects.toMatchObject({ status: 401 });
    vi.mocked(getCurrentSession).mockResolvedValue({ userId: "staff", tenantId: "tenant" } as never); vi.mocked(getSessionProfile).mockResolvedValue(null);
    await expect(requireCommerceSupportAccess()).rejects.toMatchObject({ status: 403 });
    vi.mocked(commerceEnabled).mockReturnValue(false); expect(await canManageCommerceSupport({ ...profile, role: "owner" } as never)).toBe(false);
  });
});
