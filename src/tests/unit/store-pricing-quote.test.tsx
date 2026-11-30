import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StorePricingQuote } from "@/components/commerce/StorePricingQuote";
import { storeRequest } from "@/components/commerce/store-http";
const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/components/commerce/store-http", () => ({ storeRequest: vi.fn(), storeMoney: (cents: number) => `R$ ${(cents / 100).toFixed(2)}` }));
vi.mock("@/components/commerce/StoreBuyerLogin", () => ({ BuyerLogin: () => <p>Validação por e-mail</p> }));
const quote = { id: "source", customerName: "Ana", customerEmail: "an***@example.test", expiresAt: "2027-01-01", subtotalCents: 4500, discountCents: 500, shippingCents: 1200, totalCents: 5200, items: [{ id: "line", name: "Botton", quantity: 20, unitCents: 225, totalCents: 4500, personalized: true, hasArtwork: false }] };
const props = { api: "/api/store/shop", base: "/loja/shop", token: "token".repeat(9), onSaved: vi.fn().mockResolvedValue(undefined) };
beforeEach(() => { vi.clearAllMocks(); vi.mocked(storeRequest).mockImplementation(async (_url, method) => method === "POST" ? { quoteId: "saved" } : { quote }); });
afterEach(cleanup);
describe("store proposal entry", () => {
  it("offers the original PDF and explains missing artwork before asking for login", async () => {
    render(<StorePricingQuote {...props} cart={{ customer: null, lines: [], revision: 0 } as never}/>);
    await screen.findByRole("heading", { name: "Seu orçamento" });
    expect(screen.getByRole("link", { name: "Baixar orçamento PDF" })).toHaveAttribute("href", `${props.api}/pricing-quotes/${props.token}/pdf`);
    expect(screen.getByText(/Anexe a arte deste item/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Entrar e salvar orçamento" }));
    expect(screen.getByText("Validação por e-mail")).toBeVisible();
    expect(vi.mocked(storeRequest).mock.calls.some(([, method]) => method === "POST")).toBe(false);
  });
  it("saves to the authenticated account without overwriting a cart, then requires confirmation to continue", async () => {
    render(<StorePricingQuote {...props} cart={{ customer: { id: "buyer" }, lines: [{ id: "existing" }], revision: 7 } as never}/>);
    await screen.findByText("Salvo na sua conta.");
    expect(storeRequest).toHaveBeenCalledWith(expect.any(String), "POST", { revision: 7, confirmReplace: false, activateCart: false });
    expect(push).not.toHaveBeenCalled();
    const button = screen.getByRole("button", { name: "Continuar compra" }); expect(button).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox")); fireEvent.click(button);
    await waitFor(() => expect(push).toHaveBeenCalledWith("/loja/shop/checkout"));
    expect(storeRequest).toHaveBeenLastCalledWith(expect.any(String), "POST", { revision: 7, confirmReplace: true, activateCart: true });
  });
  it("keeps an expired or revoked link from offering checkout", async () => {
    vi.mocked(storeRequest).mockRejectedValueOnce(new Error("Este link expirou ou foi revogado."));
    render(<StorePricingQuote {...props} cart={null}/>);
    expect(await screen.findByRole("alert")).toHaveTextContent("expirou");
    expect(screen.queryByRole("button", { name: "Continuar compra" })).not.toBeInTheDocument();
  });
});
