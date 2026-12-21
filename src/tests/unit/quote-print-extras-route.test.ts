// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/quotes/[quoteId]/production/pdf/route";
import { getCurrentSession } from "@/lib/auth/session";
import { getArtworkProductionData, recordArtworkPrintJob } from "@/repositories/artwork-production";
import { generatePrintPdf } from "@/services/artwork/imposition";
import { quotePrintExtraSources } from "@/services/artwork/print-extra-sources";
import { DEFAULT_ARTWORK_PROFILE } from "@/services/artwork/production";
vi.mock("@/lib/auth/session", () => ({ getCurrentSession: vi.fn() }));
vi.mock("@/repositories/artwork-production", async () => {
  const actual = await vi.importActual<typeof import("@/repositories/artwork-production")>("@/repositories/artwork-production");
  return { ...actual, getArtworkProductionData: vi.fn(), recordArtworkPrintJob: vi.fn() };
});
vi.mock("@/services/artwork/imposition", async () => {
  const actual = await vi.importActual<typeof import("@/services/artwork/imposition")>("@/services/artwork/imposition");
  return { ...actual, generatePrintPdf: vi.fn() };
});
vi.mock("@/repositories/studio", () => ({ studioProducts: vi.fn(async () => []) }));
vi.mock("@/services/storage/artwork-storage", () => ({ loadArtworkDataUrl: vi.fn(async () => "data:image/png;base64,AAAA"), uploadArtworkObject: vi.fn(async () => "job.pdf") }));
const quoteId = "11111111-1111-4111-8111-111111111111";
const art = { id: "art", quote_item_id: "item", is_active: true, approval_status: "approved", prepared_storage_path: "prepared.png", storage_path: "source.png", prepared_at: "now", production_quantity: 10, item_description: "Botton", target_shape: "circle", target_width_mm: "35", target_height_mm: "35" };
const data = { items: [{ id: "item", description: "Botton", quantity: 10 }], artworks: [art], profile: DEFAULT_ARTWORK_PROFILE };
const params = { params: Promise.resolve({ quoteId }) };
beforeEach(() => {
  vi.clearAllMocks(); vi.mocked(getCurrentSession).mockResolvedValue({ tenantId: "tenant", userId: "actor" } as never);
  vi.mocked(getArtworkProductionData).mockResolvedValue(data as never);
  vi.mocked(generatePrintPdf).mockResolvedValue({ bytes: new Uint8Array([1]), plan: { pageCount: 2, copyCount: 13, placements: [] } });
});
function request(preview = false, revision?: string, separateSheets?: boolean) {
  const source = quotePrintExtraSources(quoteId, [art] as never, new Map([["art", 10]]))[0];
  return new Request(`https://panel.test/pdf?preview=${preview ? 1 : 0}`, { method: "POST", headers: { origin: "https://panel.test" }, body: JSON.stringify({ reserves: [{ sourceId: "art", revision: revision ?? source.revision, quantity: 3 }], gifts: [], separateSheets }) });
}
describe("quote supplemental printing", () => {
  it("retains the original allocation and snapshots extras only in the print job", async () => {
    const before = structuredClone(data);
    expect((await POST(request(), params)).status).toBe(200);
    expect(data).toEqual(before); expect(getArtworkProductionData).toHaveBeenCalledWith("actor", "tenant", quoteId);
    expect(vi.mocked(generatePrintPdf).mock.calls[0][0].map(row => row.quantity)).toEqual([10, 3]);
    expect(vi.mocked(generatePrintPdf).mock.calls[0][2]).toEqual({ separateSheets: false });
    expect(recordArtworkPrintJob).toHaveBeenCalledWith(expect.objectContaining({ quoteId, copyCount: 13, extras: expect.objectContaining({ reserves: [expect.objectContaining({ sourceId: "art", quantity: 3 })] }) }));
  });
  it("includes extras in the preview but does not create a print job", async () => {
    expect((await POST(request(true), params)).status).toBe(200); expect(recordArtworkPrintJob).not.toHaveBeenCalled();
    expect(vi.mocked(generatePrintPdf).mock.calls[0][0]).toHaveLength(2);
  });
  it.each([true, false])("passes the same separateSheets=%s preference to preview, download and the print job snapshot", async separateSheets => {
    expect((await POST(request(true, undefined, separateSheets), params)).status).toBe(200);
    expect((await POST(request(false, undefined, separateSheets), params)).status).toBe(200);
    expect(vi.mocked(generatePrintPdf).mock.calls.map(call => call[2])).toEqual([{ separateSheets }, { separateSheets }]);
    expect(recordArtworkPrintJob).toHaveBeenCalledWith(expect.objectContaining({ extras: expect.objectContaining({ separateSheets }) }));
  });
  it("refuses changed artwork rather than silently printing a different revision", async () => {
    expect((await POST(request(false, "stale"), params)).status).toBe(422); expect(generatePrintPdf).not.toHaveBeenCalled();
  });
  it("keeps GET backward compatible with no extra copies", async () => {
    expect((await GET(new Request("https://panel.test/pdf?preview=1"), params)).status).toBe(200);
    expect(vi.mocked(generatePrintPdf).mock.calls[0][0]).toHaveLength(1);
  });
  it("requires an authenticated tenant before reading any source", async () => {
    vi.mocked(getCurrentSession).mockResolvedValueOnce(null);
    expect((await POST(request(), params)).status).toBe(401); expect(getArtworkProductionData).not.toHaveBeenCalled();
  });
});
