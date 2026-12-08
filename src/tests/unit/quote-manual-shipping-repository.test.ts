import { beforeEach, describe, expect, it, vi } from "vitest";
import { updateQuoteShippingTotal } from "@/repositories/quotes";
import { quoteShippingAmountNotes } from "@/domain/quotes/shipping";
const { query, context } = vi.hoisted(() => ({ query: vi.fn(), context: vi.fn() }));
vi.mock("@/lib/db/client", () => ({ withTenantContext: context, getPool: vi.fn() }));
beforeEach(() => {
  vi.resetAllMocks(); context.mockImplementation((_user, _tenant, callback) => callback({ query }));
  query.mockImplementation(async (sql: string) => ({ rows: sql.includes("for update") ? [{ status: "draft", shipping_total: "30", grand_total: "210", notes: "Frete incluido: R$ 30,00", external_olist_order_id: "order" }]
    : sql.includes("update quotes") ? [{ id: "quote", shipping_total: "45.5", grand_total: "225.5" }] : [] }));
});
describe("manual freight persistence", () => {
  it("records old/new values and reason under tenant context and recalculates local payment terms", async () => {
    await updateQuoteShippingTotal("user", "tenant", "quote", 45.5, { expectedShippingTotal: 30, reason: "Condição negociada" });
    expect(context).toHaveBeenCalledWith("user", "tenant", expect.any(Function));
    const update = query.mock.calls.find(([sql]) => sql.includes("update quotes"));
    expect(update?.[0]).toContain("subtotal + $3::numeric - discount_total");
    expect(update?.[1].slice(0,3)).toEqual(["tenant", "quote", 45.5]);
    expect(update?.[1][3]).toContain("45,50"); expect(update?.[1][3]).not.toContain("30,00");
    expect(update?.[0]).toContain("shipping_olist_sync_pending");
    expect(query.mock.calls.some(([sql]) => sql.includes("from quote_payment_installments"))).toBe(true);
    const log = query.mock.calls.find(([sql]) => sql.includes("insert into quote_edit_logs"));
    expect(log?.[1].slice(0,4)).toEqual(["tenant", "quote", "user", "Condição negociada"]);
    expect(JSON.parse(log?.[1][4])).toEqual({ quote: { shippingTotal: 30, grandTotal: 210 } });
    expect(JSON.parse(log?.[1][5])).toEqual({ quote: { shippingTotal: 45.5, grandTotal: 225.5 } });
  });
  it("rejects a stale manual adjustment before any write", async () => {
    await expect(updateQuoteShippingTotal("user", "tenant", "quote", 40, { expectedShippingTotal: 10 })).rejects.toThrow("frete mudou");
    expect(query).toHaveBeenCalledOnce();
  });
  it("keeps notes coherent when switching from pickup to a manually priced delivery", () => {
    const notes = quoteShippingAmountNotes("Urgente\nCEP destino: 12345-678\nEntrega: Retirada no local (sem cobrança de frete).\nFrete incluído: R$ 0,00", 20);
    expect(notes).toContain("Urgente"); expect(notes).toContain("12345-678"); expect(notes).not.toContain("Retirada no local"); expect(notes).toContain("20,00");
    expect(quoteShippingAmountNotes(notes, 20)).toBe(notes);
  });
});
