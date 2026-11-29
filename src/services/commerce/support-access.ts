import { CommerceError } from "@/domain/commerce/commerce";
import { getCurrentSession } from "@/lib/auth/session";
import { getSessionProfile, userHasPermission } from "@/repositories/users";
import { commerceEnabled } from "@/repositories/commerce";

export async function canManageCommerceSupport(profile: NonNullable<Awaited<ReturnType<typeof getSessionProfile>>>) {
  if (!commerceEnabled()) return false;
  return Boolean(profile.is_super_admin || ["owner", "admin"].includes(profile.role) || await userHasPermission(profile.user_id, profile.tenant_id, "commerce:support:manage"));
}
export async function requireCommerceSupportAccess() {
  const session = await getCurrentSession();
  if (!session) throw new CommerceError("Entre na plataforma para acessar o atendimento.", 401);
  const profile = await getSessionProfile(session.userId, session.tenantId);
  if (!profile || !await canManageCommerceSupport(profile)) throw new CommerceError("Seu perfil não tem permissão para atender solicitações desta loja.", 403);
  return { session, profile };
}
