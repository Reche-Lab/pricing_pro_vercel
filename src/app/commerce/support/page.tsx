import { redirect } from "next/navigation";
import { AppShell } from "@/components/layout/AppShell";
import { CommerceSupportInbox } from "@/components/commerce/CommerceSupportInbox";
import { CommerceError } from "@/domain/commerce/commerce";
import { requireCommerceSupportAccess } from "@/services/commerce/support-access";
import { supportWorkspace } from "@/repositories/commerce-support";
export const dynamic = "force-dynamic";
export default async function SupportPage() {
  const { session, profile } = await requireCommerceSupportAccess().catch(error => {
    if (error instanceof CommerceError && error.status === 401) redirect("/login");
    if (error instanceof CommerceError && [403, 404].includes(error.status)) redirect("/dashboard");
    throw error;
  });
  const data = await supportWorkspace(session.tenantId, "new", 1);
  return <AppShell title="Atendimento da loja" subtitle="Ajude clientes a retomar suas compras." tenantName={profile.tenant_name} tenantLogoUrl={profile.tenant_logo_url} isSuperAdmin={profile.is_super_admin}><CommerceSupportInbox initial={data} userId={session.userId} storeName={profile.tenant_name}/></AppShell>;
}
