import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { analyticsSettingsSchema } from "@/domain/commerce/analytics";
import { trafficDevice, ignoreTraffic, emptyTrafficReport } from "@/domain/commerce/traffic";
import { createStoreAnalytics } from "@/components/commerce/analytics-browser";
import { CommerceTraffic } from "@/components/commerce/CommerceTraffic";
import { StoreAnalyticsProvider, StoreAnalyticsConsent } from "@/components/commerce/StoreAnalytics";

const settings = analyticsSettingsSchema.parse({ internalEnabled: true, trafficEnabled: true, privacyReviewed: true });
afterEach(() => { cleanup(); localStorage.clear(); sessionStorage.clear(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); });
const payloads = (fetch: ReturnType<typeof vi.fn>) => fetch.mock.calls.map(call => JSON.parse(call[1].body));
describe("optional store traffic", () => {
  it("does not silently activate for existing stores or borrow a Google consent", () => {
    expect(analyticsSettingsSchema.parse({}).trafficEnabled).toBe(false);
    expect(analyticsSettingsSchema.safeParse({ trafficEnabled: true, privacyReviewed: true }).success).toBe(false);
    localStorage.setItem("commerce_shop:metrics-consent:v1", JSON.stringify({ choice: "granted", expiresAt: Date.now()+86400000 }));
    const fetch = vi.fn().mockResolvedValue({ status: 204 }); vi.stubGlobal("fetch", fetch);
    const tracker = createStoreAnalytics("shop", settings, ""); tracker.measure("page_view");
    expect(payloads(fetch)[0]).not.toHaveProperty("traffic"); expect(localStorage.getItem("commerce_shop:traffic-browser:v1")).toBeNull();
    tracker.dispose();
  });
  it("enriches the current view on consent using the same receipt and keeps the browser scoped to its store", () => {
    const fetch = vi.fn().mockResolvedValue({ status: 204 }); vi.stubGlobal("fetch", fetch);
    const tracker = createStoreAnalytics("shop", settings, ""); tracker.measure("page_view"); tracker.chooseTraffic("granted");
    const [first, enriched] = payloads(fetch); expect(first.eventId).toBe(enriched.eventId);
    expect(enriched.traffic).toEqual({ consent: true, browserId: expect.any(String) });
    tracker.measure("studio_open", { event_source: "studio" }); expect(payloads(fetch).at(-1).traffic.browserId).toBe(enriched.traffic.browserId);
    tracker.dispose(); const restored = createStoreAnalytics("shop", settings, ""); restored.measure("page_view"); expect(payloads(fetch).at(-1).traffic.browserId).toBe(enriched.traffic.browserId);
    const other = createStoreAnalytics("other", settings, ""); other.measure("page_view"); expect(payloads(fetch).at(-1)).not.toHaveProperty("traffic");
    restored.dispose(); other.dispose();
  });
  it("erases its identifier on withdrawal, opposition, test mode and expiration", () => {
    const fetch = vi.fn().mockResolvedValue({ status: 204 }); vi.stubGlobal("fetch", fetch);
    const tracker = createStoreAnalytics("shop", settings, ""); tracker.chooseTraffic("granted"); tracker.measure("page_view");
    const key = "commerce_shop:traffic-browser:v1"; expect(localStorage.getItem(key)).not.toBeNull();
    tracker.chooseTraffic("denied"); expect(localStorage.getItem(key)).toBeNull(); tracker.measure("page_view"); expect(payloads(fetch).at(-1)).not.toHaveProperty("traffic");
    tracker.chooseTraffic("granted"); tracker.setInternalOptOut(true); expect(localStorage.getItem(key)).toBeNull(); expect(tracker.measure("page_view")).toBe(false);
    tracker.setInternalOptOut(false); tracker.measure("page_view"); tracker.setTestMode(true); expect(localStorage.getItem(key)).toBeNull(); tracker.setTestMode(false);
    vi.useFakeTimers(); vi.setSystemTime(Date.now()+91*86400000); tracker.measure("page_view"); expect(payloads(fetch).at(-1)).not.toHaveProperty("traffic"); tracker.dispose();
  });
  it("honors refusal in a second tab and does not invent unique browsers when storage is blocked", () => {
    const fetch = vi.fn().mockResolvedValue({ status: 204 }); vi.stubGlobal("fetch", fetch);
    const tracker = createStoreAnalytics("shop", settings, ""); tracker.chooseTraffic("granted"); tracker.measure("page_view");
    localStorage.setItem("commerce_shop:traffic-consent:v1", JSON.stringify({ choice: "denied", expiresAt: Date.now()+86400000 }));
    tracker.measure("page_view"); expect(payloads(fetch).at(-1)).not.toHaveProperty("traffic");
    localStorage.setItem("commerce_shop:internal-metrics-opt-out:v1","true"); expect(tracker.measure("page_view")).toBe(false);
    localStorage.removeItem("commerce_shop:internal-metrics-opt-out:v1");
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    tracker.chooseTraffic("granted"); tracker.measure("page_view"); expect(payloads(fetch).at(-1)).not.toHaveProperty("traffic"); tracker.dispose();
  });
  it("keeps retry IDs stable and strips identity from retries after withdrawal", async () => {
    vi.useFakeTimers(); const fetch = vi.fn().mockResolvedValue({ status: 401 }); vi.stubGlobal("fetch", fetch);
    const tracker = createStoreAnalytics("shop", settings, ""); tracker.chooseTraffic("granted"); tracker.measure("page_view");
    await Promise.resolve(); tracker.chooseTraffic("denied"); await vi.advanceTimersByTimeAsync(1000);
    expect(payloads(fetch)[0].eventId).toBe(payloads(fetch)[1].eventId); expect(payloads(fetch)[1]).not.toHaveProperty("traffic"); tracker.dispose();
  });
  it("has independent explicit choices without requiring a Google key or loading Google", () => {
    render(<StoreAnalyticsProvider slug="shop" settings={settings} base="" disabled={false}><StoreAnalyticsConsent/></StoreAnalyticsProvider>);
    expect(screen.getByRole("region", { name: "Preferências de privacidade" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Aceitar Google Analytics" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Só os essenciais" }));
    expect(screen.queryByRole("region")).not.toBeInTheDocument(); expect(localStorage.getItem("commerce_shop:traffic-browser:v1")).toBeNull();
    expect(document.querySelector("script[data-commerce-ga4]")).toBeNull();
  });
  it("honors browser privacy signals even with a previously granted traffic choice", () => {
    const fetch = vi.fn().mockResolvedValue({ status: 204 }); vi.stubGlobal("fetch", fetch);
    const first = createStoreAnalytics("shop", settings, ""); first.chooseTraffic("granted"); first.measure("page_view"); first.dispose();
    expect(localStorage.getItem("commerce_shop:traffic-browser:v1")).not.toBeNull();
    Object.defineProperty(navigator,"globalPrivacyControl",{ configurable: true,value: true });
    try {
      const privateTracker = createStoreAnalytics("shop", settings, "");
      expect(localStorage.getItem("commerce_shop:traffic-browser:v1")).toBeNull(); expect(privateTracker.chooseTraffic("granted")).toBe("denied");
      expect(privateTracker.measure("page_view")).toBe(false); expect(fetch).toHaveBeenCalledTimes(1); privateTracker.dispose();
    } finally { Reflect.deleteProperty(navigator,"globalPrivacyControl"); }
  });
  it("uses conservative categories without persisting fingerprints and excludes speculative requests and known robots", () => {
    for (const [agent, device] of [["iPhone Mobile", "mobile"], ["Android 12 Mobile", "mobile"], ["iPad", "tablet"], ["Android 12", "tablet"], ["Macintosh", "desktop"], ["", "unknown"]]) expect(trafficDevice(new Headers({ "user-agent": agent }))).toBe(device);
    expect(ignoreTraffic(new Headers({ "user-agent": "Googlebot" }))).toBe(true);
    expect(ignoreTraffic(new Headers({ "sec-purpose": "prefetch" }))).toBe(true);
    expect(ignoreTraffic(new Headers({ "user-agent": "Mozilla/5.0 (iPhone)" }))).toBe(false);
  });
});
describe("traffic dashboard", () => {
  it("shows distinct period browsers, consent coverage and accessible device details", () => {
    const data = emptyTrafficReport(); data.since = "2026-12-07";
    data.summary = { pageViews: 100, consentedPageViews: 60, visits: 30, browsers: 18 };
    data.daily = [{ day: "2026-12-07", pageViews: 100, visits: 30, browsers: 18 }]; data.devices = [{ device: "mobile", visits: 24, pageViews: 80 }, { device: "desktop", visits: 6, pageViews: 20 }];
    render(<CommerceTraffic data={data} enabled environment="production"/>);
    expect(screen.getByText("60%")).toBeInTheDocument(); expect(screen.getByText("18", { selector: "strong" })).toBeInTheDocument();
    fireEvent.click(screen.getByText("Evolução e tipos de dispositivo")); expect(screen.getByText("80% das visitas")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Indicador de visitas"), { target: { value: "pageViews" } }); expect(screen.getByRole("button", { name: "07/12: 100" })).toBeInTheDocument();
    expect(screen.getByText(/Um navegador não equivale/)).toBeInTheDocument(); expect(screen.queryByText(/Taxa de conversão/)).not.toBeInTheDocument();
  });
  it("shows a migration hint and explains test exclusion instead of fabricated visits", () => {
    const view = render(<CommerceTraffic enabled data={emptyTrafficReport(false)} environment="production"/>); expect(screen.getByText(/0098/)).toBeInTheDocument();
    view.rerender(<CommerceTraffic enabled data={emptyTrafficReport()} environment="test"/>); expect(screen.getByText(/somente na loja publicada/)).toBeInTheDocument();
    expect(screen.queryByText("Visitas medidas")).not.toBeInTheDocument();
  });
});
