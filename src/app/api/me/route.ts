import { NextResponse } from "next/server";
import { getCurrentSession } from "@/lib/auth/session";
import { getSessionProfile } from "@/repositories/users";
import { getCommerceOrderAccess } from "@/services/commerce/order-access";
import { canManageCommerceSupport } from "@/services/commerce/support-access";

export async function GET() {
  const session = await getCurrentSession();
  if (!session) return NextResponse.json({ ok: false }, { status: 401 });

  const profile = await getSessionProfile(session.userId, session.tenantId);
  if (!profile) return NextResponse.json({ ok: false }, { status: 401 });

  return NextResponse.json({ ok: true, profile, commerce: { ...await getCommerceOrderAccess(profile), support: await canManageCommerceSupport(profile) } }, { headers: { "cache-control": "private, no-store" } });
}
