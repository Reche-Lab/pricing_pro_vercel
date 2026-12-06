"use client";
import React from "react";
import { ChevronDown, Package, Trash2 } from "lucide-react";
import type { cartView, publicCommerceProduct } from "@/repositories/commerce";
import type { CartLine } from "@/domain/commerce/schemas";
import { StoreItemThumbnail } from "./StoreItemThumbnail";
import { cartItemPreview } from "@/domain/commerce/item-preview";
import { StorePriceBreakdown } from "./StorePriceBreakdown";
import { StoreQuoteQuantity } from "./StoreQuoteQuantity";
import styles from "./store.module.css";
import s from "./cart-items.module.css";
import { NfcChoicePanel } from "./NfcChoicePanel";

export function StoreCartItems({ cart, products, api, base = "", nfcEnabled, onNfcPending, disabled, quantitiesLocked = false, focusedItem, onUpdate, renderArtwork }: {
  cart: Awaited<ReturnType<typeof cartView>>;
  products: ReturnType<typeof publicCommerceProduct>[];
  api: string;
  base?: string; nfcEnabled?: boolean; onNfcPending?: (id: string, pending: boolean) => void;
  disabled: boolean;
  quantitiesLocked?: boolean;
  focusedItem?: string | null;
  onUpdate: (lines: CartLine[]) => Promise<boolean>;
  renderArtwork: (line: CartLine, product: ReturnType<typeof publicCommerceProduct>) => React.ReactNode;
}) {
  return <div className={s.items} aria-label="Grupos do carrinho">{cart.lines.map((line, index) => {
    const product = products.find(p => p.id === line.productId);
    const priced = cart.calculation?.items.find(item => item.id === line.id);
    const name = product?.name ?? "Produto indisponível";
    const group = line.artworkName || `Grupo ${index + 1}`;
    return <article key={line.id} id={`item-${line.id}`} tabIndex={-1} className={s.item} data-focused={focusedItem === line.id || undefined} aria-label={`${name} · ${group}`}>
      <header className={s.header}>
        {product ? <StoreItemThumbnail name={name} api={api} size={64} preview={cartItemPreview(product, cart.artworks.find(art => art.id === line.artworkId))}/> : null}
        <div className={s.heading}><h2>{name}</h2><p>{line.quantity} unidades{product?.personalized ? ` · ${group}` : ""}</p></div>
        <button type="button" className={s.remove} title={quantitiesLocked ? "Este item faz parte de um orçamento negociado. Solicite a alteração à loja." : `Remover ${group}`} aria-label={`Remover ${name} · ${group}`} disabled={disabled || quantitiesLocked} onClick={() => void onUpdate(cart.lines.filter(item => item.id !== line.id))}><Trash2 size={18}/></button>
      </header>
      <div className={`${s.prices} ${styles.cartPrices}`}>{priced && product ? <StorePriceBreakdown compact quantity={line.quantity} originalUnitCents={product.offer.originalUnitCents} price={{ totalCents: priced.totalCents + (priced.quoteDiscountCents ?? 0), artworkDiscountCents: priced.artworkDiscountCents, items: [priced] }}/> : <p>Remova o item indisponível para continuar.</p>}</div>
      {product && !quantitiesLocked ? <details className={s.quantity}><summary><Package size={16}/>{line.quantity} unidades · alterar quantidade<ChevronDown size={15}/></summary><StoreQuoteQuantity key={line.id} value={line.quantity} label={`${name} · ${group}`} disabled={disabled} onCommit={quantity => onUpdate(cart.lines.map(item => item.id === line.id ? { ...item, quantity } : item))}/></details> : null}
      {product?.personalized ? renderArtwork(line, product) : null}
      {product?.nfcEnabled && nfcEnabled ? <NfcChoicePanel value={line.nfc} api={api} base={base} disabled={disabled} onPendingChange={pending => onNfcPending?.(line.id, pending)} onChange={async nfc => { if (!await onUpdate(cart.lines.map(item => item.id === line.id ? { ...item, nfc } : item))) throw new Error("A opção NFC não foi salva. Confira o carrinho e tente novamente."); }}/> : null}
      {focusedItem === line.id ? <span className="sr-only">Grupo selecionado para revisão</span> : null}
    </article>;
  })}</div>;
}
