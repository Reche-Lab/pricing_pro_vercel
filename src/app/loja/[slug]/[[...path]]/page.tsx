import { notFound, permanentRedirect } from "next/navigation";
import { headers } from "next/headers";
import { commerceHostSlug, commercePrimaryHost } from "@/domain/commerce/domains";
import type { Metadata } from "next";
import {
  commerceProducts,
  getCommerceStore,
  publicCommerceProduct,
} from "@/repositories/commerce";
import { Storefront } from "@/components/commerce/Storefront";
import React, { cache } from "react";
import { storeInstitutionalPage, storeInstitutionalPages } from "@/domain/commerce/institutional";
import { StoreInstitutionalPage } from "@/components/commerce/StoreInstitutionalPage";
import { institutionalStructuredData, serializeStructuredData, storePageMetadata, storeIdentityStructuredData, storeCategoryMetadata, storeCatalogStructuredData } from "@/services/commerce/store-seo";
import { commerceCategoryNames, commerceCategoryPath } from "@/domain/commerce/store-content";
import { purchaseConditionsPage } from "@/domain/commerce/purchase-conditions";
import { readCommerceLibrary } from "@/repositories/commerce-library";
import { libraryQuerySchema } from "@/domain/commerce/library";
import { findCommerceProduct, productRedirectUrl } from "@/domain/commerce/product-urls";
import { storeProductMetadata, storeProductStructuredData } from "@/services/commerce/product-seo";
import { publicAnalyticsSettings } from "@/domain/commerce/analytics";
import { readPublicBlog } from "@/repositories/commerce-blog";
import { blogCard } from "@/domain/commerce/blog";
import { StoreBlog, StoreBlogTeaser } from "@/components/commerce/blog/StoreBlog";
import { storeBlogMetadata, storeBlogStructuredData } from "@/services/commerce/blog-seo";
import { storeLegacyDestination, storeLegacyRedirectUrl, storeLegacyTargetAvailable } from "@/domain/commerce/legacy-urls";
import { publicNfcProject } from "@/repositories/commerce-nfc";
import { NfcPageView } from "@/components/commerce/NfcPageView";
import nfcStyles from "@/components/commerce/nfc.module.css";
import { commerceStoreUrl } from "@/domain/commerce/domains";
import { publicNfcSettings } from "@/domain/commerce/nfc";
export const dynamic = "force-dynamic";
const loadStore = cache((slug: string, allowPaused: boolean) => getCommerceStore(slug, allowPaused, true));
const loadBlog = cache(readPublicBlog);
const loadProducts = cache(async (tenantId: string) => (await commerceProducts(tenantId)).map(publicCommerceProduct));
const loadLibrary = cache(async (tenantId: string, campaign?: string) => readCommerceLibrary(tenantId, libraryQuerySchema.parse({ ...(campaign ? { campaign } : {}) })));
type Props = { params: Promise<{ slug: string; path?: string[] }>; searchParams?: Promise<Record<string, string | string[] | undefined>> };
export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { slug, path = [] } = await params;
  const store = await loadStore(slug, true);
  if (!store) return { title: "Loja indisponível", robots: { index: false } };
  const metadata = storePageMetadata(slug, path, store.settings, store.status === "published");
  if (["n", "nfc"].includes(path[0])) {
    if (path[0] === "nfc" && (!store.settings.nfcEnabled || store.nfc_entitled === false)) return { title: "Página indisponível", robots: { index: false, follow: false } };
    if (path[0] === "n") {
      const page = path.length === 2 ? await publicNfcProject(store, path[1]) : null;
      const title = page?.document.title ?? "Página indisponível", description = page?.document.description || "Página digital publicada pelo cliente.";
      const images = page?.document.imageId ? [{ url: `${new URL(page.url).origin}/api/store/${slug}/nfc/public/${page.code}/image`, alt: title }] : [];
      return { ...metadata, title: { absolute: title }, description, robots: { index: false, follow: false }, referrer: "no-referrer", alternates: { canonical: page?.url }, openGraph: { type: "website", siteName: store.settings.name, title, description, url: page?.url, images }, twitter: { card: "summary", title, description, images } };
    }
    return { ...metadata, title: { absolute: `Meu NFC | ${store.settings.name}` }, robots: { index: !store.settings.nfcTestMode && path.length === 1 && store.status === "published", follow: true } };
  }
  if (path[0] === "categoria") {
    const categories = commerceCategoryNames(await loadProducts(store.tenant_id));
    const query = await searchParams ?? {};
    return path.length === 2 && categories.includes(path[1]) ? storeCategoryMetadata(slug, path[1], store.settings, store.status === "published" && !query.q) : { title: "Categoria não encontrada", robots: { index: false, follow: false } };
  }
  if (path[0] === "catalogo") {
    const query = await searchParams ?? {};
    if (query.q || query.categoria) return { ...metadata, robots: { index: false, follow: true } };
  }
  if (path[0] === "proposta") return { title: `Seu orçamento | ${store.settings.name}`, robots: { index: false, follow: false }, referrer: "no-referrer" };
  if (path[0] === "blog") {
    const blog = await loadBlog(store.tenant_id, slug, store.settings.name);
    const article = path.length === 2 ? blog.articles.find(a => a.slug === path[1]) : undefined;
    return blog.settings.enabled && blog.articles.length > 0 && (path.length === 1 || article) ? storeBlogMetadata(slug, store.settings, store.status === "published", article, undefined, blog) : { title: "História não encontrada", robots: { index: false, follow: false } };
  }
  if (path[0] === "produto") {
    const product = path.length === 2 ? findCommerceProduct(await loadProducts(store.tenant_id), path[1]) : undefined;
    return product ? storeProductMetadata(slug, product, store.settings, store.status === "published") : { title: "Produto não encontrado", robots: { index: false, follow: false } };
  }
  if (store.art_library_enabled && ["artes", "campanhas"].includes(path[0])) {
    const parsed = libraryQuerySchema.safeParse(path[1] ? { campaign: path[1] } : {});
    if (parsed.success) {
      const library = await loadLibrary(store.tenant_id, path[1]);
      const campaign = library.campaigns.find(c => c.slug === path[1]);
      const title = `${campaign?.name ?? (path[0] === "campanhas" ? "Campanhas e inspirações" : "Artes prontas para personalizar")} | ${store.settings.name}`;
      const description = campaign?.description || "Escolha uma arte, personalize seu produto e aprove o enquadramento antes de comprar.";
      return { ...metadata, title: { absolute: title }, description, robots: { index: store.status === "published", follow: true }, openGraph: { ...metadata.openGraph, title, description, ...(campaign?.cover_url ? { images: [{ url: campaign.cover_url, alt: campaign.name }] } : {}) }, twitter: { ...metadata.twitter, title, description } };
    }
  }
  return metadata;
}
export default async function StorePage({ params, searchParams }: Props) {
  const { slug, path = [] } = await params;
  const store = await loadStore(slug, true);
  if (!store) notFound();
  const customDomain = commerceHostSlug((await headers()).get("host")) === slug;
  if (path[0] === "n") {
    if (path.length !== 2) notFound();
    const page = await publicNfcProject(store, path[1]);
    if (!page) notFound();
    const base = customDomain ? "" : `/loja/${slug}`, api = `/api/store/${slug}/nfc/public/${page.code}`;
    return <main className={nfcStyles.public}><header className={nfcStyles.publicBrand}><a href={commerceStoreUrl(slug)}>{store.settings.name}</a><span>Página digital</span></header>{page.testExpiresAt ? <p className={`${nfcStyles.notice} mx-auto mb-4 max-w-[500px]`}>Página de teste · disponível até {new Date(page.testExpiresAt).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}. Não é uma ativação definitiva.</p> : null}<NfcPageView document={page.document} imageUrl={page.document.imageId ? `${api}/image` : undefined} contactUrl={page.document.template === "card" ? `${api}/contact` : undefined}/><footer>Conteúdo publicado pelo cliente. <a href={`mailto:${store.settings.contactEmail}`}>Falar com a loja</a> · <a href={`${base}/nfc`}>Meu NFC</a></footer></main>;
  }
  if (path[0] === "nfc" && (!store.settings.nfcEnabled || store.nfc_entitled === false || !(path.length === 1 || path.length === 2 && path[1] === "meus"))) notFound();
  const legacy = storeLegacyDestination(slug, path);
  if (legacy) {
    const products = ["product", "category"].includes(legacy.kind) ? await loadProducts(store.tenant_id) : [];
    const needsLibrary = legacy.kind === "campaign" || legacy.kind === "page" && legacy.reference === "campanhas";
    const library = needsLibrary && store.art_library_enabled && store.status === "published"
      ? await loadLibrary(store.tenant_id, legacy.kind === "campaign" ? legacy.reference : undefined)
      : undefined;
    if (!storeLegacyTargetAvailable(legacy, { products, campaigns: library?.campaigns ?? [] })) notFound();
    const primaryHost = commercePrimaryHost(slug);
    permanentRedirect(storeLegacyRedirectUrl(primaryHost ? `https://${primaryHost}` : `/loja/${slug}`, legacy, await searchParams ?? {}));
  }
  const blog = await loadBlog(store.tenant_id, slug, store.settings.name);
  const hasBlog = blog.settings.enabled && blog.articles.length > 0;
  const blogArticle = path.length === 2 && path[0] === "blog" ? blog.articles.find(a => a.slug === path[1]) : undefined;
  const blogPath = hasBlog && path[0] === "blog" && (path.length === 1 || Boolean(blogArticle));
  const institutional = storeInstitutionalPage(slug, path, store.settings) ?? (path.length === 1 && path[0] === "condicoes" ? purchaseConditionsPage(slug, store.settings) : undefined);
  const libraryPath = Boolean(store.art_library_enabled) && store.status === "published" && ((path.length === 1 && ["artes", "campanhas"].includes(path[0])) || (path.length === 2 && path[0] === "campanhas" && libraryQuerySchema.safeParse({ campaign: path[1] }).success));
  const supported = blogPath || libraryPath || Boolean(institutional) || path[0] === "nfc" && Boolean(store.settings.nfcEnabled) ||
    path.length === 0 ||
    (path.length === 1 &&
      [
        "catalogo",
        "carrinho",
        "conta",
        "checkout",
        "orcamento",
        "orcamentos",
        "pedidos",
        "condicoes",
      ].includes(path[0])) ||
    (path.length === 2 && ["produto", "categoria", "pedidos", "orcamentos"].includes(path[0])) ||
    (path.length === 2 && path[0] === "proposta" && /^[A-Za-z0-9_-]{20,200}$/.test(path[1]));
  if (!supported) notFound();
  const library = libraryPath ? await loadLibrary(store.tenant_id, path[1]) : undefined;
  if (libraryPath && path[1] && !library?.campaigns.some(c => c.slug === path[1])) notFound();
  const products = await loadProducts(store.tenant_id);
  const product = path[0] === "produto" ? findCommerceProduct(products, path[1]) : undefined;
  const query = await searchParams ?? {};
  if (path[0] === "categoria" && !products.some(product => product.category === path[1])) notFound();
  if (path[0] === "catalogo" && typeof query.categoria === "string" && !query.q && products.some(product => product.category === query.categoria)) {
    const remaining = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) if (key !== "categoria" && value !== undefined) for (const part of Array.isArray(value) ? value : [value]) remaining.append(key, part);
    permanentRedirect(`${commerceCategoryPath(customDomain ? "" : `/loja/${slug}`, query.categoria)}${remaining.size ? `?${remaining}` : ""}`);
  }
  if (path[0] === "produto") {
    if (!product) notFound();
    if (product.slug && path[1] !== product.slug) permanentRedirect(productRedirectUrl(customDomain ? "" : `/loja/${slug}`, product, query));
  }
  return (
    <>
    {path.length === 0 && store.status === "published" ? <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeStructuredData(storeIdentityStructuredData(slug, store.settings)) }} /> : null}
    {product && store.status === "published" ? <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeStructuredData(storeProductStructuredData(slug, product, store.settings, undefined, typeof query.quantidade === "string" ? query.quantidade : undefined)) }} /> : null}
    {store.status === "published" && ["categoria", "catalogo"].includes(path[0]) && !query.q && !query.categoria ? <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeStructuredData(storeCatalogStructuredData(slug, store.settings, path[0] === "categoria" ? products.filter(product => product.category === path[1]) : products, path[0] === "categoria" ? path[1] : undefined)) }} /> : null}
    <Storefront
      analytics={store.payment_environment === "test" || path[0] === "proposta" ? undefined : publicAnalyticsSettings(store.analytics_settings)}
      slug={slug}
      settings={publicNfcSettings({ ...store.settings, nfcEnabled: store.settings.nfcEnabled && store.nfc_entitled !== false })}
      products={products}
      libraryEnabled={Boolean(store.art_library_enabled) && store.status === "published"}
      libraryInitial={library}
      path={path}
      paused={store.status !== "published"}
      basePath={customDomain ? "" : undefined}
      blogEnabled={hasBlog}
      blogTitle={blog.settings.title}
      blogArticles={hasBlog ? blog.articles.map(blogCard) : []}
      editorial={path.length === 0 && hasBlog ? <StoreBlogTeaser base={customDomain ? "" : `/loja/${slug}`} blog={blog}/> : undefined}
      institutionalLinks={storeInstitutionalPages(slug, store.settings).map(({ slug, title }) => ({ slug, title }))}
    >
      {blogPath ? <>
        {store.status === "published" ? <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeStructuredData(storeBlogStructuredData(slug, store.settings, blogArticle, undefined, blog)) }} /> : null}
        <StoreBlog base={customDomain ? "" : `/loja/${slug}`} article={blogArticle} products={products} blog={blog} name={store.settings.name} slug={slug}/>
      </> : institutional ? <>
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeStructuredData(institutionalStructuredData(slug, institutional.slug, store.settings)) }} />
        <StoreInstitutionalPage slug={slug} page={institutional} settings={publicNfcSettings({ ...store.settings, nfcEnabled: store.settings.nfcEnabled && store.nfc_entitled !== false })} basePath={customDomain ? "" : undefined} featuredProduct={products.find(product => Boolean(product.imageUrl))} />
      </> : null}
    </Storefront>
    </>
  );
}
