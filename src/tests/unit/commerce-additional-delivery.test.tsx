import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CommerceAdditionalDelivery } from "@/components/commerce/CommerceAdditionalDelivery";
import { storeRequest } from "@/components/commerce/store-http";
import { melhorEnvioAwareFetch } from "@/lib/melhor-envio/browser-request";
import { testCommerceBilling } from "../fixtures/commerce-checkout";
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/components/commerce/store-http", () => ({ storeRequest: vi.fn(), storeMoney: (value: number) => `R$ ${(value / 100).toFixed(2)}` }));
vi.mock("@/lib/melhor-envio/browser-request", () => ({ melhorEnvioAwareFetch: vi.fn() }));
vi.mock("@/components/shipping/MelhorEnvioReconnectBoundary", () => ({ MelhorEnvioReconnectBoundary: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
const initial = { adjustment: null, available: true, blockedReason: null, address: { ...testCommerceBilling, attention: "Recepção" } };
const quoteId = "11111111-1111-4111-8111-111111111111", orderId = "22222222-2222-4222-8222-222222222222";
beforeEach(() => { vi.mocked(storeRequest).mockResolvedValue(initial); });
afterEach(() => { cleanup(); vi.clearAllMocks(); });
async function openQuote() {
  render(<CommerceAdditionalDelivery orderId={orderId} canManage/>);
  fireEvent.click(await screen.findByRole("button", { name: "Incluir frete no pedido" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Calcular frete do pedido" })).toBeEnabled());
  fireEvent.submit(screen.getByRole("button", { name: "Calcular frete do pedido" }).closest("form")!);
  await screen.findByText("Quem pagará este frete?");
}
describe("supplemental delivery controls", () => {
  it("lets the store assume the cost without charging the customer", async () => {
    vi.mocked(melhorEnvioAwareFetch).mockImplementation(async (_url, init) => {
      const input = JSON.parse(String(init?.body));
      return Response.json(input.action === "quote" ? { ...initial, quoteId, options: [{ id: "melhor_envio:2", name: "SEDEX", priceCents: 2200 }] } : { ...initial, adjustment: { payer: "store", amount_cents: 0, payment_status: "not_required", shipping_option: { name: "SEDEX", priceCents: 2200 } } });
    });
    await openQuote();
    expect(screen.getByLabelText("A loja assume o custo")).toBeChecked();
    expect(screen.getByRole("button", { name: "Confirmar entrega adicional" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Motivo / observação interna"), { target: { value: "Cortesia combinada com o cliente pelo WhatsApp." } });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.submit(screen.getByRole("button", { name: "Confirmar entrega adicional" }).closest("form")!);
    await screen.findByText(/Frete por conta da loja/);
    const body = JSON.parse(String(vi.mocked(melhorEnvioAwareFetch).mock.calls[1][1]?.body));
    expect(body).toMatchObject({ action: "apply", payer: "store", amountCents: 0, serviceId: "melhor_envio:2", quoteId, confirmed: true });
  });
  it("clearly distinguishes a customer charge from automatic payment", async () => {
    vi.mocked(melhorEnvioAwareFetch).mockResolvedValue(Response.json({ ...initial, quoteId, options: [{ id: "melhor_envio:2", name: "SEDEX", priceCents: 2200 }] }));
    await openQuote(); fireEvent.click(screen.getByLabelText("Repassar o valor ao cliente"));
    expect(screen.getByText(/sem débito automático/)).toBeInTheDocument();
    expect(screen.getByLabelText("Valor a cobrar do cliente (R$)")).toHaveValue(22);
    expect(screen.getByLabelText("Como o cliente deve pagar")).toBeRequired();
    expect(vi.mocked(melhorEnvioAwareFetch).mock.calls).toHaveLength(1);
  });
  it("requires confirmation before marking a supplemental payment as received", async () => {
    vi.mocked(storeRequest).mockResolvedValue({ ...initial, adjustment: { version: 2, payer: "customer", amount_cents: 2200, payment_status: "pending", shipping_option: { name: "SEDEX", priceCents: 2200 } } });
    vi.mocked(melhorEnvioAwareFetch).mockResolvedValue(Response.json({ ...initial, adjustment: { payer: "customer", amount_cents: 2200, payment_status: "paid", shipping_option: { name: "SEDEX", priceCents: 2200 } } }));
    render(<CommerceAdditionalDelivery orderId={orderId} canManage/>);
    fireEvent.click(await screen.findByRole("button", { name: "Confirmar recebimento do frete" }));
    expect(screen.getByRole("button", { name: "Registrar recebimento" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Registro do recebimento/), { target: { value: "Pix recebido e conferido no banco da empresa." } });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.submit(screen.getByRole("button", { name: "Registrar recebimento" }).closest("form")!);
    await screen.findByText(/recebimento confirmado/);
    expect(JSON.parse(String(vi.mocked(melhorEnvioAwareFetch).mock.calls[0][1]?.body))).toMatchObject({ action: "confirm_received", version: 2, confirmed: true });
  });
});
