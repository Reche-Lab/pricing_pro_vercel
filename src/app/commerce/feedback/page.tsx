import { redirect } from "next/navigation";
import { AppShell } from "@/components/layout/AppShell";
import { CommerceFeedback } from "@/components/commerce/CommerceFeedback";
import { CommerceError } from "@/domain/commerce/commerce";
import { requireCommerceAdmin } from "@/services/commerce/http";
export const dynamic = "force-dynamic";
export default async function FeedbackPage() {
  const { profile } = await requireCommerceAdmin().catch(error => {
    if (error instanceof CommerceError && error.status === 401) redirect("/login");
    if (error instanceof CommerceError && [403, 404].includes(error.status)) redirect("/dashboard");
    throw error;
  });
  return <AppShell title="Voz do cliente" subtitle="Transforme experiências em melhorias para a loja." tenantName={profile.tenant_name} tenantLogoUrl={profile.tenant_logo_url} isSuperAdmin={profile.is_super_admin}><CommerceFeedback key={profile.tenant_id}/></AppShell>;
}
