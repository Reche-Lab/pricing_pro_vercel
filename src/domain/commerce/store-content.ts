import type { StoreSettings } from "./schemas";

export const commerceCategoryPath = (base: string, category: string) => `${base}/categoria/${encodeURIComponent(category)}`;
export const commerceCategoryNames = (products: readonly { category?: string }[]) => [...new Set(products.map(product => product.category).filter((name): name is string => Boolean(name?.trim())))];
export function commerceProductHeading(product: { name: string; personalized: boolean }) {
  return product.personalized && !/personalizad[oa]s?/i.test(product.name) ? `${product.name} personalizado` : product.name;
}
export function storeHomeContent(slug: string, settings: StoreSettings) {
  const groundShop = slug === "ground-shop";
  return {
    heading: settings.seo?.homeHeading || (groundShop ? "Bottons e brindes personalizados" : settings.name),
    description: settings.seo?.homeDescription || (groundShop ? "Bottons e brindes para empresas, eventos e campanhas. Envie sua arte, monte um orçamento e compare descontos por quantidade." : settings.description),
    catalogHeading: settings.seo?.catalogHeading || (groundShop ? "Produtos personalizados para empresas e eventos" : "Catálogo de produtos"),
    catalogDescription: settings.seo?.catalogDescription || (groundShop ? "Encontre bottons, ímãs, chaveiros, espelhos e abridores personalizados. Escolha o tamanho, compare quantidades e artes e monte um orçamento antes de comprar. Os descontos variam conforme o produto e a quantidade." : "Explore os produtos, confira as opções e consulte as condições de compra antes de escolher."),
  };
}
export function storeCategoryContent(slug: string, category: string) {
  const key = category.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const groundShop = slug === "ground-shop";
  const known: Record<string, [string, string]> = {
    botton: ["Bottons personalizados", "Bottons personalizados para empresas, eventos e campanhas. Compare os tamanhos disponíveis, distribua sua quantidade por arte e confira os descontos progressivos. Também conhecidos como botons ou broches personalizados."],
    chaveiro: ["Chaveiros personalizados", "Chaveiros personalizados para brindes corporativos, eventos e lembranças. Confira os modelos disponíveis, inclusive as opções de uma ou duas faces, e escolha como preparar sua arte."],
    espelho: ["Espelhos personalizados", "Espelhos de bolso personalizados para casamentos, eventos e ações de marca. Compare as quantidades, envie sua arte e confira as opções de preparação antes de comprar."],
    ima: ["Ímãs personalizados", "Ímãs personalizados para lembranças, campanhas e divulgação de marcas. Escolha a quantidade e a arte de cada grupo e consulte as condições do produto."],
    abridor: ["Abridores de garrafa personalizados", "Abridores de garrafa personalizados para presentes, eventos e brindes de marca. Confira as opções do catálogo, personalize sua arte e compare os descontos por quantidade."],
  };
  const aliases: Record<string, string> = { bottons: "botton", botons: "botton", chaveiros: "chaveiro", espelhos: "espelho", imas: "ima", abridores: "abridor" };
  const copy = groundShop ? known[aliases[key] ?? key] : undefined;
  return { heading: copy?.[0] ?? category, description: copy?.[1] ?? `Conheça os produtos da categoria ${category}. Compare modelos, quantidades e condições de compra no catálogo.` };
}
