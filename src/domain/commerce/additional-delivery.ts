import { z } from "zod";
import { addressSchema } from "./schemas";
import { CommerceError } from "./commerce";
import type { CommerceOrder } from "@/repositories/commerce";
import type { StoreShippingOption } from "./shipping-options";
export type DeliveryAdjustment = {
  tenant_id: string; order_id: string; version: number; address: z.infer<typeof addressSchema>;
  shipping_option: StoreShippingOption; payer: "store" | "customer"; amount_cents: number;
  payment_status: "not_required" | "pending" | "paid"; payment_instructions: string;
};
export const additionalDeliverySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("quote"), address: addressSchema.refine(address => Boolean(address.document.trim()), { message: "Informe o CPF/CNPJ do destinatário para emitir a etiqueta.", path: ["document"] }) }).strict(),
  z.object({ action: z.literal("apply"), quoteId: z.string().uuid(), serviceId: z.string().regex(/^melhor_envio:[1-9]\d*$/),
    payer: z.enum(["store", "customer"]), amountCents: z.number().int().nonnegative().max(100000000),
    instructions: z.string().trim().max(1500), note: z.string().trim().min(10).max(500), confirmed: z.literal(true) }).strict(),
  z.object({ action: z.literal("confirm_received"), version: z.number().int().positive(), note: z.string().trim().min(10).max(500), confirmed: z.literal(true) }).strict(),
]);
export function assertAdditionalDeliveryAllowed(order: CommerceOrder) {
  if (order.deleted_at || order.cancelled_at || order.payment_status !== "paid" || order.payment_environment !== "production" || !["received", "production"].includes(order.fulfillment_status))
    throw new CommerceError("O frete adicional exige um pedido pago, ativo e ainda não enviado.", 409);
  if (order.shipping_cents > 0 || order.snapshot.shippingOption?.id.startsWith("melhor_envio:"))
    throw new CommerceError("Este pedido já possui frete contratado. Confira o envio existente para evitar cobranças ou etiquetas duplicadas.", 409);
}
export function effectiveDeliveryOrder(order: CommerceOrder, adjustment: DeliveryAdjustment | null): CommerceOrder {
  return adjustment ? { ...order, snapshot: { ...order.snapshot, delivery: "delivery", address: adjustment.address, deliveryAddressSameAsBilling: false, shippingOption: adjustment.shipping_option } } : order;
}
export function publicAdditionalDelivery(adjustment: DeliveryAdjustment) {
  return { version: adjustment.version, payer: adjustment.payer, amountCents: adjustment.amount_cents, paymentStatus: adjustment.payment_status, instructions: adjustment.payment_instructions };
}
