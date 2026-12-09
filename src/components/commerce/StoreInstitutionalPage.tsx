/* eslint-disable @next/next/no-img-element */
import React from "react";
import Link from "next/link";
import { commerceProductPath } from "@/domain/commerce/product-urls";
import { ArrowRight, ArrowUp, Check, ChevronDown, ChevronRight, HeartHandshake, Mail, MapPin, MessageCircle, Phone, ShieldCheck } from "lucide-react";
import type { StoreSettings } from "@/domain/commerce/schemas";
import { INSTITUTIONAL_UPDATED, storeInstitutionalPages, type StoreInstitutionalPage as Page } from "@/domain/commerce/institutional";
import styles from "./institutional.module.css";
import { StoreConditionsPrintButton } from "./StoreConditionsPrintButton";
import { GoogleMapsNotice } from "./GoogleMapsNotice";
import { storePhoneLinks, storeSellerIdentity } from "@/domain/commerce/seller";

export function StoreInstitutionalPage({ slug, page, settings, preview = false, featuredProduct, basePath }: {
  slug: string; page: Page; settings: StoreSettings; preview?: boolean; basePath?: string;
  featuredProduct?: { id: string; slug?: string; name: string; imageUrl: string };
}) {
  const base = preview ? `/commerce/${slug}/preview` : (basePath ?? `/loja/${slug}`);
  const about = page.slug === "quem-somos";
  const updated = page.updatedAt ?? INSTITUTIONAL_UPDATED;
  const related = storeInstitutionalPages(slug, settings).filter(item => item.slug !== page.slug);
  const contactPhone = settings.contactPhone || storeSellerIdentity(slug, settings)?.phone || "";
  const phone = storePhoneLinks(contactPhone);
  const index = <ol>{page.sections.map((section, position) => <li key={section.id}><a href={`#${section.id}`}><span>{String(position + 1).padStart(2, "0")}</span>{section.title}</a></li>)}</ol>;
  return <article className={styles.page} data-purchase-conditions={page.slug === "condicoes" ? "true" : undefined} aria-labelledby="institutional-title" id="inicio-do-conteudo">
    <nav aria-label="Caminho da página" className={styles.breadcrumb}>
      <Link href={base || "/"}>{settings.name}</Link><ChevronRight size={13} aria-hidden="true" /><span aria-current="page">{page.title}</span>
    </nav>
    <header className={styles.heading}>
      <p className={styles.eyebrow}>{about ? <HeartHandshake size={17} aria-hidden="true" /> : <ShieldCheck size={17} aria-hidden="true" />} {about ? "Feito com pessoas. Para pessoas." : "Informação para comprar com confiança"}</p>
      <h1 id="institutional-title">{page.title}</h1>
      <p className={styles.intro}>{page.intro}</p>
      <ul className={styles.highlights}>{page.highlights.map(item => <li key={item}><Check size={15} aria-hidden="true" />{item}</li>)}</ul>
      <div className={styles.documentTools}><p className={styles.updated}>Revisão editorial: <time dateTime={updated}>{new Date(`${updated}T00:00:00Z`).toLocaleDateString("pt-BR", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" })}</time>{page.version ? <span> · Versão {page.version}</span> : null}</p>{page.slug === "condicoes" ? <StoreConditionsPrintButton/> : null}</div>
    </header>
    <div className={styles.layout}>
      <aside className={styles.sidebar}>
        <nav aria-label="Nesta página" className={styles.desktopIndex}><h2>Nesta página</h2>{index}</nav>
        <details className={styles.mobileIndex}><summary>Explorar esta página<ChevronDown size={16} aria-hidden="true" /></summary><nav aria-label="Índice da página">{index}</nav></details>
        <a className={styles.contactShortcut} href={`mailto:${settings.contactEmail}?subject=${encodeURIComponent(page.title)}`}><Mail size={16} aria-hidden="true" />Falar com a equipe<ArrowRight size={14} aria-hidden="true" /></a>
      </aside>
      <div className={styles.content}>
        {about && featuredProduct ? <figure className={styles.productFigure}><Link href={commerceProductPath(base, featuredProduct)}><img src={featuredProduct.imageUrl} alt={featuredProduct.name} width={720} height={480} /></Link><figcaption>Uma ideia. Muitas formas de expressar.<Link href={`${base}/catalogo`}>Explorar criações <ArrowRight size={15} aria-hidden="true" /></Link></figcaption></figure> : null}
        {page.sections.map((section, index) => <section key={section.id} id={section.id} className={styles.section} aria-labelledby={`${section.id}-titulo`}>
          <span className={styles.sectionNumber} aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
          <div><h2 id={`${section.id}-titulo`}>{section.title}</h2>{section.paragraphs.map(paragraph => <p key={paragraph}>{paragraph}</p>)}
            {page.slug === "contato" && section.id === "atendimento" ? <div className={styles.channels}>
              {settings.contactEmail ? <a href={`mailto:${settings.contactEmail}`}><Mail size={22} aria-hidden="true"/><span><strong>Por e-mail</strong><small>{settings.contactEmail}</small></span><ArrowRight size={16} aria-hidden="true"/></a> : null}
              {phone ? <><a href={phone.whatsapp} target="_blank" rel="noopener noreferrer"><MessageCircle size={22} aria-hidden="true"/><span><strong>Pelo WhatsApp</strong><small>{contactPhone}</small></span><ArrowRight size={16} aria-hidden="true"/></a><a href={phone.tel}><Phone size={22} aria-hidden="true"/><span><strong>Por telefone</strong><small>{contactPhone}</small></span><ArrowRight size={16} aria-hidden="true"/></a></> : null}
            </div> : null}
            {section.items ? <ul>{section.items.map(item => <li key={item}>{item}</li>)}</ul> : null}</div>
        </section>)}
        {["avaliacoes-google", "politica-de-privacidade", "termos-de-uso", "condicoes"].includes(page.slug) ? <section className={`${styles.section} ${styles.mapsNotice}`} aria-label="Serviços do Google Maps"><span className={styles.sectionNumber} aria-hidden="true"><MapPin size={18}/></span><div><h2>Avaliações públicas do Google Maps</h2><GoogleMapsNotice/></div></section> : null}
        <section className={styles.questions} aria-labelledby="duvidas-titulo"><h2 id="duvidas-titulo">Dúvidas rápidas</h2>{page.questions.map(item => <details key={item.question}><summary>{item.question}<ChevronDown size={17} aria-hidden="true" /></summary><p>{item.answer}</p></details>)}</section>
        <section className={styles.contact} aria-labelledby="conversar-titulo"><div><h2 id="conversar-titulo">Vamos conversar?</h2><p>Conte com a equipe da {settings.name} para orientar o seu próximo passo.</p></div><a href={`mailto:${settings.contactEmail}?subject=${encodeURIComponent(page.title)}`}><Mail size={17} aria-hidden="true" />{settings.contactEmail}<ArrowRight size={16} aria-hidden="true" /></a></section>
        <a href="#inicio-do-conteudo" className={styles.backTop}><ArrowUp size={15} aria-hidden="true" />Voltar ao início</a>
      </div>
    </div>
    {related.length ? <nav className={styles.related} aria-label="Outras informações da loja"><h2>Continue por aqui</h2><div>{related.map(item => <Link key={item.slug} href={`${base}/${item.slug}`}>{item.title}<ArrowRight size={16} aria-hidden="true" /></Link>)}</div></nav> : null}
  </article>;
}
