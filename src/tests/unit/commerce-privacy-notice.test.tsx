import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StoreAnalyticsConsent, StoreAnalyticsProvider, useStoreAnalytics } from "@/components/commerce/StoreAnalytics";
import { analyticsSettingsSchema } from "@/domain/commerce/analytics";

const config = analyticsSettingsSchema.parse({ enabled: true, internalEnabled: true, trafficEnabled: true, privacyReviewed: true, measurementId: "G-ABC1234567" });
const fetch = vi.fn().mockResolvedValue({ status: 204 });
function Probe() {
  const analytics = useStoreAnalytics();
  return <><span aria-label="Estado das preferências">{JSON.stringify({ google: analytics.consent, traffic: analytics.trafficConsent, internal: analytics.internalActive })}</span><button onClick={() => analytics.measure("page_view")}>Medir página</button></>;
}
function fixture(settings = config, base = "/loja/shop") {
  return <StoreAnalyticsProvider slug="shop" settings={settings} base={base} disabled={false}><Probe/><StoreAnalyticsConsent/></StoreAnalyticsProvider>;
}
const state = () => JSON.parse(screen.getByLabelText("Estado das preferências").textContent!);
beforeEach(() => { vi.stubGlobal("fetch",fetch); });
afterEach(() => {
  cleanup(); localStorage.clear(); sessionStorage.clear(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); fetch.mockClear();
  document.querySelectorAll("script[data-commerce-ga4]").forEach(script => script.remove());
  const metrics = window as unknown as { gtag?: unknown; dataLayer?: unknown }; delete metrics.gtag; delete metrics.dataLayer;
  for (const item of document.cookie.split(";")) document.cookie = `${item.split("=")[0].trim()}=;Max-Age=0;Path=/`;
});
describe("compact store privacy notice", () => {
  it("keeps the first layer brief with two choices, no switches or provider jargon, and a scoped policy link", () => {
    render(fixture()); const region = screen.getByRole("region",{ name: "Preferências de privacidade" });
    expect(region).toHaveTextContent("Cookies do seu jeito"); expect(region).not.toHaveTextContent("Google");
    expect(screen.queryByRole("switch")).not.toBeInTheDocument(); expect(screen.getByRole("button",{ name: "Aceitar opcionais" })).toBeEnabled();
    expect(screen.getByRole("button",{ name: "Só os essenciais" })).toBeEnabled(); expect(screen.getByRole("link",{ name: "Política de privacidade" })).toHaveAttribute("href","/loja/shop/politica-de-privacidade");
    expect(document.querySelector("script[data-commerce-ga4]")).toBeNull(); expect(localStorage.getItem("commerce_shop:traffic-browser:v1")).toBeNull();
  });
  it("accepts configured measurements together immediately, then shows a brief accessible confirmation", () => {
    vi.useFakeTimers(); render(fixture()); fireEvent.click(screen.getByRole("button",{ name: "Medir página" }));
    fireEvent.click(screen.getByRole("button",{ name: "Aceitar opcionais" }));
    expect(state()).toEqual({ google: "granted",traffic: "granted",internal: true });
    expect(document.querySelectorAll("script[data-commerce-ga4]")).toHaveLength(1);
    expect(localStorage.getItem("commerce_shop:traffic-browser:v1")).not.toBeNull();
    expect(screen.queryByRole("region")).not.toBeInTheDocument(); expect(screen.getByRole("status")).toHaveTextContent("Sua escolha foi salva");
    act(() => { vi.advanceTimersByTime(2300); }); expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
  it("rejects all measurements in one click and remembers the choice across navigation/remounts", () => {
    const view = render(fixture()); fireEvent.click(screen.getByRole("button",{ name: "Só os essenciais" }));
    expect(state()).toEqual({ google: "denied",traffic: "denied",internal: false });
    fireEvent.click(screen.getByRole("button",{ name: "Medir página" })); expect(fetch).not.toHaveBeenCalled();
    expect(document.querySelector("script[data-commerce-ga4]")).toBeNull(); view.unmount(); render(fixture());
    expect(screen.queryByRole("region")).not.toBeInTheDocument(); expect(state()).toEqual({ google: "denied",traffic: "denied",internal: false });
  });
  it("closing an unanswered notice never grants consent or leaves a repeating prompt", () => {
    const view = render(fixture()); fireEvent.click(screen.getByRole("button",{ name: "Fechar preferências" }));
    expect(state()).toEqual({ google: "denied",traffic: "denied",internal: false });
    view.unmount(); render(fixture()); expect(screen.queryByRole("region")).not.toBeInTheDocument();
    expect(document.querySelector("script[data-commerce-ga4]")).toBeNull();
  });
  it("preserves an essentials-only choice if internal counters are configured later", () => {
    const view = render(fixture({ ...config, internalEnabled: false, trafficEnabled: false }));
    fireEvent.click(screen.getByRole("button",{ name: "Só os essenciais" }));
    expect(localStorage.getItem("commerce_shop:internal-metrics-opt-out:v1")).toBe("true");
    view.unmount(); render(fixture({ ...config, trafficEnabled: false }));
    fireEvent.click(screen.getByRole("button",{ name: "Medir página" })); expect(fetch).not.toHaveBeenCalled(); expect(state().internal).toBe(false);
  });
  it("edits granular choices only on save, without preselecting consent-based options", () => {
    render(fixture()); fireEvent.click(screen.getByRole("button",{ name: "Personalizar" }));
    const visits = screen.getByRole("switch",{ name: "Visitas e retornos" }), google = screen.getByRole("switch",{ name: "Análise de navegação" });
    expect(visits).not.toBeChecked(); expect(google).not.toBeChecked(); expect(screen.getByRole("heading",{ name: "Suas preferências" })).toHaveFocus();
    fireEvent.click(visits); expect(state().traffic).toBeNull(); expect(document.querySelector("script[data-commerce-ga4]")).toBeNull();
    fireEvent.click(screen.getByRole("button",{ name: "Salvar preferências" }));
    expect(state()).toEqual({ google: "denied",traffic: "granted",internal: true });
    fireEvent.click(screen.getByRole("button",{ name: "Privacidade e cookies" })); expect(screen.getByRole("switch",{ name: "Visitas e retornos" })).toBeChecked();
    fireEvent.click(screen.getByRole("switch",{ name: "Estatísticas da loja" })); expect(screen.getByRole("switch",{ name: "Visitas e retornos" })).toBeDisabled();
    fireEvent.click(screen.getByRole("switch",{ name: "Análise de navegação" })); fireEvent.click(screen.getByRole("button",{ name: "Salvar preferências" }));
    expect(state()).toEqual({ google: "granted",traffic: "denied",internal: false });
  });
  it("discards unsaved edits when closing preferences and preserves essential cart data on withdrawal", () => {
    render(fixture()); fireEvent.click(screen.getByRole("button",{ name: "Aceitar opcionais" })); fireEvent.click(screen.getByRole("button",{ name: "Medir página" }));
    document.cookie = "buyer_cart=preserve;Path=/";
    fireEvent.click(screen.getByRole("button",{ name: "Privacidade e cookies" })); fireEvent.click(screen.getByRole("switch",{ name: "Visitas e retornos" }));
    fireEvent.click(screen.getByRole("button",{ name: "Fechar preferências" })); expect(state().traffic).toBe("granted");
    fireEvent.click(screen.getByRole("button",{ name: "Privacidade e cookies" })); fireEvent.click(screen.getByRole("button",{ name: "Voltar" }));
    fireEvent.click(screen.getByRole("button",{ name: "Só os essenciais" })); expect(state()).toEqual({ google: "denied",traffic: "denied",internal: false });
    expect(localStorage.getItem("commerce_shop:traffic-browser:v1")).toBeNull(); expect(document.cookie).toContain("buyer_cart=preserve");
  });
  it("respects browser privacy signals even when the settings panel is opened manually", () => {
    vi.spyOn(window,"navigator","get").mockReturnValue(Object.defineProperty(Object.create(navigator),"doNotTrack",{ value: "1" }));
    render(fixture()); expect(screen.queryByRole("region")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button",{ name: "Privacidade e cookies" }));
    for (const toggle of screen.getAllByRole("switch")) expect(toggle).toBeDisabled();
    fireEvent.click(screen.getByRole("button",{ name: "Salvar preferências" })); expect(state()).toEqual({ google: "denied",traffic: "denied",internal: false });
    expect(document.querySelector("script[data-commerce-ga4]")).toBeNull();
  });
  it("never enables a provider that the tenant has not configured and cancels feedback on unmount", () => {
    vi.useFakeTimers(); const scheduled = vi.spyOn(globalThis,"setTimeout"), cancelled = vi.spyOn(globalThis,"clearTimeout");
    const view = render(fixture({ ...config,enabled: false,measurementId: "" }));
    fireEvent.click(screen.getByRole("button",{ name: "Aceitar opcionais" })); expect(state().google).toBeNull();
    expect(document.querySelector("script[data-commerce-ga4]")).toBeNull();
    const timerIndex = scheduled.mock.calls.findIndex(([,delay]) => delay === 2200); expect(timerIndex).toBeGreaterThanOrEqual(0);
    view.unmount(); expect(cancelled).toHaveBeenCalledWith(scheduled.mock.results[timerIndex].value);
  });
});
