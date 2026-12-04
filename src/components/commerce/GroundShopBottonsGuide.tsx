/* eslint-disable @next/next/no-img-element */
import React from "react";
import Link from "next/link";
import { ArrowRight, FileText, ImagePlus, Ruler, Truck } from "lucide-react";
import type { publicCommerceProduct } from "@/repositories/commerce";
import type { StoreSettings } from "@/domain/commerce/schemas";
import { groundShopBotton, groundShopBottonSizes } from "@/domain/commerce/ground-shop-bottons";
import { commerceProductPath } from "@/domain/commerce/product-urls";
import { commerceProductHeading } from "@/domain/commerce/store-content";
import type { BlogCard } from "@/domain/commerce/blog";
import styles from "./ground-shop-bottons.module.css";

export function GroundShopBottonsGuide({ slug, category, products, settings, base, preview = false, blogEnabled = false, blogArticles = [] }: {
  slug: string; category?: string; products: ReturnType<typeof publicCommerceProduct>[]; settings: StoreSettings;
  base: string; preview?: boolean; blogEnabled?: boolean; blogArticles?: BlogCard[];
}) {
  if (slug !== "ground-shop" || !/^(botton|bottons|botons)$/i.test(category ?? "")) return null;
  const models = groundShopBottonSizes.flatMap(size => {
    const product = products.find(product => product.category === category && groundShopBotton(slug, product)?.slug === size.slug);
    return product ? [{ product, size }] : [];
  });
  if (!models.length) return null;
  const minimum = Math.min(...models.map(({ product }) => product.minQuantity));
  const team = models.some(({ product }) => product.artworkOptions?.allowTeamPreparation);
  const delivery = settings.carrierEnabled || settings.deliveryEnabled;
  const reading = blogEnabled ? blogArticles.filter(article => ["botton-25-35-45-55-mm-como-escolher", "bottons-eventos-corporativos-summits"].includes(article.slug)) : [];
  return <section className={styles.guide} aria-labelledby="bottons-guide-title" data-bottons-guide>
    <header className={styles.heading}><p className={styles.eyebrow}><Ruler size={16} aria-hidden="true"/>Encontre o tamanho da sua ideia</p><h2 id="bottons-guide-title">Qual botton combina com a sua arte?</h2><p>Um símbolo discreto, a marca de um evento ou uma mensagem de campanha: o tamanho muda o espaço para contar sua ideia. Compare os modelos disponíveis e confira sua arte no tamanho final.</p></header>
    <ul className={styles.sizes}>{models.map(({ product, size }) => <li key={product.id}>
      <Link className={styles.model} href={commerceProductPath(base, product)}>
        {product.imageUrl ? <img src={product.imageUrl} alt={`Modelo de botton personalizado ${size.size} do catálogo`} width={80} height={80} loading="lazy"/> : <Ruler size={32} aria-hidden="true"/>}
        <div><span className={styles.measure}>{size.size} <small>· {size.diameterMm} mm</small></span><h3>{commerceProductHeading(product, slug)}</h3><span className={styles.label}>{size.label}</span></div>
        <p>{size.description}</p><span className={styles.modelLink}>Ver modelo e quantidades<ArrowRight size={16} aria-hidden="true"/></span>
      </Link>
    </li>)}</ul>
    <div className={styles.information}>
      <section><h3><ImagePlus size={20} aria-hidden="true"/>Sua arte, seu contexto</h3><p>Bottons personalizados podem identificar equipes, acompanhar brindes corporativos e marcar encontros, congressos e campanhas. Um logo simples e uma frase longa precisam de espaços diferentes: preserve a leitura antes de escolher o diâmetro.</p><p>Envie sua imagem e confira o enquadramento e as marcações do produto. {team ? `Nos modelos com essa opção, a equipe da ${settings.name} pode fazer os ajustes finais. Se preferir, você pode preparar e aprovar a própria arte na loja.` : "Você pode preparar a imagem e aprovar o enquadramento na própria loja."}</p></section>
      <section><h3><FileText size={20} aria-hidden="true"/>Do primeiro botton ao pedido da empresa</h3><p>Há modelos com compra a partir de <strong>{minimum} {minimum === 1 ? "unidade" : "unidades"}</strong>. As quantidades mínima e máxima de cada opção estão na página do produto.</p><p>Os descontos são progressivos por quantidade; a distribuição entre artes também pode mudar o preço. Compare as condições na simulação do modelo escolhido, sem confundir o preço de uma unidade com o de um pedido maior.</p><p>Precisa apresentar uma proposta? O orçamento em PDF não exige concluir a compra. A versão completa fica na sua conta após a verificação do e-mail e o preenchimento dos dados de faturamento e entrega.</p>{!preview ? <Link className={styles.textLink} href={`${base}/orcamento`}>Solicitar orçamento de bottons<ArrowRight size={16} aria-hidden="true"/></Link> : null}</section>
    </div>
    <section className={styles.delivery}><Truck size={22} aria-hidden="true"/><div><h3>{delivery ? "Consulte a entrega pelo seu CEP" : settings.pickupEnabled ? "Confira as condições de retirada" : "Confirme como receber seu pedido"}</h3><p>{delivery ? "Consulte as opções para o seu CEP na página do produto. A disponibilidade depende do destino e dos serviços habilitados; o frete final considera todo o carrinho. Produção e transporte têm prazos separados." : settings.pickupEnabled ? "A retirada segue o endereço e as condições informados pela loja. Confira a disponibilidade antes de concluir o pedido." : "As condições de entrega ou retirada precisam ser confirmadas com a loja antes da compra."}</p><Link className={styles.textLink} href={`${base}/condicoes`}>Condições da compra<ArrowRight size={15} aria-hidden="true"/></Link></div></section>
    {reading.length ? <nav className={styles.reading} aria-label="Guias para escolher bottons"><span>Antes de decidir</span>{reading.map(article => <Link key={article.slug} href={`${base}/blog/${article.slug}`}>{article.title}<ArrowRight size={15} aria-hidden="true"/></Link>)}</nav> : null}
  </section>;
}
