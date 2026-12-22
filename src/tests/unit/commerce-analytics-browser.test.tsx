import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createStoreAnalytics } from "@/components/commerce/analytics-browser";
import { StoreAnalyticsConsent, StoreAnalyticsProvider, useStoreAnalytics } from "@/components/commerce/StoreAnalytics";
import { analyticsSettingsSchema } from "@/domain/commerce/analytics";
const config = analyticsSettingsSchema.parse({ enabled: true, privacyReviewed: true, measurementId: "G-ABC1234567" });
const win = window as unknown as { gtag?: (...args: unknown[]) => void; dataLayer?: IArguments[]; [key: string]: unknown };
const commands = () => (win.dataLayer ?? []).map(command => Array.from(command));
const events = () => commands().filter(command => command[0] === "event");
const adsConfig = { ...config, adsEnabled: true, adsConversionId: "AW-123456789", adsConversionLabel: "Purchase_abC-123" };
const purchase = { currency: "BRL" as const, transaction_id: "aaaaaaaa-0000-4000-8000-000000000001", value: 24, shipping: 8, items: [{ item_id: "product", item_name: "Botton", price: 12, quantity: 2 }] };
afterEach(() => {
  cleanup(); localStorage.clear(); sessionStorage.clear();
  document.querySelectorAll("script[data-commerce-ga4]").forEach(script => script.remove());
  delete win.gtag; delete win.dataLayer; delete win["ga-disable-G-ABC1234567"];
  history.replaceState({}, "", "/");
  for (const name of document.cookie.split(";").map(part => part.split("=")[0].trim())) document.cookie = `${name}=;Max-Age=0;Path=/`;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
describe("consent-gated store measurement", () => {
  it("requires independent advertising consent and deduplicates each destination across sessions", () => {
    const tracker = createStoreAnalytics("shop", adsConfig, "");
    tracker.choose("granted"); tracker.once("purchase:paid", "purchase", purchase);
    expect(events().filter(event => event[1] === "purchase")).toHaveLength(1);
    expect(events().filter(event => event[1] === "conversion")).toHaveLength(0);
    tracker.chooseAds("granted"); tracker.once("purchase:paid", "purchase", purchase);
    expect(events().filter(event => event[1] === "purchase")).toHaveLength(1);
    expect(events().filter(event => event[1] === "conversion")).toEqual([["event", "conversion", expect.objectContaining({ send_to: "AW-123456789/Purchase_abC-123", transaction_id: purchase.transaction_id, value: 24, currency: "BRL" })]]);
    tracker.dispose(); sessionStorage.clear();
    const restored = createStoreAnalytics("shop", adsConfig, ""); restored.start();
    expect(restored.once("purchase:paid", "purchase", purchase)).toBe(false);
    expect(events().filter(event => event[1] === "conversion")).toHaveLength(1);
  });
  it("supports Ads without GA4, preserves only validated click identifiers after advertising consent, and respects revocation/test mode", () => {
    history.replaceState({}, "", "/?gclid=ValidGoogleClickId_12345678&email=private@example.test");
    const tracker = createStoreAnalytics("shop", { ...adsConfig, enabled: false, measurementId: "" }, "");
    tracker.choose("granted"); expect(document.querySelector("script[data-commerce-ga4]")).toBeNull();
    tracker.chooseAds("granted");
    expect(tracker.once("purchase:1", "purchase", purchase)).toBe(true);
    expect(events()).toHaveLength(1);
    expect(events()[0][2]).toMatchObject({ page_location: expect.stringContaining("gclid=ValidGoogleClickId_12345678") });
    expect(JSON.stringify(commands())).not.toContain("private@example.test");
    tracker.chooseAds("denied");
    expect(tracker.once("purchase:2", "purchase", { ...purchase, transaction_id: "bbbbbbbb-0000-4000-8000-000000000002" })).toBe(false);
    tracker.chooseAds("granted"); tracker.setTestMode(true);
    expect(tracker.once("purchase:2", "purchase", { ...purchase, transaction_id: "bbbbbbbb-0000-4000-8000-000000000002" })).toBe(false);
  });
  it("does not interpret existing Analytics-only permission as advertising permission", () => {
    const previous = createStoreAnalytics("shop", config, ""); previous.choose("granted"); previous.dispose();
    const tracker = createStoreAnalytics("shop", adsConfig, ""); tracker.start();
    expect(tracker.getConsent()).toBe("granted"); expect(tracker.getAdsConsent()).toBeNull();
    tracker.once("purchase:1", "purchase", purchase);
    expect(events().filter(event => event[1] === "conversion")).toHaveLength(0);
  });
  it("keeps internal counters independent of Google consent, with their own opposition and test-mode safeguards", () => {
    const fetch = vi.fn().mockResolvedValue({ status: 204 }); vi.stubGlobal("fetch", fetch);
    const tracker = createStoreAnalytics("shop", { ...config, internalEnabled: true }, "");
    expect(tracker.measure("page_view")).toBe(true); expect(fetch).toHaveBeenCalledTimes(1); expect(events()).toHaveLength(0);
    tracker.choose("denied"); tracker.measure("page_view"); expect(fetch).toHaveBeenCalledTimes(2); expect(events()).toHaveLength(0);
    tracker.setTestMode(true); expect(tracker.measure("page_view")).toBe(false); tracker.setTestMode(false);
    tracker.choose("granted"); tracker.track("page_view"); expect(fetch).toHaveBeenCalledTimes(2); expect(events()).toHaveLength(1);
    tracker.setInternalOptOut(true); expect(tracker.measure("page_view")).toBe(false); expect(fetch).toHaveBeenCalledTimes(2);
    expect(sessionStorage.getItem("commerce_shop:engagement-visit:v1")).toBeNull();
    expect(createStoreAnalytics("shop", { ...config, internalEnabled: true }, "").getInternalOptOut()).toBe(true);
    tracker.setInternalOptOut(false); tracker.measure("page_view"); expect(fetch).toHaveBeenCalledTimes(3);
    tracker.dispose(); expect(tracker.measure("page_view")).toBe(false);
  });
  it("keeps only recognized acquisition categories and the referrer origin, never free-form campaigns", () => {
    history.replaceState({}, "", "/?utm_source=google&utm_medium=cpc&utm_campaign=NomeDoCliente&email=secret@test&gclid=private");
    vi.spyOn(document, "referrer", "get").mockReturnValue("https://www.google.com/search?q=private-name&email=secret@test");
    const tracker = createStoreAnalytics("shop", config, ""); tracker.choose("granted"); tracker.track("page_view");
    expect(events().at(-1)?.[2]).toMatchObject({ page_referrer: "https://www.google.com", page_location: expect.stringContaining("utm_source=google&utm_medium=cpc") });
    expect(JSON.stringify(commands())).not.toMatch(/NomeDoCliente|secret|private|gclid|utm_campaign/);
  });
  it("does not load a tag, create metric storage, or send any command before consent or after refusal", () => {
    const tracker = createStoreAnalytics("shop", config, "/loja/shop"); tracker.start(); tracker.track("view_cart");
    expect(document.querySelector("script[data-commerce-ga4]")).toBeNull(); expect(win.dataLayer).toBeUndefined(); expect(localStorage.length).toBe(0);
    tracker.choose("denied"); expect(tracker.track("begin_checkout")).toBe(false);
    expect(win.dataLayer).toBeUndefined();
    expect(createStoreAnalytics("shop", config, "/loja/shop").getConsent()).toBe("denied");
  });
  it("loads exactly one tag after acceptance with advertising denied and automatic page views disabled", () => {
    const tracker = createStoreAnalytics("shop", config, ""); tracker.choose("granted");
    tracker.track("page_view"); tracker.track("view_item");
    expect(document.querySelectorAll("script[data-commerce-ga4]")).toHaveLength(1);
    expect(commands().filter(command => command[0] === "config")).toHaveLength(1);
    expect(commands()).toContainEqual(["consent", "default", expect.objectContaining({ analytics_storage: "denied", ad_storage: "denied" })]);
    expect(commands()).toContainEqual(["consent", "update", expect.objectContaining({ analytics_storage: "granted", ad_user_data: "denied", ad_personalization: "denied" })]);
    expect(commands()).toContainEqual(["config", config.measurementId, expect.objectContaining({ send_page_view: false, allow_google_signals: false, cookie_prefix: "commerce_shop" })]);
  });
  it("exports only whitelisted parameters and sanitized locations, never document URLs/contact data", () => {
    const tracker = createStoreAnalytics("shop", config, "/loja/shop"); tracker.setPage(["pedidos", "private-order-id?email=secret@test"]); tracker.choose("granted");
    tracker.track("purchase", { currency: "BRL", value: 12, email: "secret@test", document: "CPF", artworkName: "Nome do cliente", page_location: "https://evil.test/?token=secret" } as never);
    const payload = events().at(-1)![2];
    expect(payload).toMatchObject({ currency: "BRL", value: 12, send_to: config.measurementId, page_title: "Seu pedido" });
    expect(JSON.stringify(commands())).not.toMatch(/private-order|secret|Nome do cliente|CPF|evil\.test/);
  });
  it("deduplicates paid transactions through rerenders and page remounts, scoped to this store", () => {
    const tracker = createStoreAnalytics("shop", config, ""); tracker.choose("granted");
    expect(tracker.once("purchase:1", "purchase")).toBe(true); expect(tracker.once("purchase:1", "purchase")).toBe(false);
    tracker.dispose(); const restored = createStoreAnalytics("shop", config, ""); restored.start();
    expect(restored.once("purchase:1", "purchase")).toBe(false);
    expect(restored.track("page_view")).toBe(true); expect(win["ga-disable-G-ABC1234567"]).toBe(false);
    const other = createStoreAnalytics("other", config, ""); expect(other.getConsent()).toBeNull();
    expect(other.once("purchase:1", "purchase")).toBe(false);
    expect(events().filter(event => event[1] === "purchase")).toHaveLength(1);
  });
  it("revokes/re-enables tracking, removes only own metric cookies, and preserves the cart", () => {
    const tracker = createStoreAnalytics("shop", config, ""); tracker.choose("granted");
    document.cookie = "commerce_shop_ga=1;Path=/"; document.cookie = "commerce_other_ga=2;Path=/"; document.cookie = "buyer_cart=essential;Path=/";
    tracker.choose("denied"); expect(document.cookie).not.toContain("commerce_shop_ga="); expect(document.cookie).toContain("buyer_cart=essential"); expect(document.cookie).toContain("commerce_other_ga=2");
    expect(tracker.track("view_cart")).toBe(false);
    tracker.choose("granted"); expect(win["ga-disable-G-ABC1234567"]).toBe(false); expect(tracker.track("view_cart")).toBe(true);
  });
  it("respects browser privacy signals even after an attempted grant", () => {
    const fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
    vi.spyOn(window, "navigator", "get").mockReturnValue(Object.defineProperty(Object.create(navigator), "doNotTrack", { value: "1" }));
    const tracker = createStoreAnalytics("shop", { ...config, internalEnabled: true }, ""); expect(tracker.choose("granted")).toBe("denied"); expect(tracker.track("page_view")).toBe(false);
    expect(tracker.measure("page_view")).toBe(false); expect(fetch).not.toHaveBeenCalled();
    expect(document.querySelector("script[data-commerce-ga4]")).toBeNull();
  });
  it("never lets a broken third-party tag fail a store action or reserve a successful-event key", () => {
    const tracker = createStoreAnalytics("shop", config, ""); tracker.choose("granted");
    win.gtag = () => { throw new Error("Blocked tag"); };
    expect(() => tracker.track("add_to_cart")).not.toThrow(); expect(tracker.once("add:1", "add_to_cart")).toBe(false);
    win.gtag = vi.fn(); expect(tracker.once("add:1", "add_to_cart")).toBe(true);
  });
  it("disables events in commerce test mode and after unmount", () => {
    const tracker = createStoreAnalytics("shop", config, ""); tracker.choose("granted"); tracker.setTestMode(true);
    expect(tracker.track("purchase")).toBe(false); tracker.setTestMode(false); expect(tracker.track("page_view")).toBe(true);
    tracker.dispose(); expect(tracker.track("purchase")).toBe(false);
  });
});
function Trigger() { const analytics = useStoreAnalytics(); return <button onClick={() => analytics.track("view_cart")}>Medir carrinho</button>; }
describe("public consent controls", () => {
  it("offers equal refusal/acceptance and allows editing the choice in the footer", () => {
    render(<StoreAnalyticsProvider slug="shop" settings={config} base="" disabled={false}><Trigger/><StoreAnalyticsConsent/></StoreAnalyticsProvider>);
    fireEvent.click(screen.getByRole("button", { name: "Medir carrinho" })); expect(events()).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Só os essenciais" })); expect(screen.queryByLabelText("Preferências de privacidade")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Privacidade e cookies" })); fireEvent.click(screen.getByRole("switch", { name: "Análise de navegação" })); fireEvent.click(screen.getByRole("button", { name: "Salvar preferências" }));
    fireEvent.click(screen.getByRole("button", { name: "Medir carrinho" })); expect(events().at(-1)?.[1]).toBe("view_cart");
  });
  it("never initializes analytics in the private preview", () => {
    render(<StoreAnalyticsProvider slug="shop" settings={config} base="" disabled><Trigger/><StoreAnalyticsConsent/></StoreAnalyticsProvider>);
    expect(screen.queryByRole("button", { name: "Privacidade e cookies" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Medir carrinho" })); expect(win.dataLayer).toBeUndefined();
  });
  it("allows internal-only stores with no Google key, exposes opposition, and does not show a consent popup", () => {
    const fetch = vi.fn().mockResolvedValue({ status: 204 }); vi.stubGlobal("fetch", fetch);
    function InternalTrigger() { const analytics = useStoreAnalytics(); return <button onClick={() => analytics.measure("page_view")}>Contar página</button>; }
    const internal = analyticsSettingsSchema.parse({ internalEnabled: true, privacyReviewed: true });
    render(<StoreAnalyticsProvider slug="shop" settings={internal} base="" disabled={false}><InternalTrigger/><StoreAnalyticsConsent/></StoreAnalyticsProvider>);
    expect(screen.queryByRole("region", { name: "Preferências de privacidade" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Contar página" })); expect(fetch).toHaveBeenCalledTimes(1); expect(win.dataLayer).toBeUndefined();
    fireEvent.click(screen.getByRole("button", { name: "Privacidade e cookies" }));
    expect(screen.queryByRole("button", { name: "Aceitar Google Analytics" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("switch", { name: "Estatísticas da loja" }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar preferências" }));
    fireEvent.click(screen.getByRole("button", { name: "Contar página" })); expect(fetch).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem("commerce_shop:internal-metrics-opt-out:v1")).toBe("true"); expect(sessionStorage.length).toBe(0);
  });
});
