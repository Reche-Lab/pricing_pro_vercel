import type { MelhorEnvioCredentials, MelhorEnvioOAuthTokenResponse, MelhorEnvioSettings } from "./types";

export function tokenExpiresAt(credentials: MelhorEnvioCredentials): number | null {
  if (credentials.accessTokenExpiresAt) {
    const time = Date.parse(credentials.accessTokenExpiresAt);
    if (Number.isFinite(time)) return time;
  }
  // A JWT's unverified exp is only a scheduling hint, never proof of authorization.
  try {
    const payload = JSON.parse(Buffer.from(credentials.accessToken?.split(".")[1] ?? "", "base64url").toString("utf8"));
    return Number.isSafeInteger(payload.exp) && payload.exp > 0 && payload.exp * 1000 < 8640000000000000 ? payload.exp * 1000 : null;
  } catch { return null; }
}
export function credentialsFromToken(current: MelhorEnvioCredentials, token: MelhorEnvioOAuthTokenResponse, now = Date.now()): MelhorEnvioCredentials {
  if (!token.access_token || typeof token.access_token !== "string") throw new Error("Invalid Melhor Envio token response");
  const credentials: MelhorEnvioCredentials = { ...current, accessToken: token.access_token, refreshToken: token.refresh_token || current.refreshToken };
  delete credentials.accessTokenExpiresAt;
  const expiry = Number.isFinite(token.expires_in) && Number(token.expires_in) > 0 && Number(token.expires_in) <= 366 * 86400 ? now + Number(token.expires_in) * 1000 : tokenExpiresAt(credentials);
  if (expiry) credentials.accessTokenExpiresAt = new Date(expiry).toISOString();
  if (token.refresh_token) credentials.refreshTokenExpiresAt = new Date(now + 45 * 86400000).toISOString();
  return credentials;
}
export function canonicalMelhorEnvioSettings(settings: MelhorEnvioSettings): MelhorEnvioSettings {
  const environment = settings.environment ?? (settings.api_base_url?.includes("sandbox") ? "sandbox" : "production");
  const app = environment === "sandbox" ? "https://sandbox.melhorenvio.com.br" : "https://www.melhorenvio.com.br";
  return { ...settings, environment, app_base_url: app, api_base_url: `${app}/api/v2` };
}
