import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { act, cleanup, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { storeHomeContent, storeCategoryContent, commerceCategoryPath, commerceCategoryNames, commerceProductHeading } from "@/domain/commerce/store-content";
import { storeCategoryMetadata, storePageMetadata, storeCatalogStructuredData } from "@/services/commerce/store-seo";
import { commerceSitemapEntries } from "@/services/commerce/sitemap";
import { useCommerceLibrary } from "@/components/commerce/use-commerce-library";
import { StoreLibrary } from "@/components/commerce/StoreLibrary";
import { Storefront } from "@/components/commerce/Storefront";
import { storeRequest } from "@/components/commerce/store-http";
import { storeSettingsSchema } from "@/domain/commerce/schemas";
import type { LibraryResult } from "@/domain/commerce/library";
import { groundShopBottonProducts } from "../fixtures/ground-shop-bottons";
import { discoveryProduct as product, discoverySettings as settings } from "../fixtures/commerce-discovery";
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(), useRouter: () => ({ push: vi.fn() }) }));
vi.mock("next/dynamic", () => ({ default: () => () => null }));
vi.mock("@/components/commerce/store-http", async original => ({ ...await original<typeof import("@/components/commerce/store-http")>(), storeRequest: vi.fn() }));
const initial: LibraryResult = { enabled: true, artworks: [], categories: [], campaigns: [], total: 0, page: 1, pageSize: 24 };
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.unstubAllEnvs(); });
describe("store content and public crawlability", () => {
  it("uses commercial Ground Shop copy without imposing that business on another tenant", () => {
    expect(storeHomeContent("ground-shop", settings).heading).toBe("Bottons e brindes personalizados");
    expect(storeHomeContent("other", { ...settings, name: "Outra marca" }).heading).toBe("Outra marca");
    expect(storeCategoryContent("ground-shop", "Botton").introduction).toContain("broches");
    expect(storeCategoryContent("ground-shop", "Botton").title).toBe("Bottons personalizados com sua arte");
    expect(storeCategoryContent("other", "Botton").description).not.toContain("empresas");
    expect(JSON.stringify(storeCategoryContent("ground-shop", "Botton"))).not.toMatch(/PVC|fotográfico|alfinete|2010/);
  });
  it("validates editable SEO copy and keeps the visible title and metadata consistent", () => {
    const custom = storeSettingsSchema.parse({ ...settings, seo: { homeHeading: "Presentes da nossa marca", catalogDescription: "Conheça nossa coleção." } });
    expect(storeHomeContent("ground-shop", custom).heading).toBe("Presentes da nossa marca");
    expect(storePageMetadata("ground-shop", [], custom, true).title).toEqual({ absolute: "Presentes da nossa marca | Ground Shop" });
    expect(storePageMetadata("ground-shop", ["catalogo"], custom, true).description).toBe("Conheça nossa coleção.");
    expect(storeSettingsSchema.safeParse({ ...settings, seo: { homeHeading: "x".repeat(101) } }).success).toBe(false);
    expect(commerceProductHeading(product)).toBe(`${product.name} personalizado`);
    expect(commerceProductHeading({ ...product, name: "Espelho personalizado" })).toBe("Espelho personalizado");
    expect(commerceProductHeading({ ...product, personalized: false })).toBe(product.name);
  });
  it("gives real categories an encoded canonical URL, matching schema and a single sitemap entry", () => {
    vi.stubEnv("COMMERCE_CUSTOM_DOMAINS", JSON.stringify({ "groundshop.example.test": "ground-shop" }));
    const category = "Espelhos & presentes", base = "https://groundshop.example.test";
    const link = commerceCategoryPath(base, category);
    expect(link).toBe(`${base}/categoria/Espelhos%20%26%20presentes`);
    expect(storeCategoryMetadata("ground-shop", category, settings, true).alternates?.canonical).toBe(link);
    const products = [{ ...product, category }, { ...product, id: "second", slug: "another", category }];
    const entries = commerceSitemapEntries("ground-shop", products);
    expect(entries.filter(entry => entry.url === link)).toHaveLength(1);
    expect(commerceCategoryNames([{ category: "" }, ...products])).toEqual([category]);
    const schema = storeCatalogStructuredData("ground-shop", settings, products, category);
    expect(schema["@graph"][0]).toMatchObject({ "@type": "CollectionPage", url: link });
    expect(schema["@graph"][1]).toMatchObject({ "@type": "ItemList", numberOfItems: 2 });
    expect(JSON.stringify(schema)).not.toMatch(/aggregateRating|Offer|stock/);
  });
  it("includes the category heading, copy and only its products in HTML before JavaScript runs", () => {
    const products = [{ ...product, category: "Botton" }, { ...product, id: "other", slug: "mirror", name: "Espelho", category: "Espelho" }];
    const html = renderToStaticMarkup(<Storefront slug="ground-shop" settings={settings} products={products} path={["categoria", "Botton"]} paused={false} basePath=""/>);
    const doc = new DOMParser().parseFromString(html, "text/html");
    expect(doc.querySelector("h1")?.textContent).toBe("Bottons personalizados");
    expect(doc.body.textContent).toContain("broches personalizados");
    expect(doc.querySelectorAll("[data-product-card]")).toHaveLength(1);
    expect(doc.querySelector('[data-product-card]')?.getAttribute("href")).toBe(`/produto/${product.slug}`);
    expect(storeRequest).not.toHaveBeenCalled();
  });
  it("serves campaign names and links in HTML without requiring a browser request", () => {
    const data = { ...initial, campaigns: [{ id: "campaign", slug: "outubro-rosa", name: "Outubro Rosa", description: "Uma campanha de conscientização.", cover_url: "", artwork_count: 2 }] } as LibraryResult;
    const html = renderToStaticMarkup(<StoreLibrary slug="ground-shop" base="" products={[]} initial={data} campaignsOnly/>);
    expect(html).toContain('href="/campanhas/outubro-rosa"');
    expect(html).toContain("Uma campanha de conscientização.");
    expect(storeRequest).not.toHaveBeenCalled();
  });
  it("keeps the commercial guide below the initial product grid without depending on cart/login requests", () => {
    const doc = new DOMParser().parseFromString(renderToStaticMarkup(<Storefront slug="ground-shop" settings={settings} products={groundShopBottonProducts} path={["categoria", "Botton"]} paused={false} basePath=""/>), "text/html");
    const cards = doc.querySelectorAll("[data-product-card]"), guide = doc.querySelector("[data-bottons-guide]")!;
    expect(cards).toHaveLength(4);
    expect(cards[3].compareDocumentPosition(guide) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(doc.querySelectorAll("h1")).toHaveLength(1);
    expect(doc.querySelector("h1")?.textContent).toBe("Bottons personalizados");
    expect(storeRequest).not.toHaveBeenCalled();
  });
  it("keeps a cart connection failure out of the public catalog", async () => {
    vi.mocked(storeRequest).mockRejectedValue(new TypeError("Failed to fetch"));
    render(<Storefront slug="ground-shop" settings={settings} products={[product]} path={["catalogo"]} paused={false} basePath=""/>);
    await waitFor(() => expect(storeRequest).toHaveBeenCalledWith("/api/store/ground-shop/cart"));
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Produtos personalizados para empresas e eventos");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByText("Failed to fetch")).not.toBeInTheDocument();
  });
});
describe("resilient server-seeded artwork library", () => {
  it("does not replace initial server content with a redundant fetch, and preserves it on refresh errors", async () => {
    vi.mocked(storeRequest).mockRejectedValue(new TypeError("Failed to fetch"));
    const { result } = renderHook(() => useCommerceLibrary("/api/library", "", initial));
    expect(result.current.data).toBe(initial);
    expect(storeRequest).not.toHaveBeenCalled();
    act(() => result.current.reload());
    await waitFor(() => expect(result.current.error).toContain("Não foi possível atualizar"));
    expect(result.current.error).not.toContain("Failed to fetch");
    expect(result.current.data).toBe(initial);
  });
  it("never shows a previous tenant or filter's artwork under a new query", async () => {
    vi.mocked(storeRequest).mockResolvedValue(initial);
    const { result, rerender } = renderHook(({ api, query }) => useCommerceLibrary(api, query, initial), { initialProps: { api: "/tenant-a", query: "" } });
    rerender({ api: "/tenant-b", query: "q=other" });
    expect(result.current.data).toBeNull();
    await waitFor(() => expect(storeRequest).toHaveBeenCalledWith("/tenant-b?q=other"));
    await waitFor(() => expect(result.current.data).toEqual(initial));
  });
});
