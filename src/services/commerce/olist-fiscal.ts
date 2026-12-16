import { CommerceError } from "@/domain/commerce/commerce";
import { stateRegistrationSchema } from "@/domain/shipping/fiscal";
import type { CommerceBillingSnapshot } from "@/domain/commerce/schemas";

export function requireMatchingOlistRegistration(billing: CommerceBillingSnapshot | undefined, contact: Record<string, unknown>, invoiceCustomer?: Record<string, unknown>) {
  // Legacy orders have no customer declaration. Do not invent one retroactively.
  if (!billing || billing.document.replace(/\D/g, "").length !== 14 || !billing.stateRegistration) return;
  const expected = stateRegistrationSchema.parse(billing.stateRegistration);
  for (const [label, source] of [["cadastro do cliente", contact], ...(invoiceCustomer ? [["cliente da nota fiscal", invoiceCustomer] as const] : [])] as const) {
    const received = stateRegistrationSchema.safeParse(source.inscricaoEstadual);
    const state = typeof source.endereco === "object" && source.endereco ? String((source.endereco as Record<string, unknown>).uf ?? "").toUpperCase() : "";
    if (!received.success || received.data !== expected || state && state !== billing.state)
      throw new CommerceError(`A inscrição estadual ou UF no ${label} do Olist está ausente ou difere do faturamento desta compra. Confira a IE/ISENTO e a UF no Olist antes de retomar. Nenhum cadastro ou nota será sobrescrito automaticamente.`, 409);
  }
}
