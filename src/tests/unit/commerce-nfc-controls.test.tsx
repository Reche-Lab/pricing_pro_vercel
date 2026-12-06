import React, { useState } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CommerceNfcControls } from "@/components/commerce/CommerceNfcControls";
import { NfcAddonPanel } from "@/components/billing/NfcAddonPanel";
import { storeRequest } from "@/components/commerce/store-http";
import { DEFAULT_NFC_POLICY } from "@/domain/commerce/nfc-policy";
import type { NfcContract } from "@/repositories/nfc-contracts";
import type { NfcSettings } from "@/domain/commerce/nfc";
vi.mock("@/components/commerce/store-http", async original => ({ ...await original<typeof import("@/components/commerce/store-http")>(), storeRequest: vi.fn() }));
const disabled: NfcContract = { tenant_id: "tenant-a", status: "disabled", amount_cents: 15000, valid_until: null, revision: 1, policy: DEFAULT_NFC_POLICY, entitled: false };
const trial: NfcContract = { ...disabled, status: "trial", valid_until: "2027-06-04T12:00:00.000Z", revision: 2, entitled: true };
function Settings() {
  const [value, setValue] = useState<NfcSettings>({ nfcEnabled: false, nfcTestMode: false });
  return <><label>Nome da loja<input defaultValue="Ground Shop"/></label><CommerceNfcControls initial={{ ...disabled }} value={value} onChange={patch => setValue(v => ({ ...v, ...patch }))}/></>;
}
beforeEach(() => { vi.clearAllMocks(); vi.mocked(storeRequest).mockResolvedValue({ contract: disabled }); });
afterEach(cleanup);
describe("NFC trial refresh in store settings", () => {
  it("loads a granted trial despite a stale page snapshot and enables restricted testing in one click", async () => {
    vi.mocked(storeRequest).mockResolvedValue({ contract: trial });
    render(<Settings/>);
    const restricted = screen.getByRole("checkbox", { name: /Modo de teste restrito/ });
    await waitFor(() => expect(restricted).toBeEnabled());
    fireEvent.click(restricted);
    expect(screen.getByRole("checkbox", { name: /Habilitar Meu NFC/ })).toBeChecked();
    expect(restricted).toBeChecked(); expect(restricted).toBeEnabled(); expect(screen.getByRole("textbox", { name: /E-mails autorizados/ })).toBeEnabled();
    expect(screen.getByText(/Trial do módulo liberado/)).toHaveTextContent("04/06/2027");
  });
  it("refreshes on tab focus without discarding unsaved store settings", async () => {
    render(<Settings/>);
    await waitFor(() => expect(screen.getByRole("button", { name: "Atualizar acesso NFC" })).toBeEnabled());
    fireEvent.change(screen.getByRole("textbox", { name: "Nome da loja" }), { target: { value: "Alteração ainda não salva" } });
    vi.mocked(storeRequest).mockResolvedValue({ contract: trial });
    fireEvent(window, new Event("focus"));
    await waitFor(() => expect(screen.getByRole("checkbox", { name: /Habilitar Meu NFC/ })).toBeEnabled());
    expect(screen.getByRole("textbox", { name: "Nome da loja" })).toHaveValue("Alteração ainda não salva");
  });
  it("keeps denied access blocked and offers a retry if the access check fails", async () => {
    vi.mocked(storeRequest).mockRejectedValueOnce(new Error("Falha ao consultar o acesso."));
    render(<Settings/>);
    expect(await screen.findByRole("alert")).toHaveTextContent("Falha ao consultar");
    expect(screen.getByRole("checkbox", { name: /Modo de teste restrito/ })).toBeDisabled();
    vi.mocked(storeRequest).mockResolvedValue({ contract: trial });
    fireEvent.click(screen.getByRole("button", { name: "Atualizar acesso NFC" }));
    await waitFor(() => expect(screen.getByRole("checkbox", { name: /Modo de teste restrito/ })).toBeEnabled());
  });
  it("updates the billing panel when its parent supplies a refreshed contract", async () => {
    const view = render(<NfcAddonPanel initial={disabled}/>);
    expect(screen.getByRole("status")).toHaveTextContent("Não contratado");
    view.rerender(<NfcAddonPanel initial={trial}/>);
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Teste temporário"));
    expect(screen.getByRole("status")).toHaveTextContent("04/06/2027");
  });
});
