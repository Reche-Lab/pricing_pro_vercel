"use client";

import { isMelhorEnvioReconnectRequired } from "./oauth-errors";

export const MELHOR_ENVIO_RECONNECT_EVENT = "melhor-envio:reconnect-required";
export const MELHOR_ENVIO_CONNECTED_EVENT = "melhor-envio:reconnected";
export const MELHOR_ENVIO_HEALTH_EVENT = "melhor-envio:health-changed";

export function requestMelhorEnvioReconnect() {
  window.dispatchEvent(new Event(MELHOR_ENVIO_RECONNECT_EVENT, { cancelable: true }));
}

export async function melhorEnvioAwareFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const response = await fetch(input, init);
  const data: unknown = await response.clone().json().catch(() => null);
  if (isMelhorEnvioReconnectRequired(data)) requestMelhorEnvioReconnect();
  if (data && typeof data === "object" && (data as Record<string, unknown>).provider === "melhor_envio") window.dispatchEvent(new Event(MELHOR_ENVIO_HEALTH_EVENT));
  return response;
}
