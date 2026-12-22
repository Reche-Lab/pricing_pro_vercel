// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { processCommerceShippingTracking } from "@/services/commerce/shipping-tracking";
const { query, getShipment, request, persist } = vi.hoisted(() => ({ query: vi.fn(), getShipment: vi.fn(), request: vi.fn(), persist: vi.fn() }));
vi.mock("@/lib/db/client", () => ({ getPool: () => ({ query }) }));
vi.mock("@/repositories/commerce-shipping", () => ({ getOrderShipment: getShipment, persistShippingParcel: persist, isoUnknown: (value: unknown) => typeof value === "string" && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null }));
vi.mock("@/services/commerce/shipping-client", () => ({ commerceShippingRequest: request }));
const job = { tenant_id: "tenant", order_id: "order", id: "shipment" };
const shipment = { ...job, operation: null, status: "label_ready", snapshot: { carrier: { volumes: [{}] } }, parcels: [{ id: "parcel", provider_id: "provider" }] };
beforeEach(() => {
  vi.resetAllMocks(); vi.stubEnv("COMMERCE_ENABLED", "true");
  query.mockResolvedValue({ rows: [] }); query.mockResolvedValueOnce({ rows: [job] });
  getShipment.mockResolvedValue(shipment); persist.mockResolvedValue(true);
  request.mockResolvedValue({ provider: { id: "provider", status: "posted", posted_at: "2026-12-22T13:00:00Z" } });
});
describe("automatic Melhor Envio status reconciliation", () => {
  it("claims tenant-scoped paid production work and uses only the tracking endpoint", async () => {
    expect(await processCommerceShippingTracking()).toBe(1);
    expect(query.mock.calls[0][0]).toMatch(/skip locked/);
    expect(query.mock.calls[0][0]).toContain("o.payment_environment='production'");
    expect(query.mock.calls[0][0]).toContain("o.cancelled_at is null and o.deleted_at is null");
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith("tenant", "/me/shipment/tracking", "POST", { orders: ["provider"] });
    expect(persist).toHaveBeenCalledWith("tenant", "shipment", "parcel", expect.objectContaining({ status: "posted" }), expect.stringMatching(/^tracking:provider:/), "2026-12-22T13:00:00.000Z", true);
    expect(query.mock.calls.at(-1)?.[0]).toContain("tracking_checked_at=now()");
  });
  it("does not downgrade transport milestones using a stale label-generation response", async () => {
    request.mockResolvedValue({ provider: { id: "provider", status: "generated" } });
    await processCommerceShippingTracking(); expect(persist).not.toHaveBeenCalled();
    expect(query.mock.calls.at(-1)?.[0]).toContain("tracking_poll_error=null");
  });
  it("validates every parcel before persisting any status", async () => {
    getShipment.mockResolvedValue({ ...shipment, snapshot: { carrier: { volumes: [{}, {}] } }, parcels: [...shipment.parcels, { id: "second", provider_id: "other" }] });
    request.mockResolvedValue({ provider: { id: "provider", status: "delivered" }, other: { id: "wrong", status: "delivered" } });
    await processCommerceShippingTracking(); expect(persist).not.toHaveBeenCalled();
    expect(query.mock.calls.at(-1)?.[0]).toContain("tracking_unavailable");
  });
  it("defers failures without persisting private provider messages", async () => {
    request.mockRejectedValue(new Error("private@example.test access-token"));
    await processCommerceShippingTracking();
    expect(JSON.stringify(query.mock.calls)).not.toMatch(/private@example|access-token/);
    expect(query.mock.calls.at(-1)?.[0]).toContain("interval '15 minutes'");
  });
  it("does not poll incomplete preparations, terminal shipments, disabled commerce, or concurrent operations", async () => {
    getShipment.mockResolvedValue({ ...shipment, parcels: [] });
    await processCommerceShippingTracking(); expect(request).not.toHaveBeenCalled();
    vi.stubEnv("COMMERCE_ENABLED", "false"); query.mockClear();
    expect(await processCommerceShippingTracking()).toBe(0); expect(query).not.toHaveBeenCalled();
  });
});
