import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { CommerceOrderInvoiceSync } from "@/components/commerce/CommerceOrderInvoiceSync";
import { CommerceOrderOlist } from "@/components/commerce/CommerceOrderOlist";
import { storeRequest } from "@/components/commerce/store-http";
import type { InvoiceSyncReview } from "@/domain/commerce/invoice-sync";
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/components/commerce/store-http", () => ({ storeRequest: vi.fn() }));
vi.mock("@/components/olist/OlistReconnectBoundary", () => ({ OlistReconnectBoundary: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
const review: InvoiceSyncReview = { invoiceId: "33", document: "11222333000181", totalCents: 1000, checkedAt: "2026-12-15T14:00:00.000Z", local: { status: 5, number: "100", series: "1", key: null, link: null }, olist: { status: 6, number: "100", series: "2", key: "3".repeat(44), link: "https://erp.example.test/33" }, billing: { name: "Razão anterior", stateRegistration: "", state: "SP" }, olistBilling: { name: "Razão corrigida", stateRegistration: "110042490114", state: "SP" }, canImportBilling: true, billingDifferences: ["name", "stateRegistration"], warnings: [], reviewToken: "a".repeat(64) };
const state = { configured: true, enabled: true, autoInvoice: true, autoDispatch: true, job: { status: "review", customer_id: "11", sales_order_id: "22", invoice_id: "33", invoice_status: 5, last_error: "Nota rejeitada" } };
beforeEach(() => { HTMLDialogElement.prototype.showModal = vi.fn(function(this: HTMLDialogElement) { this.setAttribute("open", ""); }); vi.mocked(storeRequest).mockResolvedValue(state); });
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.unstubAllGlobals(); });
describe("explicit Olist-to-order update", () => {
  it("opens from the order with an explicit update-from-Olist label, including already authorized notes", async () => {
    vi.mocked(storeRequest).mockResolvedValue({ ...state, job: { ...state.job, status: "done", invoice_status: 6 } });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ invoiceReview: review })));
    render(<CommerceOrderOlist orderId="test" canManage paid production/>);
    fireEvent.click(await screen.findByRole("button", { name: "Atualizar conforme a nota no Olist" }));
    expect(await screen.findByRole("dialog", { name: "Atualizar conforme a nota no Olist" })).toBeInTheDocument();
    expect(fetch).toHaveBeenCalledWith("/api/commerce/admin/orders/test/invoice-sync", expect.objectContaining({ method: "POST", body: JSON.stringify({ action: "preview" }) }));
  });
  it("shows local and remote invoice data and never enables billing import by default", async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ invoiceReview: review })).mockResolvedValueOnce(Response.json({ updated: true, emitted: false, resumed: false })); vi.stubGlobal("fetch", fetcher); const updated = vi.fn();
    render(<CommerceOrderInvoiceSync endpoint="/test/invoice-sync" onClose={vi.fn()} onUpdated={updated}/>);
    await screen.findByText("Situação atual no Olist");
    expect(screen.getByText("Rejeitada")).toBeInTheDocument(); expect(screen.getByText("Autorizada")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /Também atualizar/ })).not.toBeChecked();
    expect(screen.getByText(/Não envia alterações para o Olist e não emite/)).toBeInTheDocument();
    const apply = screen.getByRole("button", { name: "Confirmar atualização a partir do Olist" }); expect(apply).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Motivo da atualização"), { target: { value: "Nota corrigida no Olist" } }); expect(apply).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox", { name: /Confirmo que esta ação apenas/ })); fireEvent.click(apply);
    await waitFor(() => expect(updated).toHaveBeenCalledOnce());
    expect(JSON.parse(fetcher.mock.calls[1][1].body)).toEqual({ action: "apply", reviewToken: review.reviewToken, importBilling: false, confirmed: true, note: "Nota corrigida no Olist" });
    expect(fetcher.mock.calls[1][1].body).not.toContain("invoiceId"); expect(fetcher.mock.calls[1][1].body).not.toContain("Razão corrigida");
  });
  it("requires a new confirmation when the optional billing import selection changes", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ invoiceReview: review })));
    render(<CommerceOrderInvoiceSync endpoint="/test/invoice-sync" onClose={vi.fn()} onUpdated={vi.fn()}/>);
    await screen.findByLabelText("Motivo da atualização"); fireEvent.change(screen.getByLabelText("Motivo da atualização"), { target: { value: "Importar dados conferidos" } });
    const approval = screen.getByRole("checkbox", { name: /Confirmo que esta ação apenas/ }); fireEvent.click(approval);
    fireEvent.click(screen.getByRole("checkbox", { name: /Também atualizar/ })); expect(approval).not.toBeChecked();
    expect(screen.getByRole("button", { name: "Confirmar atualização a partir do Olist" })).toBeDisabled();
  });
  it("keeps stale-review errors in the dialog and allows another consultation", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(Response.json({ invoiceReview: review })).mockResolvedValueOnce(Response.json({ error: "A nota mudou. Consulte novamente." }, { status: 409 })).mockResolvedValueOnce(Response.json({ invoiceReview: { ...review, reviewToken: "b".repeat(64) } })));
    render(<CommerceOrderInvoiceSync endpoint="/test/invoice-sync" onClose={vi.fn()} onUpdated={vi.fn()}/>);
    await screen.findByLabelText("Motivo da atualização"); fireEvent.change(screen.getByLabelText("Motivo da atualização"), { target: { value: "Conferir nota atualizada" } }); fireEvent.click(screen.getByRole("checkbox", { name: /Confirmo que esta ação apenas/ })); fireEvent.click(screen.getByRole("button", { name: "Confirmar atualização a partir do Olist" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("A nota mudou"); fireEvent.click(screen.getByRole("button", { name: "Consultar Olist novamente" }));
    await screen.findByText("Situação atual no Olist"); expect(screen.getByRole("checkbox", { name: /Confirmo que esta ação apenas/ })).not.toBeChecked();
  });
  it("shows document warnings and does not offer unsafe or unsupported billing import", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ invoiceReview: { ...review, canImportBilling: false, warnings: ["UF diferente: faturamento preservado."] } })));
    render(<CommerceOrderInvoiceSync endpoint="/test/invoice-sync" onClose={vi.fn()} onUpdated={vi.fn()}/>);
    await screen.findByText("UF diferente: faturamento preservado."); expect(screen.queryByRole("checkbox", { name: /Também atualizar/ })).not.toBeInTheDocument();
  });
  it("hides updates from readers and test orders and does not claim emission after success", async () => {
    for (const props of [{ canManage: false, paid: true }, { canManage: true, paid: true, test: true }]) {
      render(<CommerceOrderOlist orderId="test" production {...props}/>); await screen.findByRole("region", { name: "Integração do pedido com Olist" });
      expect(screen.queryByRole("button", { name: "Atualizar conforme a nota no Olist" })).not.toBeInTheDocument(); cleanup();
    }
    const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ invoiceReview: review })).mockResolvedValueOnce(Response.json({ updated: true, emitted: false, resumed: false })); vi.stubGlobal("fetch", fetcher);
    render(<CommerceOrderOlist orderId="test" canManage paid production/>); fireEvent.click(await screen.findByRole("button", { name: "Atualizar conforme a nota no Olist" }));
    const modal = await screen.findByRole("dialog"); fireEvent.change(within(modal).getByLabelText("Motivo da atualização"), { target: { value: "Nota conferida no Olist" } }); fireEvent.click(within(modal).getByRole("checkbox", { name: /Confirmo que esta ação apenas/ })); fireEvent.click(within(modal).getByRole("button", { name: "Confirmar atualização a partir do Olist" }));
    expect(await screen.findByText(/Pedido atualizado conforme a situação da nota no Olist/)).toHaveTextContent("Nenhuma emissão, cancelamento ou retomada foi solicitada.");
  });
});
