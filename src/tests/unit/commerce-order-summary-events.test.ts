import { describe, expect, it } from "vitest";
import { orderSummaryKey } from "@/components/commerce/order-workspace-events";

describe("private order summary events", () => {
  const summary = { total: 3, unread: 1, payment: 0, preparation: 1, approval: 1, ready: 1, production: 0, shipped: 0, completed: 0, test: 0, cancelled: 0, approvalOverdue: 0 };
  it("compares counter values independently of object property order", () => {
    expect(orderSummaryKey(summary)).toBe(orderSummaryKey(Object.fromEntries(Object.entries(summary).reverse())));
    expect(orderSummaryKey({ ...summary, unread: 2 })).not.toBe(orderSummaryKey(summary));
    expect(orderSummaryKey({ ...summary, approvalOverdue: 1 })).not.toBe(orderSummaryKey(summary));
  });
  it.each([null, [], {}, { unread: 1 }, { ...summary, unread: -1 }, { ...summary, unread: "1" }, { ...summary, total: Infinity }, { ...summary, total: 0.1 }])("ignores malformed counters %j", value => {
    expect(orderSummaryKey(value)).toBeNull();
  });
});
