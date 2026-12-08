// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { readCreatedQuoteId } from "@/lib/quotes/create-response";
afterEach(() => vi.restoreAllMocks());
describe("pricing creation feedback", () => {
  it("reads saved quote IDs", async () => { expect(await readCreatedQuoteId(Response.json({ quote: { id: "saved" } }, { status: 201 }))).toBe("saved"); });
  it("shows the server error and diagnostic reference", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(readCreatedQuoteId(Response.json({ error: "Arquivo inválido", debugId: "reference" }, { status: 400 }))).rejects.toThrow("Arquivo inválido Referência: reference");
  });
  it("handles platform HTML errors and ambiguous successful responses without claiming a saved quote failed", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(readCreatedQuoteId(new Response("Too large", { status: 413 }))).rejects.toThrow("limite de envio");
    await expect(readCreatedQuoteId(Response.json({ ok: true }))).rejects.toThrow("Consulte a lista de orçamentos antes de repetir");
  });
});
