import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import StorePage, { generateMetadata } from "@/app/loja/[slug]/[[...path]]/page";
import PreviewPage from "@/app/commerce/[slug]/preview/[[...path]]/page";
import { commerceProducts, getCommerceStore } from "@/repositories/commerce";
import { requireCommercePreview } from "@/services/commerce/preview";
import { headers } from "next/headers";
import { storeSettingsSchema } from "@/domain/commerce/schemas";
import { quoteProduct } from "../fixtures/commerce-quote";
import { discoverySource } from "../fixtures/commerce-discovery";
import { commerceQuantityPricing } from "@/domain/commerce/quantity-pricing";
import { defaultBlogSettings } from "@/domain/commerce/blog-settings";
import { readPublicBlog } from "@/repositories/commerce-blog";
import { readCommerceLibrary } from "@/repositories/commerce-library";
import { groundShopBottonProducts } from "../fixtures/ground-shop-bottons";

vi.mock("next/headers", () => ({ headers: vi.fn() }));
vi.mock("@/repositories/commerce-blog", () => ({ readPublicBlog: vi.fn() }));
vi.mock("@/repositories/commerce-library", () => ({ readCommerceLibrary: vi.fn() }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); }, permanentRedirect: (url: string) => { throw new Error(`308:${url}`); }, redirect: (url: string) => { throw new Error(`307:${url}`); } }));
vi.mock("@/repositories/commerce", () => ({ commerceProducts: vi.fn(), getCommerceStore: vi.fn(), publicCommerceProduct: (p: unknown) => p }));
vi.mock("@/services/commerce/preview", () => ({ requireCommercePreview: vi.fn() }));
vi.mock("@/components/commerce/Storefront", () => ({ Storefront: ({ children, path }: { children: React.ReactNode; path: string[] }) => <main data-reference={path[1]} data-has-children={Boolean(children)}>{children}</main> }));
const settings = storeSettingsSchema.parse({ name: "Loja", description: "Produtos", logoUrl: "", bannerUrl: "", accent: "#047857", contactEmail: "a@example.test", contactPhone: "", pickupEnabled: false, pickupAddress: "", deliveryEnabled: false, deliveryCents: 0, deliveryDescription: "", terms: "Condições" });
const product = { ...quoteProduct, slug: "botton-3-5-cm" };
const props = (reference: string) => ({ params: Promise.resolve({ slug: "ground-shop", path: ["produto", reference] }) });
beforeEach(() => {
  vi.mocked(readPublicBlog).mockResolvedValue({ settings: defaultBlogSettings("other", "Loja"), articles: [] });
  vi.stubEnv("COMMERCE_CUSTOM_DOMAINS", "");
  vi.mocked(headers).mockResolvedValue(new Headers() as Awaited<ReturnType<typeof headers>>);
  vi.mocked(getCommerceStore).mockResolvedValue({ tenant_id: "tenant-a", slug: "ground-shop", status: "published", settings } as Awaited<ReturnType<typeof getCommerceStore>>);
  vi.mocked(commerceProducts).mockResolvedValue([product] as unknown as Awaited<ReturnType<typeof commerceProducts>>);
  vi.mocked(requireCommercePreview).mockResolvedValue({ tenant_id: "tenant-a", settings } as Awaited<ReturnType<typeof requireCommercePreview>>);
});
afterEach(() => { vi.clearAllMocks(); vi.unstubAllEnvs(); });
describe("product page routing and SEO", () => {
  it("renders a friendly URL with server JSON-LD outside storefront children (buyer session stays enabled)", async () => {
    const html = renderToStaticMarkup(await StorePage(props(product.slug)));
    const doc = new DOMParser().parseFromString(html, "text/html");
    expect(doc.querySelector("main")?.getAttribute("data-reference")).toBe(product.slug);
    expect(doc.querySelector("main")?.getAttribute("data-has-children")).toBe("false");
    const script = doc.querySelector('script[type="application/ld+json"]')!;
    const structuredProduct = JSON.parse(script.textContent!)["@graph"][0];
    expect(structuredProduct.name).toBe("Botton personalizado 3,5 cm");
    expect(structuredProduct.offers.price).toBe((product.unitCents * product.minQuantity / 100).toFixed(2));
    expect(structuredProduct.offers.priceCurrency).toBe("BRL");
    expect(doc.querySelector("main script")).toBeNull();
    expect(commerceProducts).toHaveBeenCalledWith("tenant-a");
  });
  it.each([false, true])("includes the selected purchase price in server-rendered JSON-LD on a custom domain: %s", async customDomain => {
    if (customDomain) {
      vi.stubEnv("COMMERCE_CUSTOM_DOMAINS", JSON.stringify({ "groundshop.com.br": "ground-shop" }));
      vi.mocked(headers).mockResolvedValue(new Headers({ host: "groundshop.com.br" }) as Awaited<ReturnType<typeof headers>>);
    }
    const pricing = commerceQuantityPricing(discoverySource);
    const pricedProduct = { ...product, minQuantity: discoverySource.minQuantity, maxQuantity: discoverySource.maxQuantity, unitCents: pricing.minimumPurchase.unitCents, quantityPricing: pricing };
    vi.mocked(commerceProducts).mockResolvedValue([pricedProduct] as unknown as Awaited<ReturnType<typeof commerceProducts>>);
    const html = renderToStaticMarkup(await StorePage({ ...props(pricedProduct.slug!), searchParams: Promise.resolve({ quantidade: "100" }) }));
    const doc = new DOMParser().parseFromString(html, "text/html");
    const data = JSON.parse(doc.querySelector('script[type="application/ld+json"]')!.textContent!);
    expect(data["@graph"][0].offers).toMatchObject({ "@type": "Offer", price: "300.00", priceCurrency: "BRL", eligibleQuantity: { minValue: 100, maxValue: 100 } });
    expect(data["@graph"][0].offers.price).toBe(data["@graph"][0].offers.priceSpecification.price);
  });
  it("permanently redirects old UUIDs while keeping pending artwork selections", async () => {
    await expect(StorePage({ ...props(product.id), searchParams: Promise.resolve({ arte: "library", arteEstudio: "draft" }) })).rejects.toThrow("308:/loja/ground-shop/produto/botton-3-5-cm?arte=library&arteEstudio=draft");
  });
  it("redirects within the verified custom domain, never to the platform or a request-supplied host", async () => {
    vi.stubEnv("COMMERCE_CUSTOM_DOMAINS", JSON.stringify({ "groundshop.com.br": "ground-shop" }));
    vi.mocked(headers).mockResolvedValue(new Headers({ host: "groundshop.com.br" }) as Awaited<ReturnType<typeof headers>>);
    await expect(StorePage(props(product.id))).rejects.toThrow("308:/produto/botton-3-5-cm");
    expect((await generateMetadata(props(product.id))).alternates?.canonical).toBe("https://groundshop.com.br/produto/botton-3-5-cm");
  });
  it("returns 404/noindex for missing, inactive or other-tenant products without querying a UUID from a slug", async () => {
    vi.mocked(commerceProducts).mockResolvedValue([]);
    await expect(StorePage(props(product.slug))).rejects.toThrow("NOT_FOUND");
    expect((await generateMetadata(props(product.slug))).robots).toMatchObject({ index: false });
    await expect(StorePage(props("installHook.js.map"))).rejects.toThrow("NOT_FOUND");
  });
  it("keeps the private preview authorized, non-indexable and usable with both URL formats", async () => {
    await expect(PreviewPage({ ...props(product.id), searchParams: Promise.resolve({ arteEstudio: "saved" }) })).rejects.toThrow("307:/commerce/ground-shop/preview/produto/botton-3-5-cm?arteEstudio=saved");
    expect(requireCommercePreview).toHaveBeenCalledWith("ground-shop");
    expect(renderToStaticMarkup(await PreviewPage(props(product.slug)))).toContain('data-reference="botton-3-5-cm"');
  });
});

describe("legacy storefront redirect route", () => {
  const legacy = (path: string[], query: Record<string, string> = {}, slug = "ground-shop") => ({ params: Promise.resolve({ slug, path }), searchParams: Promise.resolve(query) });

  it.each([
    ["botton-25-mm-personalizado", "botton-2-5-cm"],
    ["botton-35mm-personalizado", "botton-3-5-cm"],
    ["botton-45mm-personalizado", "botton-4-5-cm"],
    ["botton-55-mm-personalizado", "botton-5-5-cm"],
  ])("sends the reviewed alias %s directly to the canonical host/product %s", async (source, target) => {
    vi.stubEnv("COMMERCE_CUSTOM_DOMAINS", '{"groundshop.com.br":"ground-shop","www.groundshop.com.br":"ground-shop"}');
    vi.mocked(commerceProducts).mockResolvedValue(groundShopBottonProducts as never);
    for (const host of ["groundshop.com.br", "www.groundshop.com.br", "panel.test"]) {
      vi.mocked(headers).mockResolvedValue(new Headers({ host }) as never);
      await expect(StorePage(legacy(["produtos", source], { variant: "old" }))).rejects.toThrow(`308:https://groundshop.com.br/produto/${target}`);
    }
  });

  it.each([false, true])("uses a permanent redirect to the active product without starting a buyer session (custom domain: %s)", async customDomain => {
    if (customDomain) {
      vi.stubEnv("COMMERCE_CUSTOM_DOMAINS", '{"groundshop.com.br":"ground-shop"}');
      vi.mocked(headers).mockResolvedValue(new Headers({ host: "groundshop.com.br" }) as never);
    }
    const args = legacy(["produtos", "botton-35mm-personalizado"], { variant: "1475015459", utm_source: "google", next: "https://evil.test" });
    await expect(StorePage(args)).rejects.toThrow(`308:${customDomain ? "https://groundshop.com.br" : "/loja/ground-shop"}/produto/botton-3-5-cm?utm_source=google`);
    expect(commerceProducts).toHaveBeenCalledOnce();
    expect(commerceProducts).toHaveBeenCalledWith("tenant-a");
    expect(readPublicBlog).not.toHaveBeenCalled();
    expect(readCommerceLibrary).not.toHaveBeenCalled();
    expect((await generateMetadata(args)).robots).toMatchObject({ index: false });
  });

  it("keeps historical products as 404 when the target was withdrawn instead of redirecting to a broken URL", async () => {
    vi.mocked(commerceProducts).mockResolvedValue([]);
    await expect(StorePage(legacy(["produtos", "botton-35mm-personalizado"]))).rejects.toThrow("NOT_FOUND");
    expect(readPublicBlog).not.toHaveBeenCalled();
  });

  it("requires an actual category and does not guess a different available product", async () => {
    vi.mocked(commerceProducts).mockResolvedValue([{ ...product, category: "Botton" }] as never);
    await expect(StorePage(legacy(["bottons-personalizados"]))).rejects.toThrow("308:/loja/ground-shop/categoria/Botton");
    await expect(StorePage(legacy(["imas"]))).rejects.toThrow("NOT_FOUND");
  });

  it("redirects institutional and catalog aliases without reading unrelated catalog/blog data", async () => {
    await expect(StorePage(legacy(["termosdeuso"]))).rejects.toThrow("308:/loja/ground-shop/termos-de-uso");
    await expect(StorePage(legacy(["produtos"]))).rejects.toThrow("308:/loja/ground-shop/catalogo");
    expect(commerceProducts).not.toHaveBeenCalled();
    expect(readPublicBlog).not.toHaveBeenCalled();
  });

  it("only redirects campaign aliases when the same campaign remains publicly available", async () => {
    vi.mocked(getCommerceStore).mockResolvedValue({ tenant_id: "tenant-a", slug: "ground-shop", status: "published", art_library_enabled: true, settings } as never);
    vi.mocked(readCommerceLibrary).mockResolvedValue({ campaigns: [{ slug: "outubro-rosa" }] } as never);
    const args = legacy(["outubro-rosa-e-novembro-azul", "outubro-rosa"]);
    await expect(StorePage(args)).rejects.toThrow("308:/loja/ground-shop/campanhas/outubro-rosa");
    expect(readCommerceLibrary).toHaveBeenCalledWith("tenant-a", expect.objectContaining({ campaign: "outubro-rosa" }));
    vi.mocked(readCommerceLibrary).mockResolvedValue({ campaigns: [] } as never);
    await expect(StorePage(args)).rejects.toThrow("NOT_FOUND");
    expect(commerceProducts).not.toHaveBeenCalled();
  });

  it.each(["paused", "disabled"])("does not expose campaigns when the library is %s", async condition => {
    vi.mocked(getCommerceStore).mockResolvedValue({ tenant_id: "tenant-a", status: condition === "paused" ? "paused" : "published", art_library_enabled: condition !== "disabled", settings } as never);
    await expect(StorePage(legacy(["outubro-rosa-e-novembro-azul", "outubro-rosa"]))).rejects.toThrow("NOT_FOUND");
    await expect(StorePage(legacy(["outubro-rosa-e-novembro-azul"]))).rejects.toThrow("NOT_FOUND");
    expect(readCommerceLibrary).not.toHaveBeenCalled();
  });

  it("consolidates the old awareness category only into a nonempty published campaigns index", async () => {
    vi.mocked(getCommerceStore).mockResolvedValue({ tenant_id: "tenant-a", status: "published", art_library_enabled: true, settings } as never);
    vi.mocked(readCommerceLibrary).mockResolvedValue({ campaigns: [{ slug: "outubro-rosa" }] } as never);
    const args = legacy(["outubro-rosa-e-novembro-azul"]);
    await expect(StorePage(args)).rejects.toThrow("308:/loja/ground-shop/campanhas");
    expect(readCommerceLibrary).toHaveBeenCalledWith("tenant-a", { q: "", status: "all", page: 1 });
    vi.mocked(readCommerceLibrary).mockResolvedValue({ campaigns: [] } as never);
    await expect(StorePage(args)).rejects.toThrow("NOT_FOUND");
  });

  it("does not recover aliases for unavailable stores, other tenants or ambiguous products", async () => {
    await expect(StorePage(legacy(["produtos", "botton-35mm-personalizado"], {}, "other"))).rejects.toThrow("NOT_FOUND");
    await expect(StorePage(legacy(["produtos", "imaspersonalizados35mm"]))).rejects.toThrow("NOT_FOUND");
    vi.mocked(getCommerceStore).mockResolvedValue(null);
    await expect(StorePage(legacy(["produtos"]))).rejects.toThrow("NOT_FOUND");
    expect(commerceProducts).not.toHaveBeenCalled();
  });
});
