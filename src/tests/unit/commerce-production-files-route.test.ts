// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/commerce/admin/orders/[orderId]/files/route";
import { getPool } from "@/lib/db/client";
import { requireCommerceOrderAccess } from "@/services/commerce/order-access";
import { generatePrintPdf } from "@/services/artwork/imposition";
import { decorateCommerceProductionPdf } from "@/services/pdf/commerce-production-pdf";
import { getAdditionalDelivery } from "@/repositories/commerce-additional-delivery";
import { getOrderShipment } from "@/repositories/commerce-shipping";
import { readArtworkEditorMessage } from "@/services/commerce/order-artwork-review";
import { assertCommerceProofsReady } from "@/services/commerce/order-artworks";
import { DEFAULT_ARTWORK_PROFILE } from "@/services/artwork/production";

vi.mock("@/lib/db/client", () => ({ getPool: vi.fn() }));
vi.mock("@/services/commerce/order-access", () => ({ requireCommerceOrderAccess: vi.fn() }));
vi.mock("@/services/commerce/order-artworks", () => ({ assertCommerceProofsReady: vi.fn() }));
vi.mock("@/repositories/artwork-production", () => ({ getArtworkProductionProfile: vi.fn(async () => DEFAULT_ARTWORK_PROFILE) }));
vi.mock("@/services/artwork/imposition", () => ({ generatePrintPdf: vi.fn() }));
vi.mock("@/services/pdf/commerce-production-pdf", () => ({ decorateCommerceProductionPdf: vi.fn() }));
vi.mock("@/repositories/commerce-additional-delivery", () => ({ getAdditionalDelivery: vi.fn() }));
vi.mock("@/repositories/commerce-shipping", () => ({ getOrderShipment: vi.fn() }));
vi.mock("@/services/commerce/order-artwork-review", () => ({ readArtworkEditorMessage: vi.fn() }));
vi.mock("@/services/storage/artwork-storage", () => ({ downloadArtworkObject: vi.fn(async () => ({ bytes: new Uint8Array([1]), contentType: "image/png" })) }));

const tenantId = "10000000-0000-4000-8000-000000000001", orderId = "20000000-0000-4000-8000-000000000002";
const order = { id: orderId, tenant_id: tenantId, payment_status: "paid", payment_environment: "production", snapshot: { lines: [{ id: "line", productId: "product", artworkId: "art", artworkName: "Campanha", quantity: 2 }], products: [{ id: "product", name: "Botton", geometry: { shape: "circle", widthMm: 35, heightMm: 35 }, margins: { bleedMm: 0, safeMarginMm: 0 } }] } };
const query = vi.fn();
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireCommerceOrderAccess).mockResolvedValue({ session: { tenantId, userId: "actor" } } as never);
  query.mockImplementation(async (sql: string) => ({ rows: sql.includes("from commerce_orders") ? [order] : sql.includes("from commerce_artworks") ? [{ id: "art", storage_path: "source.png" }] : sql.includes("from commerce_artwork_proofs") ? [{ line_id: "line", side: "front", prepared_path: "prepared.png" }] : [{ name: "Loja", logoUrl: "" }] }));
  vi.mocked(getPool).mockReturnValue({ query } as never);
  vi.mocked(generatePrintPdf).mockResolvedValue({ bytes: new Uint8Array([1, 2]), plan: { pageCount: 1, copyCount: 2, placements: [] } });
  vi.mocked(decorateCommerceProductionPdf).mockResolvedValue(new Uint8Array([3, 4]));
  vi.mocked(getAdditionalDelivery).mockResolvedValue(null); vi.mocked(getOrderShipment).mockResolvedValue(null);
  vi.mocked(readArtworkEditorMessage).mockResolvedValue("Confira as faces.");
});
const call = (queryString = "") => GET(new Request(`https://panel.test/files?pdf=1&${queryString}`), { params: Promise.resolve({ orderId }) });
describe("production PDF print options route", () => {
  it("does not read contact, brand, tracking or supplementary delivery for the default art-only PDF", async () => {
    const response = await call("includeValues=1&includeContact=1");
    expect(response.status).toBe(200);
    expect(decorateCommerceProductionPdf).toHaveBeenCalledWith(expect.objectContaining({ order, options: { orderSheet: false, includeContact: false, includeValues: false, identifySheets: true } }));
    expect(getAdditionalDelivery).not.toHaveBeenCalled(); expect(getOrderShipment).not.toHaveBeenCalled(); expect(readArtworkEditorMessage).not.toHaveBeenCalled();
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(query.mock.calls.every(([, values]) => values[0] === tenantId)).toBe(true);
  });
  it("loads only the authenticated tenant's delivery and tracking when the sheet is selected", async () => {
    vi.mocked(getOrderShipment).mockResolvedValue({ tracking_code: "AB123", parcels: [{ tracking_code: "AB123" }, { tracking_code: "CD456" }] } as never);
    const response = await call("orderSheet=1&includeContact=0&includeValues=1&identifySheets=0&download=1");
    expect(response.status).toBe(200);
    expect(getAdditionalDelivery).toHaveBeenCalledWith(tenantId, orderId);
    expect(getOrderShipment).toHaveBeenCalledWith(tenantId, orderId);
    expect(decorateCommerceProductionPdf).toHaveBeenCalledWith(expect.objectContaining({ store: { name: "Loja", logoUrl: "" }, trackingCodes: ["AB123", "CD456"], editorMessage: "Confira as faces.", options: { orderSheet: true, includeContact: false, includeValues: true, identifySheets: false } }));
    expect(response.headers.get("content-disposition")).toContain("attachment");
    expect(assertCommerceProofsReady).toHaveBeenCalled();
  });
  it("does not let the optional sheet bypass order permissions", async () => {
    vi.mocked(requireCommerceOrderAccess).mockRejectedValueOnce(Object.assign(new Error("Sem acesso"), { status: 403 }));
    await call("orderSheet=1");
    expect(query).not.toHaveBeenCalled(); expect(generatePrintPdf).not.toHaveBeenCalled();
  });
});
