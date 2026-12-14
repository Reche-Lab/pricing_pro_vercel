import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { getCurrentSession } from "@/lib/auth/session";
import { requireWritableBilling } from "@/lib/billing/guard";
import { userHasPermission } from "@/repositories/users";
import { StudioError } from "@/repositories/studio";

export async function studioAccess(write = false) {
  const session = await getCurrentSession();
  if (!session)
    return NextResponse.json(
      { error: "Entre novamente para abrir o estúdio." },
      { status: 401 },
    );
  if (
    !(await userHasPermission(session.userId, session.tenantId, "quotes:write"))
  )
    return NextResponse.json(
      { error: "Você não tem permissão para criar artes administrativas." },
      { status: 403 },
    );
  if (write) {
    const blocked = await requireWritableBilling(
      session.userId,
      session.tenantId,
    );
    if (blocked) return blocked;
  }
  return session;
}
export function studioFailure(error: unknown) {
  if (error instanceof ZodError)
    return NextResponse.json(
      { error: "Confira o produto, o nome e os controles da arte." },
      { status: 400 },
    );
  if (error instanceof StudioError)
    return NextResponse.json(
      { error: error.message },
      { status: error.status },
    );
  console.error("Administrative studio failed", error);
  const missing =
    error &&
    typeof error === "object" &&
    "code" in error &&
    error.code === "42P01";
  return NextResponse.json(
    {
      error: missing
        ? "O estúdio precisa da atualização 0105 do banco de dados. Solicite a aplicação ao administrador."
        : "Não foi possível concluir a operação. Sua edição foi mantida; tente novamente.",
    },
    { status: missing ? 503 : 500 },
  );
}
