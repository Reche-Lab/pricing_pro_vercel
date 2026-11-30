import { CommerceError, type calculateCart } from "./commerce";
import type { CartLine } from "./schemas";

export type PricingQuoteTerms = {
  quoteId: string; tokenHash: string; fingerprint: string; validUntil: string;
  items: ReturnType<typeof calculateCart>["items"];
  discountCents: number; shippingCents: number | null; delivery: "delivery" | "pickup";
  postalCode: string; notes: string | null;
  shippingOption?: import("./shipping-options").StoreShippingOption;
};
export type PricingQuoteCart = PricingQuoteTerms & { buyerQuoteId: string };
export type CommerceCalculation = ReturnType<typeof calculateCart> & { quoteDiscountCents?: number; sourceQuoteId?: string };

export const pricingQuoteLineSignature = (lines: Pick<CartLine, "id" | "productId" | "quantity">[]) => JSON.stringify(lines.map(line => [line.id, line.productId, line.quantity]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))));
export function pricingQuoteCalculation(terms: PricingQuoteTerms, lines: CartLine[]): CommerceCalculation {
  const expected = terms.items.map(item => ({ id: item.id, productId: item.productId, quantity: item.quantity }));
  if (pricingQuoteLineSignature(lines) !== pricingQuoteLineSignature(expected)) throw new CommerceError("Os itens deste carrinho têm condições negociadas. Solicite a alteração do orçamento à loja ou limpe o carrinho para começar outra compra.", 409);
  const subtotal = terms.items.reduce((sum, item) => sum + item.totalCents, 0);
  if (!Number.isSafeInteger(subtotal) || subtotal <= 0 || !Number.isSafeInteger(terms.discountCents) || terms.discountCents < 0 || terms.discountCents >= subtotal)
    throw new CommerceError("Confira os valores do orçamento com a loja antes de continuar.", 409);
  const allocations = terms.items.map(item => Number(BigInt(terms.discountCents) * BigInt(item.totalCents) / BigInt(subtotal)));
  let remainder = terms.discountCents - allocations.reduce((sum, value) => sum + value, 0);
  for (let index = 0; remainder > 0 && index < allocations.length; index++) {
    if (allocations[index] < terms.items[index].totalCents) { allocations[index]++; remainder--; }
  }
  const items = terms.items.map((item, index) => {
    const discount = allocations[index];
    return { ...item, totalCents: item.totalCents - discount, artworkDiscountCents: 0, quoteDiscountCents: discount };
  });
  return { items, totalCents: subtotal - terms.discountCents, baseSubtotalCents: subtotal, artworkDiscountCents: 0, quoteDiscountCents: terms.discountCents, sourceQuoteId: terms.quoteId };
}
