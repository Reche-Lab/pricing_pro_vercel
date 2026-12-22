import { analyticsPage, publicAnalyticsSettings, safeAnalyticsParameters, type AnalyticsEvent, type AnalyticsParameters, type AnalyticsSettings } from "@/domain/commerce/analytics";
import { createEngagementCollector } from "./engagement-browser";
import { createTrafficIdentity } from "./traffic-browser";

type Tag = (...args: unknown[]) => void;
type AnalyticsWindow = Window & { gtag?: Tag; dataLayer?: unknown[]; navigator: Navigator & { globalPrivacyControl?: boolean } };
const denied = { analytics_storage: "denied", ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied" };
export type AnalyticsConsent = "granted" | "denied" | null;

export function createStoreAnalytics(slug: string, raw: AnalyticsSettings, base: string, browser: AnalyticsWindow = window) {
  const settings = publicAnalyticsSettings(raw), prefix = `commerce_${slug.replace(/[^a-z0-9]/gi, "_")}`;
  const consentKey = `${prefix}:metrics-consent:v1`, onceKey = `${prefix}:${settings.measurementId}:metrics-once:v1`;
  const oppositionKey = `${prefix}:internal-metrics-opt-out:v1`;
  const adsConsentKey = `${prefix}:ads-consent:v1`, purchaseKey = `${prefix}:purchases:v2`;
  let adsConsent: AnalyticsConsent = null;
  const purchases = new Set<string>(), configured = new Set<string>();
  let internalOptOut = false;
  let consent: AnalyticsConsent = null, disposed = false, blocked = false, started = false;
  let page = analyticsPage([]);
  const sent = new Set<string>();
  const privacySignal = browser.navigator.globalPrivacyControl === true || browser.navigator.doNotTrack === "1";
  try {
    const saved = JSON.parse(browser.localStorage.getItem(consentKey) || "null");
    if (saved && saved.expiresAt > Date.now() && ["granted", "denied"].includes(saved.choice)) consent = saved.choice;
    for (const key of JSON.parse(browser.sessionStorage.getItem(onceKey) || "[]").slice(-200)) if (typeof key === "string") sent.add(key);
  } catch { /* Metrics remain optional if browser storage is blocked. */ }
  try {
    const saved = JSON.parse(browser.localStorage.getItem(adsConsentKey) || "null");
    if (saved?.expiresAt > Date.now() && ["granted", "denied"].includes(saved.choice)) adsConsent = saved.choice;
    for (const key of JSON.parse(browser.localStorage.getItem(purchaseKey) || "[]").slice(-200)) if (typeof key === "string") purchases.add(key);
  } catch { /* Consent and deduplication still work in memory. */ }
  try { internalOptOut = browser.localStorage.getItem(oppositionKey) === "true"; } catch { /* Current preference still applies in memory. */ }
  try { browser.sessionStorage.removeItem(`${prefix}:engagement-visit:v1`); } catch { /* Remove the superseded visit identifier, never create another. */ }
  if (privacySignal) consent = adsConsent = "denied";
  const flag = `ga-disable-${settings.measurementId}`;
  const cookiePath = base || "/";
  function enabled() { return settings.enabled && consent === "granted" && !privacySignal && !blocked && !disposed; }
  function adsEnabled() { return settings.adsEnabled && adsConsent === "granted" && !privacySignal && !blocked && !disposed; }
  function googleConsent() { return { ...denied, analytics_storage: enabled() ? "granted" : "denied", ad_storage: adsEnabled() ? "granted" : "denied", ad_user_data: adsEnabled() ? "granted" : "denied" }; }
  function internalEnabled() {
    let opposed = internalOptOut;
    try { opposed ||= browser.localStorage.getItem(oppositionKey) === "true"; } catch { /* Current preference applies without storage. */ }
    return settings.internalEnabled && settings.privacyReviewed && !opposed && !privacySignal && !blocked && !disposed;
  }
  const traffic = createTrafficIdentity(slug, browser, () => settings.trafficEnabled && internalEnabled());
  const collector = createEngagementCollector(slug, browser, internalEnabled, traffic.identity);
  function tag() {
    browser.dataLayer ??= [];
    browser.gtag ??= function () {
      // Google expects the argument-list protocol, not arbitrary dataLayer objects.
      // eslint-disable-next-line prefer-rest-params
      browser.dataLayer!.push(arguments);
    };
    return browser.gtag;
  }
  function location() {
    const incoming = new URLSearchParams(browser.location.search), safe = new URLSearchParams();
    const sources = ["google", "bing", "facebook", "instagram", "whatsapp", "newsletter"], media = ["cpc", "ppc", "paid_social", "social", "email", "organic", "referral", "display", "affiliate"];
    if (sources.includes(incoming.get("utm_source") ?? "")) safe.set("utm_source", incoming.get("utm_source")!);
    if (media.includes(incoming.get("utm_medium") ?? "")) safe.set("utm_medium", incoming.get("utm_medium")!);
    if (adsEnabled()) for (const key of ["gclid", "gbraid", "wbraid"]) {
      const value = incoming.get(key);
      if (value && /^[A-Za-z0-9_-]{16,512}$/.test(value)) safe.set(key, value);
    }
    return `${browser.location.origin}${base}${page.path === "/" ? "/" : page.path}${safe.size ? `?${safe}` : ""}`;
  }
  function referrer() {
    try { const url = new URL(browser.document.referrer); return ["http:", "https:"].includes(url.protocol) ? url.origin : ""; } catch { return ""; }
  }
  function initialize() {
    if (!enabled() && !adsEnabled()) return;
    (browser as unknown as Record<string, unknown>)[flag] = !enabled();
    const gtag = tag();
    if (!started) { gtag("consent", "default", denied); gtag("js", new Date()); }
    gtag("consent", "update", googleConsent());
    for (const destination of [enabled() ? settings.measurementId : "", adsEnabled() ? settings.adsConversionId : ""].filter(Boolean)) {
      if (configured.has(destination)) continue;
      gtag("config", destination, { send_page_view: false, allow_google_signals: false, allow_ad_personalization_signals: false,
      cookie_prefix: prefix, cookie_domain: "none", cookie_path: cookiePath,
      page_location: location(), page_title: page.title, page_referrer: referrer(), ...(settings.debug ? { debug_mode: true } : {}) });
      configured.add(destination);
    }
    if (!browser.document.querySelector("script[data-commerce-ga4]")) {
      const script = browser.document.createElement("script");
      script.async = true; script.dataset.commerceGa4 = "true";
      script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(enabled() ? settings.measurementId : settings.adsConversionId)}`;
      browser.document.head.appendChild(script);
    }
    started = true;
  }
  function removeCookies() {
    for (const name of browser.document.cookie.split(";").map(value => value.split("=")[0].trim()).filter(name => name.startsWith(`${prefix}_`))) {
      for (const path of new Set([cookiePath, "/"])) browser.document.cookie = `${name}=; Max-Age=0; Path=${path}; SameSite=Lax`;
    }
  }
  function stop() {
    (browser as unknown as Record<string, unknown>)[flag] = !enabled();
    try { if (started) browser.gtag?.("consent", "update", googleConsent()); } catch { /* A third-party failure must not interrupt the store. */ }
  }
  function track(name: AnalyticsEvent, parameters: AnalyticsParameters = {}) {
    if (!enabled()) return false;
    const safe = safeAnalyticsParameters(parameters);
    try {
      initialize();
      browser.gtag!("event", name, { ...safe, send_to: settings.measurementId,
        page_location: location(), page_title: page.title, page_referrer: referrer(), transport_type: "beacon", ...(settings.debug ? { debug_mode: true } : {}) });
      return true;
    } catch { return false; }
  }
  return {
    getConsent: () => consent,
    getAdsConsent: () => adsConsent,
    chooseAds(choice: "granted" | "denied") {
      adsConsent = privacySignal ? "denied" : choice;
      try { browser.localStorage.setItem(adsConsentKey, JSON.stringify({ choice: adsConsent, expiresAt: Date.now() + 180 * 86400000 })); } catch { /* Honor the in-memory preference. */ }
      try { stop(); initialize(); if (!adsEnabled() && !enabled()) removeCookies(); } catch { /* Optional tags cannot block shopping. */ }
      return adsConsent;
    },
    getTrafficConsent: traffic.getConsent,
    chooseTraffic(choice: "granted" | "denied") {
      const result = traffic.choose(privacySignal ? "denied" : choice);
      if (result === "granted") collector.refreshTraffic();
      return result;
    },
    privacySignal,
    getInternalOptOut: () => internalOptOut,
    measure: collector.track,
    setInternalOptOut(value: boolean) {
      internalOptOut = value;
      if (value) { collector.cancel(); traffic.clear(); }
      try { browser.localStorage.setItem(oppositionKey, String(value)); } catch { /* Honor the current choice without storage. */ }
      return internalOptOut;
    },
    setPage(path: string[]) { page = analyticsPage(path); },
    start() { try { initialize(); } catch { /* Optional measurement cannot block rendering. */ } },
    choose(choice: Exclude<AnalyticsConsent, null>) {
      consent = privacySignal ? "denied" : choice;
      try { browser.localStorage.setItem(consentKey, JSON.stringify({ choice: consent, expiresAt: Date.now() + 180 * 86400000 })); } catch { /* The current choice still applies in memory. */ }
      try {
        if (consent === "granted") {
          if (started) browser.gtag?.("consent", "update", googleConsent());
          initialize();
        } else { stop(); if (!adsEnabled()) removeCookies(); }
      } catch { /* Keep the privacy choice even when a tag/storage is unavailable. */ }
      return consent;
    },
    track,
    once(key: string, name: AnalyticsEvent, parameters: AnalyticsParameters = {}) {
      if (name === "purchase" && parameters.transaction_id) {
        const safe = safeAnalyticsParameters(parameters);
        if (!safe.transaction_id || safe.value === undefined || safe.currency !== "BRL" || !safe.items?.length) return false;
        let queued = false;
        const gaKey = `${settings.measurementId}:${safe.transaction_id}`;
        const adsKey = `${settings.adsConversionId}/${settings.adsConversionLabel}:${safe.transaction_id}`;
        if (!purchases.has(gaKey) && !sent.has(key) && track(name, safe)) { purchases.add(gaKey); queued = true; }
        if (adsEnabled() && !purchases.has(adsKey)) try {
          initialize();
          browser.gtag!("event", "conversion", { send_to: `${settings.adsConversionId}/${settings.adsConversionLabel}`, transaction_id: safe.transaction_id,
            value: safe.value, currency: "BRL", page_location: location(), page_title: page.title, page_referrer: referrer(), allow_ad_personalization_signals: false });
          purchases.add(adsKey); queued = true;
        } catch { /* Leave the destination eligible for the next confirmed read. */ }
        if (queued) try { browser.localStorage.setItem(purchaseKey, JSON.stringify([...purchases].slice(-200))); } catch { /* In-memory deduplication applies. */ }
        return queued;
      }
      if (sent.has(key) || !track(name, parameters)) return false;
      sent.add(key);
      if (sent.size > 200) sent.delete(sent.values().next().value!);
      try { browser.sessionStorage.setItem(onceKey, JSON.stringify([...sent])); } catch { /* In-memory deduplication still applies. */ }
      return true;
    },
    setTestMode(value: boolean) {
      if (blocked === value) return;
      blocked = value;
      if (value) { collector.cancel(); traffic.clear(); stop(); }
      else { try { if (started) browser.gtag?.("consent", "update", googleConsent()); initialize(); } catch { /* No impact on shopping. */ } }
    },
    dispose() { disposed = true; collector.cancel(); stop(); },
  };
}
