import { engagementEvents, engagementPayload, type EngagementEvent } from "@/domain/commerce/engagement";
import type { AnalyticsEvent, AnalyticsParameters } from "@/domain/commerce/analytics";

export function createEngagementCollector(slug: string, browser: Window, allowed: () => boolean, traffic: () => EngagementEvent["traffic"] = () => undefined) {
  const retries = new Set<ReturnType<typeof setTimeout>>();
  let currentPage: EngagementEvent | undefined;
  async function send(event: EngagementEvent, retry = true) {
    if (!allowed()) return;
    try {
      const identity = traffic();
      const response = await browser.fetch(`/api/store/${encodeURIComponent(slug)}/analytics`, { method: "POST", credentials: "same-origin", keepalive: true, referrerPolicy: "no-referrer", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...event, ...(identity ? { traffic: identity } : {}) }) });
      if (response.status === 401 && retry && allowed()) {
        const timer = setTimeout(() => { retries.delete(timer); void send(event, false); }, 1000);
        retries.add(timer);
      }
    } catch { /* Optional metrics never interrupt shopping. */ }
  }
  function track(name: AnalyticsEvent, parameters: AnalyticsParameters = {}) {
    if (!allowed() || typeof browser.fetch !== "function") return false;
    try {
      if (!(engagementEvents as readonly string[]).includes(name)) return false;
      const event = engagementPayload(name, parameters);
      if (!event) return false;
      if (name === "page_view" || traffic()) event.eventId = browser.crypto.randomUUID();
      if (name === "page_view") currentPage = event;
      void send(event);
      return true;
    } catch { return false; }
  }
  function cancel() { for (const timer of retries) clearTimeout(timer); retries.clear(); }
  return { track, cancel, refreshTraffic() { if (currentPage && traffic()) void send(currentPage); } };
}
