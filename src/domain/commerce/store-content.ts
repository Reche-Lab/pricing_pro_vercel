import type { StoreSettings } from "./schemas";
import { groundShopBotton } from "./ground-shop-bottons";
import { groundShopMagnet } from "./ground-shop-magnets";

export const commerceCategoryPath = (base: string, category: string) => `${base}/categoria/${encodeURIComponent(category)}`;
export const commerceCategoryNames = (products: readonly { category?: string }[]) => [...new Set(products.map(product => product.category).filter((name): name is string => Boolean(name?.trim())))];
export function commerceProductHeading(product: { name: string; personalized: boolean; slug?: string }, slug?: string) {
  const botton = groundShopBotton(slug, product);
  if (botton) return `Botton personalizado ${botton.size}`;
  const magnet = groundShopMagnet(slug, product);
  if (magnet) return magnet.heading;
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
  const key = category.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
  const groundShop = slug === "ground-shop";
  const known: Record<string, [string, string]> = {
    botton: ["Bottons personalizados", "Sua loja de bottons personalizados para empresas, eventos e campanhas. Compare os tamanhos disponíveis, distribua sua quantidade por arte e confira os descontos progressivos. Também conhecidos como botons ou broches personalizados."],
    chaveiro: ["Chaveiros personalizados", "Chaveiros personalizados para brindes corporativos, eventos e lembranças. Confira os modelos disponíveis, inclusive as opções de uma ou duas faces, e escolha como preparar sua arte."],
    espelho: ["Espelhos personalizados", "Espelhos de bolso personalizados para casamentos, eventos e ações de marca. Compare as quantidades, envie sua arte e confira as opções de preparação antes de comprar."],
    ima: ["Ímãs de geladeira personalizados", "Ímãs de geladeira personalizados com foto, logo ou ilustração para lembranças, campanhas e brindes de empresas. Confira os modelos disponíveis, compare quantidades e envie sua arte ou solicite um orçamento antes de comprar."],
    abridor: ["Abridores de garrafa personalizados", "Abridores de garrafa personalizados para presentes, eventos e brindes de marca. Confira as opções do catálogo, personalize sua arte e compare os descontos por quantidade."],
  };
  const aliases: Record<string, string> = { bottons: "botton", botons: "botton", chaveiros: "chaveiro", espelhos: "espelho", imas: "ima", "ima de geladeira": "ima", "imas de geladeira": "ima", abridores: "abridor" };
  const copy = groundShop ? known[aliases[key] ?? key] : undefined;
  const bottons = groundShop && (aliases[key] ?? key) === "botton";
  return {
    heading: copy?.[0] ?? category,
    title: bottons ? "Bottons personalizados com sua arte" : copy?.[0] ?? category,
    description: bottons ? "Escolha bottons personalizados com sua arte, compare tamanhos e descontos por quantidade. Prepare sua imagem ou solicite um orçamento online na Ground Shop." : copy?.[1] ?? `Conheça os produtos da categoria ${category}. Compare modelos, quantidades e condições de compra no catálogo.`,
    introduction: bottons ? copy![1] : copy?.[1] ?? `Conheça os produtos da categoria ${category}. Compare modelos, quantidades e condições de compra no catálogo.`,
  };
}

export function commerceCategoryLinkLabel(slug: string | undefined, category: string) {
  return slug === "ground-shop" && /^(botton|bottons|botons)$/i.test(category.trim()) ? "Bottons personalizados" : category;
}
