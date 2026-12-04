"use client";
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { Cookie, X } from "lucide-react";
import { createStoreAnalytics, type AnalyticsConsent } from "./analytics-browser";
import { publicAnalyticsSettings, type AnalyticsEvent, type AnalyticsParameters, type AnalyticsSettings } from "@/domain/commerce/analytics";
import styles from "./analytics.module.css";

const noop = () => false;
const empty = { scope: "", active: false, internalActive: false, internalAvailable: false, internalOptOut: false, googleAvailable: false, available: false, consent: null as AnalyticsConsent, open: false, privacySignal: false, track: noop as (name: AnalyticsEvent, params?: AnalyticsParameters) => boolean, measure: noop as (name: AnalyticsEvent, params?: AnalyticsParameters) => boolean, once: noop as (key: string, name: AnalyticsEvent, params?: AnalyticsParameters) => boolean,
  setInternalOptOut: (() => {}) as (value: boolean) => void,
  showPreferences: () => {}, closePreferences: () => {}, choose: (() => {}) as (choice: "granted" | "denied") => void, setPage: (() => {}) as (path: string[]) => void, setTestMode: (() => {}) as (test: boolean) => void };
const Context = createContext(empty);
export const useStoreAnalytics = () => useContext(Context);

export function StoreAnalyticsProvider({ slug, settings, base, disabled, children }: { slug: string; settings?: AnalyticsSettings; base: string; disabled: boolean; children: React.ReactNode }) {
  const key = JSON.stringify(settings ?? {});
  const config = useMemo(() => publicAnalyticsSettings(JSON.parse(key)), [key]);
  const [runtime, setRuntime] = useState<ReturnType<typeof createStoreAnalytics> | null>(null);
  const [consent, setConsent] = useState<AnalyticsConsent>(null), [open, setOpen] = useState(false);
  const [internalOptOut, setInternalOptOut] = useState(false);
  useEffect(() => {
    if (disabled || !config.enabled && !config.internalEnabled) { setRuntime(null); setOpen(false); return; }
    const next = createStoreAnalytics(slug, config, base);
    next.start(); setRuntime(next); setConsent(next.getConsent()); setInternalOptOut(next.getInternalOptOut()); setOpen(config.enabled && next.getConsent() === null);
    return () => next.dispose();
  }, [slug, config, base, disabled]);
  const choose = useCallback((choice: "granted" | "denied") => { if (runtime) setConsent(runtime.choose(choice)); setOpen(false); }, [runtime]);
  const value = useMemo(() => runtime && !disabled ? {
    scope: `${slug}:${config.measurementId}`, active: config.enabled && consent === "granted" && !runtime.privacySignal,
    internalActive: config.internalEnabled && config.privacyReviewed && !internalOptOut && !runtime.privacySignal,
    internalAvailable: config.internalEnabled, googleAvailable: config.enabled, internalOptOut, available: true, consent, open, privacySignal: runtime.privacySignal,
    track: runtime.track, measure: runtime.measure, once: runtime.once, choose, showPreferences: () => setOpen(true), closePreferences: () => setOpen(false), setPage: runtime.setPage, setTestMode: runtime.setTestMode,
    setInternalOptOut: (value: boolean) => setInternalOptOut(runtime.setInternalOptOut(value)),
  } : empty, [runtime, disabled, config.enabled, config.internalEnabled, config.privacyReviewed, config.measurementId, slug, consent, internalOptOut, open, choose]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function StoreAnalyticsConsent() {
  const analytics = useStoreAnalytics();
  if (!analytics.available) return null;
  return <>
    <div className={styles.preferences}><button type="button" onClick={analytics.showPreferences}><Cookie size={16}/>Privacidade e cookies</button></div>
    {analytics.open ? <section className={styles.consent} role="region" aria-label="Preferências de privacidade">
      <div className={styles.consentHeading}><h2>Sua privacidade, sua escolha</h2>{analytics.consent || !analytics.googleAvailable ? <button type="button" onClick={analytics.closePreferences} aria-label="Fechar preferências" title="Fechar preferências"><X size={18}/></button> : null}</div>
      <p>Usamos cookies necessários para manter seu carrinho e acesso. Você pode comprar e orçar sem permitir o Google Analytics.</p>
      {analytics.internalAvailable ? <><p>Contadores internos ajudam a melhorar a loja, agrupados por dia e produto, sem identificar visitantes ou criar perfis individuais. Não são enviados ao Google.</p><label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={analytics.internalOptOut || analytics.privacySignal} disabled={analytics.privacySignal} onChange={event => analytics.setInternalOptOut(event.target.checked)}/>Não participar das estatísticas internas</label></> : null}
      {analytics.privacySignal ? <p>Respeitamos o sinal de privacidade do seu navegador. A coleta de métricas está desativada.</p> : null}
      {analytics.googleAvailable ? <><p>Somente com sua permissão, usamos também o Google Analytics para analisar a navegação.</p><div className={styles.consentActions}><button type="button" onClick={() => analytics.choose("denied")}>Recusar Google Analytics</button><button type="button" disabled={analytics.privacySignal} onClick={() => analytics.choose("granted")}>Aceitar Google Analytics</button></div></> : null}
    </section> : null}
  </>;
}
