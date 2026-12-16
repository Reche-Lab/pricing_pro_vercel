import { describe, expect, it, vi } from "vitest";
import { companyRegistration } from "@/domain/commerce/company-lookup";
import { createCompanyLookup, normalizeCompany } from "@/services/commerce/company-lookup";
import { billingSchema, checkoutBillingSchema, checkoutSchema } from "@/domain/commerce/schemas";
import { buyerQuoteSchema } from "@/domain/commerce/buyer-quote";
import { checkoutDraftSchema, emptyContact } from "@/domain/commerce/checkout-draft";
import { requireMatchingOlistRegistration } from "@/services/commerce/olist-fiscal";
import { buildCommerceOlistCustomer } from "@/domain/commerce/olist";
import type { CommerceOrder } from "@/repositories/commerce";
import { testCommerceBilling } from "../fixtures/commerce-checkout";

const document = "11222333000181";
const primary = { razao_social: "Empresa de teste LTDA", socios: [{ nome: "Nunca devolver" }], estabelecimento: {
  cnpj: document, estado: { sigla: "SP" }, situacao_cadastral: "Ativa", inscricoes_estaduais: [
    { inscricao_estadual: "110.042.490.114", ativo: true, estado: { sigla: "SP" } },
    { inscricao_estadual: "22222", ativo: false, estado: { sigla: "SP" } },
    { inscricao_estadual: "ISENTO", ativo: true, estado: { sigla: "SP" } },
    { inscricao_estadual: "33333", ativo: true, estado: { sigla: "RJ" } },
  ],
} };
const backup = { cnpj: document, razao_social: "Empresa de teste LTDA", uf: "SP", descricao_situacao_cadastral: "ATIVA", qsa: [{ nome: "Nunca devolver" }] };
const response = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
describe("free CNPJ providers", () => {
  it("returns only the minimal company DTO and active non-exempt registrations", () => {
    const company = normalizeCompany(primary, document, "cnpj_ws")!;
    expect(company).toEqual({ document, name: "Empresa de teste LTDA", state: "SP", status: "Ativa", source: "cnpj_ws", registrations: [{ state: "SP", number: "110042490114" }, { state: "RJ", number: "33333" }] });
    expect(companyRegistration(company, "SP")).toBe("110042490114");
    expect(companyRegistration(company, "MG")).toBeNull();
    expect(companyRegistration({ ...company, registrations: [...company.registrations, { state: "SP", number: "44444" }] }, "SP")).toBeNull();
    expect(normalizeCompany(primary, "27865757000102", "cnpj_ws")).toBeNull();
    expect(normalizeCompany({ ...backup, uf: "XX" }, document, "brasil_api")).toBeNull();
  });
  it.each([404, 429, 500])("uses the free legal-name backup after primary status %i", async status => {
    const fetcher = vi.fn().mockResolvedValueOnce(response({}, status)).mockResolvedValueOnce(response(backup));
    const result = await createCompanyLookup({ fetcher })(document);
    expect(result.company).toMatchObject({ source: "brasil_api", name: backup.razao_social, registrations: [] });
    expect(fetcher).toHaveBeenLastCalledWith(`https://brasilapi.com.br/api/cnpj/v1/${document}`, expect.objectContaining({ redirect: "error", cache: "no-store" }));
  });
  it("falls back after timeout, malformed response or a mismatched CNPJ", async () => {
    for (const first of [() => Promise.reject(new Error("timeout")), () => Promise.resolve(new Response("not JSON")), () => Promise.resolve(response({ ...primary, estabelecimento: { ...primary.estabelecimento, cnpj: "27865757000102" } }))]) {
      const fetcher = vi.fn().mockImplementationOnce(first).mockResolvedValueOnce(response(backup));
      expect((await createCompanyLookup({ fetcher })(document)).company?.source).toBe("brasil_api");
    }
  });
  it("respects the shared quota reservation and never assumes exemption", async () => {
    const fetcher = vi.fn().mockResolvedValue(response(backup));
    const lookup = createCompanyLookup({ fetcher, reservePrimary: async () => false });
    expect((await lookup(document)).company?.registrations).toEqual([]);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("validates before network, coalesces requests and caches only bounded minimal results", async () => {
    let time = 0;
    const fetcher = vi.fn().mockImplementation(async () => response(primary)), reservePrimary = vi.fn(async () => true);
    const lookup = createCompanyLookup({ fetcher, reservePrimary, now: () => time });
    await expect(lookup("11111111111111")).rejects.toThrow();
    expect(fetcher).not.toHaveBeenCalled();
    const [a, b] = await Promise.all([lookup(document), lookup(document)]);
    expect(a).toEqual(b); expect(fetcher).toHaveBeenCalledTimes(1); expect(reservePrimary).toHaveBeenCalledTimes(1);
    await lookup(document); expect(fetcher).toHaveBeenCalledTimes(1);
    time = 86400001; await lookup(document); expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it("separates absence in both bases from outages", async () => {
    expect((await createCompanyLookup({ fetcher: vi.fn().mockImplementation(async () => response({}, 404)) })(document)).status).toBe("not_found");
    expect((await createCompanyLookup({ fetcher: vi.fn().mockRejectedValue(new Error("offline")) })(document)).status).toBe("unavailable");
  });
});
describe("checkout fiscal contract", () => {
  const company = { ...testCommerceBilling, document };
  it("requires IE or explicit ISENTO only for CNPJ on new purchases and quotes", () => {
    expect(checkoutBillingSchema.safeParse(company).success).toBe(false);
    expect(checkoutBillingSchema.parse({ ...company, stateRegistration: "110.042.490.114" }).stateRegistration).toBe("110042490114");
    expect(checkoutBillingSchema.parse({ ...company, stateRegistration: " isento " }).stateRegistration).toBe("ISENTO");
    expect(checkoutBillingSchema.safeParse(testCommerceBilling).success).toBe(true);
    expect(checkoutBillingSchema.safeParse({ ...testCommerceBilling, stateRegistration: "ISENTO" }).success).toBe(false);
    const common = { billing: company, revision: 1, expectedTotalCents: 100, address: null, deliveryAddressSameAsBilling: true, delivery: "pickup" };
    expect(checkoutSchema.safeParse({ ...common, provider: "manual", acceptedTerms: true }).success).toBe(false);
    expect(buyerQuoteSchema.safeParse({ ...common, requestId: crypto.randomUUID() }).success).toBe(false);
  });
  it("keeps historical billing and drafts readable without inventing exemption", () => {
    expect(billingSchema.safeParse(company).success).toBe(true);
    const { stateRegistration: _removed, ...legacy } = emptyContact();
    expect(_removed).toBe("");
    expect(checkoutDraftSchema.parse({ billing: legacy, address: legacy, same: true, delivery: "pickup" }).billing.stateRegistration).toBe("");
  });
  it("sends declared IE and ISENTO to new ERP contacts and does not attach it to CPF", () => {
    for (const stateRegistration of ["110042490114", "ISENTO"]) {
      const order = { snapshot: { billing: { ...company, stateRegistration, personType: "J" } } } as CommerceOrder;
      expect(buildCommerceOlistCustomer(order).inscricaoEstadual).toBe(stateRegistration);
    }
    expect(buildCommerceOlistCustomer({ snapshot: { billing: testCommerceBilling } } as CommerceOrder)).not.toHaveProperty("inscricaoEstadual");
  });
  it("requires human review for missing/different contact or invoice IE, without changing records", () => {
    const billing = { ...company, stateRegistration: "110042490114", personType: "J" as const };
    const contact = { inscricaoEstadual: "110.042.490.114", endereco: { uf: "SP" } };
    expect(() => requireMatchingOlistRegistration(billing, contact, contact)).not.toThrow();
    for (const mismatch of [{}, { inscricaoEstadual: "ISENTO" }, { ...contact, endereco: { uf: "RJ" } }]) {
      expect(() => requireMatchingOlistRegistration(billing, mismatch)).toThrow(/inscrição estadual ou UF/);
      expect(() => requireMatchingOlistRegistration(billing, contact, mismatch)).toThrow(/cliente da nota fiscal/);
    }
    expect(() => requireMatchingOlistRegistration({ ...billing, stateRegistration: undefined }, {})).not.toThrow();
    expect(contact.inscricaoEstadual).toBe("110.042.490.114");
  });
});
