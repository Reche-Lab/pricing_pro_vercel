import { describe, expect, it } from "vitest";
import { normalizeSupportPhone, supportRequestSchema, supportUpdateSchema, supportWhatsappLink } from "@/domain/commerce/support";
const request = { requestId: "10000000-0000-4000-8000-000000000001", name: "Cliente teste", preferred: "whatsapp", whatsapp: "(11) 99999-0000", email: "", topic: "payment", message: "Não consegui concluir o pagamento.", consent: true, location: "checkout" };
describe("store support requests", () => {
  it.each(["(11) 99999-0000", "+55 (11) 99999-0000", "5511999990000", "11 3333-4444", "+1 202 555 0123"])("accepts WhatsApp number %s and normalizes it", phone => {
    const parsed = supportRequestSchema.parse({ ...request, whatsapp: phone });
    expect(parsed.whatsapp).toMatch(/^\+[1-9]\d+$/);
  });
  it("requires the selected contact but lets a buyer choose only email", () => {
    expect(supportRequestSchema.safeParse({ ...request, whatsapp: "" }).success).toBe(false);
    expect(supportRequestSchema.safeParse({ ...request, preferred: "email", whatsapp: "", email: "cliente@example.test" }).success).toBe(true);
    expect(supportRequestSchema.safeParse({ ...request, preferred: "email", email: "wrong-email" }).success).toBe(false);
    expect(supportRequestSchema.safeParse({ ...request, whatsapp: "00000000000" }).success).toBe(false);
  });
  it("requires explicit contact permission, bounded messages and rejects injected tenant or payment fields", () => {
    for (const patch of [{ consent: false }, { message: "x" }, { message: "x".repeat(2001) }, { tenantId: "other" }, { cardNumber: "secret" }, { pageUrl: "https://shop.test/?token=secret" }]) expect(supportRequestSchema.safeParse({ ...request, ...patch }).success).toBe(false);
  });
  it("creates only safe WhatsApp links with encoded text", () => {
    expect(supportWhatsappLink("javascript:alert(1)", "test")).toBeNull();
    expect(supportWhatsappLink("11999990000", "Olá & bom dia")).toBe(`https://wa.me/5511999990000?text=${encodeURIComponent("Olá & bom dia")}`);
    expect(normalizeSupportPhone("")).toBe("");
  });
  it("requires an optimistic revision and restricts internal update fields", () => {
    const update = { version: 1, status: "in_progress", assigneeId: null, note: "Contato realizado." };
    expect(supportUpdateSchema.safeParse(update).success).toBe(true);
    expect(supportUpdateSchema.safeParse({ ...update, version: 0 }).success).toBe(false);
    expect(supportUpdateSchema.safeParse({ ...update, payload_encrypted: "injected" }).success).toBe(false);
    expect(supportUpdateSchema.safeParse({ ...update, note: "x".repeat(1501) }).success).toBe(false);
  });
});
