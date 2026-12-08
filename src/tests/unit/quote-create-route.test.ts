// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/quotes/route";
const mocks = vi.hoisted(() => ({ session: vi.fn(), create: vi.fn(), storage: vi.fn(), billing: vi.fn(), after: vi.fn(), tasks: [] as Array<() => Promise<void>> }));
vi.mock("next/server", async original => ({ ...await original<object>(), after: mocks.after }));
vi.mock("@/lib/auth/session", () => ({ getCurrentSession: mocks.session }));
vi.mock("@/lib/billing/guard", () => ({ requireWritableBilling: mocks.billing }));
vi.mock("@/repositories/quotes", () => ({ createQuote: mocks.create, listQuotes: vi.fn() }));
vi.mock("@/services/artwork/persist-artworks", () => ({ persistQuoteArtworksToStorage: mocks.storage }));
const id = "00000000-0000-4000-8000-000000000001";
const body = { platformRuleId: id, customerName: "Cliente", items: [0,1].map(index => ({ productVariantId: id, quantity: 10, artworkName: `Arte ${index}`, artworkFile: { fileName: `arte${index}.png`, mimeType: "image/png", fileSize: 3, dataUrl: "data:image/png;base64,YWJj" } })) };
const call = (data: unknown = body) => POST(new Request("http://localhost/api/quotes", { method: "POST", body: JSON.stringify(data) }));
beforeEach(() => {
  vi.resetAllMocks();
  mocks.tasks.length = 0; mocks.after.mockImplementation(task => mocks.tasks.push(task));
  for (const level of ["info", "warn", "error"] as const) vi.spyOn(console, level).mockImplementation(() => {});
  mocks.session.mockResolvedValue({ userId: "user", tenantId: "tenant" }); mocks.billing.mockResolvedValue(null);
  mocks.create.mockResolvedValue({ id: "quote" }); mocks.storage.mockResolvedValue(undefined);
});
afterEach(() => vi.restoreAllMocks());
describe("pricing quote creation endpoint diagnostics", () => {
  it("passes both attached artworks and logs a committed quote without exposing customer or image content", async () => {
    const response = await call(), result = await response.json();
    expect(response.status).toBe(201); expect(result.quote.id).toBe("quote");
    expect(response.headers.get("x-debug-id")).toBe(result.debugId);
    expect(mocks.create).toHaveBeenCalledWith("user", "tenant", expect.objectContaining({ items: body.items }));
    expect(console.info).toHaveBeenCalledWith("Quote creation completed.", expect.objectContaining({ quoteId: "quote", itemCount: 2, artworkCount: 2 }));
    expect(JSON.stringify(vi.mocked(console.info).mock.calls)).not.toContain("base64");
    expect(mocks.storage).not.toHaveBeenCalled();
    await mocks.tasks[0]();
    expect(mocks.storage).toHaveBeenCalledWith("user", "tenant", "quote");
  });
  it("returns the saved quote even if a post-commit storage operation fails", async () => {
    mocks.storage.mockRejectedValue(new Error("Storage listing unavailable"));
    const response = await call(); expect(response.status).toBe(201); expect((await response.json()).quote.id).toBe("quote");
    await mocks.tasks[0]();
    expect(mocks.create).toHaveBeenCalledOnce();
    expect(console.error).toHaveBeenCalledWith("Quote created; artwork database fallback retained.", expect.objectContaining({ quoteId: "quote", phase: "artwork_storage" }));
  });
  it("keeps the saved quote accessible even if background scheduling is unavailable", async () => {
    mocks.after.mockImplementation(() => { throw new Error("No request lifetime"); });
    expect((await call()).status).toBe(201);
    expect(console.error).toHaveBeenCalledWith("Quote artwork Storage scheduling failed; database fallback retained.", expect.objectContaining({ quoteId: "quote" }));
  });
  it("logs transaction failures and returns a useful reference, without leaking database internals", async () => {
    mocks.create.mockRejectedValue(Object.assign(new Error("column secret_column missing"), { code: "42703" }));
    const response = await call(), result = await response.json();
    expect(response.status).toBe(500); expect(result.debugId).toBeTruthy(); expect(result.error).not.toContain("secret_column");
    expect(console.error).toHaveBeenCalledWith("Quote creation failed.", expect.objectContaining({ phase: "transaction", code: "42703", debugId: result.debugId }));
    expect(mocks.storage).not.toHaveBeenCalled();
  });
  it("logs validation and rejects attachments and missing sessions before writing", async () => {
    expect((await call({ ...body, items: [{ ...body.items[0], artworkFile: { ...body.items[0].artworkFile, fileSize: 6000000 } }] })).status).toBe(400);
    expect(console.warn).toHaveBeenCalledWith("Quote creation validation failed.", expect.objectContaining({ fields: ["items.0.artworkFile.fileSize"] }));
    expect(mocks.create).not.toHaveBeenCalled();
    mocks.session.mockResolvedValue(null); expect((await call()).status).toBe(401);
  });
});
