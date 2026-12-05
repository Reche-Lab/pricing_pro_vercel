import React, { useState } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CommerceReturnPolicySettings } from "@/components/commerce/CommerceReturnPolicySettings";
import { CommerceSearchSettings } from "@/components/commerce/CommerceSearchSettings";
import { defaultCommerceReturnPolicy, type CommerceReturnPolicy } from "@/domain/commerce/return-policy";
import { discoverySettings as settings } from "../fixtures/commerce-discovery";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const text = "Fale com a equipe por e-mail para solicitar a devolução e receber as instruções de envio.";
function Fixture({ saved, onSave = vi.fn() }: { saved?: CommerceReturnPolicy; onSave?: (value: CommerceReturnPolicy) => void }) {
  const [value, setValue] = useState(saved ?? defaultCommerceReturnPolicy());
  return <CommerceReturnPolicySettings value={value} savedValue={saved} onChange={setValue} onSave={event => { event.preventDefault(); onSave(value); }} publicUrl="https://store.test" published busy={false}/>;
}

describe("merchant policy configuration", () => {
  it("starts disabled and requires meaningful text and explicit review before saving", () => {
    const save = vi.fn(); render(<Fixture onSave={save}/>);
    expect(screen.getByText("Não divulgada")).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Divulgar a política desta loja"));
    const submit = screen.getByRole("button", { name: "Salvar loja e política" });
    expect(submit).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Política que o cliente vai ler", { selector: "textarea" }), { target: { value: text } });
    expect(submit).toBeDisabled();
    fireEvent.click(screen.getByLabelText(/Revisei o texto/)); expect(submit).toBeEnabled();
    fireEvent.click(submit);
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ enabled: true, mode: "page", text, confirmed: true }));
    expect(save.mock.calls[0][0]).not.toHaveProperty("days");
  });
  it("requires a new confirmation after editing the saved conditions and permits disabling them", () => {
    const saved = { ...defaultCommerceReturnPolicy(), enabled: true, confirmed: true, text };
    render(<Fixture saved={saved}/>);
    expect(screen.getByRole("link", { name: "Ver política publicada" })).toHaveAttribute("href", "https://store.test/condicoes#trocas-e-devolucoes");
    fireEvent.change(screen.getByLabelText("Política que o cliente vai ler", { selector: "textarea" }), { target: { value: `${text} Texto revisado.` } });
    expect(screen.getByLabelText(/Revisei o texto/)).not.toBeChecked();
    expect(screen.getByRole("button", { name: "Salvar loja e política" })).toBeDisabled();
    fireEvent.click(screen.getByLabelText("Divulgar a política desta loja"));
    expect(screen.getByRole("button", { name: "Salvar loja e política" })).toBeEnabled();
  });
  it("supports optional numeric inputs without trapping a zero and hides irrelevant shipping-fee fields", () => {
    render(<Fixture/>); fireEvent.click(screen.getByLabelText("Divulgar a política desta loja"));
    fireEvent.change(screen.getByLabelText("Informações para o Google", { selector: "select" }), { target: { value: "details" } });
    const days = screen.getByLabelText("Prazo após o recebimento (dias corridos)", { selector: "input" });
    expect(days).toHaveValue(null);
    fireEvent.change(days, { target: { value: "30" } }); expect(days).toHaveValue(30);
    fireEvent.change(days, { target: { value: "" } }); expect(days).toHaveValue(null);
    expect(screen.queryByLabelText("Valor cobrado pela loja (R$)")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Custo do envio de devolução"), { target: { value: "fixed" } });
    const fee = screen.getByLabelText("Valor cobrado pela loja (R$)");
    fireEvent.change(fee, { target: { value: "12.90" } }); expect(fee).toHaveValue(12.9);
    fireEvent.change(fee, { target: { value: "" } }); expect(fee).toHaveValue(null);
    fireEvent.change(days, { target: { value: "1" } });
    fireEvent.click(screen.getByLabelText("Divulgar a política desta loja"));
    expect(screen.getByRole("button", { name: "Salvar loja e política" })).toBeEnabled();
  });
  it("keeps errors next to the save action and disables changes during submission", () => {
    render(<CommerceReturnPolicySettings value={defaultCommerceReturnPolicy()} onChange={vi.fn()} onSave={vi.fn()} busy published={false} saveError="Não foi possível salvar a loja."/>);
    expect(screen.getByRole("alert")).toHaveTextContent("Não foi possível salvar a loja.");
    expect(screen.getByLabelText("Divulgar a política desta loja")).toBeDisabled();
  });
  it("copies the last saved freight rules and never claims synchronization with Google", async () => {
    const copy = vi.fn().mockResolvedValue(undefined); vi.stubGlobal("navigator", { clipboard: { writeText: copy } });
    render(<CommerceSearchSettings publicUrl="https://store.test" published selectedProducts={10} onCatalog={vi.fn()} savedSettings={{ ...settings, carrierEnabled: true }} settings={{ ...settings, production: { minimumDays: 10, unitsPerDay: 50, holidays: [] } }}/>);
    fireEvent.click(screen.getByText("Configurar custos e prazos sem divergências"));
    fireEvent.click(screen.getByRole("button", { name: "Copiar orientações de frete" }));
    await waitFor(() => expect(copy).toHaveBeenCalledOnce());
    expect(copy.mock.calls[0][0]).toContain("300 unidades = 3 dias úteis; 301 unidades = 4 dias úteis");
    expect(copy.mock.calls[0][0]).not.toContain("mínimo de 10");
    expect(screen.getByRole("status")).toHaveTextContent("Cadastre e confira");
    expect(screen.getByText(/Esta área não está conectada/)).toBeInTheDocument();
  });
});
