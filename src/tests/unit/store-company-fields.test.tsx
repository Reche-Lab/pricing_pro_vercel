import React, { useState } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StoreCompanyFields } from "@/components/commerce/StoreCompanyFields";
import { emptyContact, type ContactDraft } from "@/domain/commerce/checkout-draft";

const document = "11222333000181";
const company = { document, name: "Empresa localizada LTDA", state: "SP", status: "Ativa", registrations: [{ state: "SP", number: "110042490114" }], source: "cnpj_ws" };
function Form({ initial = {}, api = "/api/store/shop" }: { initial?: Partial<ContactDraft>; api?: string }) {
  const [value, setValue] = useState({ ...emptyContact(), state: "SP", ...initial });
  return <><StoreCompanyFields value={value} onChange={setValue} errors={{}} api={api || undefined} onBusyChange={() => {}}/><label>Estado de faturamento<select value={value.state} onChange={e => setValue({ ...value, state: e.target.value })}><option>SP</option><option>RJ</option></select></label><output>{JSON.stringify(value)}</output></>;
}
beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal("fetch", vi.fn()); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });
const complete = async () => { await act(async () => { await vi.advanceTimersByTimeAsync(651); }); };
const enter = (value = document) => fireEvent.change(screen.getByLabelText("CPF/CNPJ para faturamento"), { target: { value } });
const success = (value = company) => ({ ok: true, json: async () => ({ company: value, status: "found" }) });
describe("company billing fields", () => {
  it("debounces valid CNPJ and fills legal name and IE without extra clicks", async () => {
    vi.mocked(fetch).mockResolvedValue(success() as Response);
    render(<Form/>); enter("112223"); await complete(); expect(fetch).not.toHaveBeenCalled();
    enter(); await complete();
    expect(fetch).toHaveBeenCalledOnce();
    expect(screen.getByLabelText("Nome completo / Razão social")).toHaveValue(company.name);
    expect(screen.getByLabelText("Inscrição estadual")).toHaveValue("110042490114");
    expect(screen.getByText(/IE encontrada para SP/)).toBeInTheDocument();
  });
  it("never treats missing IE or an outage as exemption", async () => {
    vi.mocked(fetch).mockResolvedValue(success({ ...company, registrations: [] }) as Response);
    render(<Form/>); enter(); await complete();
    expect(screen.getByLabelText("Inscrição estadual")).toHaveValue("");
    const exempt = screen.getByRole("checkbox", { name: /ISENTO/ }); expect(exempt).not.toBeChecked();
    fireEvent.click(exempt); expect(screen.getByLabelText("Inscrição estadual")).toBeDisabled();
    expect(screen.getByText("Empresa localizada")).toBeInTheDocument();
    expect(screen.getByText(/stateRegistration/)).toHaveTextContent('"stateRegistration":"ISENTO"');
    fireEvent.click(exempt); expect(screen.getByLabelText("Inscrição estadual")).toBeRequired();
  });
  it("does not replace name or registration manually edited during the request", async () => {
    let done!: (value: Response) => void;
    vi.mocked(fetch).mockImplementation(() => new Promise(resolve => { done = resolve; }));
    render(<Form/>); enter(); await complete();
    fireEvent.change(screen.getByLabelText("Nome completo / Razão social"), { target: { value: "Nome revisado pelo cliente" } });
    fireEvent.change(screen.getByLabelText("Inscrição estadual"), { target: { value: "123456" } });
    await act(async () => done(success() as Response));
    expect(screen.getByLabelText("Nome completo / Razão social")).toHaveValue("Nome revisado pelo cliente");
    expect(screen.getByLabelText("Inscrição estadual")).toHaveValue("123456");
  });
  it("discards stale results even after an A to B to A document switch", async () => {
    let done!: (value: Response) => void;
    vi.mocked(fetch).mockImplementation(() => new Promise(resolve => { done = resolve; }));
    render(<Form/>); enter(); await complete();
    enter("27865757000102"); enter(document);
    await act(async () => done(success() as Response));
    expect(screen.getByLabelText("Nome completo / Razão social")).toHaveValue("");
    expect(screen.getByLabelText("Inscrição estadual")).toHaveValue("");
  });
  it("clears an automatic IE from another UF and removes company-only data on CPF switch", async () => {
    vi.mocked(fetch).mockResolvedValue(success() as Response);
    render(<Form/>); enter(); await complete();
    fireEvent.change(screen.getByLabelText("Estado de faturamento"), { target: { value: "RJ" } });
    expect(screen.getByLabelText("Inscrição estadual")).toHaveValue("");
    enter("52998224725");
    expect(screen.queryByLabelText("Inscrição estadual")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Nome completo / Razão social")).toHaveValue("");
  });
  it("keeps manual entry available when both providers fail and offers a retry", async () => {
    vi.mocked(fetch).mockRejectedValue(new Error("offline"));
    render(<Form/>); enter(); await complete();
    expect(screen.getByText(/Não foi possível consultar agora/)).toBeInTheDocument();
    expect(screen.getByLabelText("Inscrição estadual")).toBeEnabled();
    vi.mocked(fetch).mockResolvedValue(success() as Response);
    fireEvent.click(screen.getByRole("button", { name: "Consultar CNPJ novamente" })); await complete();
    expect(screen.getByLabelText("Nome completo / Razão social")).toHaveValue(company.name);
  });
  it("does not send preview, CPF or invalid CNPJ to public providers", async () => {
    render(<Form api=""/>); enter(); await complete(); expect(fetch).not.toHaveBeenCalled(); cleanup();
    render(<Form/>); enter("52998224725"); await complete(); enter("11111111111111"); await complete(); expect(fetch).not.toHaveBeenCalled();
    expect(screen.getByText("Confira os números do CPF/CNPJ.")).toBeInTheDocument();
  });
});
