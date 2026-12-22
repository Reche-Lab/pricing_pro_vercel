// @vitest-environment node
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { storeSettingsSchema } from "@/domain/commerce/schemas";
import { saleArtworkOverview } from "@/domain/commerce/sale-alert";
import { renderSaleAlertEmail } from "@/services/email/sale-alert";
import { getCommerceStore } from "@/repositories/commerce";
import { getPool } from "@/lib/db/client";
import { processCommerceOrderNotifications } from "@/services/commerce/order-notifications";
import { sendStoreEmail } from "@/services/email/store-email";
import { discoverySettings } from "../fixtures/commerce-discovery";
vi.mock("@/lib/db/client", () => ({ getPool: vi.fn() }));
vi.mock("@/services/email/store-email", () => ({ sendStoreEmail: vi.fn() }));
const tenant = "10000000-0000-4000-8000-000000000001", order = "20000000-0000-4000-8000-000000000002";
const snapshot = { lines: [{ id: "line", productId: "product", artworkId: "art", preparation: "customer", quantity: 50 }], products: [{ id: "product", name: "Chaveiro", personalized: true, artworkOptions: { doubleSided: true } }] };
const proofs = ["front", "back"].map(side => ({ lineId: "line", side, prepared: true, approved: true, authorized: false }));
const query = vi.fn();
let state: Record<string, unknown>, jobs: Record<string, unknown>[];
beforeEach(() => {
  vi.clearAllMocks(); vi.stubEnv("COMMERCE_ENABLED", "true"); vi.stubEnv("APP_URL", "https://panel.example.test/ignored"); vi.stubEnv("COMMERCE_CUSTOM_DOMAINS", "");
  jobs = [{ id: "job", tenant_id: tenant, order_id: order, event_type: "sale.paid", event_key: "sale.paid", recipient_email: "sales@example.test", attempts: 1, claim_token: "claim" }];
  state = { payment_environment: "production", payment_status: "paid", fulfillment_status: "received", cancelled_at: null, deleted_at: null,
    store_enabled: true, tenant_status: "active", store_name: "Ground Shop", slug: "ground-shop", customer_name: "Ana <script>alert(1)</script>", customer_email: "buyer@example.test",
    sale_alert_email: "sales@example.test", sale_artwork_snapshot: snapshot, sale_artwork_proofs: proofs, delivery: "delivery",
    total_cents: 15500, subtotal_cents: 13500, shipping_cents: 2000, artwork_discount_cents: 1500,
    order_items: [{ name: "Chaveiro", quantity: 50, unitCents: 300, totalCents: 13500, artworkDiscountCents: 1500 }],
    delivery_address: { city: "São Paulo", state: "SP", street: "PRIVATE-STREET", document: "PRIVATE-TAX-ID" },
    sale_billing: { city: "Campinas", state: "SP" }, service_name: "Correios · SEDEX", production: { productionDays: 3, transportDays: 2, deliveryDate: "2026-12-31" },
  };
  query.mockImplementation(async (sql: string) => {
    if (sql.startsWith("with candidate")) return { rows: jobs.splice(0, 1) };
    if (sql.startsWith("select o.payment_environment")) return { rows: [state] };
    return { rows: [], rowCount: 1 };
  });
  vi.mocked(getPool).mockReturnValue({ query } as never);
  vi.mocked(sendStoreEmail).mockResolvedValue({ sent: true, provider: "smtp", message: "accepted" });
});
afterEach(() => vi.unstubAllEnvs());
describe("private sale alert setting", () => {
  it("supports existing stores and an empty address to disable, normalizes valid emails", () => {
    expect(storeSettingsSchema.parse(discoverySettings).saleAlertEmail).toBeUndefined();
    expect(storeSettingsSchema.parse({ ...discoverySettings, saleAlertEmail: " Sales@Example.test " }).saleAlertEmail).toBe("sales@example.test");
    expect(storeSettingsSchema.parse({ ...discoverySettings, saleAlertEmail: "   " }).saleAlertEmail).toBe("");
  });
  it.each(["invalid", "one@example.test,two@example.test", "sales@example.test\r\nBcc: victim@example.test", "x".repeat(255) + "@example.test"])("rejects invalid alert address %s", saleAlertEmail => {
    expect(storeSettingsSchema.safeParse({ ...discoverySettings, saleAlertEmail }).success).toBe(false);
  });
  it("removes the internal recipient in SQL for every storefront read", async () => {
    await getCommerceStore("ground-shop", false, true); await getCommerceStore("ground-shop");
    expect(query.mock.calls.every(([sql]) => sql.includes("-'saleAlertEmail'"))).toBe(true);
  });
});
describe("artwork status in sale alerts", () => {
  it("recognizes approval of both faces without treating internal release as customer approval", () => {
    expect(saleArtworkOverview(snapshot, proofs).summary).toBe("Todas as artes já foram aprovadas pelo cliente");
    const mixed = saleArtworkOverview(snapshot, [{ ...proofs[0], approved: false, authorized: true }, proofs[1]]);
    expect(mixed.summary).toContain("liberadas internamente"); expect(mixed.summary).not.toContain("Todas");
    expect(mixed.lines[0]).toContain("Frente: Liberada internamente, sem aprovação do cliente");
  });
  it("distinguishes preparation, customer approval pending and products without personalized artwork", () => {
    const team = structuredClone(snapshot); team.lines[0].preparation = "team";
    const overview = saleArtworkOverview(team, [{ ...proofs[0], prepared: false, approved: false }, { ...proofs[1], approved: false }]);
    expect(overview.summary).toContain("preparo/ajuste pela equipe"); expect(overview.summary).toContain("aguardam aprovação");
    expect(overview.lines[0]).toContain("Ajuste solicitado à equipe");
    expect(saleArtworkOverview({ ...snapshot, products: [{ ...snapshot.products[0], personalized: false }] }, []).summary).toContain("sem personalização");
    expect(saleArtworkOverview(null, []).summary).toContain("a conferir");
  });
});
describe("merchant sale alert worker", () => {
  it("sends a branded celebratory receipt to the configured address only, with value, quantity, locality, deadlines and customer approval", async () => {
    await processCommerceOrderNotifications(tenant, 5, order);
    expect(sendStoreEmail).toHaveBeenCalledOnce();
    const [sentTenant, mail] = vi.mocked(sendStoreEmail).mock.calls[0];
    expect(sentTenant).toBe(tenant); expect(mail.to).toBe("sales@example.test");
    expect(mail.subject).toContain("Venda confirmada: R$ 155,00");
    for (const text of ["Mais uma venda para celebrar", "50 unidades", "São Paulo/SP", "Produção: 3 dias úteis", "Transporte: 2 dias úteis", "Todas as artes já foram aprovadas pelo cliente", `/commerce/orders/${order}`]) expect(mail.text).toContain(text);
    expect(mail.html).toContain("Ana &lt;script&gt;");
    expect(mail.html).not.toContain("<script>"); expect(mail.text).not.toContain("PRIVATE-STREET"); expect(mail.text).not.toContain("PRIVATE-TAX-ID");
    expect(mail.text).not.toContain("buyer@example.test");
    expect(query).toHaveBeenCalledWith(expect.stringContaining("claim_token=$3 and n.status='sending'"), [tenant, "job", "claim"]);
    expect(query.mock.calls.find(([sql]) => sql.startsWith("update commerce_order_notifications set status=$4"))![1].slice(3)).toEqual(["sent", null]);
  });
  it("uses the platform admin URL, not a merchant's storefront domain, and reports pickup correctly", async () => {
    vi.stubEnv("COMMERCE_CUSTOM_DOMAINS", JSON.stringify({ "shop.example.test": "ground-shop" })); state.delivery = "pickup";
    await processCommerceOrderNotifications(tenant);
    const mail = vi.mocked(sendStoreEmail).mock.calls[0][1];
    expect(mail.text).toContain(`https://panel.example.test/commerce/orders/${order}`); expect(mail.text).not.toContain(`https://shop.example.test/commerce/`);
    expect(mail.text).toContain("Campinas/SP"); expect(mail.text).toContain("Retirada na loja"); expect(mail.text).not.toContain("Transporte:");
  });
  it.each([{ sale_alert_email: "" }, { sale_alert_email: "new@example.test" }, { payment_status: "pending" }, { payment_status: "refunded" }, { payment_environment: "test" }, { cancelled_at: "now" }, { deleted_at: "now" }, { store_enabled: false }, { tenant_status: "suspended" }])("suppresses ineligible or changed recipient contexts: %j", async patch => {
    Object.assign(state, patch); await processCommerceOrderNotifications(tenant);
    expect(sendStoreEmail).not.toHaveBeenCalled();
    expect(query.mock.calls.find(([sql]) => sql.startsWith("update commerce_order_notifications set status=$4"))![1][3]).toBe("skipped");
  });
  it("does not invent totals for an invalid purchase snapshot and keeps failures isolated from the sale", async () => {
    state.total_cents = 1; await processCommerceOrderNotifications(tenant);
    expect(sendStoreEmail).not.toHaveBeenCalled();
    expect(query.mock.calls.find(([sql]) => sql.startsWith("update commerce_order_notifications set status=$4"))![1].slice(3)).toEqual(["failed", "invalid_sale_summary"]);
    expect(query.mock.calls.every(([sql]) => !/^update commerce_orders/i.test(sql))).toBe(true);
  });
  it("retries transport failures without modifying the sale", async () => {
    vi.mocked(sendStoreEmail).mockResolvedValue({ sent: false, provider: "smtp", message: "not accepted" });
    await processCommerceOrderNotifications(tenant);
    expect(query.mock.calls.find(([sql]) => sql.startsWith("update commerce_order_notifications set status=$4"))![1].slice(3)).toEqual(["pending", "smtp_unavailable"]);
  });
  it("refuses to send when the claim expires before SMTP", async () => {
    const normal = query.getMockImplementation()!;
    query.mockImplementation(async (sql: string, values: unknown[]) => sql.startsWith("update commerce_order_notifications set claim_expires_at") ? { rows: [], rowCount: 0 } : normal(sql, values));
    await processCommerceOrderNotifications(tenant);
    expect(sendStoreEmail).not.toHaveBeenCalled();
    expect(query.mock.calls.some(([sql]) => sql.startsWith("update commerce_order_notifications set status=$4"))).toBe(false);
  });
});
describe("celebratory email layout", () => {
  it("escapes the prominent sale panel and keeps an equivalent plain text message", () => {
    const mail = renderSaleAlertEmail({ brand: { name: "Ground <Shop>", accent: "#047857" }, summary: { code: "123", items: [{ name: "Chaveiro", quantity: 50, unitCents: 300, totalCents: 15000 }], subtotalCents: 15000, totalCents: 17000, shippingCents: 2000 },
      customerName: "Ana", locality: "Cidade <b>/SP", artwork: { summary: "Ajuste pela equipe", lines: ["Frente: Ajuste solicitado"] }, deadlines: [], delivery: "delivery", serviceName: "SEDEX", orderUrl: "https://panel.test/commerce/orders/123" });
    expect(mail.html).toContain("Valor da venda confirmada"); expect(mail.html).toContain("R$ 170,00");
    expect(mail.html).toContain("Cidade &lt;b&gt;/SP"); expect(mail.text).toContain("Cidade <b>/SP");
    expect(mail.html).not.toContain("Ground <Shop>");
  });
});
