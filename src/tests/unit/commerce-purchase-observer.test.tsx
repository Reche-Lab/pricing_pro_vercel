import React from "react";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StorePurchaseObserver } from "@/components/commerce/StorePurchaseObserver";
const { once, useAnalytics } = vi.hoisted(() => ({ once: vi.fn(), useAnalytics: vi.fn() }));
vi.mock("@/components/commerce/StoreAnalytics", () => ({ useStoreAnalytics: useAnalytics }));
const purchase = { id: "aaaaaaaa-0000-4000-8000-000000000001", total_cents: 3000, shipping_cents: 600,
  items: [{ productId: "botton", name: "Botton", quantity: 2, totalCents: 2400 }] };
beforeEach(() => {
  vi.useFakeTimers(); once.mockReset(); useAnalytics.mockReturnValue({ active: true, adsActive: false, once });
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ purchases: [purchase] })));
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });
describe("store-wide confirmed purchase observer", () => {
  it("measures a paid purchase without opening order details and refreshes on payment, focus and a visible interval", async () => {
    render(<StorePurchaseObserver api="/api/store/shop" buyerId="buyer" disabled={false}/>);
    await act(async () => {});
    expect(once).toHaveBeenCalledWith(`purchase:${purchase.id}`, "purchase", expect.objectContaining({ value: 24, shipping: 6, transaction_id: purchase.id, currency: "BRL" }));
    await act(async () => { window.dispatchEvent(new Event("commerce:payment-confirmed")); });
    expect(fetch).toHaveBeenCalledTimes(2);
    await act(async () => { await vi.advanceTimersByTimeAsync(30000); });
    expect(fetch).toHaveBeenCalledTimes(3);
    await act(async () => { window.dispatchEvent(new Event("focus")); });
    expect(fetch).toHaveBeenCalledTimes(4);
  });
  it("does not request data for anonymous users, preview/test mode or refused measurement", () => {
    const view = render(<StorePurchaseObserver api="/api/store/shop" disabled={false}/>);
    expect(fetch).not.toHaveBeenCalled();
    view.rerender(<StorePurchaseObserver api="/api/store/shop" buyerId="buyer" disabled/>);
    expect(fetch).not.toHaveBeenCalled();
    useAnalytics.mockReturnValue({ active: false, adsActive: false, once });
    view.rerender(<StorePurchaseObserver api="/api/store/shop" buyerId="buyer" disabled={false}/>);
    expect(fetch).not.toHaveBeenCalled();
  });
  it("supports Ads-only consent and discards stale responses after a buyer switch", async () => {
    useAnalytics.mockReturnValue({ active: false, adsActive: true, once });
    let resolve!: (response: Response) => void;
    vi.mocked(fetch).mockImplementationOnce(() => new Promise(done => { resolve = done; }));
    const view = render(<StorePurchaseObserver api="/api/store/shop" buyerId="first" disabled={false}/>);
    view.rerender(<StorePurchaseObserver api="/api/store/shop" buyerId="second" disabled={false}/>);
    await act(async () => {}); expect(once).toHaveBeenCalledTimes(1);
    await act(async () => { resolve(Response.json({ purchases: [purchase] })); });
    expect(once).toHaveBeenCalledTimes(1);
    view.unmount(); await act(async () => { await vi.advanceTimersByTimeAsync(60000); });
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it("stops requests when authentication expires and tolerates provider/network failures", async () => {
    vi.mocked(fetch).mockResolvedValue(Response.json({}, { status: 401 }));
    render(<StorePurchaseObserver api="/api/store/shop" buyerId="buyer" disabled={false}/>);
    await act(async () => {});
    await act(async () => { await vi.advanceTimersByTimeAsync(60000); });
    expect(fetch).toHaveBeenCalledTimes(1); expect(once).not.toHaveBeenCalled();
  });
});
