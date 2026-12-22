"use client";
/* eslint-disable @next/next/no-img-element */
import React, {
  useCallback,
  useEffect,
  useMemo,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  LogOut,
  Search,
  ShoppingBag,
  Trash2,
  UserRound,
  Moon,
  Sun,
  CheckCircle2,
  ChevronDown,
  ImagePlus,
  Loader2,
  X,
  FileText,
  Paintbrush,
} from "lucide-react";
import dynamic from "next/dynamic";
import type {
  publicCommerceProduct,
  cartView,
} from "@/repositories/commerce";
import type { CartLine, StoreSettings } from "@/domain/commerce/schemas";
import { artworkLimit, commerceSelectionError, distributeQuantity } from "@/domain/commerce/commerce";
import { withBackArtwork } from "@/domain/commerce/artwork-faces";
import { normalizeProductSearchTerm } from "@/domain/products/product-search";
import { storeRequest } from "./store-http";
import styles from "./store.module.css";
import { StoreHome, StoreProductCard } from "./StoreHome";
import { StoreFooter } from "./StoreFooter";
import { StoreAssistantLauncher } from "./StoreAssistantLauncher";
import { StoreSupportButton } from "./StoreSupportButton";
import studioStyles from "./studio.module.css";
import { StoreCategoryNavigation } from "./StoreCategoryNavigation";
import { storeBlogEnabled, type BlogCard } from "@/domain/commerce/blog";
import { StoreProductGallery } from "./StoreProductGallery";
import { StorePriceBreakdown } from "./StorePriceBreakdown";
import { StoreDeliveryInquiry } from "./StoreDeliveryInquiry";
import { StoreArtworkGuide } from "./StoreArtworkGuide";
import { StoreOrderSummary as Summary } from "./StoreOrderSummary";
import { StoreCheckout as Checkout } from "./StoreCheckout";
import { BuyerLogin } from "./StoreBuyerLogin";
import { BuyerSessionBoundary } from "./BuyerSessionBoundary";
import { StoreAccountMenu } from "./StoreAccountMenu";
import { StoreMobileMenu } from "./StoreMobileMenu";
import { useBuyerCart } from "./use-buyer-cart";
import accountStyles from "./buyer-account.module.css";
import { useStoreTheme, accentForeground } from "./use-store-theme";
import { useCommercePreview } from "./CommercePreviewProvider";
import type { StoreArtwork } from "./StoreArtworkTools";
import { libraryQuerySchema, type LibraryResult } from "@/domain/commerce/library";
import { pendingCartArtworks } from "@/domain/commerce/artwork-readiness";
import { useQuoteJourney } from "./use-quote-journey";
import { StoreQuoteJourney } from "./StoreQuoteJourney";
import { findCommerceProduct } from "@/domain/commerce/product-urls";
import { commerceCategoryPath, commerceCategoryLinkLabel, commerceProductHeading, storeCategoryContent, storeHomeContent } from "@/domain/commerce/store-content";
import { groundShopBotton } from "@/domain/commerce/ground-shop-bottons";
import { GroundShopBottonsGuide } from "./GroundShopBottonsGuide";
import { groundShopMagnet } from "@/domain/commerce/ground-shop-magnets";
import { GroundShopMagnetsGuide } from "./GroundShopMagnetsGuide";
import { quantitySelection } from "@/domain/commerce/quantity-pricing";
import { StoreQuantityPricing, StoreProductQuestions } from "./StoreQuantityPricing";
import { StoreQuoteOverview } from "./StoreQuoteOverview";
import { StoreCartItems } from "./StoreCartItems";
import { StorePricingQuote } from "./StorePricingQuote";
import { StoreAnalyticsConsent, StoreAnalyticsProvider, useStoreAnalytics } from "./StoreAnalytics";
import { StoreAnalyticsScreen } from "./StoreAnalyticsScreen";
import { StorePurchaseObserver } from "./StorePurchaseObserver";
import { analyticsCartChanges, analyticsCommercePayload, type AnalyticsSettings } from "@/domain/commerce/analytics";
import { quoteArtworkBenefits } from "@/domain/commerce/quote-artwork-benefit";
import { StoreCartControls } from "./StoreCartControls";
import { NfcChoicePanel } from "./NfcChoicePanel";
import type { NfcChoice } from "@/domain/commerce/nfc";
const NfcStoreArea = dynamic(() => import("./NfcStoreArea").then(module => module.NfcStoreArea), { loading: () => <p role="status">Abrindo Meu NFC…</p> });
const StoreLibrary = dynamic(() => import("./StoreLibrary").then(m => m.StoreLibrary));
const FeaturedLibraryCampaigns = dynamic(() => import("./StoreLibrary").then(m => m.FeaturedLibraryCampaigns));
const StoreBuyerQuotes = dynamic(() => import("./StoreBuyerQuotes").then(module => module.StoreBuyerQuotes), { loading: () => <p role="status">Carregando seus orçamentos…</p> });
const StoreBuyerOrders = dynamic(() => import("./StoreBuyerOrders").then(module => module.StoreBuyerOrders), { loading: () => <p role="status">Abrindo seus pedidos…</p> });
const ArtworkTools = dynamic(
  () => import("./StoreArtworkTools").then((m) => m.StoreArtworkTools),
  { ssr: false },
);
type Product = ReturnType<typeof publicCommerceProduct>;
type Cart = Awaited<ReturnType<typeof cartView>>;
type Props = {
  analytics?: AnalyticsSettings;
  slug: string;
  settings: StoreSettings;
  products: Product[];
  path: string[];
  paused: boolean;
  preview?: boolean;
  basePath?: string;
  institutionalLinks?: { slug: string; title: string }[];
  libraryEnabled?: boolean;
  libraryInitial?: LibraryResult;
  children?: ReactNode;
  editorial?: ReactNode;
  blogEnabled?: boolean;
  blogTitle?: string;
  blogArticles?: BlogCard[];
};

export function Storefront(props: Props) {
  const base = props.preview ? `/commerce/${props.slug}/preview` : props.basePath ?? `/loja/${props.slug}`;
  return <StoreAnalyticsProvider key={`${props.slug}:${props.analytics?.measurementId ?? ""}`} slug={props.slug} settings={props.analytics} base={base} disabled={Boolean(props.preview || props.paused)}><StorefrontContent {...props}/></StoreAnalyticsProvider>;
}

function StorefrontContent({
  slug,
  settings: initialSettings,
  products,
  path,
  paused,
  preview = false,
  basePath,
  institutionalLinks = [],
  libraryEnabled = false,
  libraryInitial,
  children,
  editorial,
  blogEnabled = storeBlogEnabled(slug),
  blogTitle,
  blogArticles,
}: Props) {
  const analytics = useStoreAnalytics();
  const router = useRouter();
  const searchParams = useSearchParams();
  const focusedItem = searchParams.get("item");
  const { theme, toggle } = useStoreTheme(slug, initialSettings.theme);
  const base = preview ? `/commerce/${slug}/preview` : (basePath ?? `/loja/${slug}`);
  const api = preview ? `/api/commerce/${slug}/preview` : `/api/store/${slug}`;
  const { cart: buyerCart, error: cartError, refresh: refreshBuyerCart, reset: resetBuyerCart } = useBuyerCart(api, !preview && (!children || Boolean(initialSettings.nfcTestMode)));
  const simulation = useCommercePreview();
  const cart = preview ? (simulation?.cart ?? null) : buyerCart;
  const settings = useMemo(() => ({ ...initialSettings, ...(typeof cart?.nfcAccess === "boolean" ? { nfcEnabled: cart.nfcAccess } : {}) }), [initialSettings, cart?.nfcAccess]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [nfcPending, setNfcPending] = useState<Set<string>>(new Set());
  const markNfcPending = useCallback((id: string, pending: boolean) => setNfcPending(current => { if (current.has(id) === pending) return current; const next = new Set(current); if (pending) next.add(id); else next.delete(id); return next; }), []);
  const refresh = useCallback(async () => {
    if (preview || children) return;
    await refreshBuyerCart();
  }, [preview, children, refreshBuyerCart]);
  const categoryPage = path[0] === "categoria" ? path[1] : undefined;
  const view = categoryPage ? "catalogo" : path[0] ?? "home";
  const visibleError = error || (["checkout", "carrinho", "orcamento", "proposta"].includes(view) ? cartError : "");
  const { quoting, setQuoteMode } = useQuoteJourney(api, view, preview);
  const quoteDetails = view === "orcamento" && searchParams.get("etapa") === "dados";
  const [quoteStep, setQuoteStep] = useState<"details" | "review">("details");
  useEffect(() => { setQuoteStep("details"); }, [view, quoteDetails]);
  const savedQuote = !preview && Boolean(cart?.customer) && view === "orcamentos" && Boolean(path[1]);
  const showQuoteJourney = savedQuote || quoting && ["home", "catalogo", "produto", "carrinho", "orcamento", "artes", "campanhas"].includes(view);
  const storeHeader = useRef<HTMLElement>(null);
  useEffect(() => {
    const header = storeHeader.current, root = header?.parentElement;
    if (!header || !root) return;
    const measure = () => root.style.setProperty("--store-header-offset", `${Math.ceil(header.getBoundingClientRect().height) + 16}px`);
    measure();
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    observer?.observe(header); window.addEventListener("resize", measure);
    return () => { observer?.disconnect(); window.removeEventListener("resize", measure); };
  }, [showQuoteJourney]);
  const libraryFilters = libraryQuerySchema.safeParse({ category: searchParams.get("categoria") || undefined, artwork: searchParams.get("arte") || undefined });
  useEffect(() => {
    if (view !== "carrinho" || !focusedItem || !cart) return;
    const element = document.getElementById(`item-${focusedItem}`);
    element?.scrollIntoView?.({ behavior: "smooth", block: "center" }); element?.focus();
  }, [view, focusedItem, cart]);
  async function action(work: () => Promise<void>) {
    if (busy) return false;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await work();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível concluir.");
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function update(lines: CartLine[]) {
    if (preview) {
      if (!simulation)
        throw new Error("Reabra a prévia para iniciar a simulação.");
      return simulation.update(lines);
    }
    if (!cart) throw new Error("O carrinho ainda está carregando.");
    await storeRequest(`${api}/cart`, "PUT", {
      revision: cart.revision,
      lines,
      intent: quoting ? "quote" : "purchase",
    });
    const next = await refreshBuyerCart();
    if (next?.calculation && analytics.active && next.payments.payment_environment !== "test") {
      const changes = analyticsCartChanges(cart.lines, next.lines);
      for (const [event, deltas, source] of [["add_to_cart", changes.added, next.calculation], ["remove_from_cart", changes.removed, cart.calculation]] as const) {
        if (!source || !deltas.length) continue;
        const items = deltas.flatMap(delta => {
          const rows = source.items.filter(row => row.productId === delta.productId);
          const quantity = rows.reduce((sum, row) => sum + row.quantity, 0);
          if (!rows.length || !quantity) return [];
          return [{ productId: delta.productId, name: rows[0].name, quantity: delta.quantity, totalCents: Math.round(rows.reduce((sum, row) => sum + row.totalCents, 0) / quantity * delta.quantity) }];
        });
        analytics.track(event, { ...analyticsCommercePayload(items), journey: quoting ? "quote" : "purchase" });
      }
    }
  }
  async function logout() {
    await action(async () => {
      await storeRequest(`${api}/auth`, "POST", { action: "logout" });
      resetBuyerCart();
      await import("./studio-draft-cache").then(cache => cache.clearStudioDraft({ slug, preview })).catch(() => undefined);
      await refresh();
    });
  }
  const selectedProduct =
    view === "produto" ? findCommerceProduct(products, path[1]) : undefined;
  const categoryNavigation = (layout: "bar" | "drawer") => <StoreCategoryNavigation products={products} base={base} preview={preview} view={view} storeSlug={slug} nfcEnabled={settings.nfcEnabled && !preview}
    blogEnabled={blogEnabled} blogTitle={blogTitle} blogArticles={blogArticles} activeBlogSlug={view === "blog" ? path[1] : undefined}
    activeCategory={selectedProduct?.category ?? categoryPage ?? (view === "catalogo" ? searchParams.get("categoria") : null)}
    quoteActive={quoting} libraryEnabled={libraryEnabled} libraryApi={`${api}/library`} navigationKey={`${base}/${path.join("/")}?${searchParams.toString()}`} layout={layout}/>;
  const pendingCartControls = !preview && cart?.pendingOrder ? <StoreCartControls api={api} base={base} revision={cart.revision} orderId={cart.pendingOrder.id} onChanged={async () => { setQuoteMode(false); await refresh(); }} disabled={busy} showPaymentLink analyticsPayload={cart.payments.payment_environment === "test" ? undefined : analyticsCommercePayload(cart.calculation?.items ?? [])}/> : null;
  return (
    <main
      className={`${styles.store} ${settings.experience?.style === "studio" ? studioStyles.theme : ""}`}
      data-theme={theme}
      data-experience={settings.experience?.style ?? "classic"}
      data-studio-motion={settings.experience?.motion !== false}
      style={
        {
          "--accent": theme === "dark" ? "#79d8d0" : settings.accent,
          "--accent-ink": theme === "dark" ? "#081311" : accentForeground(settings.accent),
        } as CSSProperties
      }
    >
      <StoreAnalyticsScreen path={path} quoting={quoting} cart={cart} products={products}/>
      <StorePurchaseObserver api={api} buyerId={cart?.customer?.id} disabled={Boolean(preview || paused || cart?.payments.payment_environment === "test")}/>
      {preview ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950">
          <p>
            <strong>Pré-visualização privada</strong> · Compra simulada, sem
            cobrança. Artes e carrinho temporários: serão apagados ao recarregar
            ou sair da prévia.
          </p>
          {preview && simulation?.cart.lines.length ? (
            <button
              type="button"
              className="inline-flex items-center gap-2 underline"
              onClick={() => {
                simulation.reset();
                setMessage("");
                setError("");
              }}
            >
              <Trash2 size={16} /> Limpar simulação
            </button>
          ) : null}
          <Link
            href="/commerce"
            className="inline-flex items-center gap-2 underline"
          >
            <ArrowLeft size={16} /> Voltar às configurações
          </Link>
        </div>
      ) : null}
      {!preview && cart?.payments?.payment_environment === "test" ? <div role="status" className={styles.testNotice}><strong>Loja em modo de teste</strong><span>Use somente dados e cartões de teste do Mercado Pago. Pedidos simulados não são enviados para produção.</span></div> : null}
      <header ref={storeHeader} className={styles.header}>
        <div className={styles.headerInner}>
          <Link className={styles.brand} href={base || "/"} data-store-home-link>
            {settings.logoUrl ? (
              <img
                alt=""
                src={settings.logoUrl}
                width={44}
                height={44}
                className="h-11 w-11 object-contain"
              />
            ) : null}
            <span>{settings.name}</span>
          </Link>
          <form
            className={styles.headerSearch}
            onSubmit={(event) => {
              event.preventDefault();
              const query = String(
                new FormData(event.currentTarget).get("q") ?? "",
              ).trim();
              router.push(
                `${base}/catalogo${query ? `?q=${encodeURIComponent(query)}` : ""}`,
              );
            }}
          >
            <input
              name="q"
              aria-label="Buscar no catálogo"
              placeholder="O que vamos criar hoje?"
              maxLength={100}
            />
            <button type="submit" title="Buscar" aria-label="Buscar">
              <Search size={20} />
            </button>
          </form>
          <nav aria-label="Loja" className={styles.navigation}>
            <button
              className={`${styles.iconButton} ${styles.desktopUtility}`}
              type="button"
              onClick={toggle}
              title={
                theme === "dark" ? "Ativar tema claro" : "Ativar tema escuro"
              }
              aria-label={
                theme === "dark" ? "Ativar tema claro" : "Ativar tema escuro"
              }
            >
              {theme === "dark" ? <Sun size={20} /> : <Moon size={20} />}
            </button>
            <Link
              className={styles.cartButton}
              href={`${base}/carrinho`}
              title={quoting ? "Itens do orçamento" : "Carrinho"}
              aria-label={quoting ? "Itens do orçamento" : "Carrinho"}
            >
              {quoting ? <FileText size={21}/> : <ShoppingBag size={21} />}
              <span className="text-sm">{cart?.lines.length ?? 0}</span>
            </Link>
            {!preview ? <div className={styles.desktopUtility}><StoreAccountMenu key={api} base={base} nfcEnabled={settings.nfcEnabled} customer={cart?.customer ?? null} loading={!cart && !cartError && !children} busy={busy} navigationKey={`${base}/${path.join("/")}`} onLogout={logout}/></div> : null}
            <StoreMobileMenu name={settings.name} logoUrl={settings.logoUrl} base={base} preview={preview} customer={cart?.customer ?? null}
              loading={!cart && !cartError && !children} busy={busy} theme={theme} onToggleTheme={toggle} onLogout={logout}
              navigationKey={`${base}/${path.join("/")}?${searchParams.toString()}`}>{categoryNavigation("drawer")}</StoreMobileMenu>
          </nav>
        </div>
        <div className={styles.desktopCategories}>{categoryNavigation("bar")}</div>
        {showQuoteJourney ? <StoreQuoteJourney base={base} step={savedQuote ? 4 : quoteDetails ? quoteStep === "review" ? 3 : 2 : 1} count={cart?.lines.length ?? 0} totalCents={cart?.calculation?.totalCents ?? 0} identified={Boolean(cart?.customer)} onPurchase={() => { setQuoteMode(false); router.push(`${base}/carrinho`); }}/>: null}
      </header>
      {view === "home" ? (
        <StoreHome settings={settings} products={products} base={base} preview={preview} quoting={quoting} slug={slug} libraryEnabled={libraryEnabled} openStudio={searchParams.get("estudio") === "1"}/>
      ) : null}
      <div
        className={
          view === "home" && !libraryEnabled && !visibleError && !message && !paused
            ? styles.emptyWrap
            : styles.wrap
        }
      >
        {paused && !preview ? (
          <p className={styles.message}>
            A loja está temporariamente pausada. Seus pedidos continuam
            disponíveis em sua conta.
          </p>
        ) : null}
        {visibleError ? (
          <div role="alert" className={`${styles.message} ${styles.error}`}>
            {visibleError}
            <button
              className="ml-3 underline"
              onClick={() => {
                setError("");
                void refresh().catch((e) => setError(e.message));
              }}
            >
              Atualizar
            </button>
          </div>
        ) : null}
        {message ? (
          <p role="status" className={styles.message}>
            {message}{" "}
            <Link className="underline" href={`${base}/carrinho`}>
              {preview ? "Abrir carrinho e preparar artes" : "Ver carrinho"}
            </Link>
          </p>
        ) : null}
        {["checkout", "orcamento", "produto", "catalogo"].includes(view) ? pendingCartControls : null}
        {children}
        {view === "proposta" && path[1] ? <StorePricingQuote api={api} base={base} token={path[1]} cart={cart} onSaved={async () => { setQuoteMode(false); await refresh(); }}/>: null}
        {view === "home" && libraryEnabled ? <FeaturedLibraryCampaigns slug={slug} preview={preview} base={base}/> : null}
        {libraryInitial && ["artes", "campanhas"].includes(view) ? <StoreLibrary key={`${view}/${path[1] ?? ""}?${searchParams.toString()}`} slug={slug} preview={preview} base={base} products={products} initial={libraryInitial} campaignSlug={view === "campanhas" ? path[1] : undefined} campaignsOnly={view === "campanhas" && !path[1]} initialCategoryId={libraryFilters.success ? libraryFilters.data.category : undefined} initialArtworkId={libraryFilters.success ? libraryFilters.data.artwork : undefined} quoting={quoting} storeName={settings.name} onAdded={refresh}/> : null}
        {view === "catalogo" ? (
          <Catalog
            key={categoryPage ?? "catalog"}
            products={products}
            slug={slug}
            settings={settings}
            preview={preview}
            blogEnabled={blogEnabled}
            blogArticles={blogArticles}
            base={base}
            title={categoryPage ? storeCategoryContent(slug, categoryPage).heading : storeHomeContent(slug, settings).catalogHeading}
            description={categoryPage ? storeCategoryContent(slug, categoryPage).introduction : storeHomeContent(slug, settings).catalogDescription}
            fixedCategory={categoryPage}
          />
        ) : null}
        {selectedProduct ? (
          <ProductDetail
            settings={settings}
            key={selectedProduct.id}
            product={selectedProduct}
            slug={slug}
            preview={preview}
            artworks={cart?.artworks ?? []}
            libraryEnabled={libraryEnabled}
            quoting={quoting}
            onArtworkRefresh={refresh}
            base={base}
            api={api}
            disabled={busy || !cart || paused || Boolean(cart?.pendingOrder)}
            onAdd={(lines) =>
              action(async () => {
                await update([...(cart?.lines ?? []), ...lines]);
              })
            }
          />
        ) : null}
        {view === "nfc" && (settings.nfcEnabled || initialSettings.nfcTestMode) ? <NfcStoreArea api={api} base={base} cart={cart} error={cartError} refresh={refresh} preview={preview} testMode={Boolean(initialSettings.nfcTestMode)} enabled={Boolean(settings.nfcEnabled)} manage={path[1] === "meus"} imageUrl={products.find(product => product.nfcEnabled)?.imageUrl} policy={settings.nfcPolicy}/> : null}
        {view === "conta" ? (
          <BuyerSessionBoundary cart={cart} error={cartError} api={api} refresh={refresh} preview={preview}>{cart?.customer ? <section className={accountStyles.profile}>
            <header className={accountStyles.profileHeading}><span className={accountStyles.avatar}><UserRound size={26}/></span><div><h1>Olá, {cart.customer.name}</h1><p>{cart.customer.email}</p></div></header>
            <nav className={accountStyles.shortcuts} aria-label="Sua área na loja"><Link href={`${base}/orcamentos`}><FileText size={22}/><div><strong>Meus orçamentos</strong><small>Consulte suas propostas e PDFs.</small></div></Link><Link href={`${base}/pedidos`}><ShoppingBag size={22}/><div><strong>Minhas compras</strong><small>Acompanhe pedidos, pagamentos e artes.</small></div></Link></nav>
            {settings.nfcEnabled ? <Link href={`${base}/nfc/meus`} className={styles.secondary}>Meu NFC · minhas páginas digitais</Link> : null}
            <div><button type="button" className={styles.secondary} disabled={busy} onClick={() => void logout()}><LogOut size={16}/>Sair</button></div>
          </section> : null}</BuyerSessionBoundary>
        ) : null}
        {view === "carrinho" ? (
          <>
            <h1 className={styles.title}>{quoting ? "Itens do seu orçamento" : "Seu carrinho"}</h1>
            {pendingCartControls}
            {quoting ? <p className={`${styles.muted} mb-4`}>Ajuste os produtos e quantidades. Enviar e aprovar artes não é obrigatório para gerar o orçamento.</p> : null}
            {!cart ? (
              <p>Carregando…</p>
            ) : !cart.lines.length ? (
              <Empty
                text={quoting ? "Seu orçamento ainda não tem produtos." : "Seu carrinho ainda está vazio."}
                href={`${base}/catalogo`}
                label="Escolher produtos"
              />
            ) : (
              <div className={styles.columns}>
                <div className="min-w-0">{cart.calculationError ? <p role="alert" className="mb-4 text-sm text-amber-700">{cart.calculationError}</p> : null}<StoreCartItems quantitiesLocked={Boolean(cart.pricingQuote)}
                  cart={cart} products={products} api={api}
                  base={base} nfcEnabled={settings.nfcEnabled && !preview} onNfcPending={markNfcPending}
                  disabled={busy || paused || Boolean(cart.pendingOrder)}
                  focusedItem={focusedItem}
                  onUpdate={lines => action(() => update(lines))}
                  renderArtwork={(line, product) => (
                    <ArtworkTools compact expanded={focusedItem === line.id} optional={quoting}
                      preview={preview}
                      disabled={busy || paused || Boolean(cart.pendingOrder)}
                      slug={slug}
                      storeName={settings.name}
                      libraryEnabled={libraryEnabled}
                      product={product}
                      artwork={cart.artworks.find(a => a.id === line.artworkId)}
                      artworks={cart.artworks.filter(a => a.product_id === product.id)}
                      onRefresh={refresh}
                      pricingLines={cart.lines}
                      benefitContext="cart"
                      preparation={line.preparation ?? "customer"}
                      backArtwork={cart.artworks.find(art => art.id === line.backArtworkId)}
                      onBackSelect={id => update(cart.lines.map(item => item.id === line.id ? withBackArtwork(item, id) : item))}
                      productionNotes={line.productionNotes}
                      onProductionNotesChange={productionNotes => update(cart.lines.map(item => item.id === line.id ? { ...item, productionNotes } : item))}
                      onPreparationChange={preparation => update(cart.lines.map(item => item.id === line.id ? { ...item, preparation } : item))}
                      onSelect={(id, title) => update(cart.lines.map(item => item.id === line.id
                        ? { ...item, artworkId: id, ...(title ? { artworkName: title, preparation: "customer" as const } : {}) }
                        : item))}
                    />
                  )}
                /></div>
                <aside className={styles.summary}>
                  <h2 className="text-xl font-semibold">{quoting ? "Resumo do orçamento" : "Resumo"}</h2>
                  <Summary subtotal={cart.calculation?.totalCents ?? 0} artworkDiscountCents={cart.calculation?.artworkDiscountCents} quoteDiscountCents={cart.calculation?.quoteDiscountCents} shipping={cart.pendingOrder?.shipping_cents ?? cart.pricingQuote?.shippingCents ?? undefined}/>
                  {cart.pricingQuote ? <p className={`${styles.muted} mt-3`}>Condições negociadas preservadas. Para mudar produtos ou quantidades, fale com a loja. <Link href={`${base}/orcamentos/${cart.pricingQuote.buyerQuoteId}`} className="underline">Ver orçamento e PDF</Link></p> : null}
                  <Link
                    className={`${styles.primary} mt-5 w-full`}
                    href={cart.pendingOrder ? `${base}/pedidos/${cart.pendingOrder.id}` : quoting ? `${base}/orcamento?etapa=dados` : `${base}/checkout`}
                    aria-disabled={nfcPending.size > 0}
                    onClick={event => { if (nfcPending.size) { event.preventDefault(); setError("Aplique a escolha NFC de cada grupo antes de continuar."); } }}
                  >
                    {cart.pendingOrder ? "Continuar pagamento do pedido" : quoting ? "Continuar para dados e entrega" : "Continuar para entrega"}
                    <ArrowRight size={17} />
                  </Link>
                  <Link
                    className="mt-4 block text-center text-sm underline"
                    href={`${base}/catalogo`}
                  >
                    {quoting ? "Adicionar mais produtos ao orçamento" : "Continuar comprando"}
                  </Link>
                  {!preview && !quoting && !cart.pendingOrder && !cart.pricingQuote ? <Link href={`${base}/orcamento`} className={`${styles.secondary} mt-4 w-full`}><FileText size={17}/>Gerar orçamento sem comprar</Link> : null}
                  {!preview && !cart.pendingOrder ? <StoreCartControls api={api} base={base} revision={cart.revision} onChanged={refresh} disabled={busy} analyticsPayload={cart.payments.payment_environment === "test" ? undefined : analyticsCommercePayload(cart.calculation?.items ?? [])}/> : null}
                </aside>
              </div>
            )}
          </>
        ) : null}
        {view === "orcamento" && !quoteDetails ? cart ? <StoreQuoteOverview cart={cart} products={products} base={base} api={api} storeName={settings.name} busy={busy || paused || Boolean(cart.pendingOrder)} onUpdate={update} renderArtwork={(line, disabled) => {
          const product = products.find(item => item.id === line.productId);
          return product ? <ArtworkTools slug={slug} storeName={settings.name} product={product} disabled={disabled} libraryEnabled={libraryEnabled} pricingLines={cart.lines} benefitContext="cart" preparation={line.preparation ?? "customer"} artwork={cart.artworks.find(art => art.id === line.artworkId)} backArtwork={cart.artworks.find(art => art.id === line.backArtworkId)} onBackSelect={id => update(cart.lines.map(item => item.id === line.id ? withBackArtwork(item, id) : item))} productionNotes={line.productionNotes} onProductionNotesChange={productionNotes => update(cart.lines.map(item => item.id === line.id ? { ...item, productionNotes } : item))} artworks={cart.artworks.filter(art => art.product_id === product.id)} onRefresh={refresh} onPreparationChange={preparation => update(cart.lines.map(item => item.id === line.id ? { ...item, preparation } : item))} onSelect={(id, title) => update(cart.lines.map(item => item.id === line.id ? { ...item, artworkId: id, ...(title ? { artworkName: title, preparation: "customer" as const } : {}) } : item))}/>: null;
        }}/> : <p role="status">Recuperando seu orçamento…</p> : null}
        {view === "checkout" || quoteDetails ? (
          <>
            <h1 className={styles.title}>{view === "orcamento" ? "Preparar orçamento" : "Finalizar pedido"}</h1>
            {!cart ? (
              <p>Carregando…</p>
            ) : !cart.lines.length ? (
              <Empty
                text={quoteDetails ? "Seu orçamento precisa de ao menos um produto." : "Adicione produtos antes de concluir."}
                href={`${base}/catalogo`}
                label={quoteDetails ? "Escolher produtos para o orçamento" : "Ver produtos"}
              />
            ) : cart.pendingOrder ? <p className={styles.muted}>Seu pedido já está salvo. Continue o pagamento ou use as opções acima para editar, limpar ou salvar como orçamento.</p> : !cart.customer && !preview ? (
              <BuyerLogin api={api} onLogged={refresh} disabled={false} forQuote={quoteDetails}/>
            ) : preview ? (
              <PreviewCheckout
                cart={cart}
                settings={settings}
                base={base}
                products={products}
              />
            ) : (
              <Checkout
                products={products}
                intent={view === "orcamento" ? "quote" : "purchase"}
                onQuoteStepChange={setQuoteStep}
                quoteBenefits={quoteDetails ? quoteArtworkBenefits(cart.lines, products, cart.calculation) : []}
                artworkIssues={pendingCartArtworks(cart.lines, products, cart.artworks)}
                cart={cart}
                api={api}
                settings={settings}
                base={base}
                disabled={busy || paused}
                onSubmit={async (input) => {
                  setBusy(true);
                  try {
                    const result = await storeRequest(
                      `${api}/${view === "orcamento" ? "quotes" : "orders"}`,
                      "POST",
                      input,
                    );
                    analytics.once(`${view === "orcamento" ? "quote_created" : "order_created"}:${result.id}`, view === "orcamento" ? "quote_created" : "order_created", { ...analyticsCommercePayload(cart.calculation?.items ?? []), customer_state: "identified", journey: view === "orcamento" ? "quote" : "purchase" });
                    await refresh();
                    router.push(`${base}/${view === "orcamento" ? "orcamentos" : "pedidos"}/${result.id}`);
                  } finally { setBusy(false); }
                }}
              />
            )}
          </>
        ) : null}
        {view === "orcamentos" ? <BuyerSessionBoundary cart={cart} error={cartError} api={api} refresh={refresh} preview={preview}>{cart?.customer ? <StoreBuyerQuotes key={`${api}:${cart.customer.id}`} api={api} base={base} quoteId={path[1]} revision={cart.revision} hasCart={cart.lines.length > 0} onRestored={async mode => { setQuoteMode(mode === "quote"); await refresh(); }}/> : null}</BuyerSessionBoundary> : null}
        {view === "pedidos" ? (
          <BuyerSessionBoundary cart={cart} error={cartError} api={api} refresh={refresh} preview={preview}>{cart?.customer ? <StoreBuyerOrders key={`${api}:${cart.customer.id}`} api={api} base={base} buyerId={cart.customer.id} orderId={path[1]} instructions={cart.payments.manual_instructions ?? ""} products={products} onSessionExpired={refresh} cartRevision={cart.revision} onCartChanged={refresh}/> : null}</BuyerSessionBoundary>
        ) : null}
        {!preview && ["carrinho", "checkout", "orcamento", "pedidos"].includes(view) ? <StoreSupportButton api={api} context={{ location: view === "carrinho" ? "cart" : view === "checkout" ? "checkout" : view === "orcamento" ? "quote" : "order", ...(view === "pedidos" && path[1] ? { orderId: path[1] } : {}) }}/> : null}
      </div>
      {view === "home" && editorial ? <div className={styles.wrap}>{editorial}</div> : null}
      <StoreFooter settings={settings} products={products} base={base} storeSlug={slug} preview={preview} blogEnabled={blogEnabled} blogTitle={blogTitle} libraryEnabled={libraryEnabled} institutionalLinks={institutionalLinks} payments={cart?.payments} view={view}/>
      <StoreAnalyticsConsent/>
      {!preview ? <StoreAssistantLauncher api={api} base={base} settings={settings} buyerId={cart?.customer?.id} onCartChanged={refresh} page={view} feedbackEnabled={cart?.payments.payment_environment !== "test"} context={{ location: view === "home" ? "home" : view === "produto" ? "product" : view === "carrinho" ? "cart" : view === "checkout" ? "checkout" : view === "orcamento" ? "quote" : view === "pedidos" ? "order" : "other", ...(view === "pedidos" && path[1] ? { orderId: path[1] } : {}) }}/>: null}
    </main>
  );
}
function Catalog({
  products,
  slug,
  settings,
  preview,
  blogEnabled,
  blogArticles = [],
  base,
  title,
  description,
  fixedCategory,
}: {
  products: Product[];
  slug: string;
  settings: StoreSettings;
  preview: boolean;
  blogEnabled: boolean;
  blogArticles?: BlogCard[];
  base: string;
  title: string;
  description: string;
  fixedCategory?: string;
}) {
  const analytics = useStoreAnalytics();
  const router = useRouter();
  const params = useSearchParams();
  const [query, setQuery] = useState(params.get("q") ?? "");
  const [category, setCategory] = useState(fixedCategory ?? params.get("categoria") ?? "");
  const [sort, setSort] = useState("featured");
  useEffect(() => {
    setQuery(params.get("q") ?? "");
    setCategory(fixedCategory ?? params.get("categoria") ?? "");
    setPage(1);
  }, [params, fixedCategory]);
  const [page, setPage] = useState(1);
  const categories = [...new Set(products.map((p) => p.category))];
  const filtered = products.filter(
    (p) =>
      (!category || p.category === category) &&
      normalizeProductSearchTerm(`${p.name} ${p.description}`).includes(
        normalizeProductSearchTerm(query),
      ),
  );
  const sorted = [...filtered].sort((a, b) => sort === "price_asc" ? a.unitCents - b.unitCents : sort === "price_desc" ? b.unitCents - a.unitCents : sort === "name" ? a.name.localeCompare(b.name, "pt-BR") : 0);
  const listed = JSON.stringify(sorted.slice(0, page * 12).slice(0, 200).map(product => ({ productId: product.id, name: product.name, quantity: 1, totalCents: product.unitCents })));
  const lastList = useRef("");
  useEffect(() => {
    if (!analytics.active || lastList.current === listed) return;
    lastList.current = listed;
    analytics.track("view_item_list", analyticsCommercePayload(JSON.parse(listed)));
    if (query.trim()) analytics.track("catalog_search", { result_count: filtered.length });
  }, [analytics, listed, query, filtered.length]);
  return (
    <>
      <div className="mb-3 flex flex-wrap items-end justify-between gap-4">
        <h1 className={`${styles.title} !mb-0`}>{title}</h1>
        <p className={styles.muted}>{filtered.length} {filtered.length === 1 ? "produto" : "produtos"}</p>
      </div>
      <p className={`${styles.muted} mb-5 max-w-3xl leading-6`}>{description}</p>
      <nav className="mb-5 flex flex-wrap gap-x-4 gap-y-2 text-sm" aria-label="Explorar categorias"><Link href={`${base}/catalogo`}>Todos os produtos</Link>{categories.map(name => <Link key={name} href={commerceCategoryPath(base, name)} className="underline underline-offset-4" aria-current={name === fixedCategory ? "page" : undefined}>{commerceCategoryLinkLabel(slug, name)}</Link>)}</nav>
      <div className={styles.catalogToolbar}>
        <label className="relative">
          <span className="sr-only">Pesquisar produtos</span>
          <input
            placeholder="Qual produto você procura?"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
          />
        </label>
        <select
          aria-label="Categoria"
          value={category}
          onChange={(e) => {
            if (fixedCategory) { router.push(e.target.value ? commerceCategoryPath(base, e.target.value) : `${base}/catalogo`); return; }
            setCategory(e.target.value);
            setPage(1);
          }}
        >
          <option value="">Todas as categorias</option>
          {categories.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <select aria-label="Ordenar produtos" value={sort} onChange={event => { setSort(event.target.value); setPage(1); }}>
          <option value="featured">Destaques</option>
          <option value="price_asc">Menor preço unitário</option>
          <option value="price_desc">Maior preço unitário</option>
          <option value="name">Nome: A a Z</option>
        </select>
      </div>
      <div className={styles.grid}>
        {sorted.slice(0, page * 12).map((p) => (
          <StoreProductCard key={p.id} product={p} base={base} />
        ))}
      </div>
      {!filtered.length ? (
        <p className="py-12 text-center text-zinc-500">
          Nenhum produto encontrado.
        </p>
      ) : null}
      {filtered.length > page * 12 ? (
        <button
          className={`${styles.secondary} mx-auto mt-8 flex`}
          onClick={() => setPage(page + 1)}
        >
          Mostrar mais produtos
        </button>
      ) : null}
      {fixedCategory && !query ? <><GroundShopBottonsGuide slug={slug} category={fixedCategory} products={products} settings={settings} base={base} preview={preview} blogEnabled={blogEnabled} blogArticles={blogArticles}/><GroundShopMagnetsGuide slug={slug} category={fixedCategory} products={products} settings={settings} base={base} preview={preview} blogEnabled={blogEnabled} blogArticles={blogArticles}/></> : null}
    </>
  );
}
function ProductDetail({
  settings,
  product,
  slug,
  preview,
  artworks,
  onArtworkRefresh,
  base,
  api,
  disabled,
  onAdd,
  libraryEnabled,
  quoting = false,
}: {
  settings: StoreSettings;
  product: Product;
  slug: string;
  preview: boolean;
  artworks: StoreArtwork[];
  onArtworkRefresh: () => Promise<void>;
  base: string;
  api: string;
  disabled: boolean;
  onAdd: (lines: CartLine[]) => Promise<boolean>;
  libraryEnabled: boolean;
  quoting?: boolean;
}) {
  const analytics = useStoreAnalytics(), viewedProduct = useRef(""), internallyViewedProduct = useRef("");
  const botton = groundShopBotton(slug, product);
  const magnet = groundShopMagnet(slug, product);
  const [nfcChoice, setNfcChoice] = useState<NfcChoice>({ mode: "home" });
  const [nfcPending, setNfcPending] = useState(false), [nfcReset, setNfcReset] = useState(0);
  const nfcUnavailable = Boolean(product.nfcEnabled && !settings.nfcEnabled);
  const productSearch = useSearchParams();
  const quantityInput = useRef<HTMLInputElement>(null);
  const quantityQuery = productSearch.getAll("quantidade");
  const selectedQuantity = quantitySelection(quantityQuery.length === 1 ? quantityQuery[0] : undefined, product);
  const selectionKey = JSON.stringify(quantityQuery);
  const previousSelection = useRef(selectionKey);
  const [quantity, setQuantity] = useState(() => String(selectedQuantity));
  const [groups, setGroups] = useState("1");
  const pendingSimulation = useRef<{ quantity: number; groups: number; interaction: "quantity" | "artwork_count" | "quantity_table" } | null>(null);
  function changePricing(nextQuantity: string, nextGroups: string, interaction: "quantity" | "artwork_count" | "quantity_table") {
    const q = Number(nextQuantity), count = Number(nextGroups || "1");
    pendingSimulation.current = !preview && (analytics.active || analytics.internalActive) && Number.isSafeInteger(q) && q > 0 && Number.isSafeInteger(count) && count > 0 && (q !== Number(quantity) || count !== Number(groups || "1")) ? { quantity: q, groups: count, interaction } : null;
    setQuantity(nextQuantity); setGroups(nextGroups);
  }
  useEffect(() => {
    if (previousSelection.current === selectionKey) return;
    previousSelection.current = selectionKey; setQuantity(String(selectedQuantity)); setGroups("1");
  }, [selectionKey, selectedQuantity]);
  const [draftArtworks, setDraftArtworks] = useState<Record<number, string>>({});
  const [draftBackArtworks, setDraftBackArtworks] = useState<Record<number, string | null>>({});
  const [draftNotes, setDraftNotes] = useState<Record<number, string>>({});
  const [draftNames, setDraftNames] = useState<Record<number, string>>({});
  const initialLibraryId = useSearchParams().get("arte") ?? undefined;
  const studioArtworkId = useSearchParams().get("arteEstudio");
  const appliedStudioArtwork = useRef<string | null>(null);
  const studioArtwork = artworks.find(art => art.id === studioArtworkId && art.product_id === product.id);
  const [draftPreparation, setDraftPreparation] = useState<Record<number, "team" | "customer">>({});
  const [artworksOpen, setArtworksOpen] = useState(Boolean(initialLibraryId && libraryEnabled));
  const [uploadingGroups, setUploadingGroups] = useState<Set<number>>(new Set());
  const [adding, setAdding] = useState(false);
  const addingRef = useRef(false);
  const [confirmation, setConfirmation] = useState<{ quantity: number; groups: number; artworks: number } | null>(null);
  const artworkPanelId = useId();
  const artworkBusy = uploadingGroups.size > 0;
  const allowedArtworks = artworkLimit(Number(quantity), product.maxArtworks);
  const unusedArtworks = Object.entries(draftArtworks).filter(([index, id]) => id && Number(index) >= Number(groups || "1")).length;
  const [allowUnused, setAllowUnused] = useState(false);
  useEffect(() => {
    if (!studioArtwork || appliedStudioArtwork.current === studioArtwork.id) return;
    appliedStudioArtwork.current = studioArtwork.id;
    setDraftArtworks(current => ({ ...current, 0: studioArtwork.id }));
    setDraftNames(current => ({ ...current, 0: "Arte do Estúdio" }));
    setDraftPreparation(current => ({ ...current, 0: "customer" }));
    setArtworksOpen(true);
  }, [studioArtwork]);
  useEffect(() => setAllowUnused(false), [quantity, groups]);
  const [priced, setPrice] = useState<{ lines: CartLine[]; calculation: {
    totalCents: number;
    artworkDiscountCents?: number;
    items: { unitCents: number; quantity?: number; artworkName?: string }[];
  } } | null>(null);
  const [error, setError] = useState("");
  const lines = useMemo(() => {
    try {
      return distributeQuantity(
        Number(quantity),
        product.personalized ? Number(groups || "1") : 1,
      ).map((q, i) => ({
        id: crypto.randomUUID(),
        productId: product.id,
        quantity: q,
        artworkName: product.personalized ? draftNames[i] ?? `Arte ${i + 1}` : "",
        artworkId: product.personalized ? draftArtworks[i] ?? null : null,
        ...(product.artworkOptions?.doubleSided ? { backArtworkId: draftBackArtworks[i] ?? null } : {}),
        ...(draftNotes[i] ? { productionNotes: draftNotes[i] } : {}),
        preparation: draftPreparation[i] ?? (product.artworkOptions?.allowTeamPreparation ? "team" as const : "customer" as const),
        ...(product.nfcEnabled ? { nfc: nfcChoice } : {}),
      }));
    } catch {
      return [];
    }
  }, [quantity, groups, product.id, product.personalized, product.artworkOptions, product.nfcEnabled, nfcChoice, draftArtworks, draftBackArtworks, draftNotes, draftPreparation, draftNames]);
  const approvalRevision = artworks.map(art => `${art.id}:${art.approved_at ?? ""}:${JSON.stringify(art.crop)}`).join("|");
  const previewPriceEvidence = JSON.stringify({ readyArtworkIds: artworks.filter(art => art.approved_at && art.crop).map(art => art.id) });
  const attachedCount = lines.filter(line => line.artworkId).length;
  const price = priced?.lines === lines ? priced.calculation : null;
  const publishedRow = !error && lines.length === 1 && !lines[0].artworkId ? product.quantityPricing?.rows.find(row => row.quantity === lines[0].quantity) : undefined;
  const displayPrice = useMemo(() => price ?? (publishedRow ? { totalCents: publishedRow.totalCents, items: [{ unitCents: publishedRow.unitCents, quantity: publishedRow.quantity, artworkName: lines[0].artworkName }] } : null), [price, publishedRow, lines]);
  useEffect(() => {
    if (!displayPrice || viewedProduct.current === product.id) return;
    if (analytics.track("view_item", analyticsCommercePayload([{ productId: product.id, name: product.name, quantity: lines.reduce((sum, line) => sum + line.quantity, 0), totalCents: displayPrice.totalCents }]))) viewedProduct.current = product.id;
  }, [analytics, displayPrice, product, lines]);
  useEffect(() => {
    if (!displayPrice || internallyViewedProduct.current === product.id) return;
    if (analytics.measure("view_item", analyticsCommercePayload([{ productId: product.id, name: product.name, quantity: lines.reduce((sum, line) => sum + line.quantity, 0), totalCents: displayPrice.totalCents }]))) internallyViewedProduct.current = product.id;
  }, [analytics, displayPrice, product, lines]);
  const deliveryIssue = commerceSelectionError(lines, product);
  useEffect(() => {
    if (!analytics.active && !analytics.internalActive) { pendingSimulation.current = null; return; }
    const pending = pendingSimulation.current;
    if (preview || !pending || !displayPrice || deliveryIssue || pending.quantity !== Number(quantity) || pending.groups !== Number(groups || "1")) return;
    const timer = setTimeout(() => {
      if (pendingSimulation.current !== pending) return;
      pendingSimulation.current = null;
      const measurement = { ...analyticsCommercePayload([{ productId: product.id, name: product.name, quantity: pending.quantity, totalCents: displayPrice.totalCents }]), event_source: "product" as const, quantity: pending.quantity, artwork_count: pending.groups, interaction: pending.interaction };
      analytics.measure("price_simulation", measurement); analytics.track("price_simulation", measurement);
    }, 600);
    return () => clearTimeout(timer);
  }, [analytics, deliveryIssue, displayPrice, quantity, groups, preview, product]);
  async function addToCart() {
    if (disabled || nfcPending || nfcUnavailable || !price || deliveryIssue || artworkBusy || addingRef.current || (unusedArtworks > 0 && !allowUnused)) return;
    addingRef.current = true;
    setAdding(true);
    setConfirmation(null);
    try {
      const added = await onAdd(lines);
      if (!added) return;
      setConfirmation({ quantity: lines.reduce((sum, line) => sum + line.quantity, 0), groups: lines.length, artworks: attachedCount });
      setQuantity("");
      setGroups("");
      setDraftArtworks({});
      setDraftBackArtworks({}); setDraftNotes({});
      setDraftNames({});
      setDraftPreparation({});
      setNfcChoice({ mode: "home" }); setNfcReset(current => current + 1);
      setArtworksOpen(false);
    } finally {
      addingRef.current = false;
      setAdding(false);
    }
  }
  useEffect(() => {
    let active = true;
    setPrice(null);
    setError("");
    if (!lines.length) return;
    const timer = setTimeout(() => {
      void storeRequest(`${api}/price`, "POST", { lines, ...(preview ? JSON.parse(previewPriceEvidence) : {}) })
        .then((result) => {
          if (active) setPrice({ lines, calculation: result });
        })
        .catch((e) => {
          if (active) setError(e.message);
        });
    }, 350);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [api, lines, approvalRevision, preview, previewPriceEvidence]);
  return (
    <>
      <Link
        href={`${base}/catalogo`}
        className="mb-6 inline-flex items-center gap-2 text-sm text-zinc-500"
      >
        <ArrowLeft size={15} />
        Todos os produtos
      </Link>
      {studioArtworkId && !disabled && !studioArtwork && !appliedStudioArtwork.current ? <p role="alert" className="mb-4 text-sm text-amber-600">A arte do Estúdio não está disponível nesta sessão. Volte ao Estúdio ou envie sua arte novamente.</p> : null}
      <div className={`${styles.columns} ${styles.productLayout}`}>
        <div className={styles.productMediaColumn}><StoreProductGallery
          id={product.id}
          name={product.name}
          imageUrl={product.imageUrl}
          media={product.media}
        /></div>
        <section className={styles.productPurchase}>
          <p className="mb-3 text-sm text-zinc-500">{(botton || magnet) && product.category ? <Link href={commerceCategoryPath(base, product.category)} className="underline underline-offset-4">{storeCategoryContent(slug, product.category).heading}</Link> : product.category}</p>
          <h1 className={styles.title}>{commerceProductHeading(product, slug)}</h1>
          {product.merchant?.enabled ? <p className="mt-2 text-xs text-zinc-500">Disponível para compra · produção e entrega conforme os prazos do pedido.</p> : null}
          <StoreQuantityPricing product={product} disabled={adding || artworkBusy} onSelect={value => { changePricing(String(value), "1", "quantity_table"); quantityInput.current?.focus({ preventScroll: true }); quantityInput.current?.scrollIntoView?.({ behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" }); }}/>
          <div className={`${styles.form} mt-7 sm:grid-cols-2`}>
            <label>
              Quantidade de produtos
              <input
                inputMode="numeric"
                placeholder={String(product.minQuantity)}
                ref={quantityInput}
                disabled={adding || artworkBusy}
                value={quantity}
                onChange={(e) => changePricing(e.target.value, groups, "quantity")}
              />
            </label>
            {product.personalized ? (
              <label>
                Quantidade de artes
                <input
                  inputMode="numeric"
                  placeholder="1"
                  disabled={adding || artworkBusy}
                  value={groups}
                  aria-invalid={Number(groups) > allowedArtworks || Number(groups) < 1}
                  onChange={(e) => changePricing(quantity, e.target.value, "artwork_count")}
                />
              </label>
            ) : null}
          </div>
          <p className="mt-3 text-sm text-zinc-500">
            De {product.minQuantity} a {product.maxQuantity} unidades
            {product.personalized ? ` · Até ${allowedArtworks} ${allowedArtworks === 1 ? "arte" : "artes"} para esta quantidade` : ""}
          </p>
          {Number(groups) > allowedArtworks ? <p role="alert" className="mt-2 text-sm text-amber-700">Ajuste para até {allowedArtworks} artes ou aumente a quantidade de produtos. Nenhuma arte enviada foi apagada.</p> : null}
          {unusedArtworks > 0 ? <label className="mt-3 flex items-start gap-2 text-sm"><input type="checkbox" checked={allowUnused} onChange={event => setAllowUnused(event.target.checked)}/>Confirmo que {unusedArtworks} arte(s) dos grupos anteriores não serão incluídas nesta seleção. Os arquivos continuam disponíveis.</label> : null}
          {product.personalized && lines.length ? (
            <p className="mt-3 text-sm">
              {lines
                .map((l) => `${l.artworkName}: ${l.quantity} un.`)
                .join(" · ")}
            </p>
          ) : null}
          <div className="my-6 border-y border-zinc-200 py-5">
            <StorePriceBreakdown originalUnitCents={product.offer.originalUnitCents} quantity={Number(quantity) || 0} price={displayPrice} pending={lines.length > 0 && !error} />
            {displayPrice ? (
              <p className="mt-2 text-sm text-zinc-500">
                {product.pricingRule === "per_art"
                  ? "Preço calculado pela quantidade de cada arte."
                  : product.pricingRule === "total"
                    ? "Preço calculado pela quantidade total deste produto."
                    : "Preço calculado pela média de unidades por arte."}
              </p>
            ) : null}
          </div>
          {error ? (
            <p role="alert" className="mb-4 text-sm text-red-700">
              {error}
            </p>
          ) : null}
          {product.personalized ? <StoreArtworkGuide productName={product.name} geometry={product.geometry} margins={product.margins} /> : null}
          {product.personalized ? (
            <section className={styles.productPersonalization}>
              <button type="button" className={styles.personalizationToggle}
                disabled={artworkBusy || adding}
                aria-expanded={artworksOpen} aria-controls={artworkPanelId}
                onClick={() => setArtworksOpen(open => !open)}>
                <ImagePlus size={21} aria-hidden="true" />
                <span><strong>{attachedCount ? "Suas artes" : "Adicionar sua arte"}</strong>
                  <small>{attachedCount ? `${attachedCount} de ${lines.length} ${lines.length === 1 ? "arte anexada" : "artes anexadas"}` : "Opcional · envie agora ou no carrinho"}</small>
                </span>
                <ChevronDown size={18} className={artworksOpen ? styles.chevronOpen : undefined} aria-hidden="true" />
              </button>
              {artworksOpen ? <div id={artworkPanelId} className={styles.personalizationContent}>
                {studioArtwork ? <><p role="status" className="mb-3 text-sm text-emerald-600">Sua arte do Estúdio já está anexada. Revise e aprove antes de concluir a compra.</p><Link className="mb-4 inline-flex min-h-10 items-center gap-2 text-sm underline underline-offset-4" href={`${base}?estudio=1`} title="Retomar a composição salva nesta aba e escolher outro produto, sem alterar este item"><Paintbrush size={15}/>Editar arte ou trocar produto no Estúdio</Link></> : null}
                <p className={styles.muted}>PNG, JPEG ou WebP de até 3 MB por arte.</p>
                {lines.length && !deliveryIssue ? lines.map((line, index) => (
                  <div className={styles.productArtworkGroup} key={index}>
                    <div className={styles.artworkGroupHeading}><strong>{line.artworkName}</strong><span>{line.quantity} un.</span></div>
                    <ArtworkTools slug={slug} storeName={settings.name} product={product} preview={preview}
                      libraryEnabled={libraryEnabled}
                      initialLibraryId={index === 0 ? initialLibraryId : undefined}
                      uploadLabel={`Enviar ${line.artworkName.toLowerCase()}`}
                      artwork={artworks.find(art => art.id === line.artworkId)}
                      backArtwork={artworks.find(art => art.id === line.backArtworkId)}
                      onBackSelect={async id => { setDraftBackArtworks(current => ({ ...current, [index]: id })); if (id && !line.artworkId) setDraftArtworks(current => ({ ...current, [index]: id })); }}
                      productionNotes={line.productionNotes}
                      onProductionNotesChange={productionNotes => setDraftNotes(current => ({ ...current, [index]: productionNotes }))}
                      artworks={artworks.filter(art => art.product_id === product.id)}
                      disabled={disabled || adding}
                      onBusyChange={busy => setUploadingGroups(current => {
                        const next = new Set(current);
                        if (busy) next.add(index); else next.delete(index);
                        return next;
                      })}
                      onRefresh={onArtworkRefresh}
                      pricingLines={lines}
                      benefitContext="selection"
                      preparation={line.preparation}
                      onPreparationChange={value => setDraftPreparation(current => ({ ...current, [index]: value }))}
                      onSelect={async (id, title) => { setDraftArtworks(current => ({ ...current, [index]: id })); if (title) { setDraftNames(current => ({ ...current, [index]: title })); setDraftPreparation(current => ({ ...current, [index]: "customer" })); } }}
                    />
                  </div>
                )) : <p className={styles.muted}>Informe a quantidade de produtos para anexar sua arte.</p>}
              </div> : null}
            </section>
          ) : null}
          {product.nfcEnabled && settings.nfcEnabled && !preview ? <NfcChoicePanel key={nfcReset} value={nfcChoice} api={api} base={base} disabled={disabled || adding} onChange={setNfcChoice} onPendingChange={setNfcPending}/> : null}
          {nfcUnavailable ? <p role="status" className={styles.muted}>Este produto com NFC está temporariamente indisponível. Fale com a loja.</p> : null}
          <button
            className={`${styles.primary} w-full`}
            disabled={disabled || nfcPending || nfcUnavailable || !price || Boolean(deliveryIssue) || artworkBusy || adding || (unusedArtworks > 0 && !allowUnused)}
            onClick={() => void addToCart()}
          >
            {adding || artworkBusy ? <Loader2 className="animate-spin motion-reduce:animate-none" size={18} /> : <ShoppingBag size={18} />}
            {adding ? "Adicionando..." : artworkBusy ? "Salvando sua arte..." : quoting ? "Adicionar ao orçamento" : "Adicionar ao carrinho"}
          </button>
          {product.personalized ? (
            <p className="mt-3 text-sm text-zinc-500">
              {quoting ? "A arte é opcional para orçar. Você pode enviá-la e aprová-la antes de comprar." : product.artworkOptions?.allowTeamPreparation ? "Envie sua arte para a equipe preparar ou enquadre e aprove para receber o benefício disponível." : "O enquadramento e a aprovação de cada arte podem ser concluídos no carrinho."}
            </p>
          ) : null}
          {quantity.trim() ? <StoreDeliveryInquiry api={api} lines={lines} production={settings.production} disabled={Boolean(deliveryIssue)} disabledReason={deliveryIssue ?? undefined} /> : null}
        </section>
        {product.description.trim() || botton || magnet ? <section className={styles.productDescription} aria-label="Descrição do produto">
          <h2>Sobre este produto</h2>
          {product.description.trim().split(/\n\s*\n/).filter(Boolean).map((paragraph, index) => <p key={index}>{paragraph}</p>)}
          {botton ? <p>{botton.description}</p> : null}
          {magnet ? <p>{magnet.description}</p> : null}
        </section> : null}
      </div>
      <StoreProductQuestions product={product} settings={settings}/>
      {confirmation ? <aside className={styles.cartConfirmation} aria-label={quoting ? "Item adicionado ao orçamento" : "Confirmação do carrinho"}>
        <button type="button" className={styles.confirmationClose} title="Fechar confirmação" aria-label="Fechar confirmação" onClick={() => setConfirmation(null)}><X size={18} /></button>
        <img className={styles.confirmationImage} src={product.imageUrl} alt="" width={64} height={64} />
        <div role="status" aria-live="polite" className={styles.confirmationMessage}>
          <span className={styles.confirmationHeading}><CheckCircle2 size={20} aria-hidden="true" />{quoting ? "Produto adicionado ao orçamento" : "Produto adicionado ao carrinho"}</span>
          <strong>{product.name}</strong>
          <p>{confirmation.quantity.toLocaleString("pt-BR")} {confirmation.quantity === 1 ? "unidade" : "unidades"}{product.personalized ? ` · ${confirmation.groups} ${confirmation.groups === 1 ? "arte" : "artes"}` : ""}</p>
          {confirmation.artworks ? <small>{confirmation.artworks} {confirmation.artworks === 1 ? "arte já anexada" : "artes já anexadas"}</small> : null}
        </div>
        <Link href={quoting ? `${base}/orcamento` : `${base}/carrinho`} className={`${styles.primary} ${styles.confirmationLink}`}>{quoting ? "Ver meu orçamento" : "Ver carrinho"}<ArrowRight size={17} /></Link>
      </aside> : null}
    </>
  );
}
function PreviewCheckout({
  cart,
  settings,
  base,
  products,
}: {
  cart: Cart;
  settings: StoreSettings;
  base: string;
  products: Product[];
}) {
  const [complete, setComplete] = useState(false);
  const [error, setError] = useState("");
  if (complete)
    return (
      <section className="max-w-xl space-y-4" role="status">
        <Check className="text-emerald-600" size={32} />
        <h2 className="text-xl font-semibold">Simulação concluída</h2>
        <p>
          Nenhum pedido ou cobrança foi criado. As artes aprovadas continuam no
          carrinho desta prévia.
        </p>
        <Link className={styles.primary} href={`${base}/carrinho`}>
          Voltar às artes <ArrowRight size={17} />
        </Link>
      </section>
    );
  return (
    <>
      {error ? (
        <p role="alert" className="mb-4 text-sm text-red-600">
          {error}{" "}
          <Link className="underline" href={`${base}/carrinho`}>
            Revisar artes
          </Link>
        </p>
      ) : null}
      <Checkout
        products={products}
        cart={cart}
        api={`/api${base}`}
        settings={settings}
        base={base}
        preview
        disabled={false}
        onSubmit={async () => {
          const missing = pendingCartArtworks(cart.lines, products, cart.artworks).length > 0;
          if (missing) {
            setError(
              "Envie, enquadre e aprove a arte de cada produto personalizado antes de concluir.",
            );
            return;
          }
          setError("");
          setComplete(true);
        }}
      />
    </>
  );
}

function Empty({
  text,
  href,
  label,
}: {
  text: string;
  href: string;
  label: string;
}) {
  return (
    <div className="py-14 text-center">
      <ShoppingBag className="mx-auto mb-5 text-zinc-400" size={40} />
      <p className="mb-6 text-zinc-500">{text}</p>
      <Link href={href} className={styles.primary}>
        {label}
      </Link>
    </div>
  );
}
