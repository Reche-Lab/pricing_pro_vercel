// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createQuote, type CreateQuoteInput } from "@/repositories/quotes";

const mocks = vi.hoisted(() => ({ query: vi.fn(), release: vi.fn() }));
vi.mock("pg", () => ({ default: { Pool: class { async connect() { return mocks; } } } }));
vi.mock("@/lib/env/server", () => ({ getServerEnv: () => ({ DATABASE_URL: "postgres://localhost/test", DATABASE_SSL: "false" }) }));
const file = (name: string) => ({ fileName: name, mimeType: "image/png", fileSize: 4, dataUrl: `data:image/png;base64,${Buffer.from(name).toString("base64")}` });
function input(): CreateQuoteInput {
  return { platformRuleId: "platform", customerId: "customer", items: [
    { productVariantId: "botton25", quantity: 10, artworkName: "Arte azul", artworkFile: file("azul.png") },
    { productVariantId: "botton25", quantity: 10, artworkName: "Arte verde", artworkFile: file("verde.png") },
  ] };
}
beforeEach(() => {
  vi.resetAllMocks(); globalThis.__pricingPool = undefined;
  let item = 0;
  mocks.query.mockImplementation(async (sql: string) => ({ rows:
    sql.includes("from platform_rules") ? [{ id: "platform", commission_rate: "0", fixed_fee: "0", seller_shipping_cost: "0", seller_shipping_threshold: "0" }]
      : sql.includes("from product_variants v") ? [{ variant_id: "botton25", product_name: "Botton", variant_name: "2,5 cm", unit_cost: "1", curve_mode: "step", anchors: { "1": "5", "10": "3" } }]
        : sql.includes("insert into quotes (") ? [{ id: "quote" }]
          : sql.includes("insert into quote_items (") ? [{ id: `item-${++item}` }] : [] }));
});
describe("atomic composite quote artwork creation", () => {
  it("keeps two lots of the same product separate and binds each original to its own item", async () => {
    const data = input();
    const quote = await createQuote("user", "tenant", data);
    expect(quote.id).toBe("quote");
    const artworkInserts = mocks.query.mock.calls.filter(([sql]) => sql.includes("insert into quote_item_artworks"));
    expect(artworkInserts.map(([, params]) => params.slice(0, 8))).toEqual([
      ["tenant", "quote", "item-1", "Arte azul", "azul.png", "image/png", 4, data.items![0].artworkFile!.dataUrl],
      ["tenant", "quote", "item-2", "Arte verde", "verde.png", "image/png", 4, data.items![1].artworkFile!.dataUrl],
    ]);
    expect(mocks.query.mock.calls.at(-1)?.[0]).toBe("commit");
    expect(mocks.release).toHaveBeenCalledOnce();
  });
  it("rolls back the entire quote instead of silently discarding an invalid attachment", async () => {
    const data = input(); data.items![1].artworkFile!.dataUrl = "data:image/webp;base64,YWJj";
    await expect(createQuote("user", "tenant", data)).rejects.toMatchObject({ code: "invalid_artwork" });
    expect(mocks.query.mock.calls.at(-1)?.[0]).toBe("rollback");
    expect(mocks.query.mock.calls.some(([sql]) => sql === "commit")).toBe(false);
    expect(mocks.release).toHaveBeenCalledOnce();
  });
});
