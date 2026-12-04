import { redirect } from "next/navigation";
import React from "react";
import { DashboardOverview } from "@/components/dashboard/DashboardOverview";
import { AppShell } from "@/components/layout/AppShell";
import { getCurrentSession } from "@/lib/auth/session";
import { getBillingOverview } from "@/repositories/billing";
import { getDashboardOverview } from "@/repositories/dashboard";
import { getSessionProfile } from "@/repositories/users";
import { getDashboardStore } from "@/repositories/dashboard-commerce";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const session = await getCurrentSession();
  if (!session) redirect("/login");

  const profile = await getSessionProfile(session.userId, session.tenantId);
  if (!profile) redirect("/login");
  const canManageStore = profile.is_super_admin || ["owner", "admin"].includes(profile.role);
  const [overview, billing, store] = await Promise.all([
    getDashboardOverview(session.userId, session.tenantId),
    getBillingOverview(session.userId, session.tenantId),
    canManageStore ? getDashboardStore(session.userId, session.tenantId) : Promise.resolve(null),
  ]);

  return (
    <AppShell
      isSuperAdmin={profile.is_super_admin}
      title="Dashboard"
      subtitle={store ? "Atendimento, vendas online e interesse nos produtos, em um só lugar." : "Atendimento, orçamentos e saúde da operação."}
      tenantLogoUrl={profile.tenant_logo_url}
      tenantName={profile.tenant_name}
    >
      <DashboardOverview data={overview} billing={billing} store={store} />
    </AppShell>
  );
}
