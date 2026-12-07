import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { engagementPayload, engagementSchema, emptyEngagementReport } from "@/domain/commerce/engagement";
import { safeAnalyticsParameters } from "@/domain/commerce/analytics";
import { createEngagementCollector } from "@/components/commerce/engagement-browser";
import { CommerceEngagement } from "@/components/commerce/CommerceEngagement";
const id = "00000000-0000-4000-8000-000000000001";
afterEach(() => { cleanup(); sessionStorage.clear(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("aggregate-only store engagement", () => {
  it("retains only closed numeric/enum dimensions and rejects every identity field", () => {
    const parameters = safeAnalyticsParameters({ event_source: "product", quantity: 50, artwork_count: 2, interaction: "quantity", items: [{ item_id: id, item_name: "Botton", quantity: 50, price: 3 }], email: "secret@example.test", postalCode: "12345678", text: "private text", image: "data:image/png;base64,secret" } as never);
    expect(engagementPayload("price_simulation", parameters)).toEqual({ name: "price_simulation", productId: id, quantity: 50, artworkCount: 2, source: "product", interaction: "quantity" });
    expect(engagementPayload("purchase", {})).toBeNull(); expect(engagementPayload("view_item", {})).toBeNull();
    for (const key of ["visitId", "customerId", "sessionId", "email", "ip", "consent"]) expect(engagementSchema.safeParse({ name: "page_view", [key]: id }).success).toBe(false);
    expect(engagementSchema.safeParse({ name: "page_view", eventId: id }).success).toBe(true);
    for (const quantity of [0, 1.5, 1000001]) expect(engagementPayload("price_simulation", { quantity })).toBeNull();
  });
  it("sends an ephemeral event receipt without touching storage or generating a visitor identifier", () => {
    const fetch = vi.fn<(url: string, init: RequestInit) => Promise<{ status: number }>>().mockResolvedValue({ status: 204 }); vi.stubGlobal("fetch", fetch);
    const read = vi.spyOn(Storage.prototype, "getItem"), write = vi.spyOn(Storage.prototype, "setItem"), uuid = vi.spyOn(crypto, "randomUUID");
    let enabled = true; const collector = createEngagementCollector("shop", window, () => enabled);
    expect(collector.track("page_view", {})).toBe(true);
    expect(fetch).toHaveBeenCalledWith("/api/store/shop/analytics", expect.objectContaining({ referrerPolicy: "no-referrer", credentials: "same-origin", keepalive: true }));
    expect(JSON.parse(String(fetch.mock.calls[0][1].body))).toEqual({ name: "page_view", eventId: expect.any(String) });
    expect(read).not.toHaveBeenCalled(); expect(write).not.toHaveBeenCalled(); expect(uuid).toHaveBeenCalledTimes(1);
    enabled = false; expect(collector.track("page_view", {})).toBe(false); expect(fetch).toHaveBeenCalledTimes(1);
  });
  it("retries only a rejected session-cookie race, never a network or uncertain server failure", async () => {
    vi.useFakeTimers(); const fetch = vi.fn().mockResolvedValue({ status: 401 }); vi.stubGlobal("fetch", fetch);
    const collector = createEngagementCollector("shop", window, () => true);
    collector.track("studio_open", { event_source: "studio" }); await Promise.resolve(); await vi.advanceTimersByTimeAsync(1000);
    expect(fetch).toHaveBeenCalledTimes(2);
    fetch.mockResolvedValue({ status: 500 }); collector.track("page_view", {}); await vi.advanceTimersByTimeAsync(2000); expect(fetch).toHaveBeenCalledTimes(3);
    fetch.mockRejectedValue(new Error("offline")); expect(() => collector.track("page_view", {})).not.toThrow(); await vi.advanceTimersByTimeAsync(2000); expect(fetch).toHaveBeenCalledTimes(4);
  });
  it("cancels pending retries when metrics are disabled or the visitor opposes collection", async () => {
    vi.useFakeTimers(); const fetch = vi.fn().mockResolvedValue({ status: 401 }); vi.stubGlobal("fetch", fetch);
    const collector = createEngagementCollector("shop", window, () => true);
    collector.track("page_view", {}); await Promise.resolve(); collector.cancel(); await vi.advanceTimersByTimeAsync(2000);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

describe("aggregate interest dashboard", () => {
  it("shows product counts, quantity experiments and freight outcomes without unique-visitor claims", () => {
    const data = emptyEngagementReport();
    data.summary = { ...data.summary, pageViews: 30, productViews: 23, studioOpens: 8, priceSimulations: 12, shippingRequests: 5, shippingSuccess: 3, shippingEmpty: 1, shippingFailed: 1 };
    data.products = [{ id, name: "Botton 3,5 cm", views: 23, simulations: 12, shippingRequests: 5 }];
    data.quantities = [{ quantity: 50, simulations: 7 }]; data.shipping = [{ source: "product", requests: 5, success: 3, empty: 1, failed: 1 }];
    render(<CommerceEngagement data={data} days={["2026-12-03", "2026-12-04"]}/>);
    expect(screen.getByText("30 páginas vistas")).toBeInTheDocument(); expect(screen.queryByRole("columnheader", { name: "Visitas" })).not.toBeInTheDocument();
    expect(screen.getByText("Botton 3,5 cm")).toBeInTheDocument(); expect(screen.getByText("50 unidades")).toBeInTheDocument();
    expect(screen.getByText("3 com opções · 1 sem opções · 1 falhas")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Métrica de interesse no gráfico"), { target: { value: "shippingRequests" } });
    fireEvent.click(screen.getByRole("button", { name: "03/12: 0" })); expect(screen.getByRole("button", { name: "03/12: 0" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText(/não identificam visitantes/)).toBeInTheDocument();
  });
  it("explains a missing aggregate migration instead of inventing zeros", () => {
    render(<CommerceEngagement data={emptyEngagementReport(false)} days={[]}/>);
    expect(screen.getByRole("status")).toHaveTextContent("0094"); expect(screen.queryByText("Acessos ao estúdio")).not.toBeInTheDocument();
  });
});
