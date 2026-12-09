import React, { useState } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sellerAddress, sellerDocument, sellerIdentityEnabled, storeSellerIdentity } from "@/domain/commerce/seller";
import { storeSettingsSchema } from "@/domain/commerce/schemas";
import { storeInstitutionalPage } from "@/domain/commerce/institutional";
import { purchaseConditionsText } from "@/domain/commerce/purchase-conditions";
import { storeIdentityStructuredData, institutionalStructuredData, serializeStructuredData, storePageMetadata } from "@/services/commerce/store-seo";
import { storeProductStructuredData } from "@/services/commerce/product-seo";
import { StoreInstitutionalPage } from "@/components/commerce/StoreInstitutionalPage";
import { StoreFooter } from "@/components/commerce/StoreFooter";
import { CommerceSellerSettings } from "@/components/commerce/CommerceSellerSettings";
import { CommerceSearchSettings } from "@/components/commerce/CommerceSearchSettings";
import { CommerceReturnPolicySettings } from "@/components/commerce/CommerceReturnPolicySettings";
import { testStoreSeller, testSellerSettings } from "../fixtures/commerce-seller";
import { discoveryProduct } from "../fixtures/commerce-discovery";
import { commerceSettingsForStorage, PUBLIC_TENANT_SELLER_JSON, TENANT_SELLER_JSON } from "@/repositories/commerce-seller";

afterEach(cleanup);
describe("seller identity sourced from tenant General settings", () => {
  it("formats real supplied data and never substitutes the previous hardcoded seller", () => {
    expect(storeSellerIdentity("ground-shop", testSellerSettings)).toEqual(testStoreSeller);
    expect(sellerDocument(testStoreSeller)).toBe("11.222.333/0001-81");
    expect(sellerAddress(testStoreSeller)).toContain("Rua Exemplo, 42, Sala 2");
    expect(sellerAddress(testStoreSeller)).toContain("01001-000");
    const text = purchaseConditionsText("ground-shop", testSellerSettings);
    expect(text).toContain("Empresa de teste");
    expect(text).toContain("11.222.333/0001-81");
    expect(text).not.toMatch(/DANILO|38\.265\.820|com sede/i);
    expect(purchaseConditionsText("ground-shop", { ...testSellerSettings, seller: null })).not.toContain("11.222.333");
    expect(sellerDocument({ ...testStoreSeller, document: "00000000000000" })).toBe("");
  });
  it("requires other tenants to explicitly opt in and respects an explicit Ground Shop opt-out", () => {
    expect(sellerIdentityEnabled("other", testSellerSettings)).toBe(false);
    expect(storeSellerIdentity("other", testSellerSettings)).toBeNull();
    expect(storeSellerIdentity("other", { ...testSellerSettings, publishSellerIdentity: true })).toEqual(testStoreSeller);
    const hidden = { ...testSellerSettings, publishSellerIdentity: false };
    expect(storeSellerIdentity("ground-shop", hidden)).toBeNull();
    expect(serializeStructuredData(storeIdentityStructuredData("ground-shop", hidden))).not.toMatch(/Rua Exemplo|11222333|11\.222\.333/);
    expect(purchaseConditionsText("ground-shop", hidden)).not.toContain("Rua Exemplo");
  });
  it("keeps contact, policies, product offers and Organization identity consistent without inventing a legal name", () => {
    for (const slug of ["contato", "politica-de-privacidade"]) {
      const page = storeInstitutionalPage("ground-shop", [slug], testSellerSettings)!;
      expect(page.sections.flatMap(section => section.paragraphs).join(" ")).toContain("11.222.333/0001-81");
    }
    for (const data of [storeIdentityStructuredData("ground-shop", testSellerSettings)["@graph"][0],
      institutionalStructuredData("ground-shop", "contato", testSellerSettings)!["@graph"][0],
      storeProductStructuredData("ground-shop", discoveryProduct, testSellerSettings)["@graph"][0].offers.seller,
    ]) {
      expect(data).toMatchObject({ name: "Ground Shop", taxID: "11.222.333/0001-81", address: { addressLocality: "São Paulo", streetAddress: "Rua Exemplo, 42, Sala 2" } });
      expect(data).not.toHaveProperty("legalName");
    }
    expect(institutionalStructuredData("ground-shop", "contato", testSellerSettings)!["@graph"][1]).toMatchObject({ "@type": "ContactPage" });
    expect(storePageMetadata("ground-shop", ["contato"], testSellerSettings, true).robots).toMatchObject({ index: true });
  });
  it("renders contacts in server HTML, with distinct collection and dispatch addresses and preview-local navigation", () => {
    const settings = { ...testSellerSettings, contactPhone: "11999990000", pickupEnabled: true, pickupAddress: "Rua da retirada, 80" };
    const page = storeInstitutionalPage("ground-shop", ["contato"], settings)!;
    const html = renderToStaticMarkup(<StoreInstitutionalPage slug="ground-shop" settings={settings} page={page} preview/>);
    expect(html).toContain('href="https://wa.me/5511999990000"');
    expect(html).toContain('href="mailto:loja@example.test"');
    expect(html).toContain('href="tel:+5511999990000"');
    expect(html).toContain("Rua da retirada, 80");
    expect(html).toContain("Rua Exemplo, 42");
    expect(html).toContain("não significa atendimento presencial");
    expect(html).toContain("/commerce/ground-shop/preview/politica-de-troca");
    const footer = renderToStaticMarkup(<StoreFooter settings={settings} products={[]} storeSlug="ground-shop" base=""/>);
    expect(footer).toContain("11.222.333/0001-81");
    expect(footer).toContain('href="/contato"');
    const updated = { ...settings, seller: { ...testStoreSeller, address: { ...testStoreSeller.address, number: "99" } } };
    expect(storeInstitutionalPage("ground-shop", ["contato"], updated)!.sections[1].paragraphs.join(" ")).toContain("Rua Exemplo, 99");
  });
  it("does not accept secret fields in the read-only projection or turn user text into markup", () => {
    expect(storeSettingsSchema.safeParse({ ...testSellerSettings, seller: { ...testStoreSeller, pix_key: "secret" } }).success).toBe(false);
    const settings = { ...testSellerSettings, seller: { ...testStoreSeller, companyName: "<img src=x onerror=alert(1)>" } };
    const page = storeInstitutionalPage("ground-shop", ["contato"], settings)!;
    const html = renderToStaticMarkup(<StoreInstitutionalPage slug="ground-shop" settings={settings} page={page}/>);
    expect(html).toContain("&lt;img"); expect(html).not.toContain("<img src=x");
  });
  it("discards a submitted seller projection and whitelists public fields instead of serializing a tenant row", () => {
    const forged = { ...testSellerSettings, publishSellerIdentity: true, seller: { ...testStoreSeller, companyName: "Forged" } };
    const stored = commerceSettingsForStorage(forged);
    expect(stored).not.toHaveProperty("seller");
    expect(stored).not.toHaveProperty("nfcPolicy");
    expect(stored).toHaveProperty("publishSellerIdentity", true);
    expect(forged.seller.companyName).toBe("Forged");
    for (const field of ["company_document", "address_line", "address_number", "postal_code"]) expect(TENANT_SELLER_JSON).toContain(`t.${field}`);
    expect(TENANT_SELLER_JSON).not.toMatch(/pix|billing|encrypted|row_to_json|to_jsonb|t\.\*/i);
    expect(PUBLIC_TENANT_SELLER_JSON).toContain("else null");
  });
  it("links the read-only seller panel to General and saves only an explicit disclosure choice", () => {
    const save = vi.fn(event => event.preventDefault());
    function Fixture() {
      const [settings, setSettings] = useState(testSellerSettings);
      return <CommerceSellerSettings slug="ground-shop" settings={settings} savedSettings={testSellerSettings} onChange={value => setSettings({ ...settings, publishSellerIdentity: value } as typeof settings)} onSave={save} busy={false}/>;
    }
    render(<Fixture/>);
    expect(screen.getByRole("link", { name: /Editar em Configurações/ })).toHaveAttribute("href", "/settings?section=general");
    expect(screen.getByText("11.222.333/0001-81")).toBeInTheDocument();
    const form = screen.getByRole("form", { name: "Identificação pública do vendedor" });
    expect(within(form).queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Salvar divulgação" })).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Salvar divulgação" }));
    expect(save).toHaveBeenCalledOnce();
  });
  it("distinguishes source/account corrections from changes performed by saving the store", () => {
    render(<CommerceSearchSettings publicUrl="https://store.test" published selectedProducts={10} onCatalog={() => {}}/>);
    expect(screen.getByText(/não altera fontes antigas, idioma, inventário local/)).toBeInTheDocument();
    expect(screen.getByText(/Brasil, português e BRL/)).toBeInTheDocument();
    expect(screen.getByText(/não muda o idioma configurado no Google/)).toBeInTheDocument();
    expect(screen.getByText(/desative os métodos de marketing local/)).toBeInTheDocument();
    expect(screen.getByText(/Não crie outra conta/)).toBeInTheDocument();
  });
  it("offers a conservative page-only policy option without changing commercial fees or silently promising free returns", () => {
    const change = vi.fn();
    const policy = { enabled: true, confirmed: true, country: "BR" as const, mode: "details" as const, days: 7, method: "mail" as const, fees: "customer" as const, text: "Fale com a equipe para receber orientações sobre a devolução." };
    render(<CommerceReturnPolicySettings value={policy} savedValue={policy} onChange={change} onSave={() => {}} busy={false} published/>);
    fireEvent.click(screen.getByRole("button", { name: "Divulgar somente a página, sem resumir custos" }));
    expect(change).toHaveBeenCalledWith({ ...policy, mode: "page", confirmed: false });
  });
});
