export const trafficDevices = ["mobile", "desktop", "tablet", "unknown"] as const;
export type TrafficDevice = typeof trafficDevices[number];
export type CommerceTrafficReport = {
  available: boolean; since: string | null;
  summary: { pageViews: number; consentedPageViews: number; visits: number; browsers: number };
  daily: { day: string; pageViews: number; visits: number; browsers: number }[];
  devices: { device: TrafficDevice; pageViews: number; visits: number }[];
};
export const emptyTrafficReport = (available = true): CommerceTrafficReport => ({ available, since: null,
  summary: { pageViews: 0, consentedPageViews: 0, visits: 0, browsers: 0 }, daily: [], devices: [],
});

// Deliberately broad categories: no fingerprint, full user agent or IP is stored.
export function trafficDevice(headers: Headers): TrafficDevice {
  const ua = headers.get("user-agent") ?? "";
  if (/ipad|tablet|kindle|silk|android(?!.*mobile)/i.test(ua)) return "tablet";
  if (headers.get("sec-ch-ua-mobile") === "?1" || /iphone|ipod|android.*mobile|windows phone/i.test(ua)) return "mobile";
  if (/windows|macintosh|x11|cros/i.test(ua)) return "desktop";
  return "unknown";
}
export function ignoreTraffic(headers: Headers) {
  return headers.get("sec-gpc") === "1" || headers.get("dnt") === "1"
    || /bot\b|crawler|spider|slurp|headless|lighthouse|pagespeed|preview/i.test(headers.get("user-agent") ?? "")
    || /prefetch|prerender/i.test(`${headers.get("purpose") ?? ""} ${headers.get("sec-purpose") ?? ""}`);
}
