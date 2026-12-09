import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { CommerceInvoiceEmailAction } from "@/components/commerce/CommerceInvoiceEmailAction";
import { OlistReconnectBoundary } from "@/components/olist/OlistReconnectBoundary";
import type { CommerceInvoiceEmailContext } from "@/domain/commerce/invoice-email";

const context: CommerceInvoiceEmailContext = { storeName: "Ground Shop", senderEmail: "loja@example.test", recipientEmail: "faturamento@example.test", invoiceNumber: "224", invoiceSeries: "4", olistEmailRequestedAt: "2026-12-09T12:00:00Z", canSend: true, disabledReason: null, reviewToken: "a".repeat(64), notification: null };
let fetcher: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetcher = vi.fn().mockImplementation(async () => Response.json(context)); vi.stubGlobal("fetch", fetcher);
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value: function(this: HTMLDialogElement) { this.setAttribute("open", ""); } });
});
afterEach(() => { cleanup(); Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal"); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
async function open() {
  render(<CommerceInvoiceEmailAction orderId="order-1"/>);
  expect(fetcher).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Enviar nota por e-mail" }));
  await screen.findByText(/O envio desta nota fiscal já foi solicitado ao Olist/);
  return screen.getByRole("dialog", { name: "Enviar nota fiscal por e-mail" });
}
describe("store invoice email confirmation", () => {
  it("shows the Olist warning, real store sender and billing recipient before any send", async () => {
    const modal = await open();
    expect(within(modal).getByText(/Deseja enviá-la também pelo e-mail da Ground Shop/)).toBeVisible();
    expect(within(modal).getByText("loja@example.test")).toBeVisible();
    expect(within(modal).getByText("faturamento@example.test")).toBeVisible();
    expect(within(modal).getByText("224 · Série 4")).toBeVisible();
    fireEvent.click(within(modal).getByRole("button", { name: "Voltar" }));
    expect(fetcher).toHaveBeenCalledOnce();
    expect(fetcher.mock.calls[0][1]).not.toHaveProperty("method", "POST");
  });
  it("queues only after explicit confirmation and shows the persisted pending state", async () => {
    const modal = await open();
    fetcher.mockResolvedValueOnce(Response.json({ queued: true, context: { ...context, canSend: false, notification: { status: "pending", sentAt: null } } }));
    fireEvent.click(within(modal).getByRole("button", { name: "Enviar pelo e-mail da Ground Shop" }));
    await screen.findByText("Envio da nota pela loja na fila ou em andamento.");
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(JSON.parse(fetcher.mock.calls[1][1].body)).toEqual({ confirm: true, reviewToken: context.reviewToken });
    expect(screen.getByRole("button", { name: "Envio da nota em andamento" })).toBeDisabled();
    expect(within(modal).queryByRole("button", { name: "Enviar pelo e-mail da Ground Shop" })).not.toBeInTheDocument();
  });
  it("does not claim an Olist email was sent when no request was recorded", async () => {
    fetcher.mockResolvedValue(Response.json({ ...context, olistEmailRequestedAt: null }));
    render(<CommerceInvoiceEmailAction orderId="order-1"/>);
    fireEvent.click(screen.getByRole("button", { name: "Enviar nota por e-mail" }));
    expect(await screen.findByText(/Não há registro de envio desta nota por e-mail pelo Olist/)).toBeVisible();
  });
  it("requires the store's own configured sender and links to email settings", async () => {
    fetcher.mockResolvedValue(Response.json({ ...context, senderEmail: null, canSend: false, disabledReason: "Configure e teste o e-mail da empresa." }));
    const modal = await open();
    expect(within(modal).getByRole("button", { name: "Enviar pelo e-mail da Ground Shop" })).toBeDisabled();
    expect(within(modal).getByRole("link", { name: "Conferir e-mail da empresa" })).toHaveAttribute("href", "/commerce?tab=email");
  });
  it("keeps failures within the modal and requires another review before retrying", async () => {
    const modal = await open();
    fetcher.mockResolvedValueOnce(Response.json({ error: "Os e-mails mudaram. Confira novamente." }, { status: 409 }));
    fireEvent.click(within(modal).getByRole("button", { name: "Enviar pelo e-mail da Ground Shop" }));
    expect(await within(modal).findByRole("alert")).toHaveTextContent("Os e-mails mudaram");
    expect(within(modal).getByRole("button", { name: "Enviar pelo e-mail da Ground Shop" })).toBeDisabled();
    await waitFor(() => expect(within(modal).getByRole("button", { name: "Conferir dados novamente" })).toBeEnabled());
    fireEvent.click(within(modal).getByRole("button", { name: "Conferir dados novamente" }));
    await waitFor(() => expect(within(modal).getByRole("button", { name: "Enviar pelo e-mail da Ground Shop" })).toBeEnabled());
    expect(fetcher.mock.calls.filter(([, options]) => options.method === "POST")).toHaveLength(1);
  });
  it("restores sent status on re-entry without sending or querying anything", () => {
    render(<CommerceInvoiceEmailAction orderId="order-1" initialContext={{ ...context, canSend: false, notification: { status: "sent", sentAt: "2026-12-09T12:00:00Z" } }}/>);
    expect(screen.getByRole("button", { name: "Nota enviada por e-mail" })).toBeDisabled();
    expect(screen.getByRole("status")).toHaveTextContent("O envio foi aceito pelo servidor");
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("opens one OAuth modal if recovering the invoice link requires Olist reconnection", async () => {
    render(<OlistReconnectBoundary><CommerceInvoiceEmailAction orderId="order-1"/></OlistReconnectBoundary>);
    fireEvent.click(screen.getByRole("button", { name: "Enviar nota por e-mail" }));
    const modal = await screen.findByRole("dialog", { name: "Enviar nota fiscal por e-mail" });
    await within(modal).findByText("loja@example.test");
    fetcher.mockResolvedValueOnce(Response.json({ code: "olist_oauth_invalid", reconnectRequired: true }, { status: 409 }));
    fireEvent.click(within(modal).getByRole("button", { name: "Enviar pelo e-mail da Ground Shop" }));
    expect(await screen.findByRole("dialog", { name: "Reconectar Olist/Tiny" })).toBeVisible();
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
  });
});
