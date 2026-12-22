import type { FeedbackContext, FeedbackEntry } from "@/domain/commerce/feedback";
export type StoreFeedbackOpen = { api: string; context: FeedbackContext; experience?: FeedbackEntry["experience"] };
export function openStoreFeedback(detail: StoreFeedbackOpen) {
  window.dispatchEvent(new CustomEvent("commerce:feedback-open", { detail }));
}
