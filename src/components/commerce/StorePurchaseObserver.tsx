"use client";
import { useEffect } from "react";
import { useStoreAnalytics } from "./StoreAnalytics";
import { analyticsCommercePayload, type AnalyticsParameters } from "@/domain/commerce/analytics";

export type ConfirmedPurchase = { id: string; total_cents: number; shipping_cents: number; items: Parameters<typeof analyticsCommercePayload>[0] };
export function purchaseParameters(order: ConfirmedPurchase): AnalyticsParameters {
  return { ...analyticsCommercePayload(order.items), transaction_id: order.id,
    value: Math.max(0, order.total_cents - order.shipping_cents) / 100,
    currency: "BRL", shipping: order.shipping_cents / 100, customer_state: "identified" };
}

/** Observe authoritative payments on any storefront page, not just order details. */
export function StorePurchaseObserver({ api, buyerId, disabled }: { api: string; buyerId?: string; disabled: boolean }) {
  const { active, adsActive, once } = useStoreAnalytics();
  useEffect(() => {
    if (disabled || !buyerId || !active && !adsActive) return;
    const controller = new AbortController();
    let busy = false, stopped = false;
    async function refresh() {
      if (busy || stopped || document.hidden) return;
      busy = true;
      try {
        const response = await fetch(`${api}/purchases`, { cache: "no-store", credentials: "same-origin", signal: controller.signal });
        if (response.status === 401 || response.status === 403) { stopped = true; return; }
        if (!response.ok) return;
        const result = await response.json() as { purchases: ConfirmedPurchase[] };
        if (!controller.signal.aborted && Array.isArray(result.purchases)) for (const purchase of result.purchases.slice(0, 20)) once(`purchase:${purchase.id}`, "purchase", purchaseParameters(purchase));
      } catch { /* Tracking failures must not affect checkout or account access. */ }
      finally { busy = false; }
    }
    void refresh();
    const interval = setInterval(() => void refresh(), 30000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("commerce:payment-confirmed", refresh);
    return () => { stopped = true; controller.abort(); clearInterval(interval); window.removeEventListener("focus", refresh); document.removeEventListener("visibilitychange", refresh); window.removeEventListener("commerce:payment-confirmed", refresh); };
  }, [api, buyerId, active, adsActive, disabled, once]);
  return null;
}
