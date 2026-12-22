"use client";
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, Cookie, ShieldCheck, SlidersHorizontal, X } from "lucide-react";
import { createStoreAnalytics, type AnalyticsConsent } from "./analytics-browser";
import { publicAnalyticsSettings, type AnalyticsEvent, type AnalyticsParameters, type AnalyticsSettings } from "@/domain/commerce/analytics";
import styles from "./analytics.module.css";

const noop = () => false;
type PrivacyPreferences = { internal: boolean; traffic: boolean; google: boolean; ads?: boolean };
const empty = { scope: "", active: false, internalActive: false, internalAvailable: false, internalOptOut: false, googleAvailable: false, available: false, consent: null as AnalyticsConsent, open: false, privacySignal: false, track: noop as (name: AnalyticsEvent, params?: AnalyticsParameters) => boolean, measure: noop as (name: AnalyticsEvent, params?: AnalyticsParameters) => boolean, once: noop as (key: string, name: AnalyticsEvent, params?: AnalyticsParameters) => boolean,
  privacyHref: "/politica-de-privacidade", savePreferences: (() => {}) as (preferences: PrivacyPreferences) => void,
  trafficAvailable: false, trafficConsent: null as AnalyticsConsent, chooseTraffic: (() => {}) as (choice: "granted" | "denied") => void,
  setInternalOptOut: (() => {}) as (value: boolean) => void,
  showPreferences: () => {}, closePreferences: () => {}, choose: (() => {}) as (choice: "granted" | "denied") => void, setPage: (() => {}) as (path: string[]) => void, setTestMode: (() => {}) as (test: boolean) => void };
const emptyValue = { ...empty, adsAvailable: false, adsActive: false, adsConsent: null as AnalyticsConsent };
const Context = createContext(emptyValue);
export const useStoreAnalytics = () => useContext(Context);

export function StoreAnalyticsProvider({ slug, settings, base, disabled, children }: { slug: string; settings?: AnalyticsSettings; base: string; disabled: boolean; children: React.ReactNode }) {
  const key = JSON.stringify(settings ?? {});
  const config = useMemo(() => publicAnalyticsSettings(JSON.parse(key)), [key]);
  const [runtime, setRuntime] = useState<ReturnType<typeof createStoreAnalytics> | null>(null);
  const [consent, setConsent] = useState<AnalyticsConsent>(null), [open, setOpen] = useState(false);
  const [internalOptOut, setInternalOptOut] = useState(false);
  const [trafficConsent, setTrafficConsent] = useState<AnalyticsConsent>(null);
  const [adsConsent, setAdsConsent] = useState<AnalyticsConsent>(null);
  useEffect(() => {
    if (disabled || !config.enabled && !config.internalEnabled && !config.adsEnabled) { setRuntime(null); setOpen(false); return; }
    const next = createStoreAnalytics(slug, config, base);
    next.start(); setRuntime(next); setConsent(next.getConsent()); setAdsConsent(next.getAdsConsent()); setTrafficConsent(next.getTrafficConsent()); setInternalOptOut(next.getInternalOptOut());
    setOpen(!next.privacySignal && (config.enabled && next.getConsent() === null || config.adsEnabled && next.getAdsConsent() === null || config.trafficEnabled && next.getTrafficConsent() === null));
    return () => next.dispose();
  }, [slug, config, base, disabled]);
  const choose = useCallback((choice: "granted" | "denied") => { if (runtime) setConsent(runtime.choose(choice)); setOpen(false); }, [runtime]);
  const savePreferences = useCallback((preferences: PrivacyPreferences) => {
    if (!runtime) return;
    const allowed = !runtime.privacySignal;
    setInternalOptOut(runtime.setInternalOptOut(!preferences.internal || !allowed));
    if (config.trafficEnabled) setTrafficConsent(runtime.chooseTraffic(preferences.internal && preferences.traffic && allowed ? "granted" : "denied"));
    if (config.enabled) setConsent(runtime.choose(preferences.google && allowed ? "granted" : "denied"));
    if (config.adsEnabled) setAdsConsent(runtime.chooseAds(preferences.ads && allowed ? "granted" : "denied"));
    setOpen(false);
  }, [runtime, config.trafficEnabled, config.enabled, config.adsEnabled]);
  const closePreferences = useCallback(() => {
    // Dismissing an unanswered notice is not consent, and must not prompt on every page.
    if (runtime && (config.enabled && runtime.getConsent() === null || config.adsEnabled && runtime.getAdsConsent() === null || config.trafficEnabled && runtime.getTrafficConsent() === null)) {
      savePreferences({ internal: false, traffic: false, google: false });
    } else setOpen(false);
  }, [runtime, config.enabled, config.adsEnabled, config.trafficEnabled, savePreferences]);
  const value = useMemo(() => runtime && !disabled ? {
    scope: `${slug}:${config.measurementId}`, active: config.enabled && consent === "granted" && !runtime.privacySignal,
    adsAvailable: config.adsEnabled, adsActive: config.adsEnabled && adsConsent === "granted" && !runtime.privacySignal, adsConsent,
    internalActive: config.internalEnabled && config.privacyReviewed && !internalOptOut && !runtime.privacySignal,
    internalAvailable: config.internalEnabled, googleAvailable: config.enabled, internalOptOut, available: true, consent, open, privacySignal: runtime.privacySignal,
    trafficAvailable: config.trafficEnabled, trafficConsent,
    privacyHref: `${base}/politica-de-privacidade`, savePreferences,
    chooseTraffic: (choice: "granted" | "denied") => { setTrafficConsent(runtime.chooseTraffic(choice)); if (!config.enabled || consent !== null) setOpen(false); },
    track: runtime.track, measure: runtime.measure, once: runtime.once, choose, showPreferences: () => setOpen(true), closePreferences, setPage: runtime.setPage, setTestMode: runtime.setTestMode,
    setInternalOptOut: (value: boolean) => setInternalOptOut(runtime.setInternalOptOut(value)),
  } : emptyValue, [runtime, disabled, config.enabled, config.adsEnabled, config.internalEnabled, config.trafficEnabled, config.privacyReviewed, config.measurementId, slug, consent, adsConsent, trafficConsent, internalOptOut, open, choose, base, savePreferences, closePreferences]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function StoreAnalyticsConsent() {
  const analytics = useStoreAnalytics();
  const [customizing, setCustomizing] = useState(false), [feedback, setFeedback] = useState(false);
  const [draft, setDraft] = useState<PrivacyPreferences>({ internal: false, traffic: false, google: false });
  const heading = useRef<HTMLHeadingElement>(null), personalize = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!feedback) return;
    const timer = setTimeout(() => setFeedback(false), 2200);
    return () => clearTimeout(timer);
  }, [feedback]);
  useEffect(() => { if (customizing && analytics.open) heading.current?.focus(); }, [customizing, analytics.open]);
  function customize() {
    setFeedback(false);
    setDraft({ internal: analytics.internalAvailable && !analytics.internalOptOut && !analytics.privacySignal,
      traffic: analytics.trafficAvailable && analytics.trafficConsent === "granted" && !analytics.internalOptOut && !analytics.privacySignal,
      google: analytics.googleAvailable && analytics.consent === "granted" && !analytics.privacySignal,
      ads: analytics.adsAvailable && analytics.adsConsent === "granted" && !analytics.privacySignal });
    setCustomizing(true); analytics.showPreferences();
  }
  function save(preferences: PrivacyPreferences) {
    analytics.savePreferences(preferences); setCustomizing(false); setFeedback(true);
  }
  function back() { setCustomizing(false); requestAnimationFrame(() => personalize.current?.focus()); }
  function dismiss() { analytics.closePreferences(); setCustomizing(false); }
  if (!analytics.available) return null;
  return <>
    <div className={styles.preferences}><button type="button" onClick={customize}><Cookie size={16}/>Privacidade e cookies</button></div>
    {feedback && !analytics.open ? <div className={`${styles.notice} ${styles.confirmation}`} role="status" aria-live="polite" aria-atomic="true"><span className={styles.confirmationIcon}><Check size={22}/></span><div><strong>Tudo certo!</strong><span>Sua escolha foi salva. Aproveite a loja.</span></div></div> : null}
    {analytics.open ? <section className={`${styles.notice} ${customizing ? styles.customizing : styles.consent}`} role="region" aria-label="Preferências de privacidade" onKeyDown={event => { if (event.key === "Escape") { event.stopPropagation(); if (customizing) back(); else dismiss(); } }}>
      <button type="button" className={styles.close} onClick={dismiss} aria-label="Fechar preferências" title="Fechar preferências"><X size={18}/></button>
      {customizing ? <>
        <header className={styles.customHeading}><ShieldCheck size={22}/><h2 ref={heading} tabIndex={-1}>Suas preferências</h2></header>
        <p>Escolha o que faz sentido para você. Comprar e orçar funciona com qualquer escolha.</p>
        {analytics.privacySignal ? <p className={styles.privacySignal}>Seu navegador pediu mais privacidade. As medições estão desativadas.</p> : null}
        <div className={styles.options}>
          <div className={styles.option}><span><strong>Essenciais</strong><small>Mantêm seu carrinho, acesso e preferências funcionando.</small></span><span className={styles.alwaysOn}><Check size={14}/>Sempre ativos</span></div>
          {analytics.internalAvailable ? <label className={styles.option}><span><strong>Estatísticas da loja</strong><small>Contadores agrupados por dia e produto, sem identificar visitantes.</small></span><input type="checkbox" role="switch" aria-label="Estatísticas da loja" disabled={analytics.privacySignal} checked={draft.internal} onChange={event => setDraft(value => ({ ...value, internal: event.target.checked, traffic: event.target.checked && value.traffic }))}/></label> : null}
          {analytics.trafficAvailable ? <label className={styles.option}><span><strong>Visitas e retornos</strong><small>{draft.internal ? "Um código aleatório neste navegador por até 90 dias, sem nome ou contato." : "Disponível ao permitir as estatísticas da loja."}</small></span><input type="checkbox" role="switch" aria-label="Visitas e retornos" disabled={analytics.privacySignal || !draft.internal} checked={draft.traffic} onChange={event => setDraft(value => ({ ...value, traffic: event.target.checked }))}/></label> : null}
          {analytics.googleAvailable ? <label className={styles.option}><span><strong>Análise de navegação</strong><small>O Google Analytics ajuda a entender o uso da loja. Sem dados de cadastro ou artes.</small></span><input type="checkbox" role="switch" aria-label="Análise de navegação" disabled={analytics.privacySignal} checked={draft.google} onChange={event => setDraft(value => ({ ...value, google: event.target.checked }))}/></label> : null}
          {analytics.adsAvailable ? <label className={styles.option}><span><strong>Medição de anúncios</strong><small>Relaciona compras a anúncios do Google, com cookies e códigos de clique. Sem dados de cadastro ou artes e sem personalização de anúncios.</small></span><input type="checkbox" role="switch" aria-label="Medição de anúncios" disabled={analytics.privacySignal} checked={draft.ads ?? false} onChange={event => setDraft(value => ({ ...value, ads: event.target.checked }))}/></label> : null}
        </div>
        <div className={styles.customActions}><button type="button" className={styles.secondary} onClick={back}><ArrowLeft size={16}/>Voltar</button><button type="button" className={styles.accept} onClick={() => save(draft)}><Check size={16}/><span>Salvar preferências</span></button></div>
        <a className={styles.policy} href={analytics.privacyHref}>Política de privacidade</a>
      </> : <>
        <div className={styles.copy}><h2><Cookie size={20}/>Cookies do seu jeito</h2><p>Usamos cookies para manter seu carrinho e acesso. Com sua permissão, também analisamos o uso da loja{analytics.adsAvailable ? " e medimos compras originadas de anúncios do Google" : " para melhorar sua experiência"}.</p><div className={styles.links}><button ref={personalize} type="button" onClick={customize}><SlidersHorizontal size={14}/>Personalizar</button><a href={analytics.privacyHref}>Política de privacidade</a></div></div>
        <div className={styles.consentActions}><button type="button" className={styles.accept} disabled={analytics.privacySignal} onClick={() => save({ internal: true, traffic: true, google: true, ads: true })}><span>Aceitar opcionais</span><ArrowRight size={16}/></button><button type="button" className={styles.secondary} onClick={() => save({ internal: false, traffic: false, google: false, ads: false })}>Só os essenciais</button></div>
      </>}
    </section> : null}
  </>;
}
