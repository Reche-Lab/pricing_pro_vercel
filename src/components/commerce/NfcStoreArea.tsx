"use client";
import React from "react";
import { NfcGuide } from "./NfcGuide";
import { NfcManager } from "./NfcManager";
import { BuyerLogin } from "./StoreBuyerLogin";
import { BuyerSessionBoundary } from "./BuyerSessionBoundary";
import type { cartView } from "@/repositories/commerce";
import s from "./nfc.module.css";
import type { NfcPolicy } from "@/domain/commerce/nfc-policy";

export function NfcStoreArea({ api, base, cart, error, refresh, preview, testMode, enabled, manage, imageUrl, policy }: {
  api: string; base: string; cart: Awaited<ReturnType<typeof cartView>> | null; error: string; refresh: () => Promise<void>;
  preview: boolean; testMode: boolean; enabled: boolean; manage: boolean; imageUrl?: string;
  policy?: NfcPolicy;
}) {
  if (!cart && (manage || testMode)) return <BuyerSessionBoundary cart={cart} error={error} api={api} refresh={refresh} preview={preview}>{null}</BuyerSessionBoundary>;
  if (testMode && !enabled) return <section className={s.area}><h1 className="text-2xl font-semibold">Meu NFC · acesso de teste</h1><p className={`${s.muted} mt-3`}>Entre com um e-mail autorizado pela loja para experimentar a criação de páginas e QR Codes.</p>{cart?.customer ? <p role="status" className={`${s.notice} mt-4`}>Este e-mail não está na lista de teste. Fale com a equipe da loja.</p> : <BuyerLogin api={api} onLogged={refresh} disabled={false}/>}</section>;
  if (!manage) return <NfcGuide base={base} api={api} imageUrl={imageUrl}/>;
  if (cart?.customer) return <NfcManager key={`${api}:${cart.customer.id}`} api={api}/>;
  return <>
    <NfcManager api={api} demo initialPolicy={policy} onSignIn={() => document.getElementById("nfc-login")?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" })}/>
    <section id="nfc-login" className="scroll-mt-24"><BuyerSessionBoundary cart={cart} error={error} api={api} refresh={refresh} preview={preview}>{null}</BuyerSessionBoundary></section>
  </>;
}
