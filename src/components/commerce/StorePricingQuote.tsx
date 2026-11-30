"use client";
import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Download, FileCheck2, ImagePlus, Loader2, ShieldCheck } from "lucide-react";
import type { cartView } from "@/repositories/commerce";
import type { readStorePricingQuote } from "@/repositories/commerce-pricing-quotes";
import { BuyerLogin } from "./StoreBuyerLogin";
import { StoreOrderSummary } from "./StoreOrderSummary";
import { storeMoney, storeRequest } from "./store-http";
import styles from "./store.module.css";
import q from "./quote.module.css";
type Quote = Awaited<ReturnType<typeof readStorePricingQuote>>;
type Cart = Awaited<ReturnType<typeof cartView>>;

export function StorePricingQuote({ api, base, token, cart, onSaved }: { api: string; base: string; token: string; cart: Cart | null; onSaved: () => Promise<void> }) {
  const [quote, setQuote] = useState<Quote | null>(null), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const [login, setLogin] = useState(false), [replace, setReplace] = useState(false);
  const [savedId, setSavedId] = useState("");
  const autoSaved = useRef("");
  const lock = useRef(false), router = useRouter();
  useEffect(() => {
    let active = true; setQuote(null); setError("");
    void storeRequest(`${api}/pricing-quotes/${encodeURIComponent(token)}`).then(result => { if (active) setQuote(result.quote); }).catch(cause => { if (active) setError(cause.message); });
    return () => { active = false; };
  }, [api, token]);
  const differentCart = Boolean(cart?.lines.length && cart.pricingQuote?.quoteId !== quote?.id);
  async function save(current: Cart, activateCart = true) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError("");
    try {
      const result = await storeRequest(`${api}/pricing-quotes/${encodeURIComponent(token)}`, "POST", { revision: current.revision, confirmReplace: !current.lines.length || current.pricingQuote?.quoteId === quote?.id || replace, activateCart });
      setSavedId(result.quoteId);
      if (activateCart) { await onSaved(); router.push(`${base}/checkout`); }
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível salvar este orçamento."); }
    finally { lock.current = false; setBusy(false); }
  }
  useEffect(() => {
    if (!quote || !cart?.customer) return;
    const key = `${api}:${token}:${cart.customer.id}`;
    if (autoSaved.current === key) return;
    autoSaved.current = key;
    void save(cart, false);
    // Save the proposal once the buyer's verified identity is available, without replacing their cart.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, token, quote, cart?.customer?.id]);
  if (!quote) return <section className={q.page}>{error ? <p role="alert" className={q.error}>{error}</p> : <p role="status" className="flex items-center gap-2"><Loader2 size={18} className="animate-spin"/>Abrindo seu orçamento…</p>}</section>;
  return <section className={q.page} aria-label="Orçamento enviado pela loja">
    <header className={q.header}><div><p className={q.muted}>Preparado pela equipe da loja</p><h1 className={styles.title}>Seu orçamento</h1><p>{quote.customerName ? `${quote.customerName}, confira ` : "Confira "}os produtos e as condições que preparamos para você.</p></div><span className={q.badge}><FileCheck2 size={17}/>Proposta personalizada</span></header>
    <div className={q.layout}>
      <div className={q.items}>
        {quote.items.map(item => <article key={item.id} className={q.savedRow}><div><strong>{item.name}</strong><small>{item.quantity} un. × {storeMoney(item.unitCents)}{item.artworkName ? ` · ${item.artworkName}` : ""}</small>{item.personalized && !item.hasArtwork ? <p className="mt-2 flex items-start gap-2 text-sm" style={{ color: "var(--product-accent)" }}><ImagePlus size={16} className="mt-0.5 shrink-0"/>Anexe a arte deste item no carrinho antes do pagamento.</p> : null}</div><strong>{storeMoney(item.totalCents)}</strong></article>)}
        {quote.notes ? <details className={q.details}><summary>Observações do orçamento</summary><p className="whitespace-pre-wrap py-3 text-sm leading-6">{quote.notes}</p></details> : null}
        <p className={q.muted}><ShieldCheck size={16} className="mr-1 inline"/>Ao validar seu e-mail, este orçamento fica salvo em <strong>Meus orçamentos</strong>, mesmo se você decidir comprar depois. Os dados já cadastrados serão recuperados para conferência.</p>
        {quote.customerEmail ? <p className={q.muted}>Use o e-mail cadastrado na proposta: <strong>{quote.customerEmail}</strong>.</p> : null}
        {savedId ? <p role="status" className={q.badge}><FileCheck2 size={16}/>Salvo na sua conta. <Link className="underline" href={`${base}/orcamentos/${savedId}`}>Abrir em Meus orçamentos</Link></p> : null}
        {differentCart ? <label className="flex min-h-11 items-start gap-2 py-3 text-sm"><input type="checkbox" className="mt-1" checked={replace} onChange={event => setReplace(event.target.checked)}/>Substituir os itens atuais do carrinho pelos deste orçamento. Nenhum pedido será pago agora.</label> : null}
        {login && !cart?.customer ? <BuyerLogin api={api} disabled={busy} onLogged={async () => {
          await onSaved();
          setLogin(false);
        }}/> : null}
        {error ? <p role="alert" className={q.error}>{error}</p> : null}
      </div>
      <aside className={styles.summary}><h2 className="font-semibold">Condições do orçamento</h2>
        <StoreOrderSummary subtotal={quote.subtotalCents - quote.discountCents} quoteDiscountCents={quote.discountCents} shipping={quote.shippingCents}/>
        {quote.expiresAt ? <p className={`${styles.muted} mt-4`}>Link válido até {new Date(quote.expiresAt).toLocaleString("pt-BR")}.</p> : null}
        <a className={`${styles.secondary} mt-5 w-full`} href={`${api}/pricing-quotes/${encodeURIComponent(token)}/pdf`}><Download size={17}/>Baixar orçamento PDF</a>
        <button type="button" className={`${styles.primary} mt-3 w-full`} disabled={busy || !cart || Boolean(cart.customer && differentCart && !replace)} onClick={() => { if (!cart) return; if (!cart.customer) setLogin(true); else void save(cart); }}>{busy ? <Loader2 size={17} className="animate-spin"/> : <ArrowRight size={17}/>} {busy ? "Salvando na sua conta…" : cart?.customer ? "Continuar compra" : "Entrar e salvar orçamento"}</button>
        <p className={`${styles.muted} mt-3`}>Depois, confira faturamento e entrega, anexe as artes pendentes e escolha como pagar.</p>
        {cart?.customer ? <Link className="mt-4 inline-block text-sm underline" href={`${base}/orcamentos`}>Ver meus orçamentos</Link> : null}
      </aside>
    </div>
  </section>;
}
