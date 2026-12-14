import { redirect } from "next/navigation";
import { z } from "zod";
import { AppShell } from "@/components/layout/AppShell";
import { AdministrativeStudio } from "@/components/studio/AdministrativeStudio";
import { getCurrentSession } from "@/lib/auth/session";
import { getSessionProfile, userHasPermission } from "@/repositories/users";
import { studioProducts } from "@/repositories/studio";
import { listPlatformRules } from "@/repositories/platforms";

export default async function StudioPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await getCurrentSession();
  if (!session) redirect("/login");
  const profile = await getSessionProfile(session.userId, session.tenantId);
  if (!profile) redirect("/login");
  const allowed = await userHasPermission(
    session.userId,
    session.tenantId,
    "quotes:write",
  );
  const query = await searchParams;
  const uuid = (value: unknown) => {
    const result = z.string().uuid().safeParse(value);
    return result.success ? result.data : undefined;
  };
  const products = allowed
    ? await studioProducts(session.userId, session.tenantId)
    : [];
  const platforms = allowed
    ? await listPlatformRules(session.userId, session.tenantId)
    : [];
  return (
    <AppShell
      title="Estúdio de criação"
      tenantLogoUrl={profile.tenant_logo_url}
      tenantName={profile.tenant_name}
    >
      {allowed ? (
        <AdministrativeStudio
          scope={`${session.tenantId}:${session.userId}`}
          products={products}
          platforms={platforms.map((p) => ({ id: p.id, name: p.name }))}
          initialVariantId={uuid(query.variantId)}
          initialQuoteId={uuid(query.quoteId)}
          initialItemId={uuid(query.itemId)}
        />
      ) : (
        <p role="alert">
          Você precisa de permissão para editar orçamentos para acessar o
          estúdio.
        </p>
      )}
    </AppShell>
  );
}
