import type { SupportLocation } from "@/domain/commerce/support";
export type StoreSupportContext = { location: SupportLocation; orderId?: string; conversationId?: string };
export function openStoreSupport(api: string, context: StoreSupportContext = { location: "other" }) {
  window.dispatchEvent(new CustomEvent("commerce:support-open", { detail: { api, context } }));
}
