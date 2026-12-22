import { z } from "zod";

export const feedbackExperiences = { easy: "Foi fácil", mixed: "Poderia melhorar", difficult: "Tive dificuldade" } as const;
export const feedbackSources = { google: "Busca no Google", advertisement: "Anúncio", social: "Instagram / Facebook", referral: "Indicação", returning: "Já conhecia", other: "Outro", unknown: "Não lembro" } as const;
export const feedbackTopics = { product: "Escolher o produto", artwork: "Enviar ou ajustar a arte", kit: "Montar um kit", pricing: "Quantidade e preço", shipping: "Consultar o frete", payment: "Pagamento", quote: "Gerar orçamento", other: "Outra parte" } as const;
export const feedbackStatuses = { new: "Novo", in_progress: "Em análise", resolved: "Resolvido" } as const;
export const feedbackPages = { home: "Início", catalog: "Catálogo", product: "Produto", cart: "Carrinho", checkout: "Finalização", quote: "Orçamento", order: "Pedido", account: "Minha conta", artworks: "Artes e campanhas", studio: "Estúdio", other: "Outra página" } as const;
const experience = z.enum(["easy", "mixed", "difficult"]);
const source = z.enum(["google", "advertisement", "social", "referral", "returning", "other", "unknown"]);
const topic = z.enum(["product", "artwork", "kit", "pricing", "shipping", "payment", "quote", "other"]);
export const feedbackContextSchema = z.object({
  journey: z.enum(["general", "order", "quote"]).default("general"),
  page: z.enum(["home", "catalog", "product", "cart", "checkout", "quote", "order", "account", "artworks", "studio", "other"]).default("other"),
  orderId: z.string().uuid().optional(), quoteId: z.string().uuid().optional(),
}).strict().superRefine((value, ctx) => {
  if (value.journey === "order" ? !value.orderId || !!value.quoteId : value.journey === "quote" ? !value.quoteId || !!value.orderId : !!value.orderId || !!value.quoteId)
    ctx.addIssue({ code: "custom", message: "Confira o pedido ou orçamento desta avaliação." });
});
export type FeedbackContext = z.infer<typeof feedbackContextSchema>;
export const feedbackRequestSchema = z.object({
  requestId: z.string().uuid(), experience, source: source.nullable().default(null),
  topics: z.array(topic).max(8).default([]).transform(values => [...new Set(values)].sort()),
  comment: z.string().trim().max(500, "Use até 500 caracteres.").default(""),
  context: feedbackContextSchema,
  website: z.string().max(200).default(""),
}).strict().superRefine((value, ctx) => {
  if (value.experience === "easy" && value.topics.length) ctx.addIssue({ code: "custom", path: ["topics"], message: "Marque uma dificuldade somente quando houver algo a melhorar." });
});
export type FeedbackRequest = z.infer<typeof feedbackRequestSchema>;
export const feedbackQuerySchema = z.object({
  days: z.enum(["7", "30", "90", "180"]).default("30"),
  status: z.enum(["all", "new", "in_progress", "resolved"]).default("all"),
  experience: experience.or(z.literal("all")).default("all"),
  topic: topic.or(z.literal("all")).default("all"),
  journey: z.enum(["all", "general", "order", "quote"]).default("all"),
  page: z.coerce.number().int().min(1).max(10000).default(1),
}).strict();
export type FeedbackQuery = z.infer<typeof feedbackQuerySchema>;
export const feedbackUpdateSchema = z.object({
  id: z.string().uuid(), version: z.number().int().positive(),
  status: z.enum(["new", "in_progress", "resolved"]), assigneeId: z.string().uuid().nullable(),
  note: z.string().trim().max(1500).default(""),
}).strict();
export type FeedbackUpdate = z.infer<typeof feedbackUpdateSchema>;
export type FeedbackEntry = {
  id: string; experience: keyof typeof feedbackExperiences; source: keyof typeof feedbackSources | null;
  topics: Array<keyof typeof feedbackTopics>; comment: string; context: FeedbackContext;
  status: keyof typeof feedbackStatuses; version: number; assigneeId: string | null; assigneeName: string | null;
  createdAt: string; updatedAt: string; customerName: string | null;
};
export type FeedbackEvent = { id: string; actor: string | null; status: keyof typeof feedbackStatuses; assignee: string | null; note: string; createdAt: string };
export type FeedbackWorkspace = {
  entries: FeedbackEntry[]; total: number; page: number; pageSize: number;
  summary: { total: number; easy: number; mixed: number; difficult: number; comments: number; new: number; in_progress: number; resolved: number };
  sources: Array<{ source: keyof typeof feedbackSources; count: number }>;
  topics: Array<{ topic: keyof typeof feedbackTopics; count: number }>;
  members: Array<{ id: string; name: string }>;
};
export function feedbackContextKey(context: FeedbackContext) { return `${context.journey}:${context.orderId ?? context.quoteId ?? context.page}`; }
export function feedbackPage(view: string): FeedbackContext["page"] {
  return ({ home: "home", catalogo: "catalog", produto: "product", carrinho: "cart", checkout: "checkout", orcamento: "quote", orcamentos: "quote", pedidos: "order", conta: "account", artes: "artworks", campanhas: "artworks", estudio: "studio" } as Record<string, FeedbackContext["page"]>)[view] ?? "other";
}
