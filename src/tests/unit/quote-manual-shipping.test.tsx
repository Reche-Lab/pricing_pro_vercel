import React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QuoteManualShippingAction } from "@/components/quotes/QuoteManualShippingAction";
import type { QuoteDetail } from "@/repositories/quotes";
const refresh = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
const quote = { id: "quote", status: "draft", shipping_total: "30", grand_total: "210" } as QuoteDetail;
beforeEach(() => { vi.clearAllMocks(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
describe("manual quote freight adjustment", () => {
  it("allows entering freight without a shipment, previews the new total and only saves after confirmation", async () => {
    const fetch = vi.fn().mockResolvedValue(Response.json({ ok: true, quote: { shipping_total: "45.5", grand_total: "225.5" } }));
    vi.stubGlobal("fetch", fetch);
    render(<dl><QuoteManualShippingAction quote={quote}/></dl>);
    fireEvent.click(screen.getByRole("button", { name: "Editar frete manualmente" }));
    const modal = screen.getByRole("dialog", { name: "Ajustar frete do orçamento" });
    expect(within(modal).getByRole("button", { name: "Salvar frete" })).toBeDisabled();
    fireEvent.change(within(modal).getByLabelText("Valor do frete (R$)"), { target: { value: "45.5" } });
    expect(modal).toHaveTextContent("225,50"); expect(fetch).not.toHaveBeenCalled();
    fireEvent.click(within(modal).getByRole("button", { name: "Salvar frete" }));
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ shippingTotal: 45.5, expectedShippingTotal: 30, reason: "Frete ajustado manualmente no orçamento." });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("PDF atualizados");
  });
  it("keeps server errors in the modal and preserves the entered value", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ ok: false, error: "O frete mudou" }, { status: 409 })));
    render(<dl><QuoteManualShippingAction quote={quote}/></dl>);
    fireEvent.click(screen.getByRole("button", { name: "Editar frete manualmente" }));
    fireEvent.change(screen.getByLabelText("Valor do frete (R$)"), { target: { value: "15" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar frete" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("O frete mudou");
    expect(screen.getByLabelText("Valor do frete (R$)")).toHaveValue(15);
    expect(screen.getByRole("dialog")).toBeInTheDocument(); expect(refresh).not.toHaveBeenCalled();
  });
  it("permits zero freight, explains ERP reconciliation and requires a reason", () => {
    render(<dl><QuoteManualShippingAction quote={{ ...quote, external_olist_order_id: "order" }}/></dl>);
    fireEvent.click(screen.getByRole("button", { name: "Editar frete manualmente" }));
    fireEvent.change(screen.getByLabelText("Valor do frete (R$)"), { target: { value: "0" } });
    expect(screen.getByRole("dialog")).toHaveTextContent("180,00");
    expect(screen.getByRole("dialog")).toHaveTextContent("não muda automaticamente para retirada");
    expect(screen.getByRole("dialog")).toHaveTextContent("Conferir no Olist");
    expect(screen.getByRole("button", { name: "Salvar frete" })).toBeEnabled();
    fireEvent.change(screen.getByLabelText("Motivo do ajuste"), { target: { value: "" } });
    expect(screen.getByRole("button", { name: "Salvar frete" })).toBeDisabled();
  });
  it.each([{ ...quote, status: "accepted" as const }, { ...quote, external_olist_invoice_id: "invoice" }, { ...quote, status: "cancelled" as const }])("respects the existing fiscal and approval locks", value => {
    render(<dl><QuoteManualShippingAction quote={value}/></dl>);
    expect(screen.getByRole("button", { name: "Editar frete manualmente" })).toBeDisabled();
  });
});
