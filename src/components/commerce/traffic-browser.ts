import type { AnalyticsConsent } from "./analytics-browser";

const lifetime = 90 * 86400000;
export function createTrafficIdentity(slug: string, browser: Window, allowed: () => boolean) {
  const prefix = `commerce_${slug.replace(/[^a-z0-9]/gi, "_")}`;
  const consentKey = `${prefix}:traffic-consent:v1`, identityKey = `${prefix}:traffic-browser:v1`;
  let consent: AnalyticsConsent = null;
  try {
    const saved = JSON.parse(browser.localStorage.getItem(consentKey) || "null");
    if (saved?.expiresAt > Date.now() && ["granted", "denied"].includes(saved.choice)) consent = saved.choice;
  } catch { /* No persistent measurement when storage is unavailable. */ }
  function clear() { try { browser.localStorage.removeItem(identityKey); } catch { /* Best effort. */ } }
  function identity() {
    if (!allowed() || consent !== "granted") { clear(); return undefined; }
    try {
      // Read on every event so changes in another tab are honored too.
      const choice = JSON.parse(browser.localStorage.getItem(consentKey) || "null");
      if (choice?.choice !== "granted" || choice.expiresAt <= Date.now()) { clear(); return undefined; }
      const saved = JSON.parse(browser.localStorage.getItem(identityKey) || "null");
      if (saved?.expiresAt > Date.now() && /^[a-f0-9-]{36}$/i.test(saved.id)) return { consent: true as const, browserId: saved.id };
      const id = browser.crypto.randomUUID();
      browser.localStorage.setItem(identityKey, JSON.stringify({ id, expiresAt: Date.now() + lifetime }));
      return { consent: true as const, browserId: id };
    } catch { clear(); return undefined; }
  }
  if (!allowed() || consent !== "granted") clear();
  return { identity, clear, getConsent: () => consent,
    choose(choice: "granted" | "denied") {
      consent = choice;
      try { browser.localStorage.setItem(consentKey, JSON.stringify({ choice, expiresAt: Date.now() + lifetime })); } catch { /* Current choice applies in memory. */ }
      if (choice === "denied") clear();
      return consent;
    },
  };
}
