import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { engagementPayload, engagementSchema, emptyEngagementReport } from "@/domain/commerce/engagement";
import { safeAnalyticsParameters } from "@/domain/commerce/analytics";
import { createEngagementCollector } from "@/components/commerce/engagement-browser";
import { CommerceEngagement } from "@/components/commerce/CommerceEngagement";
const id = "00000000-0000-4000-8000-000000000001", other = "00000000-0000-4000-8000-000000000002";
afterEach(() => { cleanup(); sessionStorage.clear(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("narrow, consent-bound store engagement", () => {
  it("keeps only closed numeric/enum fields, never customer data or image contents", () => {
    const parameters = safeAnalyticsParameters({ event_source: "product", quantity: 50, artwork_count: 2, interaction: "quantity", items: [{ item_id: id, item_name: "Botton", quantity: 50, price: 3 }], email: "secret@example.test", postalCode: "12345678", text: "private text", image: "data:image/png;base64,secret" } as never);
    expect(engagementPayload("price_simulation", parameters, id, other)).toEqual({ consent: true, eventId: id, visitId: other, name: "price_simulation", productId: id, quantity: 50, artworkCount: 2, source: "product", interaction: "quantity" });
    expect(engagementPayload("purchase", {}, id, other)).toBeNull();
    expect(engagementSchema.safeParse({ eventId: id, visitId: other, consent: true, name: "view_item" }).success).toBe(false);
    expect(engagementSchema.safeParse({ eventId: id, visitId: other, consent: true, name: "page_view", email: "private" }).success).toBe(false);
    for (const quantity of [0, 1.5, 1000001]) expect(engagementPayload("price_simulation", { quantity }, id, other)).toBeNull();
  });
  it("never sends or creates a visit before consent, and clears only its own visit when refused", async () => {
    const fetch = vi.fn<(url: string, init: RequestInit) => Promise<{ status: number }>>().mockResolvedValue({ status: 204 }); vi.stubGlobal("fetch", fetch);
    let granted = false;
    const collector = createEngagementCollector("shop", window, () => granted);
    expect(collector.track("page_view", {})).toBe(false); expect(sessionStorage.length).toBe(0); expect(fetch).not.toHaveBeenCalled();
    granted = true; expect(collector.track("page_view", {})).toBe(true);
    expect(fetch).toHaveBeenCalledWith("/api/store/shop/analytics", expect.objectContaining({ credentials: "same-origin", keepalive: true }));
    const body = JSON.parse(fetch.mock.calls[0][1]!.body as string);
    expect(body).toMatchObject({ consent: true, name: "page_view", visitId: expect.any(String) });
    expect(Object.keys(body).sort()).toEqual(["consent", "eventId", "name", "visitId"]);
    sessionStorage.setItem("essential-cart", "keep"); granted = false; collector.clear();
    expect(collector.track("page_view", {})).toBe(false); expect(sessionStorage.length).toBe(1); expect(sessionStorage.getItem("essential-cart")).toBe("keep");
  });
  it("reuses visits across remounts in one store, rotates after inactivity and isolates another store", () => {
    vi.useFakeTimers();
    const fetch = vi.fn<(url: string, init: RequestInit) => Promise<{ status: number }>>().mockResolvedValue({ status: 204 }); vi.stubGlobal("fetch", fetch);
    const send = (slug: string) => createEngagementCollector(slug, window, () => true).track("page_view", {});
    const visit = () => JSON.parse(fetch.mock.calls.at(-1)![1].body as string).visitId;
    send("one"); const first = visit(); send("one"); expect(visit()).toBe(first);
    send("two"); expect(visit()).not.toBe(first);
    vi.advanceTimersByTime(1800000); send("one"); expect(visit()).not.toBe(first);
  });
  it("retries a session-cookie race with the same event ID, and cancels retries on revocation", async () => {
    vi.useFakeTimers(); const fetch = vi.fn<(url: string, init: RequestInit) => Promise<{ status: number }>>().mockResolvedValue({ status: 401 }); vi.stubGlobal("fetch", fetch);
    const collector = createEngagementCollector("shop", window, () => true);
    collector.track("studio_open", { event_source: "studio" }); await Promise.resolve(); await vi.advanceTimersByTimeAsync(1000);
    expect(fetch).toHaveBeenCalledTimes(2); expect(fetch.mock.calls[0][1].body).toBe(fetch.mock.calls[1][1].body);
    collector.track("studio_open", { event_source: "studio" }); await Promise.resolve(); collector.clear(); await vi.advanceTimersByTimeAsync(2000);
    expect(fetch).toHaveBeenCalledTimes(3);
  });
  it("tolerates unavailable browser storage, network errors, and disabled tracking", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    const collector = createEngagementCollector("shop", window, () => true);
    expect(() => collector.track("page_view", {})).not.toThrow(); await Promise.resolve();
    expect(createEngagementCollector("shop", window, () => false).track("page_view", {})).toBe(false);
  });
});

describe("interest dashboard", () => {
  it("shows actionable rankings, quantity experiments, freight outcomes and accessible daily exploration", () => {
    const data = emptyEngagementReport();
    data.summary = { ...data.summary, visits: 10, productViews: 23, studioOpens: 8, priceSimulations: 12, shippingRequests: 5, shippingSuccess: 3, shippingEmpty: 1, shippingFailed: 1 };
    data.products = [{ id, name: "Botton 3,5 cm", views: 23, visits: 10, simulations: 12, shippingRequests: 5 }];
    data.quantities = [{ quantity: 50, simulations: 7 }];
    data.shipping = [{ source: "product", requests: 5, success: 3, empty: 1, failed: 1 }];
    render(<CommerceEngagement data={data} days={["2026-12-03", "2026-12-04"]}/>);
    expect(screen.getByText("10 visitas monitoradas")).toBeInTheDocument();
    expect(screen.getByText("Botton 3,5 cm")).toBeInTheDocument(); expect(screen.getByText("50 unidades")).toBeInTheDocument();
    expect(screen.getByText("3 com opções · 1 sem opções · 1 falhas")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Métrica de interesse no gráfico"), { target: { value: "shippingRequests" } });
    fireEvent.click(screen.getByRole("button", { name: "03/12: 0" })); expect(screen.getByRole("button", { name: "03/12: 0" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText(/não representa uma pessoa única/)).toBeInTheDocument();
  });
  it("does not invent zeros before the required migration", () => {
    render(<CommerceEngagement data={emptyEngagementReport(false)} days={[]}/>);
    expect(screen.getByRole("status")).toHaveTextContent("0093"); expect(screen.queryByText("Acessos ao estúdio")).not.toBeInTheDocument();
  });
});
