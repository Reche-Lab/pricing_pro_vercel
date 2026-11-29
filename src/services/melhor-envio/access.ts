import { getCurrentSession } from "@/lib/auth/session";
import { getSessionProfile } from "@/repositories/users";
import { CommerceError } from "@/domain/commerce/commerce";
export async function carrierIntegrationProfile(userId: string, tenantId: string, manage = false) {
  const profile = await getSessionProfile(userId, tenantId);
  if (!profile) throw new CommerceError("Sua associação com esta empresa não está ativa.", 403);
  const canManage = profile.is_super_admin || ["owner", "admin"].includes(profile.role);
  if (manage && !canManage) throw new CommerceError("Somente um administrador pode autorizar ou configurar o Melhor Envio.", 403);
  return { profile, canManage };
}
export async function requireCarrierIntegrationAccess(manage = false) {
  const session = await getCurrentSession();
  if (!session) throw new CommerceError("Entre na plataforma para continuar.", 401);
  return { session, ...await carrierIntegrationProfile(session.userId, session.tenantId, manage) };
}
