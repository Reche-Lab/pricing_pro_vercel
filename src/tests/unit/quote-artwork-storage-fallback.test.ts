// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { persistQuoteArtworksToStorage } from "@/services/artwork/persist-artworks";
const mocks = vi.hoisted(() => ({ list: vi.fn(), move: vi.fn(), upload: vi.fn() }));
vi.mock("@/repositories/artwork-production", () => ({ listInlineQuoteArtworks: mocks.list, moveArtworkToStorage: mocks.move }));
vi.mock("@/services/storage/artwork-storage", () => ({ artworkStorageConfigured: () => true, decodeDataUrl: () => ({ bytes: new Uint8Array([1]) }), uploadArtworkObject: mocks.upload }));
beforeEach(() => { vi.resetAllMocks(); vi.spyOn(console, "error").mockImplementation(() => {}); });
afterEach(() => vi.restoreAllMocks());
describe("post-commit artwork storage fallback", () => {
  it("retains committed inline data when artwork listing fails", async () => {
    mocks.list.mockRejectedValue(new Error("database temporarily unavailable"));
    await expect(persistQuoteArtworksToStorage("user", "tenant", "quote")).resolves.toBeUndefined();
    expect(mocks.move).not.toHaveBeenCalled(); expect(mocks.upload).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ quoteId: "quote", tenantId: "tenant" }));
  });
  it("only clears inline data after successful upload and continues with the second item if the first fails", async () => {
    mocks.list.mockResolvedValue(["one","two"].map(id => ({ id, quote_item_id: id, file_name: "arte.png", mime_type: "image/png", data_url: "data:image/png;base64,AQ==" })));
    mocks.upload.mockRejectedValueOnce(new Error("Storage unavailable")).mockResolvedValueOnce("stored-two");
    await persistQuoteArtworksToStorage("user", "tenant", "quote");
    expect(mocks.upload).toHaveBeenCalledTimes(2);
    expect(mocks.move).toHaveBeenCalledOnce();
    expect(mocks.move).toHaveBeenCalledWith("user", "tenant", "two", "stored-two");
  });
});
