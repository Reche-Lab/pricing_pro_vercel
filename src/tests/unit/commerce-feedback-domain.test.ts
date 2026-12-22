import { describe, expect, it } from "vitest";
import { feedbackContextSchema, feedbackPage, feedbackQuerySchema, feedbackRequestSchema, feedbackUpdateSchema } from "@/domain/commerce/feedback";
const id = "11111111-1111-4111-8111-111111111111";
const input = { requestId: id, experience: "easy", context: { journey: "general", page: "product" } };
describe("customer experience survey contracts", () => {
  it("needs only an experience choice, not contact details, origin or a written comment", () => {
    expect(feedbackRequestSchema.parse(input)).toMatchObject({ source: null, topics: [], comment: "", website: "" });
    expect(feedbackRequestSchema.safeParse({ ...input, email: "private@test" }).success).toBe(false);
    expect(feedbackRequestSchema.safeParse({ ...input, experience: undefined }).success).toBe(false);
  });
  it("normalizes optional difficulty topics and limits comments", () => {
    expect(feedbackRequestSchema.parse({ ...input, experience: "difficult", topics: ["shipping", "artwork", "shipping"], comment: "  Sugestão  " })).toMatchObject({ topics: ["artwork", "shipping"], comment: "Sugestão" });
    expect(feedbackRequestSchema.safeParse({ ...input, comment: "a".repeat(501) }).success).toBe(false);
    expect(feedbackRequestSchema.safeParse({ ...input, topics: ["payment"] }).success).toBe(false);
    expect(feedbackRequestSchema.safeParse({ ...input, source: "https://example.test" }).success).toBe(false);
  });
  it("accepts only matching journey/reference pairs and no arbitrary URL or tenant ID", () => {
    expect(feedbackContextSchema.safeParse({ journey: "order", page: "order", orderId: id }).success).toBe(true);
    for (const context of [{ journey: "order" }, { journey: "quote", orderId: id }, { journey: "general", quoteId: id }, { journey: "order", orderId: id, quoteId: id }, { page: "https://example.test?email=private" }, { tenantId: id }]) expect(feedbackContextSchema.safeParse(context).success).toBe(false);
    expect(feedbackPage("produto")).toBe("product"); expect(feedbackPage("pedidos")).toBe("order"); expect(feedbackPage("secret-token")).toBe("other");
  });
  it("validates bounded admin filters and optimistic concurrency updates", () => {
    expect(feedbackQuerySchema.parse({})).toMatchObject({ days: "30", status: "all", page: 1 });
    expect(feedbackQuerySchema.safeParse({ page: -1 }).success).toBe(false);
    expect(feedbackQuerySchema.safeParse({ tenantId: id }).success).toBe(false);
    expect(feedbackUpdateSchema.parse({ id, version: 1, status: "resolved", assigneeId: null })).toHaveProperty("note", "");
    expect(feedbackUpdateSchema.safeParse({ id, version: 0, status: "resolved", assigneeId: null }).success).toBe(false);
  });
});
