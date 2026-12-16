import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { CommerceOrderFiscalReview } from "@/components/commerce/CommerceOrderFiscalReview";
import { CommerceOrderOlist } from "@/components/commerce/CommerceOrderOlist";
import { storeRequest } from "@/components/commerce/store-http";
import type { CommerceFiscalReview } from "@/domain/commerce/fiscal-review";
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/components/commerce/store-http", () => ({ storeRequest: vi.fn() }));
vi.mock("@/components/olist/OlistReconnectBoundary", () => ({ OlistReconnectBoundary: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
const party = { name: "Empresa LTDA", stateRegistration: "", state: "SP" };
const review: CommerceFiscalReview = { document: "11222333000181", billing: party, contact: party, customerId: "11", invoice: { id: "33", number: "224", status: 5, party }, editable: true, blockedReason: "", canResume: false, reviewToken: "a".repeat(64) };
const state = { configured: true, enabled: true, autoInvoice: true, autoDispatch: true, fiscalCompany: true, job: { status: "review", customer_id: "11", sales_order_id: "22", invoice_id: "33", invoice_status: 5, last_error: "Nota rejeitada", attempt_stage: "invoice_authorize" } };
beforeEach(() => { HTMLDialogElement.prototype.showModal = vi.fn(function(this: HTMLDialogElement) { this.setAttribute("open", ""); }); vi.mocked(storeRequest).mockResolvedValue(state); });
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.unstubAllGlobals(); });
const reason = () => fireEvent.change(screen.getByLabelText("Motivo da correção ou retomada"), { target: { value: "Cliente confirmou os dados fiscais" } });
describe("administrative fiscal correction", () => {
  it("offers correction on legacy rejected invoices with an uncertain authorization marker", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ fiscalReview: review })));
    render(<CommerceOrderOlist orderId="test" canManage paid production/>);
    fireEvent.click(await screen.findByRole("button", { name: "Consultar e corrigir dados fiscais" }));
    expect(await screen.findByRole("dialog", { name: "Dados fiscais do pedido" })).toBeInTheDocument();
    expect(fetch).toHaveBeenCalledWith("/api/commerce/admin/orders/test/fiscal", expect.objectContaining({ method: "GET" }));
  });
  it("hides correction from readers, CPF, test, unpaid and authorized invoices", async () => {
    for (const patch of [{ props: { canManage: false, paid: true }, state }, { props: { canManage: true, paid: false }, state }, { props: { canManage: true, paid: true, test: true }, state }, { props: { canManage: true, paid: true }, state: { ...state, fiscalCompany: false } }, { props: { canManage: true, paid: true }, state: { ...state, job: { ...state.job, invoice_status: 6 } } }]) {
      vi.mocked(storeRequest).mockResolvedValue(patch.state); render(<CommerceOrderOlist orderId="test" production {...patch.props}/>);
      await screen.findByRole("region", { name: "Integração do pedido com Olist" });
      expect(screen.queryByRole("button", { name: "Consultar e corrigir dados fiscais" })).not.toBeInTheDocument(); cleanup();
    }
  });
  it("looks up only on demand and applies suggestions only after an explicit choice", async () => {
    const company = { document: review.document, name: "Empresa consultada LTDA", state: "SP", status: "ATIVA", source: "cnpj_ws", registrations: [{ state: "SP", number: "110042490114" }] };
    const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ fiscalReview: review })).mockResolvedValueOnce(Response.json({ company, status: "found" })); vi.stubGlobal("fetch", fetcher);
    render(<CommerceOrderFiscalReview endpoint="/test/fiscal" onClose={vi.fn()} onChecked={vi.fn()}/>);
    await screen.findByLabelText("Razão social"); expect(fetcher).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Consultar CNPJ e IE" }));
    await screen.findByRole("button", { name: "Usar dados consultados" });
    expect(screen.getByLabelText("Razão social")).toHaveValue(party.name);
    fireEvent.click(screen.getByRole("button", { name: "Usar dados consultados" }));
    expect(screen.getByLabelText("Razão social")).toHaveValue(company.name); expect(screen.getByLabelText("Inscrição estadual")).toHaveValue("110042490114");
    expect(JSON.parse(fetcher.mock.calls[1][1].body)).toEqual({ action: "lookup" });
  });
  it("keeps manual entry and ISENTO available when lookup fails; save requires reason and consent", async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ fiscalReview: review })).mockResolvedValueOnce(Response.json({ company: null, status: "unavailable" })).mockResolvedValueOnce(Response.json({ resumed: false, fiscalReview: { ...review, billing: { ...party, stateRegistration: "ISENTO" } } }));
    vi.stubGlobal("fetch", fetcher); const checked = vi.fn();
    render(<CommerceOrderFiscalReview endpoint="/test/fiscal" onClose={vi.fn()} onChecked={checked}/>);
    await screen.findByLabelText("Razão social"); fireEvent.click(screen.getByRole("button", { name: "Consultar CNPJ e IE" }));
    await screen.findByText(/Consulta indisponível/); expect(screen.getByRole("checkbox", { name: /ISENTO/ })).not.toBeChecked();
    fireEvent.click(screen.getByRole("checkbox", { name: /ISENTO/ })); expect(screen.getByLabelText("Inscrição estadual")).toBeDisabled();
    const save = screen.getByRole("button", { name: "Salvar e conferir cadastro" }); expect(save).toBeDisabled(); reason(); expect(save).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox", { name: /Confirmo os dados/ })); fireEvent.click(save);
    await waitFor(() => expect(checked).toHaveBeenCalledWith(false));
    expect(JSON.parse(fetcher.mock.calls[2][1].body)).toMatchObject({ action: "update", fields: { name: party.name, stateRegistration: "ISENTO" }, confirmed: true, reviewToken: review.reviewToken });
    expect(screen.getByText(/Nenhuma nota foi recriada ou emitida por esta atualização/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retomar integração" })).not.toBeInTheDocument();
  });
  it("requires a separate explicit confirmation to resume the same verified pending note", async () => {
    const ready = { ...review, billing: { ...party, stateRegistration: "ISENTO" }, contact: { ...party, stateRegistration: "ISENTO" }, canResume: true, invoice: { ...review.invoice!, status: 1, party: { ...party, stateRegistration: "ISENTO" } } };
    const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ fiscalReview: ready })).mockResolvedValueOnce(Response.json({ fiscalReview: ready, resumed: true })); vi.stubGlobal("fetch", fetcher); const checked = vi.fn();
    render(<CommerceOrderFiscalReview endpoint="/test/fiscal" onClose={vi.fn()} onChecked={checked}/>);
    const resume = await screen.findByRole("button", { name: "Retomar integração" }); expect(resume).toBeDisabled(); reason();
    fireEvent.click(screen.getByRole("checkbox", { name: /Conferi os dados no Olist/ })); fireEvent.click(resume);
    await waitFor(() => expect(checked).toHaveBeenCalledWith(true));
    expect(JSON.parse(fetcher.mock.calls[1][1].body)).toEqual({ action: "resume", reviewToken: review.reviewToken, confirmed: true, note: "Cliente confirmou os dados fiscais" });
  });
  it("renders authorized or otherwise blocked notes read-only", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ fiscalReview: { ...review, editable: false, blockedReason: "Nota autorizada. Confira o Olist.", invoice: { ...review.invoice!, status: 6 } } })));
    render(<CommerceOrderFiscalReview endpoint="/test/fiscal" onClose={vi.fn()} onChecked={vi.fn()}/>);
    await screen.findByText("Nota autorizada. Confira o Olist.");
    expect(screen.queryByLabelText("Inscrição estadual")).not.toBeInTheDocument(); expect(screen.queryByRole("button", { name: "Salvar e conferir cadastro" })).not.toBeInTheDocument();
  });
});
