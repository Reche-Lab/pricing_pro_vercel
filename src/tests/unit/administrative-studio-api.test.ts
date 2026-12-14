// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/studio/quotes/route";
import { PUT } from "@/app/api/studio/projects/route";
import { initialStudioArtwork } from "@/domain/artwork/creation-studio";
const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  permission: vi.fn(),
  billing: vi.fn(),
  products: vi.fn(),
  asset: vi.fn(),
  add: vi.fn(),
  detail: vi.fn(),
  list: vi.fn(),
  save: vi.fn(),
}));
vi.mock("@/lib/auth/session", () => ({ getCurrentSession: mocks.session }));
vi.mock("@/lib/billing/guard", () => ({
  requireWritableBilling: mocks.billing,
}));
vi.mock("@/repositories/users", () => ({
  userHasPermission: mocks.permission,
}));
vi.mock("@/repositories/quotes", () => ({
  addQuoteItemArtwork: mocks.add,
  getQuoteDetail: mocks.detail,
  listQuotes: mocks.list,
}));
vi.mock("@/repositories/studio", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/repositories/studio")>()),
  studioProducts: mocks.products,
  getStudioAsset: mocks.asset,
  saveStudioProject: mocks.save,
}));
const variantId = "11111111-1111-4111-8111-111111111111",
  quoteId = "22222222-2222-4222-8222-222222222222",
  itemId = "33333333-3333-4333-8333-333333333333",
  assetId = "44444444-4444-4444-8444-444444444444",
  operationId = "55555555-5555-4555-8555-555555555555";
const product = {
  id: variantId,
  name: "Chaveiro",
  geometry: {
    shape: "circle",
    widthMm: 35,
    heightMm: 35,
    cornerStyle: "sharp",
    cornerRadiusMm: 0,
    rotationDegrees: 0,
    allowPrintRotation: true,
  },
  margins: { bleedMm: 3, safeMarginMm: 2 },
};
const input = () => ({
  operationId,
  assetId,
  variantId,
  quoteId,
  itemId,
  name: "Arte do estúdio",
  parentArtworkId: null as string | null,
  quantity: 10,
});
const request = (body: unknown) =>
  new Request("http://localhost/api/studio/quotes", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
beforeEach(() => {
  vi.clearAllMocks();
  mocks.session.mockResolvedValue({ userId: "actor", tenantId: "tenant" });
  mocks.permission.mockResolvedValue(true);
  mocks.billing.mockResolvedValue(null);
  mocks.products.mockResolvedValue([product]);
  mocks.asset.mockResolvedValue({
    id: assetId,
    file_name: "arte.webp",
    mime_type: "image/webp",
    file_size: 100,
    data_url: "data:image/webp;base64,AQ==",
    width: 531,
    height: 531,
  });
  mocks.add.mockResolvedValue({ id: operationId });
  mocks.save.mockResolvedValue({ revision: 1 });
});
describe("administrative studio authorization and quote transfer", () => {
  it("rejects expired sessions before loading any private content", async () => {
    mocks.session.mockResolvedValue(null);
    expect((await POST(request(input()))).status).toBe(401);
    expect(mocks.asset).not.toHaveBeenCalled();
  });
  it("requires quote writing permission even for private project reads", async () => {
    mocks.permission.mockResolvedValue(false);
    expect(
      (await GET(new Request("http://localhost/api/studio/quotes"))).status,
    ).toBe(403);
    expect(mocks.list).not.toHaveBeenCalled();
  });
  it("honors billing restrictions without uploading or attaching anything", async () => {
    mocks.billing.mockResolvedValue(new Response("blocked", { status: 402 }));
    expect((await POST(request(input()))).status).toBe(402);
    expect(mocks.add).not.toHaveBeenCalled();
  });
  it("passes only the authenticated tenant to asset, catalog and quote repositories", async () => {
    expect(
      (await POST(request({ ...input(), tenantId: "attacker" }))).status,
    ).toBe(200);
    expect(mocks.asset).toHaveBeenCalledWith("actor", "tenant", assetId);
    expect(mocks.products).toHaveBeenCalledWith("actor", "tenant");
    expect(mocks.add).toHaveBeenCalledWith(
      "actor",
      "tenant",
      quoteId,
      itemId,
      expect.objectContaining({
        productionQuantity: 10,
        studioTransfer: { operationId, variantId },
      }),
    );
  });
  it("replaces by a pending derivative while inheriting the parent's production quantity", async () => {
    const body = input();
    body.parentArtworkId = assetId;
    expect((await POST(request(body))).status).toBe(200);
    const command = mocks.add.mock.calls[0][4];
    expect(command).toMatchObject({
      sourceKind: "retouch",
      parentArtworkId: assetId,
      productionQuantity: null,
    });
    expect(command.approvalStatus).toBeUndefined();
    expect(command.unitPrice).toBeUndefined();
  });
  it("rejects images with stale dimensions before mutating a quote", async () => {
    mocks.asset.mockResolvedValue({ width: 300, height: 300, file_size: 1 });
    expect((await POST(request(input()))).status).toBe(400);
    expect(mocks.add).not.toHaveBeenCalled();
  });
  it("rejects unavailable products and oversized final assets", async () => {
    mocks.products.mockResolvedValue([]);
    expect((await POST(request(input()))).status).toBe(400);
    expect(mocks.asset).not.toHaveBeenCalled();
    mocks.products.mockResolvedValue([product]);
    mocks.asset.mockResolvedValue({
      width: 531,
      height: 531,
      file_size: 4 * 1024 * 1024,
    });
    expect((await POST(request(input()))).status).toBe(400);
    expect(mocks.add).not.toHaveBeenCalled();
  });
  it("does not bypass the existing accepted quote lock", async () => {
    mocks.add.mockRejectedValue(
      new Error("Orçamento aceito pelo cliente está fechado para edição."),
    );
    expect((await POST(request(input()))).status).toBe(409);
  });
  it("prevents arbitrary remote asset URLs from entering editable projects", async () => {
    const recipe = initialStudioArtwork();
    recipe.backgroundImage = {
      asset: {
        dataUrl: "https://example.test/private",
        fileName: "x.png",
        width: 10,
        height: 10,
      },
      scale: 1,
      offsetX: 0,
      offsetY: 0,
      fillColor: "#ffffff",
    };
    const response = await PUT(
      request({
        id: operationId,
        revision: 0,
        document: { name: "Arte", variantId, recipe },
      }),
    );
    expect(response.status).toBe(400);
    expect(mocks.save).not.toHaveBeenCalled();
  });
});
