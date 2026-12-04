"use client";
/* eslint-disable @next/next/no-img-element */
import React, { useEffect, useId, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { commerceProductPath } from "@/domain/commerce/product-urls";
import { commerceCategoryPath, commerceCategoryLinkLabel, storeHomeContent } from "@/domain/commerce/store-content";
import {
  ArrowLeft,
  ArrowRight,
  BadgePercent,
  CheckCheck,
  Layers3,
  Paintbrush,
  Store,
} from "lucide-react";
import type { publicCommerceProduct } from "@/repositories/commerce";
import type { StoreSettings } from "@/domain/commerce/schemas";
import { storeMoney } from "./store-http";
import styles from "./store.module.css";
import studio from "./studio.module.css";
import { StudioHero } from "./StudioHero";
import { useStoreAnalytics } from "./StoreAnalytics";
import { analyticsCommercePayload } from "@/domain/commerce/analytics";
const StudioPersonalizer = dynamic(() => import("./StudioPersonalizer").then(module => module.StudioPersonalizer), { loading: () => <p role="status" className={studio.demoStatus}>Preparando o estúdio…</p>, ssr: false });
const StoreGoogleReviews = dynamic(() => import("./StoreGoogleReviews").then(module => module.StoreGoogleReviews));
export type StoreProduct = ReturnType<typeof publicCommerceProduct>;

export function StoreProductCard({
  product,
  base,
}: {
  product: StoreProduct;
  base: string;
}) {
  const analytics = useStoreAnalytics();
  const alternate = product.media?.find(media => media.kind === "image" && media.url !== product.imageUrl);
  const best = product.quantityPricing?.bestPrice;
  const discount = best?.discountPercent ?? product.offer.maxDiscountPercent;
  return (
    <Link className={styles.product} href={commerceProductPath(base, product)} data-product-card onClick={() => analytics.track("select_item", analyticsCommercePayload([{ productId: product.id, name: product.name, quantity: 1, totalCents: product.unitCents }]))}>
      <div className={`${styles.productPhoto} ${alternate ? styles.hasAlternate : ""}`} data-product-photo>
        <img
          src={product.imageUrl}
          alt={product.name}
          loading="lazy"
          width={400}
          height={400}
        />
        {alternate ? <img className={styles.alternatePhoto} src={alternate.url} alt="" aria-hidden="true" loading="lazy" width={400} height={400} /> : null}
        {product.personalized ? (
          <span className={styles.productTag}>
            <Paintbrush size={12} /> Personalizável
          </span>
        ) : null}
        <span className={styles.productArrow}>
          <ArrowRight size={18} />
        </span>
      </div>
      <p className={styles.productCategory}>{product.category}</p>
      <h3>{product.name}</h3>
      {product.offer.originalUnitCents > product.unitCents ? <del className={styles.referencePrice} aria-label="Preço de uma unidade">{storeMoney(product.offer.originalUnitCents)}</del> : null}
      <p className={styles.priceLine}>
        {storeMoney(product.unitCents)} <span>/ un.</span>
      </p>
      <p className={styles.muted}>
        em {product.minQuantity}{" "}
        {product.minQuantity === 1 ? "unidade" : "unidades"}
      </p>
      {discount > 0 ? <p className={styles.discountBadge}
        title={`Desconto de ${discount}% em ${best?.quantity ?? product.offer.discountQuantity} unidades${product.personalized ? " com uma arte" : ""}, em relação ao preço de uma unidade.`}>
        <span className={styles.discountHeadline}><BadgePercent size={14} aria-hidden="true"/><span>Até {discount}% de desconto</span></span>
        <small>{best ? `${storeMoney(best.unitCents)}/un. · ` : ""}em {(best?.quantity ?? product.offer.discountQuantity).toLocaleString("pt-BR")} un.{product.personalized ? " · 1 arte" : ""}</small>
      </p> : null}
    </Link>
  );
}

export function ProductCarousel({
  products,
  base,
  title,
  category,
}: {
  products: StoreProduct[];
  base: string;
  title: string;
  category?: string;
}) {
  const rail = useRef<HTMLDivElement>(null);
  const [ends, setEnds] = useState({ start: true, end: true });
  useEffect(() => {
    const node = rail.current;
    if (!node) return;
    const update = () =>
      setEnds({
        start: node.scrollLeft <= 2,
        end: node.scrollLeft + node.clientWidth >= node.scrollWidth - 2,
      });
    update();
    node.addEventListener("scroll", update, { passive: true });
    const observer =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(update) : null;
    observer?.observe(node);
    return () => {
      node.removeEventListener("scroll", update);
      observer?.disconnect();
    };
  }, [products]);
  function move(direction: number) {
    const node = rail.current;
    if (node)
      node.scrollBy({
        left: direction * node.clientWidth * 0.85,
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "instant"
          : "smooth",
      });
  }
  return (
    <section className={styles.collection} aria-label={title}>
      <div className={styles.sectionHeading}>
        <div>
          <p className={styles.eyebrow}>FEITO PARA A SUA IDEIA</p>
          <h2>{title}</h2>
        </div>
        <div className={styles.railActions}>
          <Link
            href={category ? commerceCategoryPath(base, category) : `${base}/catalogo`}
          >
            Ver todos <ArrowRight size={15} />
          </Link>
          <button
            type="button"
            className={styles.iconButton}
            disabled={ends.start}
            title={`Produtos anteriores: ${title}`}
            aria-label={`Produtos anteriores: ${title}`}
            onClick={() => move(-1)}
          >
            <ArrowLeft size={18} />
          </button>
          <button
            type="button"
            className={styles.iconButton}
            disabled={ends.end}
            title={`Próximos produtos: ${title}`}
            aria-label={`Próximos produtos: ${title}`}
            onClick={() => move(1)}
          >
            <ArrowRight size={18} />
          </button>
        </div>
      </div>
      <div
        ref={rail}
        className={styles.productRail}
        tabIndex={0}
        aria-label={`Produtos: ${title}`}
      >
        {products.map((product) => (
          <StoreProductCard key={product.id} product={product} base={base} />
        ))}
      </div>
    </section>
  );
}

export function BannerCarousel({
  settings,
  base,
  secondary = false,
  heading,
}: {
  settings: StoreSettings;
  base: string;
  secondary?: boolean;
  heading?: string;
}) {
  const Heading = secondary ? "h2" : "h1";
  const slides = settings.banners?.length
    ? settings.banners
    : settings.bannerUrl
      ? [
          {
            id: "cover",
            imageUrl: settings.bannerUrl,
            mobileImageUrl: "",
            showText: true,
            title: "",
            description: settings.description,
            buttonLabel: "Escolher meus produtos",
            category: "",
          },
        ]
      : [];
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [interacting, setInteracting] = useState(false);
  const [visible, setVisible] = useState(true);
  const allowAutoplay = !(settings.experience?.style === "studio" && settings.experience.motion === false);
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    if (!window.matchMedia) return;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setPlaying(allowAutoplay && !motion.matches);
    const visibility = () => setVisible(!document.hidden);
    update();
    visibility();
    motion.addEventListener("change", update);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      motion.removeEventListener("change", update);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [allowAutoplay]);
  useEffect(() => {
    if (!playing || interacting || !visible || slides.length < 2) return;
    const timer = setInterval(
      () => setIndex((old) => (old + 1) % slides.length),
      6500,
    );
    return () => clearInterval(timer);
  }, [playing, interacting, visible, slides.length]);
  const current = index % Math.max(slides.length, 1);
  function move(direction: number) {
    setPlaying(false);
    setIndex((old) => (old + direction + slides.length) % slides.length);
  }
  if (!slides.length)
    return (
      <section className={styles.homeIntro}>
        <p className={styles.eyebrow}>IDEIAS QUE GANHAM FORMA</p>
        <Heading>{heading || settings.name}</Heading>
        <p>{settings.description}</p>
        <Link className={styles.primary} href={`${base}/catalogo`}>
          Explorar produtos <ArrowRight size={18} />
        </Link>
      </section>
    );
  return (
    <section
      className={`${styles.hero} ${slides[current].showText === false ? styles.imageOnlyHero : ""}`}
      aria-label="Destaques da loja"
      aria-roledescription="carrossel"
      onMouseEnter={() => setInteracting(true)}
      onMouseLeave={() => setInteracting(false)}
      onFocusCapture={() => setInteracting(true)}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget))
          setInteracting(false);
      }}
      onTouchStart={(event) => {
        setPlaying(false);
        const touch = event.touches[0];
        touchStart.current = { x: touch.clientX, y: touch.clientY };
      }}
      onTouchEnd={(event) => {
        const from = touchStart.current;
        const to = event.changedTouches[0];
        if (
          from &&
          Math.abs(to.clientX - from.x) > 50 &&
          Math.abs(to.clientY - from.y) < 60
        )
          move(to.clientX < from.x ? 1 : -1);
        touchStart.current = null;
      }}
    >
      {slides.map((slide, i) => (
        <picture
          key={slide.id}
          className={styles.heroPicture}
          hidden={i !== current}
        >
          {slide.mobileImageUrl ? (
            <source media="(max-width: 600px)" srcSet={slide.mobileImageUrl} />
          ) : null}
          <img
            src={slide.imageUrl}
            alt={slide.title || `Produtos de ${settings.name}`}
            loading={i === 0 ? "eager" : "lazy"}
            fetchPriority={i === 0 ? "high" : "auto"}
          />
        </picture>
      ))}
      {slides[current].showText === false ? (
        <>
          <Heading className="sr-only">{heading || settings.name}</Heading>
          <Link
            className={styles.bannerImageLink}
            aria-label={
              slides[current].buttonLabel ||
              slides[current].title ||
              "Conhecer produtos"
            }
            href={`${base}/catalogo${slides[current].category ? `?categoria=${encodeURIComponent(slides[current].category)}` : ""}`}
          />
        </>
      ) : (
        <div className={styles.heroText}>
          <p className={styles.eyebrow}>SUA IDEIA. SEU ESTILO.</p>
          <Heading>{heading || settings.name}</Heading>
          <div
            className={styles.heroCopy}
            aria-live={playing ? "off" : "polite"}
          >
            {slides[current].title ? <h2>{slides[current].title}</h2> : null}
            <p>{slides[current].description || settings.description}</p>
          </div>
          <Link
            className={styles.heroCta}
            href={`${base}/catalogo${slides[current].category ? `?categoria=${encodeURIComponent(slides[current].category)}` : ""}`}
          >
            {slides[current].buttonLabel || "Conhecer produtos"}
            <ArrowRight size={18} />
          </Link>
        </div>
      )}
      {slides.length > 1 ? (
        <div className={styles.bannerControls}>
          <div className={styles.bannerDots}>
            {slides.map((slide, i) => (
              <button
                type="button"
                key={slide.id}
                onClick={() => { setPlaying(false); setIndex(i); }}
                aria-label={`Mostrar banner ${i + 1}`}
                aria-pressed={current === i}
              >
                <span />
              </button>
            ))}
          </div>
          <button
            type="button"
            title="Banner anterior"
            aria-label="Banner anterior"
            onClick={() => move(-1)}
          >
            <ArrowLeft size={18} />
          </button>
          <button
            type="button"
            title="Próximo banner"
            aria-label="Próximo banner"
            onClick={() => move(1)}
          >
            <ArrowRight size={18} />
          </button>
        </div>
      ) : null}
    </section>
  );
}

export function StoreHome({
  settings,
  products,
  base,
  preview = false,
  quoting = false,
  slug,
  libraryEnabled = false,
  openStudio = false,
}: {
  settings: StoreSettings;
  products: StoreProduct[];
  base: string;
  preview?: boolean;
  quoting?: boolean;
  slug: string;
  libraryEnabled?: boolean;
  openStudio?: boolean;
}) {
  const [demoOpen, setDemoOpen] = useState(openStudio);
  const demoId = useId();
  const demoRef = useRef<HTMLElement>(null);
  const isStudio = settings.experience?.style === "studio";
  const demoProducts = products.filter(product => product.personalized && product.geometry && (product.artworkOptions?.mockup || product.artworkOptions?.doubleSided));
  function openDemo() {
    setDemoOpen(true);
    demoRef.current?.focus({ preventScroll: true });
    demoRef.current?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth", block: "start" });
  }
  useEffect(() => { if (openStudio) setDemoOpen(true); }, [openStudio]);
  const categories = [...new Set(products.map((p) => p.category))];
  const personalized = products.some((p) => p.personalized);
  const content = storeHomeContent(slug, settings);
  return (
    <>
      {isStudio ? <StudioHero settings={settings} products={products} base={base} heading={content.heading} description={content.description} preview={preview} quoting={quoting} onOpenPreview={demoProducts.length ? openDemo : undefined}/> : <BannerCarousel settings={settings} base={base} heading={content.heading === settings.name ? settings.name : `${settings.name}: ${content.heading}`} />}
      <div className={styles.homeContent}>
        {categories.length ? (
          <section className={styles.categorySection} aria-label="Coleções">
            <div className={styles.sectionHeading}><h2>Explore por categoria</h2></div>
            <div className={styles.categoryRail}>
              {categories.map(category => (
                <Link key={category} href={commerceCategoryPath(base, category)}>
                  <img src={products.find(product => product.category === category)!.imageUrl} alt="" loading="lazy" width={140} height={140} />
                  <span>{commerceCategoryLinkLabel(slug, category)}</span>
                </Link>
              ))}
            </div>
          </section>
        ) : null}
        {products.length ? (
          <ProductCarousel products={products} base={base} title="Encontre o seu próximo favorito" />
        ) : (
          <section className={styles.collection}><h2>Novidades em breve</h2><p className={styles.muted}>Estamos preparando os produtos desta loja.</p></section>
        )}
        {categories.length > 1 ? <ProductCarousel products={products.filter(product => product.category === categories[0])} base={base} title={categories[0]} category={categories[0]} /> : null}
      </div>
      {isStudio && demoProducts.length ? <section ref={demoRef} tabIndex={-1} className={studio.demo} aria-label="Experimente sua ideia" id={demoId}>{demoOpen ? <StudioPersonalizer key={`${slug}:${preview}`} products={demoProducts} base={base} slug={slug} preview={preview} libraryEnabled={libraryEnabled} autoDemo/> : <div className={studio.demoPrompt}><div><h2>Da sua ideia ao produto.</h2><p>Crie sua arte com imagem, mensagem e cores.</p></div><button type="button" className={studio.primary} aria-expanded={false} aria-controls={demoId} onClick={openDemo}>Experimentar minha ideia<ArrowRight size={17}/></button></div>}</section> : null}
      {isStudio && (settings.banners?.length || settings.bannerUrl) ? <section className={studio.campaigns} aria-label="Campanhas da loja"><h2>Inspire-se nas nossas campanhas</h2><BannerCarousel settings={settings} base={base} secondary/></section> : null}
      <StoreGoogleReviews key={`${slug}:${preview}`} slug={slug} preview={preview} base={base}/>
      {personalized ? (
        <div className={styles.benefits}>
          <div>
            <Paintbrush size={22} />
            <span>
              <strong>Do seu jeito</strong>
              <small>Envie sua própria arte</small>
            </span>
          </div>
          <div>
            <Layers3 size={22} />
            <span>
              <strong>Uma ideia ou várias</strong>
              <small>Combine quantidades e artes</small>
            </span>
          </div>
          <div>
            <CheckCheck size={22} />
            <span>
              <strong>Você aprova primeiro</strong>
              <small>{isStudio ? "Aprovação antes da produção" : "Confira a arte antes de comprar"}</small>
            </span>
          </div>
          {settings.pickupEnabled ? (
            <div>
              <Store size={22} />
              <span>
                <strong>Retire com a gente</strong>
                <small>Retirada disponível no checkout</small>
              </span>
            </div>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
