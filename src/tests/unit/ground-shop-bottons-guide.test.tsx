import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GroundShopBottonsGuide } from "@/components/commerce/GroundShopBottonsGuide";
import { groundShopBottonProducts as products } from "../fixtures/ground-shop-bottons";
import { discoverySettings as settings } from "../fixtures/commerce-discovery";
import { groundShopArticles } from "@/content/ground-shop-blog";
import { blogCard } from "@/domain/commerce/blog";
import { commerceCategoryLinkLabel, commerceProductHeading } from "@/domain/commerce/store-content";
import { storeProductMetadata, storeProductStructuredData } from "@/services/commerce/product-seo";
import { storeCategoryMetadata } from "@/services/commerce/store-seo";
import { commerceSitemapEntries } from "@/services/commerce/sitemap";
import { storeRobotsText } from "@/domain/commerce/robots";
import { StoreBlog } from "@/components/commerce/blog/StoreBlog";

const props = { slug: "ground-shop", category: "Botton", products, settings, base: "" };
const documentFor = (html: string) => new DOMParser().parseFromString(html, "text/html");
afterEach(() => vi.unstubAllEnvs());
describe("Ground Shop commercial category", () => {
  it("compares the four available sizes using actual catalog links and images in server HTML", () => {
    const doc = documentFor(renderToStaticMarkup(<GroundShopBottonsGuide {...props}/>));
    expect(doc.querySelectorAll("h1")).toHaveLength(0);
    expect(doc.querySelectorAll("li")).toHaveLength(4);
    for (const product of products) {
      const link = doc.querySelector<HTMLAnchorElement>(`a[href="/produto/${product.slug}"]`)!;
      expect(link).not.toBeNull();
      expect(link.textContent).toContain(commerceProductHeading(product, "ground-shop"));
      expect(link.querySelector("img")?.getAttribute("src")).toBe(product.imageUrl);
      expect(link.querySelector("img")?.alt).toContain("catálogo");
    }
    expect(doc.body.textContent).toContain("a partir de 1 unidade");
    expect(doc.body.textContent).toContain("descontos são progressivos por quantidade");
    expect(doc.querySelector('a[href="/orcamento"]')).not.toBeNull();
    expect(doc.body.textContent).not.toMatch(/frete grátis|entrega nacional|100%|PVC|fotográfico|alfinete|R\$/i);
  });

  it("does not offer withdrawn sizes, invent unit quantities or expose Ground Shop copy in another tenant/category", () => {
    const available = products.slice(0, 2).map(product => ({ ...product, minQuantity: 10 }));
    const doc = documentFor(renderToStaticMarkup(<GroundShopBottonsGuide {...props} products={available}/>));
    expect(doc.querySelectorAll("li")).toHaveLength(2);
    expect(doc.body.textContent).toContain("a partir de 10 unidades");
    expect(doc.querySelector('a[href="/produto/botton-5-5-cm"]')).toBeNull();
    for (const patch of [{ slug: "other" }, { category: "Espelho" }, { products: [] }]) {
      expect(renderToStaticMarkup(<GroundShopBottonsGuide {...props} {...patch}/>)).toBe("");
    }
  });

  it("advertises only enabled preparation/delivery and existing articles, keeping preview navigation private", () => {
    const html = renderToStaticMarkup(<GroundShopBottonsGuide {...props} preview base="/commerce/ground-shop/preview" blogEnabled blogArticles={[blogCard(groundShopArticles[1])]} settings={{ ...settings, carrierEnabled: true }} products={products.map(product => ({ ...product, artworkOptions: { allowTeamPreparation: true, discountFixedCents: 0, maxDiscountPercent: 0 } }))}/>);
    const doc = documentFor(html);
    expect(doc.body.textContent).toContain("a equipe da Ground Shop pode fazer os ajustes finais");
    expect(doc.body.textContent).toContain("Consulte a entrega pelo seu CEP");
    expect(doc.body.textContent).toContain("Produção e transporte têm prazos separados");
    expect(doc.querySelector('a[href="/commerce/ground-shop/preview/orcamento"]')).toBeNull();
    expect(doc.querySelectorAll('a[href*="/blog/"]')).toHaveLength(1);
    expect(doc.querySelector(`a[href="/commerce/ground-shop/preview/blog/${groundShopArticles[1].slug}"]`)).not.toBeNull();
    const pickup = documentFor(renderToStaticMarkup(<GroundShopBottonsGuide {...props} settings={{ ...settings, pickupEnabled: true }}/>));
    expect(pickup.body.textContent).toContain("Confira as condições de retirada");
  });

  it.each(products)("keeps $slug metadata, canonical, schema, sitemap and visible heading consistent", product => {
    vi.stubEnv("COMMERCE_CUSTOM_DOMAINS", '{"groundshop.com.br":"ground-shop"}');
    const heading = commerceProductHeading(product, "ground-shop"), canonical = `https://groundshop.com.br/produto/${product.slug}`;
    const metadata = storeProductMetadata("ground-shop", product, settings, true);
    expect(metadata.title).toEqual({ absolute: `${heading} com desconto por quantidade | Ground Shop` });
    expect(metadata.description).toContain(heading);
    expect(metadata.description).toContain("Desconto progressivo por quantidade");
    expect(metadata.alternates?.canonical).toBe(canonical);
    expect(metadata.robots).toMatchObject({ index: true });
    const schema = storeProductStructuredData("ground-shop", product, settings)["@graph"][0];
    expect(schema.name).toBe(heading);
    expect(schema.offers).toMatchObject({ price: (product.quantityPricing!.minimumPurchase.totalCents / 100).toFixed(2), priceCurrency: "BRL", eligibleQuantity: { minValue: product.minQuantity, maxValue: product.minQuantity } });
    expect(schema).not.toHaveProperty("aggregateRating");
    expect(schema.offers).not.toHaveProperty("availability");
    const selected = storeProductStructuredData("ground-shop", product, settings, undefined, "100")["@graph"][0];
    expect(selected.offers.price).toBe((product.quantityPricing!.rows.find(row => row.quantity === 100)!.totalCents / 100).toFixed(2));
    expect(commerceSitemapEntries("ground-shop", products).filter(entry => entry.url === canonical)).toHaveLength(1);
    expect(storeRobotsText("https://groundshop.com.br")).not.toMatch(/Disallow: \/(?:categoria|produto|_next)/);
  });

  it("keeps another tenant's metadata and descriptions unchanged even with identical product slugs", () => {
    const product = products[0];
    const metadata = storeProductMetadata("other", product, { ...settings, name: "Outra loja" }, true);
    expect(metadata.title).toEqual({ absolute: `${product.name} personalizado com desconto por quantidade | Outra loja` });
    expect(metadata.description).not.toContain("Uma opção compacta");
    expect(commerceCategoryLinkLabel("other", "Botton")).toBe("Botton");
    expect(storeCategoryMetadata("other", "Botton", settings, true).title).toEqual({ absolute: "Botton | Ground Shop" });
  });

  it.each([0, 1])("connects relevant editorial article %s to the public category with real HTML anchors", index => {
    const doc = documentFor(renderToStaticMarkup(<StoreBlog base="" slug="ground-shop" article={groundShopArticles[index]} products={products}/>));
    expect(doc.querySelector('a[href="/categoria/Botton"]')?.textContent).toContain("Bottons personalizados");
    const other = documentFor(renderToStaticMarkup(<StoreBlog base="/loja/other" slug="other" article={groundShopArticles[index]} products={products}/>));
    expect(other.querySelector('a[href*="/categoria/"]')).toBeNull();
  });
});
