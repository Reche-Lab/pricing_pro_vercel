import { engagementEvents, engagementPayload } from "@/domain/commerce/engagement";
import type { AnalyticsEvent, AnalyticsParameters } from "@/domain/commerce/analytics";

export function createEngagementCollector(slug: string, browser: Window, allowed: () => boolean) {
  const retries = new Set<ReturnType<typeof setTimeout>>();
  function track(name: AnalyticsEvent, parameters: AnalyticsParameters = {}) {
    if (!allowed() || typeof browser.fetch !== "function") return false;
    try {
      if (!(engagementEvents as readonly string[]).includes(name)) return false;
      const event = engagementPayload(name, parameters);
      if (!event) return false;
      const send = async (retry = true) => {
        if (!allowed()) return;
        try {
          const response = await browser.fetch(`/api/store/${encodeURIComponent(slug)}/analytics`, { method: "POST", credentials: "same-origin", keepalive: true, referrerPolicy: "no-referrer", headers: { "content-type": "application/json" }, body: JSON.stringify(event) });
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
  return { track, cancel };
}
