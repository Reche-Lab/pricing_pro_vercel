import type { Metadata } from "next";
import type { StoreSettings } from "@/domain/commerce/schemas";
import { INSTITUTIONAL_UPDATED, storeInstitutionalPage } from "@/domain/commerce/institutional";
import { commerceStoreUrl } from "@/domain/commerce/domains";
import { purchaseConditionsPage } from "@/domain/commerce/purchase-conditions";
import { storeBrandMetadata } from "./store-branding";
import { storeHomeContent, storeCategoryContent, commerceCategoryPath, commerceProductHeading } from "@/domain/commerce/store-content";
import { commerceProductPath } from "@/domain/commerce/product-urls";
import { commerceReturnPolicyStructuredData } from "@/domain/commerce/return-policy";
import { sellerStructuredData } from "@/domain/commerce/seller";

export function commerceSiteOrigin(appUrl = process.env.APP_URL || "https://liaflow-calcula.vercel.app") {
  const url = new URL(appUrl);
  if (!["https:", "http:"].includes(url.protocol)) throw new Error("APP_URL deve utilizar HTTP ou HTTPS.");
  return url.origin;
}

export function storePageMetadata(slug: string, path: string[], settings: StoreSettings, published: boolean, origin = commerceSiteOrigin()): Metadata {
  const page = storeInstitutionalPage(slug, path, settings) ?? (path.length === 1 && path[0] === "condicoes" ? purchaseConditionsPage(slug, settings) : undefined);
  const url = `${commerceStoreUrl(slug, origin)}${path.length ? `/${path.map(encodeURIComponent).join("/")}` : ""}`;
  const home = storeHomeContent(slug, settings);
  const heading = path.length === 0 ? home.heading : path[0] === "catalogo" ? home.catalogHeading : settings.name;
  const title = page ? `${page.title} | ${settings.name}` : heading === settings.name ? settings.name : `${heading} | ${settings.name}`;
  const description = page?.description ?? (path.length === 0 ? home.description : path[0] === "catalogo" ? home.catalogDescription : settings.description);
  const image = settings.bannerUrl || settings.logoUrl;
  const images = image ? [{ url: image, alt: settings.name }] : [];
  const index = published && (path.length === 0 || path[0] === "produto" || path[0] === "catalogo" || Boolean(page));
  return {
    ...storeBrandMetadata(slug, settings, origin),
    title: { absolute: title }, description,
    applicationName: settings.name,
    authors: [{ name: settings.name }], creator: settings.name, publisher: settings.name,
    keywords: page ? [settings.name, page.title, "produtos personalizados", "bottons personalizados"] : undefined,
    alternates: { canonical: url },
    openGraph: { type: "website", locale: "pt_BR", siteName: settings.name, title, description, url, images },
    twitter: { card: image ? "summary_large_image" : "summary", title, description, images: images.map(item => item.url) },
    robots: { index, follow: true },
  };
}

export function storeCategoryMetadata(slug: string, category: string, settings: StoreSettings, published: boolean, origin = commerceSiteOrigin()): Metadata {
  const base = storePageMetadata(slug, ["catalogo"], settings, published, origin), copy = storeCategoryContent(slug, category);
  const url = commerceCategoryPath(commerceStoreUrl(slug, origin), category), title = `${copy.title} | ${settings.name}`;
  return { ...base, title: { absolute: title }, description: copy.description, alternates: { canonical: url },
    openGraph: { ...base.openGraph, title, description: copy.description, url }, twitter: { ...base.twitter, title, description: copy.description } };
}

export function storeCatalogStructuredData(slug: string, settings: StoreSettings, products: readonly { id: string; slug?: string; name: string; personalized: boolean }[], category?: string, origin = commerceSiteOrigin()) {
  const base = commerceStoreUrl(slug, origin), url = category ? commerceCategoryPath(base, category) : `${base}/catalogo`;
  const home = storeHomeContent(slug, settings);
  const copy = category ? storeCategoryContent(slug, category) : { heading: home.catalogHeading, description: home.catalogDescription };
  return { "@context": "https://schema.org", "@graph": [
    { "@type": "CollectionPage", "@id": `${url}#webpage`, url, name: copy.heading, description: copy.description, inLanguage: "pt-BR", mainEntity: { "@id": `${url}#products` } },
    { "@type": "ItemList", "@id": `${url}#products`, numberOfItems: products.length, itemListElement: products.slice(0, 12).map((product, index) => ({ "@type": "ListItem", position: index + 1, name: commerceProductHeading(product, slug), url: commerceProductPath(base, product) })) },
    { "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: settings.name, item: base }, { "@type": "ListItem", position: 2, name: "Produtos", item: `${base}/catalogo` }, ...(category ? [{ "@type": "ListItem", position: 3, name: copy.heading, item: url }] : [])] },
  ] };
}

export function institutionalStructuredData(slug: string, pageSlug: string, settings: StoreSettings, origin = commerceSiteOrigin()) {
  const page = storeInstitutionalPage(slug, [pageSlug], settings) ?? (pageSlug === "condicoes" ? purchaseConditionsPage(slug, settings) : undefined);
  if (!page) return null;
  const base = commerceStoreUrl(slug, origin);
  const url = `${base}/${page.slug}`;
  const returnPolicy = commerceReturnPolicyStructuredData(settings.returnPolicy, base);
  return {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "Organization", "@id": `${base}#organization`, name: settings.name, url: base, email: settings.contactEmail, ...sellerStructuredData(slug, settings), ...(settings.contactPhone ? { telephone: settings.contactPhone } : {}), ...(settings.logoUrl ? { logo: settings.logoUrl } : {}), ...(returnPolicy ? { hasMerchantReturnPolicy: returnPolicy } : {}) },
      { "@type": page.slug === "quem-somos" ? "AboutPage" : page.slug === "contato" ? "ContactPage" : "WebPage", "@id": `${url}#webpage`, url, name: `${page.title} | ${settings.name}`, description: page.description,
        inLanguage: "pt-BR", dateModified: page.updatedAt ?? INSTITUTIONAL_UPDATED,
        about: { "@id": `${base}#organization` }, publisher: { "@id": `${base}#organization` },
        breadcrumb: { "@id": `${url}#breadcrumb` }, isPartOf: { "@type": "WebSite", "@id": `${base}#website`, url: base, name: settings.name } },
      { "@type": "BreadcrumbList", "@id": `${url}#breadcrumb`, itemListElement: [
        { "@type": "ListItem", position: 1, name: settings.name, item: base },
        { "@type": "ListItem", position: 2, name: page.title, item: url }
      ] }
    ]
  };
}

export function serializeStructuredData(value: unknown) {
  return JSON.stringify(value).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}

export function storeIdentityStructuredData(slug: string, settings: StoreSettings, origin = commerceSiteOrigin()) {
  const base = commerceStoreUrl(slug, origin);
  const returnPolicy = commerceReturnPolicyStructuredData(settings.returnPolicy, base);
  return { "@context": "https://schema.org", "@graph": [
    { "@type": "Organization", "@id": `${base}#organization`, name: settings.name, url: base, email: settings.contactEmail,
      ...sellerStructuredData(slug, settings),
      ...(settings.contactPhone ? { telephone: settings.contactPhone } : {}), ...(settings.logoUrl ? { logo: settings.logoUrl } : {}), ...(returnPolicy ? { hasMerchantReturnPolicy: returnPolicy } : {}) },
    { "@type": "WebSite", "@id": `${base}#website`, url: base, name: settings.name, inLanguage: "pt-BR", publisher: { "@id": `${base}#organization` } },
  ] };
}
