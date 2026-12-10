import type { OrderWorkspace } from "@/domain/commerce/order-workflow";

export const COMMERCE_ORDER_SUMMARY_EVENT = "commerce:orders-summary";
const counters = ["total", "unread", "payment", "preparation", "approval", "ready", "production", "shipped", "completed", "test", "cancelled", "approvalOverdue"] as const satisfies readonly (keyof OrderWorkspace["summary"])[];

export function orderSummaryKey(summary: unknown): string | null {
  if (!summary || typeof summary !== "object" || Array.isArray(summary)) return null;
  const values = counters.map(key => (summary as Record<string, unknown>)[key]);
  return values.every(value => typeof value === "number" && Number.isSafeInteger(value) && value >= 0) ? values.join(":") : null;
}
