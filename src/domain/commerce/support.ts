import { z } from "zod";

export const supportTopics = { payment: "Pagamento", shipping: "Frete e entrega", artwork: "Envio ou aprovação da arte", checkout: "Não consegui finalizar a compra", other: "Outro assunto" } as const;
export const supportStatuses = { new: "Novo", in_progress: "Em atendimento", resolved: "Resolvido" } as const;
export type SupportStatus = keyof typeof supportStatuses;
export type SupportLocation = "home" | "product" | "cart" | "checkout" | "quote" | "order" | "other";
export function normalizeSupportPhone(value: string) {
  const digits = value.replace(/\D/g, "");
  if (!digits) return "";
  if (value.trim().startsWith("+")) return `+${digits}`;
  return `+${digits.length <= 11 ? "55" : ""}${digits}`;
}
export function validSupportPhone(value: string) {
  if (!/^\+[1-9]\d{7,14}$/.test(value)) return false;
  if (!value.startsWith("+55")) return true;
  return /^\+55[1-9]\d(?:[2-5]\d{7}|9\d{8})$/.test(value);
}
const contact = z.object({
  name: z.string().trim().min(2, "Informe seu nome.").max(120),
  preferred: z.enum(["whatsapp", "email"]),
  whatsapp: z.string().trim().max(30).transform(normalizeSupportPhone).refine(value => !value || validSupportPhone(value), "Informe um WhatsApp válido com DDD; para outro país, use +DDI."),
  email: z.string().trim().max(254).refine(value => !value || z.string().email().safeParse(value).success, "Confira o endereço de e-mail."),
  topic: z.enum(["payment", "shipping", "artwork", "checkout", "other"]),
  message: z.string().trim().min(10, "Conte um pouco mais sobre o que aconteceu (ao menos 10 caracteres).").max(2000),
});
export const supportRequestSchema = contact.extend({
  requestId: z.string().uuid(), consent: z.literal(true, { errorMap: () => ({ message: "Autorize o contato para enviar a solicitação." }) }),
  website: z.string().max(200).default(""),
  location: z.enum(["home", "product", "cart", "checkout", "quote", "order", "other"]).default("other"),
  orderId: z.string().uuid().optional(), conversationId: z.string().uuid().optional(),
}).strict().superRefine((value, ctx) => {
  if (value.preferred === "whatsapp" && !value.whatsapp) ctx.addIssue({ code: "custom", path: ["whatsapp"], message: "Informe seu WhatsApp para receber o retorno." });
  if (value.preferred === "email" && !value.email) ctx.addIssue({ code: "custom", path: ["email"], message: "Informe seu e-mail para receber o retorno." });
});
export type SupportRequest = z.infer<typeof supportRequestSchema>;
export const supportContactSchema = contact.strict();
export type SupportContact = z.infer<typeof supportContactSchema>;
export const supportUpdateSchema = z.object({
  version: z.number().int().positive(), status: z.enum(["new", "in_progress", "resolved"]),
  assigneeId: z.string().uuid().nullable(), note: z.string().trim().max(1500).default(""),
}).strict();
export function supportWhatsappLink(phone: string, message: string) {
  const normalized = normalizeSupportPhone(phone);
  return validSupportPhone(normalized) ? `https://wa.me/${normalized.slice(1)}?text=${encodeURIComponent(message)}` : null;
}
export type SupportTicket = SupportContact & {
  id: string; reference: string; status: SupportStatus; version: number; assigneeId: string | null; assigneeName: string | null;
  createdAt: string; updatedAt: string; orderId: string | null;
  context: { location: SupportLocation; cart: Array<{ productId: string; name: string; quantity: number }> };
};
export type SupportEvent = { id: string; actor: string | null; note: string; status: SupportStatus; assignee: string | null; createdAt: string };
export type SupportWorkspace = { tickets: SupportTicket[]; total: number; page: number; summary: Record<SupportStatus, number>; members: Array<{ id: string; name: string }> };
