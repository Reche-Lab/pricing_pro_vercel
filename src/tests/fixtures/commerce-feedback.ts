import type { FeedbackEntry, FeedbackWorkspace } from "@/domain/commerce/feedback";
export const feedbackOrderId = "11111111-1111-4111-8111-111111111111";
export const feedbackQuoteId = "22222222-2222-4222-8222-222222222222";
export const feedbackEntry: FeedbackEntry = {
  id: "33333333-3333-4333-8333-333333333333", experience: "difficult", source: "google", topics: ["artwork", "shipping"],
  comment: "No celular, tive dificuldade para ajustar a arte e encontrar a previsão do frete.",
  context: { journey: "order", page: "order", orderId: feedbackOrderId }, status: "new", version: 1,
  assigneeId: null, assigneeName: null, customerName: "Cliente de demonstração", createdAt: "2026-12-22T15:00:00Z", updatedAt: "2026-12-22T15:00:00Z",
};
export const feedbackWorkspace: FeedbackWorkspace = {
  entries: [feedbackEntry, { ...feedbackEntry, id: "44444444-4444-4444-8444-444444444444", experience: "easy", topics: [], source: "referral", comment: "Foi muito rápido montar o orçamento para a equipe.", context: { journey: "quote", page: "quote", quoteId: feedbackQuoteId }, status: "resolved", assigneeId: "55555555-5555-4555-8555-555555555555", assigneeName: "Equipe Ground Shop" }],
  total: 2, page: 1, pageSize: 20, summary: { total: 24, easy: 17, mixed: 4, difficult: 3, comments: 12, new: 5, in_progress: 3, resolved: 16 },
  sources: [{ source: "google", count: 12 }, { source: "referral", count: 5 }, { source: "advertisement", count: 4 }, { source: "social", count: 3 }],
  topics: [{ topic: "artwork", count: 4 }, { topic: "shipping", count: 3 }, { topic: "kit", count: 2 }],
  members: [{ id: "55555555-5555-4555-8555-555555555555", name: "Equipe Ground Shop" }],
};
