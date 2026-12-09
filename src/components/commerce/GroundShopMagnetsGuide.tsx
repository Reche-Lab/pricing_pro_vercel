/* eslint-disable @next/next/no-img-element */
import React from "react";
import Link from "next/link";
import { ArrowRight, ChevronDown, ImagePlus, Magnet } from "lucide-react";
import type { publicCommerceProduct } from "@/repositories/commerce";
import type { StoreSettings } from "@/domain/commerce/schemas";
import type { BlogCard } from "@/domain/commerce/blog";
import { groundShopMagnet, groundShopMagnetCategory } from "@/domain/commerce/ground-shop-magnets";
import { commerceProductPath } from "@/domain/commerce/product-urls";
import styles from "./ground-shop-magnets.module.css";

export function GroundShopMagnetsGuide({ slug, category, products, settings, base, preview = false, blogEnabled = false, blogArticles = [] }: {
  slug: string; category: string; products: ReturnType<typeof publicCommerceProduct>[]; settings: StoreSettings;
  base: string; preview?: boolean; blogEnabled?: boolean; blogArticles?: BlogCard[];
}) {
  if (!groundShopMagnetCategory(slug, category)) return null;
  const models = products.flatMap(product => {
    const model = product.category === category ? groundShopMagnet(slug, product) : undefined;
    return model ? [{ product, model }] : [];
  });
  if (!models.length) return null;
  const team = models.some(({ product }) => product.artworkOptions?.allowTeamPreparation);
  const reading = blogEnabled ? blogArticles.filter(article => ["imas-geladeira-personalizados-ideias", "campanhas-conscientizacao-brindes-com-proposito"].includes(article.slug)) : [];
  return <section className={styles.guide} aria-labelledby="magnets-guide-title" data-magnets-guide>
    <header className={styles.heading}><span className={styles.eyebrow}><Magnet size={16} aria-hidden="true"/>Uma lembrança que fica por perto</span><h2 id="magnets-guide-title">Sua foto ou sua marca em um ímã de geladeira</h2><p>Uma lembrança de um encontro, uma identidade de campanha ou um presente com uma foto especial. Escolha primeiro o modelo; depois, prepare uma arte que continue legível no tamanho real.</p></header>
    <div className={styles.layout}>
      <ul className={styles.models}>{models.map(({ product, model }) => <li key={product.id}><Link className={styles.model} href={commerceProductPath(base, product)}>
        {product.imageUrl ? <img src={product.imageUrl} alt={`Ímã de geladeira redondo ${model.size} do catálogo`} width={112} height={112} loading="lazy"/> : <Magnet size={40} aria-hidden="true"/>}
        <div><span className={styles.measure}>{model.size} <small>· {model.diameterMm} mm</small></span><h3>{model.heading}</h3><p>Consulte a quantidade mínima de {product.minQuantity} {product.minQuantity === 1 ? "unidade" : "unidades"} e simule seu pedido.</p></div>
        <span className={styles.modelLink}>Ver modelo e quantidades<ArrowRight size={16} aria-hidden="true"/></span>
      </Link></li>)}</ul>
      <section className={styles.uses}><ImagePlus size={22} aria-hidden="true"/><h3>Da lembrança pessoal ao brinde da empresa</h3><p>Para festas e casamentos, uma foto ou uma ilustração pode guardar o significado da data. Para empresas e eventos, um logo legível e uma mensagem curta ajudam a reconhecer a marca sem transformar o ímã em um folheto.</p><p>Compare quantidades antes de comprar. A distribuição entre artes pode alterar o preço; os valores e os descontos disponíveis são os apresentados na página de cada produto.</p></section>
    </div>
    <div className={styles.questions}>
      <details><summary>Como preparar a foto ou o logo?<ChevronDown size={17} aria-hidden="true"/></summary><p>Reserve a área de segurança para textos, rostos e detalhes importantes. Continue o fundo até o corte, respeitando o guia do produto. O tamanho nominal do ímã não substitui as medidas de segurança, sangria e corte.</p><p>{team ? `Você pode enviar a imagem para a equipe da ${settings.name} fazer os ajustes finais nos modelos com essa opção, ou preparar e aprovar a arte na loja.` : "Prepare a imagem e confira o enquadramento antes de aprovar a arte na loja."}</p></details>
      <details><summary>Posso pedir um orçamento antes de comprar?<ChevronDown size={17} aria-hidden="true"/></summary><p>Sim. Selecione os produtos e quantidades, valide seu e-mail e informe os dados de faturamento e recebimento. O orçamento completo fica na sua conta e pode ser baixado em PDF, sem obrigação de compra.</p></details>
      <details><summary>Como conferir produção e entrega?<ChevronDown size={17} aria-hidden="true"/></summary><p>{settings.carrierEnabled || settings.deliveryEnabled ? "Consulte as opções de entrega pelo CEP na página do produto. O frete final considera todo o carrinho. " : settings.pickupEnabled ? "Confira o endereço e as condições de retirada informados pela loja. " : "Confirme com a loja as condições de recebimento antes de comprar. "}Produção e transporte têm prazos separados. A produção depende da confirmação do pagamento e da liberação das artes.</p></details>
    </div>
    <nav className={styles.links} aria-label="Próximos passos para seus ímãs">{!preview ? <Link href={`${base}/orcamento`}>Solicitar orçamento de ímãs<ArrowRight size={16} aria-hidden="true"/></Link> : null}<Link href={`${base}/condicoes`}>Condições da compra<ArrowRight size={16} aria-hidden="true"/></Link>{reading.map(article => <Link key={article.slug} href={`${base}/blog/${article.slug}`}>{article.title}<ArrowRight size={16} aria-hidden="true"/></Link>)}</nav>
  </section>;
}
