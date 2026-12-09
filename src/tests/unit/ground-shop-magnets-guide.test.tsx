import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GroundShopMagnetsGuide } from "@/components/commerce/GroundShopMagnetsGuide";
import { Storefront } from "@/components/commerce/Storefront";
import { StoreBlog } from "@/components/commerce/blog/StoreBlog";
import { groundShopMagnet, groundShopMagnetCategory } from "@/domain/commerce/ground-shop-magnets";
import { commerceCategoryPath, commerceProductHeading, storeCategoryContent } from "@/domain/commerce/store-content";
import { storeProductMetadata, storeProductStructuredData } from "@/services/commerce/product-seo";
import { storeCategoryMetadata, storeCatalogStructuredData } from "@/services/commerce/store-seo";
import { commerceSitemapEntries } from "@/services/commerce/sitemap";
import { commerceMerchantFeed } from "@/services/commerce/merchant-feed";
import { blogCard } from "@/domain/commerce/blog";
import { groundShopArticles } from "@/content/ground-shop-blog";
import { storeRequest } from "@/components/commerce/store-http";
import { groundShopMagnetProduct as product } from "../fixtures/ground-shop-magnets";
import { groundShopBottonProducts as bottons } from "../fixtures/ground-shop-bottons";
import { discoverySettings as settings } from "../fixtures/commerce-discovery";

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(), useRouter: () => ({ push: vi.fn() }) }));
vi.mock("next/dynamic", () => ({ default: () => () => null }));
vi.mock("@/components/commerce/store-http", async original => ({ ...await original<typeof import("@/components/commerce/store-http")>(), storeRequest: vi.fn() }));
afterEach(() => { vi.clearAllMocks(); vi.unstubAllEnvs(); });
const doc = (html: string) => new DOMParser().parseFromString(html, "text/html");
const props = { slug: "ground-shop", category: "Imã", products: [product], settings, base: "" };

describe("commercial Ground Shop magnets without URL or pricing changes", () => {
  it.each(["Imã", "Ímã", "Ímãs", "Imas", "Ímãs de geladeira"])("uses a commercial title for category %s without changing its URL", category => {
    vi.stubEnv("COMMERCE_CUSTOM_DOMAINS", '{"groundshop.com.br":"ground-shop"}');
    expect(groundShopMagnetCategory("ground-shop", category)).toBe(true);
    expect(storeCategoryContent("ground-shop", category).heading).toBe("Ímãs de geladeira personalizados");
    expect(storeCategoryMetadata("ground-shop", category, settings, true).alternates?.canonical).toBe(commerceCategoryPath("https://groundshop.com.br", category));
    expect(storeCategoryContent("other", category).heading).toBe(category);
  });
  it("keeps product heading, metadata, breadcrumbs, feed and sitemap aligned with the existing product URL", () => {
    vi.stubEnv("COMMERCE_CUSTOM_DOMAINS", '{"groundshop.com.br":"ground-shop"}');
    const canonical = "https://groundshop.com.br/produto/ima-5-5cm-redondo", heading = commerceProductHeading(product, "ground-shop");
    expect(heading).toBe("Ímã de geladeira personalizado redondo 5,5 cm");
    const metadata = storeProductMetadata("ground-shop", product, settings, true);
    expect(metadata.title).toEqual({ absolute: `${heading} com desconto por quantidade | Ground Shop` });
    expect(metadata.description).toContain("55 mm");
    expect(metadata.description).toContain("Desconto progressivo por quantidade");
    expect(metadata.alternates?.canonical).toBe(canonical);
    const [schema, breadcrumb] = storeProductStructuredData("ground-shop", product, settings)["@graph"];
    expect(schema.name).toBe(heading);
    expect(schema.offers.price).toBe((product.quantityPricing!.minimumPurchase.totalCents / 100).toFixed(2));
    expect(schema).not.toHaveProperty("aggregateRating");
    expect(breadcrumb.itemListElement).toContainEqual({ "@type": "ListItem", position: 3, name: "Ímãs de geladeira personalizados", item: "https://groundshop.com.br/categoria/Im%C3%A3" });
    expect(commerceSitemapEntries("ground-shop", [product]).filter(entry => entry.url === canonical)).toHaveLength(1);
    const eligible = { ...product, imageUrl: "https://images.example.test/ima.webp", merchant: { enabled: true, identifiersAbsent: true, brand: "", gtin: "", mpn: "" } };
    const feed = commerceMerchantFeed("ground-shop", settings, [eligible]);
    expect(feed).toContain(`<g:title>${heading} · 1 unidade · 1 arte</g:title>`);
    expect(feed).toContain(`<g:price>${(product.quantityPricing!.minimumPurchase.totalCents / 100).toFixed(2)} BRL</g:price>`);
    expect(feed).toContain(`${canonical}?quantidade=1`);
    expect(commerceMerchantFeed("ground-shop", settings, [product])).not.toContain("<item>");
  });
  it("renders a helpful guide after the catalog grid in the first HTML without account, cart or API requests", () => {
    const html = renderToStaticMarkup(<Storefront slug="ground-shop" settings={settings} products={[product, ...bottons]} path={["categoria", "Imã"]} paused={false} basePath=""/>);
    const page = doc(html), guide = page.querySelector("[data-magnets-guide]")!;
    expect(page.querySelector("h1")?.textContent).toBe("Ímãs de geladeira personalizados");
    expect(page.querySelectorAll("h1")).toHaveLength(1);
    expect(page.querySelectorAll("[data-product-card]")).toHaveLength(1);
    expect([...page.querySelectorAll("p")].some(element => element.textContent === "1 produto")).toBe(true);
    expect(page.querySelector("[data-product-card]")!.compareDocumentPosition(guide) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(guide.querySelector('a[href="/produto/ima-5-5cm-redondo"]')).not.toBeNull();
    expect(guide.querySelector("img")?.getAttribute("src")).toBe(product.imageUrl);
    expect(guide.textContent).toContain("1 unidade");
    expect(guide.textContent).not.toMatch(/PVC|alumínio|frete grátis|24 horas|R\$/i);
    expect(storeRequest).not.toHaveBeenCalled();
    const structured = storeCatalogStructuredData("ground-shop", settings, [product], "Imã");
    expect(structured["@graph"][0].name).toBe(page.querySelector("h1")?.textContent);
    expect(guide.querySelectorAll("details")).toHaveLength(3);
  });
  it("preserves the administrator's description, exposes the useful product copy and links back to the category", () => {
    const page = doc(renderToStaticMarkup(<Storefront slug="ground-shop" settings={settings} products={[product]} path={["produto", product.slug!]} paused={false} basePath=""/>));
    expect(page.querySelector("h1")?.textContent).toBe(groundShopMagnet("ground-shop", product)!.heading);
    expect(page.body.textContent).toContain(product.description);
    expect(page.body.textContent).toContain("55 mm");
    expect(page.querySelector('a[href="/categoria/Im%C3%A3"]')?.textContent).toBe("Ímãs de geladeira personalizados");
    expect(storeRequest).not.toHaveBeenCalled();
  });
  it("never advertises unknown sizes, unrelated categories, withdrawn products or another tenant's products", () => {
    for (const patch of [{ slug: "other" }, { category: "Espelho" }, { products: [] }, { products: [{ ...product, slug: "ima-3-5cm" }] }, { products: [{ ...product, personalized: false }] }])
      expect(renderToStaticMarkup(<GroundShopMagnetsGuide {...props} {...patch}/>)).toBe("");
    expect(groundShopMagnet("other", product)).toBeUndefined();
    expect(groundShopMagnetCategory("other", "Imã")).toBe(false);
    expect(groundShopMagnetCategory("ground-shop", undefined)).toBe(false);
    expect(storeProductMetadata("other", product, settings, true).description).not.toContain("55 mm");
    expect(commerceProductHeading(product, "other")).toBe(`${product.name} personalizado`);
  });
  it("respects team preparation, delivery, enabled articles and private preview paths", () => {
    const options = { ...props, products: [{ ...product, artworkOptions: { allowTeamPreparation: true, discountFixedCents: 0, maxDiscountPercent: 0 } }], settings: { ...settings, pickupEnabled: true }, preview: true, base: "/commerce/ground-shop/preview", blogEnabled: true, blogArticles: [blogCard(groundShopArticles[4])] };
    const guide = doc(renderToStaticMarkup(<GroundShopMagnetsGuide {...options}/>));
    expect(guide.body.textContent).toContain("equipe da Ground Shop");
    expect(guide.body.textContent).toContain("condições de retirada");
    expect(guide.querySelector('a[href$="/orcamento"]')).toBeNull();
    expect(guide.querySelectorAll('a[href*="/blog/"]')).toHaveLength(1);
    expect([...guide.querySelectorAll("a")].every(link => link.getAttribute("href")?.startsWith(options.base))).toBe(true);
    expect(doc(renderToStaticMarkup(<GroundShopMagnetsGuide {...props}/>)).querySelector('a[href*="/blog/"]')).toBeNull();
  });
  it("links all four botton sizes and the magnet to relevant articles rather than silently omitting the fourth model", () => {
    for (const index of [0, 1, 6]) {
      const article = doc(renderToStaticMarkup(<StoreBlog slug="ground-shop" base="" article={groundShopArticles[index]} products={[...bottons, product]}/>));
      for (const botton of bottons) expect(article.querySelector(`a[href="/produto/${botton.slug}"]`)).not.toBeNull();
      if (index === 6) expect(article.querySelector('a[href="/categoria/Im%C3%A3"]')).not.toBeNull();
    }
    const article = doc(renderToStaticMarkup(<StoreBlog slug="ground-shop" base="" article={groundShopArticles[4]} products={[...bottons, product]}/>));
    expect(article.querySelector('a[href="/categoria/Im%C3%A3"]')?.textContent).toBe("Ímãs de geladeira personalizados");
    expect(article.querySelector('a[href="/produto/ima-5-5cm-redondo"]')?.textContent).toContain("Ímã de geladeira personalizado");
    expect(article.querySelector('a[href="/produto/botton-2-5-cm"]')).toBeNull();
  });
});
