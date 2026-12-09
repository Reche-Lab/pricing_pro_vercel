// @vitest-environment node
import { describe, expect, it } from "vitest";
import { groundShopLegacyUrls, storeLegacyDestination, storeLegacyRedirectUrl, storeLegacyTargetAvailable } from "@/domain/commerce/legacy-urls";
import { commerceSitemapEntries } from "@/services/commerce/sitemap";
import { storeRobotsText } from "@/domain/commerce/robots";

const segments = (path: string) => path.slice(1).split("/");
const catalog = {
  products: [
    { slug: "botton-2-5-cm", category: "Botton" }, { slug: "botton-3-5-cm", category: "Botton" },
    { slug: "botton-4-5-cm", category: "Botton" }, { slug: "botton-5-5-cm", category: "Botton" },
    { slug: "ima-5-5cm-redondo", category: "Imã" }, { slug: "espelho-5-5cm-personalizado", category: "Espelho" },
    { slug: "chaveiro-dupla-face-3-5cm-aro-branco", category: "Chaveiro" },
    { slug: "chaveiro-dupla-face-3-5cm-aro-preto", category: "Chaveiro" },
    { slug: "abridor-de-garrafa-com-ima-redondo-5-5cm", category: "Abridor" },
  ],
  campaigns: [{ slug: "outubro-rosa" }, { slug: "novembro-azul" }],
};

describe("audited Ground Shop migration URLs", () => {
  it.each([
    ["/produtos/botton-25-mm-personalizado", "/produto/botton-2-5-cm"],
    ["/produtos/botton-35mm-personalizado", "/produto/botton-3-5-cm"],
    ["/produtos/botton-medio-35mm-personalizado", "/produto/botton-3-5-cm"],
    ["/bottons-personalizados/45mm-bottons-medio-grande-personalizados", "/produto/botton-4-5-cm"],
    ["/produtos/botton-45mm-personalizado", "/produto/botton-4-5-cm"],
    ["/produtos/botton-55-cm-personalizado", "/produto/botton-5-5-cm"],
    ["/bottons-personalizados", "/categoria/Botton"],
    ["/imas", "/categoria/Im%C3%A3"],
    ["/imas/imas-personalizados", "/categoria/Im%C3%A3"],
    ["/chaveiros/chaveiros-personalizados", "/categoria/Chaveiro"],
    ["/produtos/abridorcomima", "/produto/abridor-de-garrafa-com-ima-redondo-5-5cm"],
    ["/abridores-de-garrafas/abridor-de-garrafas-personalizados-com-ima", "/produto/abridor-de-garrafa-com-ima-redondo-5-5cm"],
    ["/produtos/espelhopersonalizado", "/produto/espelho-5-5cm-personalizado"],
    ["/produtos/ima-55-cm-personalizado-com-sua-arte-imagem-logo", "/produto/ima-5-5cm-redondo"],
    ["/produtos/chaveiropersonalizado", "/produto/chaveiro-dupla-face-3-5cm-aro-branco"],
    ["/produtos/chaveiros-personalizados-dupla-face-tamanho-35mm", "/produto/chaveiro-dupla-face-3-5cm-aro-preto"],
    ["/produtos", "/catalogo"],
    ["/termosdeuso", "/termos-de-uso"],
    ["/outubro-rosa-e-novembro-azul/outubro-rosa", "/campanhas/outubro-rosa"],
  ])("maps %s only to its reviewed destination", (source, expected) => {
    const destination = storeLegacyDestination("ground-shop", segments(source))!;
    expect(storeLegacyRedirectUrl("", destination)).toBe(expected);
    expect(storeLegacyTargetAvailable(destination, catalog)).toBe(true);
  });

  it("recognizes reviewed pathnames with or without a trailing slash, without accepting URL or query injection", () => {
    expect(storeLegacyDestination("ground-shop", "/produtos/botton-45mm-personalizado/")).toEqual(storeLegacyDestination("ground-shop", ["produtos", "botton-45mm-personalizado"]));
    for (const path of ["https://evil.test/produtos", "//evil.test/produtos", "/produtos?next=evil", "/produtos//botton-45mm-personalizado", "/produtos%2fbotton-45mm-personalizado"]) expect(storeLegacyDestination("ground-shop", path)).toBeUndefined();
  });

  it("has unique sources, no redirect chains, and only current destinations in the sitemap", () => {
    const sources = groundShopLegacyUrls.flatMap(entry => [...entry.sources]);
    expect(new Set(sources).size).toBe(sources.length);
    const sitemap = commerceSitemapEntries("ground-shop", catalog.products.map((product, index) => ({ ...product, id: `product-${index}` })), "https://panel.test", { campaigns: catalog.campaigns.map(c => c.slug) });
    for (const entry of groundShopLegacyUrls) {
      const target = storeLegacyRedirectUrl("", entry.destination);
      expect(storeLegacyDestination("ground-shop", segments(target))).toBeUndefined();
      expect(sitemap.some(item => new URL(item.url).pathname.endsWith(target))).toBe(true);
      for (const source of entry.sources) {
        expect(storeLegacyDestination("ground-shop", segments(source))).toEqual(entry.destination);
        expect(sitemap.some(item => new URL(item.url).pathname === `/loja/ground-shop${source}`)).toBe(false);
      }
    }
  });

  it("does not reinterpret unknown, ambiguous or unavailable models as another product", () => {
    for (const path of [
      "/produtos/imaspersonalizados35mm", "/produtos/ima-35-cm-personalizado", "/produtos/imascomfoto",
      "/produtos/ima-35-mm-personalizado", "/produtos/chaveirospersonalizados",
      "/produtos/kit-pet-nome-e-foto-pingente-identificacao-personalizado",
      "/produtos/botton-35-cm-saude-mental", "/botton-cipa-brigada/bottons-cipa",
      "/blog/posts/a-jornada-de-um-sonho-15-anos-fazendo-bottons-com-propsito-cde95a77c629",
      "/outubro-rosa-e-novembro-azul/autismo", "/stats/record_visit", "/fb-capi",
      "/produto/botton-3-5-cm", "/blog", "/api/store/ground-shop/cart", "/produtos/unknown",
    ]) expect(storeLegacyDestination("ground-shop", segments(path))).toBeUndefined();
  });

  it("does not substitute another color or size when the exact successor is no longer published", () => {
    const white = storeLegacyDestination("ground-shop", "/produtos/chaveiropersonalizado")!;
    const black = storeLegacyDestination("ground-shop", "/produtos/chaveiros-personalizados-dupla-face-tamanho-35mm")!;
    expect(white.reference).not.toBe(black.reference);
    expect(storeLegacyTargetAvailable(white, { products: catalog.products.filter(product => product.slug !== white.reference), campaigns: [] })).toBe(false);
    expect(storeLegacyTargetAvailable(black, { products: catalog.products.filter(product => product.slug !== black.reference), campaigns: [] })).toBe(false);
    expect(storeLegacyDestination("ground-shop", "/produtos/ima-35-mm-personalizado")).toBeUndefined();
  });

  it("requires the current tenant's published product/category/campaign rather than the historical map alone", () => {
    for (const kind of ["product", "category", "campaign"] as const) {
      const entry = groundShopLegacyUrls.find(entry => entry.destination.kind === kind)!;
      expect(storeLegacyTargetAvailable(entry.destination, { products: [], campaigns: [] })).toBe(false);
    }
    expect(storeLegacyTargetAvailable({ kind: "product", reference: "botton-3-5-cm" }, { products: [{ slug: "different-slug" }], campaigns: [] })).toBe(false);
  });

  it("does not apply Ground Shop aliases to any other tenant or path containing encoded separators", () => {
    for (const slug of ["other", "groundshop", "GROUND-SHOP", "__proto__"]) {
      expect(storeLegacyDestination(slug, ["produtos"])).toBeUndefined();
    }
    for (const path of [["produtos/botton-35mm-personalizado"], ["produtos", "botton-35mm-personalizado?next=x"], ["produtos", "botton-35mm-personalizado", "extra"], ["produtos\\botton-35mm-personalizado"]]) {
      expect(storeLegacyDestination("ground-shop", path)).toBeUndefined();
    }
  });

  it("keeps safe campaign attribution but removes all legacy variant, quantity, artwork and action parameters", () => {
    const destination = storeLegacyDestination("ground-shop", ["produtos", "botton-35mm-personalizado"])!;
    const url = storeLegacyRedirectUrl("/loja/ground-shop", destination, {
      variant: "1475015459", quantidade: "100", "Botton 3,5cm": "100 Unidades", arte: "old", next: "https://evil.test", redirect_uri: "https://evil.test", action: "buy", email: "private@example.test",
      utm_source: ["google", "duplicate"], utm_medium: "cpc", gclid: "click-123", utm_campaign: "Empresas e eventos", utm_content: "x".repeat(513), utm_term: "line\r\nbreak",
    });
    expect(url).toBe("/loja/ground-shop/produto/botton-3-5-cm?utm_source=google&utm_medium=cpc&utm_campaign=Empresas+e+eventos&gclid=click-123");
    expect(storeLegacyRedirectUrl("", destination)).toBe("/produto/botton-3-5-cm");
  });

  it("keeps static resources and historical errors crawlable so Google can render pages and see removals", () => {
    const robots = storeRobotsText("https://groundshop.com.br");
    expect(robots).not.toMatch(/Disallow: \/(?:_next|produtos|bottons-personalizados|outubro-rosa-e-novembro-azul)/);
  });
});
