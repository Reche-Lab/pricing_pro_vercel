"use client";
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { Cookie, X } from "lucide-react";
import { createStoreAnalytics, type AnalyticsConsent } from "./analytics-browser";
import { publicAnalyticsSettings, type AnalyticsEvent, type AnalyticsParameters, type AnalyticsSettings } from "@/domain/commerce/analytics";
import styles from "./analytics.module.css";

const noop = () => false;
const empty = { scope: "", active: false, internalActive: false, internalAvailable: false, internalOptOut: false, googleAvailable: false, available: false, consent: null as AnalyticsConsent, open: false, privacySignal: false, track: noop as (name: AnalyticsEvent, params?: AnalyticsParameters) => boolean, measure: noop as (name: AnalyticsEvent, params?: AnalyticsParameters) => boolean, once: noop as (key: string, name: AnalyticsEvent, params?: AnalyticsParameters) => boolean,
  trafficAvailable: false, trafficConsent: null as AnalyticsConsent, chooseTraffic: (() => {}) as (choice: "granted" | "denied") => void,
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
  const [trafficConsent, setTrafficConsent] = useState<AnalyticsConsent>(null);
  useEffect(() => {
    if (disabled || !config.enabled && !config.internalEnabled) { setRuntime(null); setOpen(false); return; }
    const next = createStoreAnalytics(slug, config, base);
    next.start(); setRuntime(next); setConsent(next.getConsent()); setTrafficConsent(next.getTrafficConsent()); setInternalOptOut(next.getInternalOptOut());
    setOpen(!next.privacySignal && (config.enabled && next.getConsent() === null || config.trafficEnabled && next.getTrafficConsent() === null));
    return () => next.dispose();
  }, [slug, config, base, disabled]);
  const choose = useCallback((choice: "granted" | "denied") => { if (runtime) setConsent(runtime.choose(choice)); setOpen(false); }, [runtime]);
  const value = useMemo(() => runtime && !disabled ? {
    scope: `${slug}:${config.measurementId}`, active: config.enabled && consent === "granted" && !runtime.privacySignal,
    internalActive: config.internalEnabled && config.privacyReviewed && !internalOptOut && !runtime.privacySignal,
    internalAvailable: config.internalEnabled, googleAvailable: config.enabled, internalOptOut, available: true, consent, open, privacySignal: runtime.privacySignal,
    trafficAvailable: config.trafficEnabled, trafficConsent,
    chooseTraffic: (choice: "granted" | "denied") => { setTrafficConsent(runtime.chooseTraffic(choice)); if (!config.enabled || consent !== null) setOpen(false); },
    track: runtime.track, measure: runtime.measure, once: runtime.once, choose, showPreferences: () => setOpen(true), closePreferences: () => setOpen(false), setPage: runtime.setPage, setTestMode: runtime.setTestMode,
    setInternalOptOut: (value: boolean) => setInternalOptOut(runtime.setInternalOptOut(value)),
  } : empty, [runtime, disabled, config.enabled, config.internalEnabled, config.trafficEnabled, config.privacyReviewed, config.measurementId, slug, consent, trafficConsent, internalOptOut, open, choose]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function StoreAnalyticsConsent() {
  const analytics = useStoreAnalytics();
  if (!analytics.available) return null;
  return <>
    <div className={styles.preferences}><button type="button" onClick={analytics.showPreferences}><Cookie size={16}/>Privacidade e cookies</button></div>
    {analytics.open ? <section className={styles.consent} role="region" aria-label="Preferências de privacidade">
      <div className={styles.consentHeading}><h2>Sua privacidade, sua escolha</h2><button type="button" onClick={analytics.closePreferences} aria-label="Fechar preferências" title="Continuar sem permitir métricas opcionais"><X size={18}/></button></div>
      <p>Carrinho e acesso usam cookies necessários. Você pode comprar e orçar sem permitir métricas opcionais.</p>
      {analytics.internalAvailable ? <><p>Contadores por dia e produto não identificam visitantes nem são enviados ao Google.</p><label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={analytics.internalOptOut || analytics.privacySignal} disabled={analytics.privacySignal} onChange={event => analytics.setInternalOptOut(event.target.checked)}/>Não participar das estatísticas internas</label></> : null}
      {analytics.privacySignal ? <p>Respeitamos o sinal de privacidade do seu navegador. A coleta de métricas está desativada.</p> : null}
      {analytics.trafficAvailable ? <><p>Para contar visitas e retornos, podemos usar um código aleatório neste navegador por até 90 dias. Sem nome, contato ou envio ao Google. Você pode retirar a permissão aqui.</p><div className={styles.consentActions}><button type="button" aria-pressed={analytics.trafficConsent === "denied"} onClick={() => analytics.chooseTraffic("denied")}>Recusar visitas</button><button type="button" aria-pressed={analytics.trafficConsent === "granted"} disabled={analytics.privacySignal || analytics.internalOptOut} onClick={() => analytics.chooseTraffic("granted")}>Permitir visitas</button></div></> : null}
      {analytics.googleAvailable ? <><p>Somente com sua permissão, usamos também o Google Analytics para analisar a navegação.</p><div className={styles.consentActions}><button type="button" onClick={() => analytics.choose("denied")}>Recusar Google Analytics</button><button type="button" disabled={analytics.privacySignal} onClick={() => analytics.choose("granted")}>Aceitar Google Analytics</button></div></> : null}
    </section> : null}
  </>;
}
