// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/commerce/admin/orders/[orderId]/files/route";
import { GET as extraOptions } from "@/app/api/commerce/admin/orders/[orderId]/production-extras/route";
import { getPool, withTenantContext } from "@/lib/db/client";
import { commercePrintExtraSources } from "@/services/artwork/print-extra-sources";
import { CommerceError } from "@/domain/commerce/commerce";
import { requireCommerceOrderAccess } from "@/services/commerce/order-access";
import { generatePrintPdf } from "@/services/artwork/imposition";
import { decorateCommerceProductionPdf } from "@/services/pdf/commerce-production-pdf";
import { getAdditionalDelivery } from "@/repositories/commerce-additional-delivery";
import { getOrderShipment } from "@/repositories/commerce-shipping";
import { readArtworkEditorMessage } from "@/services/commerce/order-artwork-review";
import { assertCommerceProofsReady } from "@/services/commerce/order-artworks";
import { DEFAULT_ARTWORK_PROFILE } from "@/services/artwork/production";

vi.mock("@/lib/db/client", () => ({ getPool: vi.fn(), withTenantContext: vi.fn() }));
vi.mock("@/repositories/studio", () => ({ studioProducts: vi.fn(async () => []) }));
vi.mock("@/services/commerce/order-access", () => ({ requireCommerceOrderAccess: vi.fn() }));
vi.mock("@/services/commerce/order-artworks", () => ({ assertCommerceProofsReady: vi.fn() }));
vi.mock("@/repositories/artwork-production", () => ({ getArtworkProductionProfile: vi.fn(async () => DEFAULT_ARTWORK_PROFILE) }));
vi.mock("@/services/artwork/imposition", async () => ({ ...await vi.importActual<typeof import("@/services/artwork/imposition")>("@/services/artwork/imposition"), generatePrintPdf: vi.fn() }));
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
  vi.mocked(withTenantContext).mockImplementation(async (_user, _tenant, action) => action({ query } as never));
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
  it("adds print-only reserves and an actor-scoped audit on download without updating any order data", async () => {
    const before = structuredClone(order);
    const source = commercePrintExtraSources(order as never, [{ id: "art", storage_path: "source.png" }], [{ line_id: "line", side: "front", prepared_path: "prepared.png" }])[0];
    const extras = { reserves: [{ sourceId: source.id, revision: source.revision, quantity: 3 }], gifts: [] };
    const response = await POST(new Request("https://panel.test/files?pdf=1&download=1", { method: "POST", headers: { origin: "https://panel.test" }, body: JSON.stringify(extras) }), { params: Promise.resolve({ orderId }) });
    expect(response.status).toBe(200); expect(order).toEqual(before);
    const printed = vi.mocked(generatePrintPdf).mock.calls[0][0];
    expect(printed.map(row => [row.id, row.quantity])).toEqual([["line:front", 2], ["reserve:line:front", 3]]);
    expect(printed[1].preparedDataUrl).toBe(printed[0].preparedDataUrl);
    expect(vi.mocked(generatePrintPdf).mock.calls[0][2]).toEqual({ separateSheets: false });
    expect(withTenantContext).toHaveBeenCalledWith("actor", tenantId, expect.any(Function));
    expect(query.mock.calls.filter(([sql]) => /^\s*(insert|update|delete)\b/i.test(sql)).map(([sql]) => sql)).toEqual([expect.stringContaining("insert into audit_logs")]);
  });
  it.each([true, false])("uses separateSheets=%s for both order preview and download and includes it in the audit", async separateSheets => {
    const source = commercePrintExtraSources(order as never, [{ id: "art", storage_path: "source.png" }], [{ line_id: "line", side: "front", prepared_path: "prepared.png" }])[0];
    const extras = { reserves: [{ sourceId: source.id, revision: source.revision, quantity: 3 }], gifts: [], separateSheets };
    const before = structuredClone(order);
    for (const download of [false, true]) {
      const response = await POST(new Request(`https://panel.test/files?pdf=1&download=${download ? 1 : 0}`, { method: "POST", headers: { origin: "https://panel.test" }, body: JSON.stringify(extras) }), { params: Promise.resolve({ orderId }) });
      expect(response.status).toBe(200);
    }
    expect(vi.mocked(generatePrintPdf).mock.calls.map(call => call[2])).toEqual([{ separateSheets }, { separateSheets }]);
    const audit = query.mock.calls.find(([sql]) => sql.includes("insert into audit_logs"));
    expect(JSON.parse(audit![1][3]).extras.separateSheets).toBe(separateSheets);
    expect(order).toEqual(before);
  });
  it("rejects a stale art selection and does not generate, audit or change purchased data", async () => {
    const response = await POST(new Request("https://panel.test/files?pdf=1&download=1", { method: "POST", headers: { origin: "https://panel.test" }, body: JSON.stringify({ reserves: [{ sourceId: "line:front", revision: "old", quantity: 3 }], gifts: [] }) }), { params: Promise.resolve({ orderId }) });
    expect(response.status).toBe(409); expect(generatePrintPdf).not.toHaveBeenCalled(); expect(withTenantContext).not.toHaveBeenCalled();
  });
  it("retains all existing payment and proof gates with extras", async () => {
    vi.mocked(assertCommerceProofsReady).mockRejectedValueOnce(new CommerceError("Aguarde aprovação", 409));
    const response = await POST(new Request("https://panel.test/files?pdf=1", { method: "POST", headers: { origin: "https://panel.test" }, body: JSON.stringify({ reserves: [], gifts: [] }) }), { params: Promise.resolve({ orderId }) });
    expect(response.status).toBe(409); expect(generatePrintPdf).not.toHaveBeenCalled();
  });
  it("returns only authorized source metadata without storage paths or file loaders", async () => {
    const response = await extraOptions(new Request("https://panel.test/extras"), { params: Promise.resolve({ orderId }) });
    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data.sources).toHaveLength(1); expect(data.sources[0]).toMatchObject({ id: "line:front", quantity: 2 });
    expect(JSON.stringify(data)).not.toMatch(/source\.png|prepared\.png|loadPrepared|storage_path/);
    expect(new URL(data.sources[0].imageUrl, "https://panel.test").searchParams.get("prepared")).toBe("1");
    expect(data.sources[0].imageUrl).toBe(data.sources[0].preparedUrl);
    expect(query.mock.calls.every(([, values]) => values[0] === tenantId)).toBe(true);
  });
});
