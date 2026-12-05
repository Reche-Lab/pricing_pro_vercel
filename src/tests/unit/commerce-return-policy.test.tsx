import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { commerceReturnPolicySchema, commerceReturnPolicyStructuredData, commerceReturnPolicySection, defaultCommerceReturnPolicy } from "@/domain/commerce/return-policy";
import { storeSettingsSchema } from "@/domain/commerce/schemas";
import { purchaseConditionsPage } from "@/domain/commerce/purchase-conditions";
import { storeIdentityStructuredData, institutionalStructuredData, serializeStructuredData } from "@/services/commerce/store-seo";
import { storeProductStructuredData } from "@/services/commerce/product-seo";
import { StoreInstitutionalPage } from "@/components/commerce/StoreInstitutionalPage";
import { StoreFooter } from "@/components/commerce/StoreFooter";
import { commerceMerchantShippingNotes } from "@/domain/commerce/merchant-shipping";
import { discoveryProduct as product, discoverySettings as settings } from "../fixtures/commerce-discovery";

const policy = { ...defaultCommerceReturnPolicy(), enabled: true, confirmed: true, text: "Entre em contato com a equipe para solicitar a devolução e receber as instruções de postagem." };
afterEach(() => vi.unstubAllEnvs());

describe("explicit merchant return policy", () => {
  it("preserves old settings and does not publish any implicit policy", () => {
    expect(storeSettingsSchema.parse(settings).returnPolicy).toBeUndefined();
    expect(defaultCommerceReturnPolicy().enabled).toBe(false);
    for (const value of [undefined, {}, { ...policy, enabled: false }, { ...policy, confirmed: false }]) {
      expect(commerceReturnPolicyStructuredData(value, "https://store.test")).toBeUndefined();
      expect(commerceReturnPolicySection(value)).toBeUndefined();
    }
  });
  it("requires explicit confirmation, meaningful public text and strictly validated fields", () => {
    for (const value of [{ ...policy, confirmed: false }, { ...policy, text: "curto" }, { ...policy, country: "ZZ" }, { ...policy, internalToken: "secret" }, { ...policy, mode: "details" }, { ...policy, days: -7 }]) expect(commerceReturnPolicySchema.safeParse(value).success).toBe(false);
    expect(storeSettingsSchema.safeParse({ ...settings, returnPolicy: policy }).success).toBe(true);
  });
  it("supports a policy-page-only declaration without inventing a deadline or fees", () => {
    const data = commerceReturnPolicyStructuredData(policy, "https://store.test")!;
    expect(data).toMatchObject({ "@type": "MerchantReturnPolicy", "@id": "https://store.test/condicoes#return-policy", merchantReturnLink: "https://store.test/condicoes#trocas-e-devolucoes" });
    expect(data).not.toHaveProperty("merchantReturnDays"); expect(data).not.toHaveProperty("returnFees"); expect(data).not.toHaveProperty("returnPolicyCategory");
  });
  it.each([7, 30, 90])("publishes the configured %s-day policy consistently with customer-visible conditions", days => {
    const value = { ...policy, mode: "details", days, method: "mail_store" };
    const data = commerceReturnPolicyStructuredData(value, "https://store.test")!;
    expect(data).toMatchObject({ applicableCountry: "BR", merchantReturnDays: days, returnPolicyCategory: "https://schema.org/MerchantReturnFiniteReturnWindow", returnMethod: ["https://schema.org/ReturnByMail", "https://schema.org/ReturnInStore"], returnFees: "https://schema.org/FreeReturn" });
    expect(data).not.toHaveProperty("returnShippingFeesAmount");
    const page = purchaseConditionsPage("other", { ...settings, name: "Outra loja", returnPolicy: commerceReturnPolicySchema.parse(value) });
    const section = page.sections.find(section => section.id === "trocas-e-devolucoes")!;
    expect(section.paragraphs).toContain(policy.text);
    expect(section.items?.join(" ")).toContain(`${days} dias corridos após o recebimento`);
    expect(section.items?.join(" ")).toContain("Sem custo");
  });
  it("emits a positive return fee only when explicitly selected", () => {
    expect(commerceReturnPolicySchema.safeParse({ ...policy, mode: "details", days: 7, fees: "fixed" }).success).toBe(false);
    expect(commerceReturnPolicySchema.safeParse({ ...policy, mode: "details", days: 7, fees: "fixed", feeCents: 0 }).success).toBe(false);
    const fixed = { ...policy, mode: "details", days: 7, fees: "fixed", feeCents: 1290 };
    expect(commerceReturnPolicyStructuredData(fixed, "https://store.test")).toMatchObject({ returnShippingFeesAmount: { value: "12.90", currency: "BRL" } });
    expect(commerceReturnPolicySection(fixed)?.items?.join(" ")).toContain("12,90");
    expect(commerceReturnPolicyStructuredData({ ...fixed, fees: "customer" }, "https://store.test")).not.toHaveProperty("returnShippingFeesAmount");
  });
  it("connects product offers to the same organization policy without altering prices or declaring freight", () => {
    vi.stubEnv("COMMERCE_CUSTOM_DOMAINS", '{"groundshop.com.br":"ground-shop","www.groundshop.com.br":"ground-shop"}');
    const configured = { ...settings, returnPolicy: policy };
    const data = storeProductStructuredData("ground-shop", product, configured)["@graph"][0];
    expect(data.offers).toMatchObject({ price: "50.00", priceCurrency: "BRL", hasMerchantReturnPolicy: { "@id": "https://groundshop.com.br/condicoes#return-policy" }, seller: { "@id": "https://groundshop.com.br#organization", hasMerchantReturnPolicy: { merchantReturnLink: "https://groundshop.com.br/condicoes#trocas-e-devolucoes" } } });
    expect(data.offers).not.toHaveProperty("shippingDetails");
    expect(storeIdentityStructuredData("ground-shop", configured)["@graph"][0]).toHaveProperty("hasMerchantReturnPolicy", data.offers.seller.hasMerchantReturnPolicy);
    expect(institutionalStructuredData("ground-shop", "condicoes", configured)?.["@graph"][0]).toHaveProperty("hasMerchantReturnPolicy", data.offers.seller.hasMerchantReturnPolicy);
    expect(storeProductStructuredData("another", product, settings)["@graph"][0].offers).not.toHaveProperty("hasMerchantReturnPolicy");
  });
  it("renders the policy in initial HTML with a footer anchor and escapes untrusted text", () => {
    const configured = { ...settings, returnPolicy: { ...policy, text: `${policy.text} <script>unexpected()</script>` } };
    const page = purchaseConditionsPage("other", configured);
    const html = renderToStaticMarkup(<><StoreInstitutionalPage slug="other" page={page} settings={configured}/><StoreFooter settings={configured} products={[]} base="/loja/other"/></>);
    const doc = new DOMParser().parseFromString(html, "text/html");
    expect(doc.getElementById("trocas-e-devolucoes")?.textContent).toContain(configured.returnPolicy.text);
    expect(doc.querySelectorAll("script")).toHaveLength(0);
    expect(doc.querySelector('a[href="/loja/other/condicoes#trocas-e-devolucoes"]')).not.toBeNull();
    expect(serializeStructuredData(storeProductStructuredData("other", product, configured))).not.toContain("<script>");
    expect(html).not.toContain("DANILO FRANK");
  });
});

describe("truthful Merchant Center shipping guidance", () => {
  it("uses saved production rules, not a fabricated nationwide rate", () => {
    const notes = commerceMerchantShippingNotes({ ...settings, carrierEnabled: true });
    expect(notes).toContain("Não há tarifa única"); expect(notes).toContain("300 unidades = 3 dias úteis; 301 unidades = 4 dias úteis");
    expect(notes).not.toMatch(/R\$|frete grátis|garantido/);
    const custom = commerceMerchantShippingNotes({ ...settings, production: { minimumDays: 2, unitsPerDay: 50, holidays: ["2026-12-25"] } });
    expect(custom).toContain("100 unidades = 2 dias úteis; 101 unidades = 3 dias úteis"); expect(custom).toContain("2026-12-25");
  });
  it("separates local fixed delivery, pickup and transit without changing the product schema", () => {
    const configured = { ...settings, deliveryEnabled: true, deliveryCents: 1550, deliveryDescription: "Somente Centro", deliveryTransitDays: 2, pickupEnabled: true };
    const notes = commerceMerchantShippingNotes(configured);
    expect(notes).toContain("15,50"); expect(notes).toContain("Somente Centro"); expect(notes).toContain("2 dia(s) útil(eis), além da produção"); expect(notes).toContain("Não equivale a frete grátis");
    expect(storeProductStructuredData("shop", product, configured)["@graph"][0].offers).not.toHaveProperty("shippingDetails");
  });
});
