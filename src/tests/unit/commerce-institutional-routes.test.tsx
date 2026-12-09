import React, { type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import StorePage, { generateMetadata } from "@/app/loja/[slug]/[[...path]]/page";
import PreviewPage from "@/app/commerce/[slug]/preview/[[...path]]/page";
import sitemap from "@/app/sitemap";
import { GET } from "@/app/loja/[slug]/sitemap.xml/route";
import { commerceProducts, getCommerceStore, publishedCommerceSitemapStores } from "@/repositories/commerce";
import { requireCommercePreview } from "@/services/commerce/preview";
import { storeSettingsSchema } from "@/domain/commerce/schemas";
import { headers } from "next/headers";
import { readPublicBlog } from "@/repositories/commerce-blog";
import { defaultBlogSettings } from "@/domain/commerce/blog-settings";
import { groundShopArticles } from "@/content/ground-shop-blog";
import { groundShopLegacyUrls, storeLegacyRedirectUrl } from "@/domain/commerce/legacy-urls";
import { testStoreSeller } from "../fixtures/commerce-seller";

vi.mock("@/repositories/commerce", () => ({ commerceProducts: vi.fn(), getCommerceStore: vi.fn(), publishedCommerceSitemapStores: vi.fn(), publicCommerceProduct: (product: unknown) => product }));
vi.mock("@/services/commerce/preview", () => ({ requireCommercePreview: vi.fn() }));
vi.mock("next/headers", () => ({ headers: vi.fn() }));
vi.mock("@/repositories/commerce-blog", () => ({ readPublicBlog: vi.fn() }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); }, redirect: () => { throw new Error("REDIRECT"); }, permanentRedirect: (url: string) => { throw new Error(`PERMANENT_REDIRECT:${url}`); } }));
vi.mock("@/components/commerce/Storefront", () => ({ Storefront: ({ children }: { children: ReactNode }) => <main>{children}</main> }));
afterEach(() => { vi.resetAllMocks(); vi.unstubAllEnvs(); });
const settings = storeSettingsSchema.parse({ name: "Ground Shop", description: "Loja", logoUrl: "", bannerUrl: "", accent: "#047857", contactEmail: "loja@example.test", contactPhone: "", pickupEnabled: false, pickupAddress: "", deliveryEnabled: false, deliveryCents: 0, deliveryDescription: "", terms: "Condições" });
function setup(slug = "ground-shop") {
  vi.stubEnv("APP_URL", "https://shop.example.test");
  vi.mocked(headers).mockResolvedValue(new Headers({ host: "shop.example.test" }) as never);
  const store = { slug, tenant_id: "tenant", settings: { ...settings, seller: testStoreSeller }, status: "published", enabled: true, revision: 1, platform_id: "platform" };
  vi.mocked(getCommerceStore).mockResolvedValue(store);
  vi.mocked(requireCommercePreview).mockResolvedValue(store);
  vi.mocked(commerceProducts).mockResolvedValue([]);
  vi.mocked(readPublicBlog).mockResolvedValue({ settings: defaultBlogSettings(slug, settings.name), articles: slug === "ground-shop" ? groundShopArticles : [] });
  return store;
}
describe("institutional storefront routes", () => {
  it("serves contact with the General profile in SSR and tenant-scoped preview, including other tenants without copied identity", async () => {
    const store = setup();
    const params = Promise.resolve({ slug: "ground-shop", path: ["contato"] });
    const html = renderToStaticMarkup(await StorePage({ params }));
    expect(html).toContain("11.222.333/0001-81");
    expect(html).toContain("ContactPage");
    const preview = renderToStaticMarkup(await PreviewPage({ params }));
    expect(preview).toContain("Rua Exemplo, 42");
    expect(preview).not.toContain("application/ld+json");
    vi.mocked(getCommerceStore).mockResolvedValue({ ...store, settings: { ...store.settings, seller: { ...testStoreSeller, address: { ...testStoreSeller.address, number: "99" } } } });
    expect(renderToStaticMarkup(await StorePage({ params }))).toContain("Rua Exemplo, 99");
    setup("other");
    const other = renderToStaticMarkup(await StorePage({ params: Promise.resolve({ slug: "other", path: ["contato"] }) }));
    expect(other).toContain("Contato e informações da loja");
    expect(other).not.toContain("11.222.333/0001-81");
  });
  it.each(groundShopLegacyUrls.filter(entry => ["product", "category"].includes(entry.destination.kind)).flatMap(entry => entry.sources.map(source => ({ source, destination: entry.destination }))))("permanently redirects reviewed $source to its published canonical successor", async ({ source, destination }) => {
    setup();
    vi.stubEnv("COMMERCE_CUSTOM_DOMAINS", '{"groundshop.com.br":"ground-shop","www.groundshop.com.br":"ground-shop"}');
    vi.mocked(headers).mockResolvedValue(new Headers({ host: "www.groundshop.com.br" }) as never);
    vi.mocked(commerceProducts).mockResolvedValue([{ id: "published", slug: destination.kind === "product" ? destination.reference : "existing-product", category: destination.kind === "category" ? destination.reference : "Existing" }] as never);
    const params = Promise.resolve({ slug: "ground-shop", path: source.slice(1).split("/") });
    await expect(StorePage({ params, searchParams: Promise.resolve({ utm_source: "google", variant: "old", quantidade: "100", email: "private@example.test", next: "https://evil.test" }) })).rejects.toThrow(`PERMANENT_REDIRECT:${storeLegacyRedirectUrl("https://groundshop.com.br", destination, { utm_source: "google" })}`);
    expect(commerceProducts).toHaveBeenCalledWith("tenant");
    expect(readPublicBlog).not.toHaveBeenCalled();
  });
  it("keeps withdrawn successors and unknown old models as real 404s without imposing Ground Shop aliases on another tenant", async () => {
    setup();
    for (const path of [["produtos", "abridorcomima"], ["produtos", "ima-35-mm-personalizado"], ["produtos", "chaveirospersonalizados"]]) {
      await expect(StorePage({ params: Promise.resolve({ slug: "ground-shop", path }) })).rejects.toThrow("NOT_FOUND");
    }
    setup("other");
    vi.mocked(commerceProducts).mockClear();
    await expect(StorePage({ params: Promise.resolve({ slug: "other", path: ["produtos", "abridorcomima"] }) })).rejects.toThrow("NOT_FOUND");
    expect(commerceProducts).not.toHaveBeenCalled();
  });
  it("serves only existing categories, exposes matching collection schema and redirects old category filters", async () => {
    setup();
    vi.mocked(commerceProducts).mockResolvedValue([{ id: "one", slug: "botton", name: "Botton", category: "Botton", personalized: true }, { id: "two", slug: "mirror", name: "Espelho", category: "Espelho", personalized: true }] as never);
    const params = Promise.resolve({ slug: "ground-shop", path: ["categoria", "Botton"] });
    const html = renderToStaticMarkup(await StorePage({ params }));
    expect(html).toContain("CollectionPage"); expect(html).toContain("Bottons personalizados"); expect(html).not.toContain("/produto/mirror");
    expect((await generateMetadata({ params })).alternates?.canonical).toBe("https://shop.example.test/loja/ground-shop/categoria/Botton");
    await expect(StorePage({ params: Promise.resolve({ slug: "ground-shop", path: ["categoria", "missing"] }) })).rejects.toThrow("NOT_FOUND");
    await expect(StorePage({ params: Promise.resolve({ slug: "ground-shop", path: ["catalogo"] }), searchParams: Promise.resolve({ categoria: "Botton", utm_source: "newsletter" }) })).rejects.toThrow("PERMANENT_REDIRECT:/loja/ground-shop/categoria/Botton?utm_source=newsletter");
    expect((await generateMetadata({ params, searchParams: Promise.resolve({ q: "search" }) })).robots).toMatchObject({ index: false });
    expect((await generateMetadata({ params: Promise.resolve({ slug: "ground-shop", path: ["catalogo"] }), searchParams: Promise.resolve({ q: "search" }) })).robots).toMatchObject({ index: false });
  });
  it("uses tenant edits in public HTML, metadata and sitemap and hides withdrawn posts", async () => {
    setup();
    const article = { ...groundShopArticles[0], title: "Título editado no painel", image: "https://media.test/nova.webp", intro: "Introdução revisada no painel." };
    const blog = { settings: { ...defaultBlogSettings("ground-shop", "Ground Shop"), title: "Ideias da loja" }, articles: [article] };
    vi.mocked(readPublicBlog).mockResolvedValue(blog);
    const params = Promise.resolve({ slug: "ground-shop", path: ["blog", article.slug] });
    const html = renderToStaticMarkup(await StorePage({ params }));
    expect(html).toContain("Título editado no painel"); expect(html).toContain("Introdução revisada no painel.");
    expect((await generateMetadata({ params })).title).toEqual({ absolute: "Título editado no painel | Ideias da loja" });
    const xml = await GET(new Request("https://shop.example.test"), { params: Promise.resolve({ slug: "ground-shop" }) });
    expect(await xml.text()).not.toContain(groundShopArticles[1].slug);
    vi.mocked(readPublicBlog).mockResolvedValue({ ...blog, articles: [] });
    await expect(StorePage({ params })).rejects.toThrow("NOT_FOUND");
    expect((await generateMetadata({ params })).robots).toMatchObject({ index: false });
  });
  it("serves the blog only to Ground Shop and keeps unknown/deep article URLs as 404", async () => {
    setup();
    const params = Promise.resolve({ slug: "ground-shop", path: ["blog", "bottons-eventos-corporativos-summits"] });
    const html = renderToStaticMarkup(await StorePage({ params }));
    expect(html).toContain("A conta acontece por arte");
    expect(html).toContain("BlogPosting");
    expect((await generateMetadata({ params })).openGraph).toMatchObject({ type: "article" });
    const preview = renderToStaticMarkup(await PreviewPage({ params }));
    expect(preview).toContain("/commerce/ground-shop/preview/blog");
    expect(preview).not.toContain("application/ld+json");
    for (const path of [["blog", "unknown"], ["blog", "bottons-eventos-corporativos-summits", "extra"]]) {
      await expect(StorePage({ params: Promise.resolve({ slug: "ground-shop", path }) })).rejects.toThrow("NOT_FOUND");
      await expect(PreviewPage({ params: Promise.resolve({ slug: "ground-shop", path }) })).rejects.toThrow("NOT_FOUND");
    }
    setup("other");
    await expect(StorePage({ params: Promise.resolve({ slug: "other", path: ["blog"] }) })).rejects.toThrow("NOT_FOUND");
    expect((await generateMetadata({ params: Promise.resolve({ slug: "other", path: ["blog"] }) })).robots).toMatchObject({ index: false });
  });
  it("explains assistant data use without exposing technical vendors in the store or preview", async () => {
    setup();
    const params = Promise.resolve({ slug: "ground-shop", path: ["assistente-privacidade"] });
    for (const page of [await StorePage({ params }), await PreviewPage({ params })]) {
      const html = renderToStaticMarkup(page);
      expect(html).not.toMatch(/openrouter|\bZDR\b|guardrails/i);
      expect(html).toContain("inteligência artificial");
      expect(html).toContain("serviços especializados");
      expect(html).toContain("Não envie senhas");
    }
  });
  it("renders complete purchase conditions in server HTML, including other tenants and preview", async () => {
    setup("other");
    const params = Promise.resolve({ slug: "other", path: ["condicoes"] });
    const html = renderToStaticMarkup(await StorePage({ params }));
    expect(html).toContain("Quem participa da compra");
    expect(html).toContain("Pricing Pro");
    expect(html).not.toContain("38.265.820/0001-88");
    expect(html).toContain('type="application/ld+json"');
    expect((await generateMetadata({ params })).title).toEqual({ absolute: "Condições de compra | Ground Shop" });
    expect(renderToStaticMarkup(await PreviewPage({ params }))).toContain("Quem participa da compra");
  });
  it("renders clean root-relative navigation and canonical metadata on a verified custom domain", async () => {
    setup();
    vi.stubEnv("COMMERCE_CUSTOM_DOMAINS", '{"groundshop.com.br":"ground-shop"}');
    vi.mocked(headers).mockResolvedValue(new Headers({ host: "groundshop.com.br" }) as never);
    const params = Promise.resolve({ slug: "ground-shop", path: ["quem-somos"] });
    const html = renderToStaticMarkup(await StorePage({ params }));
    expect(html).toContain('href="/termos-de-uso"');
    expect(html).not.toContain('href="/loja/ground-shop');
    expect((await generateMetadata({ params })).alternates?.canonical).toBe("https://groundshop.com.br/quem-somos");
    const xml = await GET(new Request("https://groundshop.com.br/sitemap.xml"), { params: Promise.resolve({ slug: "ground-shop" }) });
    expect(await xml.text()).toContain("https://groundshop.com.br/quem-somos</loc>");
  });
  it("includes the policy text and JSON-LD in the server HTML", async () => {
    setup();
    const params = Promise.resolve({ slug: "ground-shop", path: ["politica-de-privacidade"] });
    const html = renderToStaticMarkup(await StorePage({ params }));
    expect(html).toContain("Quem é responsável");
    expect(html).toContain("11.222.333/0001-81");
    expect(html).not.toContain("38.265.820/0001-88");
    expect(html).toContain('type="application/ld+json"');
    expect((await generateMetadata({ params })).title).toEqual({ absolute: "Política de Privacidade | Ground Shop" });
  });
  it("supports authenticated preview without publishing indexable structured URLs", async () => {
    setup();
    const html = renderToStaticMarkup(await PreviewPage({ params: Promise.resolve({ slug: "ground-shop", path: ["quem-somos"] }) }));
    expect(requireCommercePreview).toHaveBeenCalledWith("ground-shop");
    expect(html).toContain("Uma história feita de momentos");
    expect(html).not.toContain("application/ld+json");
    expect(html).toContain("/commerce/ground-shop/preview/termos-de-uso");
  });
  it("does not show another tenant the Ground Shop policies and retains real 404s", async () => {
    setup("other");
    await expect(StorePage({ params: Promise.resolve({ slug: "other", path: ["quem-somos"] }) })).rejects.toThrow("NOT_FOUND");
    expect(commerceProducts).not.toHaveBeenCalled();
    setup();
    await expect(StorePage({ params: Promise.resolve({ slug: "ground-shop", path: ["quem-somos", "anything"] }) })).rejects.toThrow("NOT_FOUND");
  });
  it("only discovers published stores and never emits preview URLs in the main sitemap", async () => {
    setup();
    vi.mocked(publishedCommerceSitemapStores).mockResolvedValue([{ slug: "ground-shop" }]);
    const entries = await sitemap();
    expect(entries).toHaveLength(18);
    expect(entries.some(item => item.url.endsWith("/politica-de-troca"))).toBe(true);
    expect(entries.every(item => !item.url.includes("preview"))).toBe(true);
  });
  it("returns XML only for an available store and a non-cacheable 404 otherwise", async () => {
    setup();
    const context = { params: Promise.resolve({ slug: "ground-shop" }) };
    const response = await GET(new Request("https://shop.example.test/loja/ground-shop/sitemap.xml"), context);
    expect(response.headers.get("content-type")).toBe("application/xml; charset=utf-8");
    expect(await response.text()).toContain("/quem-somos</loc>");
    vi.mocked(getCommerceStore).mockResolvedValue(null);
    const unavailable = await GET(new Request("https://shop.example.test"), context);
    expect(unavailable.status).toBe(404);
    expect(unavailable.headers.get("cache-control")).toBe("no-store");
  });
});
