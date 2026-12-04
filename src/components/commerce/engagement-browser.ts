import { engagementEvents, engagementPayload } from "@/domain/commerce/engagement";
import type { AnalyticsEvent, AnalyticsParameters } from "@/domain/commerce/analytics";

export function createEngagementCollector(slug: string, browser: Window, allowed: () => boolean) {
  const key = `commerce_${slug.replace(/[^a-z0-9]/gi, "_")}:engagement-visit:v1`;
  let visit: { id: string; activeAt: number } | null = null;
  const retries = new Set<ReturnType<typeof setTimeout>>();
  function visitId() {
    const now = Date.now();
    if (!visit) { try { visit = JSON.parse(browser.sessionStorage.getItem(key) || "null"); } catch { /* Memory-only measurement still works. */ } }
    if (!visit || typeof visit.id !== "string" || !/^[\da-f-]{36}$/i.test(visit.id) || !Number.isFinite(visit.activeAt) || visit.activeAt > now || now - visit.activeAt >= 1800000) visit = { id: browser.crypto.randomUUID(), activeAt: now };
    visit.activeAt = now;
    try { browser.sessionStorage.setItem(key, JSON.stringify(visit)); } catch { /* No fingerprinting fallback. */ }
    return visit.id;
  }
  function track(name: AnalyticsEvent, parameters: AnalyticsParameters) {
    if (!allowed() || typeof browser.fetch !== "function") return false;
    try {
      // Filter before generating or touching any visit identifier.
      if (!(engagementEvents as readonly string[]).includes(name)) return false;
      const event = engagementPayload(name, parameters, browser.crypto.randomUUID(), visitId());
      if (!event) return false;
      const send = async (retry = true) => {
        if (!allowed()) return;
        try {
          const response = await browser.fetch(`/api/store/${encodeURIComponent(slug)}/analytics`, { method: "POST", credentials: "same-origin", keepalive: true, headers: { "content-type": "application/json" }, body: JSON.stringify(event) });
          // A public page may finish loading before its essential cart cookie arrives.
          if (response.status === 401 && retry && allowed()) {
            const timer = setTimeout(() => { retries.delete(timer); void send(false); }, 1000);
            retries.add(timer);
          }
        } catch { /* Optional metrics never interrupt shopping. */ }
      };
      void send();
      return true;
    } catch { return false; }
  }
  function cancel() { for (const timer of retries) clearTimeout(timer); retries.clear(); }
  return { track, cancel, clear() { cancel(); visit = null; try { browser.sessionStorage.removeItem(key); } catch { /* Refusal still applies. */ } } };
}
