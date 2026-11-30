// @vitest-environment node
import { describe, expect, it } from "vitest";
import { pricingQuoteCalculation, type PricingQuoteTerms } from "@/domain/commerce/pricing-quote";
import { pricingQuoteFingerprint } from "@/services/commerce/pricing-quote-context";
const lines = [{ id: "one", productId: "product", quantity: 20, artworkName: "Equipe", artworkId: null }];
const terms: PricingQuoteTerms = { quoteId: "quote", buyerQuoteId: "saved", tokenHash: "hash", fingerprint: "fingerprint", validUntil: "2027-01-01", items: [{ id: "one", productId: "product", name: "Botton", quantity: 20, artworkName: "Equipe", unitCents: 225, totalCents: 4500, artworkDiscountCents: 0 }], discountCents: 500, shippingCents: 1200, delivery: "delivery", postalCode: "01001000", notes: null } as PricingQuoteTerms;
describe("negotiated quote prices", () => {
  it("preserves unit prices and separates the negotiated discount instead of repricing the catalogue", () => {
    const result = pricingQuoteCalculation(terms, lines);
    expect(result).toMatchObject({ totalCents: 4000, baseSubtotalCents: 4500, quoteDiscountCents: 500, artworkDiscountCents: 0, sourceQuoteId: "quote" });
    expect(result.items[0]).toMatchObject({ unitCents: 225, totalCents: 4000, quoteDiscountCents: 500 });
  });
  it("allows attaching and approving artwork but never adding quantities or replacing a product", () => {
    expect(pricingQuoteCalculation(terms, [{ ...lines[0], artworkId: "new-art", preparation: "customer" }]).totalCents).toBe(4000);
    expect(() => pricingQuoteCalculation(terms, [{ ...lines[0], quantity: 21 }])).toThrow("condições negociadas");
    expect(() => pricingQuoteCalculation(terms, [{ ...lines[0], productId: "different" }])).toThrow("condições negociadas");
    expect(() => pricingQuoteCalculation(terms, [])).toThrow("condições negociadas");
  });
  it("detects an edited source while ignoring changes to viewed timestamps", () => {
    const source = { id: "quote", subtotal: "45.0000", shipping_total: "12.0000", grand_total: "52.0000", discount_total: "5.0000" };
    const items = [{ id: "one", product_variant_id: "variant", quantity: 20, unit_price: "2.2500", total_price: "45.0000" }];
    expect(pricingQuoteFingerprint(source, items)).toBe(pricingQuoteFingerprint({ ...source, public_viewed_at: "now" }, items));
    expect(pricingQuoteFingerprint(source, items)).not.toBe(pricingQuoteFingerprint({ ...source, discount_total: "6.0000" }, items));
  });
  it("distributes fractional-cent discounts exactly without negative lines", () => {
    const items = [1, 1, 1, 0].map((totalCents, index) => ({ ...terms.items[0], id: String(index), quantity: 1, unitCents: totalCents, totalCents }));
    const result = pricingQuoteCalculation({ ...terms, items, discountCents: 2 }, items.map(item => ({ ...lines[0], id: item.id, quantity: 1 })));
    expect(result.items.reduce((sum, item) => sum + item.quoteDiscountCents!, 0)).toBe(2);
    expect(result.items.every(item => item.totalCents >= 0)).toBe(true);
    expect(result.totalCents).toBe(1);
  });
});
