import { withTenantContext } from "@/lib/db/client";

export type DashboardStore = { name: string; slug: string; status: "draft" | "published" | "paused" };

export async function getDashboardStore(userId: string, tenantId: string): Promise<DashboardStore | null> {
  // Keep the optional commerce repository graph out of the core dashboard.
  if (process.env.COMMERCE_ENABLED !== "true") return null;
  try {
    return await withTenantContext(userId, tenantId, async client => {
      const result = await client.query<DashboardStore>(`select coalesce(nullif(trim(s.settings->>'name'),''),t.name) as name,t.slug,s.status
        from commerce_stores s join tenants t on t.id=s.tenant_id
        where s.tenant_id=$1 and s.enabled and t.status='active' limit 1`, [tenantId]);
      return result.rows[0] ?? null;
    });
  } catch (error) {
    // The optional module must not prevent access to the operational dashboard.
    if (error && typeof error === "object" && "code" in error && error.code === "42P01") return null;
    throw error;
  }
}
