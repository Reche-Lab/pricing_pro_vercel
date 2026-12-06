import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NfcStoreArea } from "@/components/commerce/NfcStoreArea";
import { CommerceNfcSettings } from "@/components/commerce/CommerceNfcSettings";
import type { cartView } from "@/repositories/commerce";
vi.mock("@/components/commerce/NfcManager", () => ({ NfcManager: ({ demo }: { demo?: boolean }) => <p data-testid="nfc-editor">{demo ? "Prévia local" : "Editor da conta"}</p> }));
vi.mock("@/components/commerce/StoreBuyerLogin", () => ({ BuyerLogin: () => <p>Formulário de login</p> }));
vi.mock("@/components/commerce/NfcGuide", () => ({ NfcGuide: () => <p>Guia NFC</p> }));
beforeEach(() => vi.stubGlobal("React", React));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const props = { api: "/api/store/shop", base: "", error: "", refresh: vi.fn(), preview: false, testMode: false, enabled: true, manage: true };
const cart = (identified: boolean) => ({ customer: identified ? { id: "customer-a", email: "buyer@example.com" } : null }) as Awaited<ReturnType<typeof cartView>>;
describe("NFC storefront access and tenant settings", () => {
  it("does not flash a sign-in form before the buyer session has loaded", () => {
    render(<NfcStoreArea {...props} cart={null}/>);
    expect(screen.getByRole("status")).toHaveTextContent("Recuperando sua conta");
    expect(screen.queryByText("Formulário de login")).not.toBeInTheDocument(); expect(screen.queryByTestId("nfc-editor")).not.toBeInTheDocument();
  });
  it("exposes a local demo to guests in public mode and a real editor only to authenticated buyers", () => {
    const view = render(<NfcStoreArea {...props} cart={cart(false)}/>);
    expect(screen.getByTestId("nfc-editor")).toHaveTextContent("Prévia local"); expect(screen.getByText("Formulário de login")).toBeVisible();
    view.rerender(<NfcStoreArea {...props} cart={cart(true)}/>);
    expect(screen.getByTestId("nfc-editor")).toHaveTextContent("Editor da conta"); expect(screen.queryByText("Formulário de login")).not.toBeInTheDocument();
  });
  it("does not expose even the demo editor to unauthorized beta accounts", () => {
    const view = render(<NfcStoreArea {...props} testMode enabled={false} cart={cart(false)}/>);
    expect(screen.queryByTestId("nfc-editor")).not.toBeInTheDocument(); expect(screen.getByText("Formulário de login")).toBeVisible();
    view.rerender(<NfcStoreArea {...props} testMode enabled={false} cart={cart(true)}/>);
    expect(screen.getByRole("status")).toHaveTextContent("não está na lista de teste"); expect(screen.queryByTestId("nfc-editor")).not.toBeInTheDocument();
    view.rerender(<NfcStoreArea {...props} testMode cart={cart(true)}/>);
    expect(screen.getByTestId("nfc-editor")).toHaveTextContent("Editor da conta");
  });
  it("keeps a freely editable email field next to the test switch and shows invalid entries", () => {
    const change = vi.fn(); render(<CommerceNfcSettings value={{ nfcEnabled: true, nfcTestMode: false }} onChange={change}/>);
    fireEvent.click(screen.getByRole("checkbox", { name: /Modo de teste restrito/ }));
    expect(change).toHaveBeenCalledWith({ nfcTestMode: true });
    fireEvent.change(screen.getByRole("textbox", { name: /E-mails autorizados/ }), { target: { value: " BETA@example.com;\nequipe@example.com " } });
    expect(change).toHaveBeenLastCalledWith({ nfcTestEmails: ["beta@example.com", "equipe@example.com"] });
    fireEvent.change(screen.getByRole("textbox", { name: /E-mails autorizados/ }), { target: { value: "incompleto@" } });
    expect(screen.getByRole("textbox", { name: /E-mails autorizados/ })).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText(/Confira o formato dos e-mails/)).toBeVisible();
  });
});
