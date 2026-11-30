import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BuyerLogin } from "@/components/commerce/StoreBuyerLogin";
import { storeRequest } from "@/components/commerce/store-http";
vi.mock("@/components/commerce/store-http", () => ({ storeRequest: vi.fn() }));
const api = "/api/store/ground-shop";
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(storeRequest).mockImplementation(async (_url, method) => method === "POST" ? { challengeId: "challenge", senderEmail: "codigo@groundshop.com.br" } : { senderEmail: "contato@groundshop.com.br" });
});
afterEach(cleanup);
function fill() {
  fireEvent.change(screen.getByLabelText("Seu nome"), { target: { value: "Ana Cliente" } });
  fireEvent.change(screen.getByLabelText("E-mail"), { target: { value: "ana@example.com" } });
  fireEvent.click(screen.getByRole("button", { name: "Receber código" }));
}
describe("store login email delivery guidance", () => {
  it.each([false, true])("shows the actual configured sender and spam guidance for the login and quote flows (quote=%s)", async forQuote => {
    render(<BuyerLogin api={api} disabled={false} forQuote={forQuote} onLogged={vi.fn()}/>);
    expect(await screen.findByText("contato@groundshop.com.br")).toBeVisible();
    expect(screen.getByText("Spam")).toBeVisible();
    expect(screen.getByText("Lixo eletrônico")).toBeVisible();
    fill();
    expect(await screen.findByText("codigo@groundshop.com.br")).toBeVisible();
    expect(screen.getByText(/Enviamos um código para ana@example.com/)).toBeVisible();
    expect(screen.queryByText("contato@groundshop.com.br")).not.toBeInTheDocument();
    expect(screen.getByText("Spam")).toBeVisible();
  });
  it("does not let a late sender lookup overwrite the sender that actually delivered the code", async () => {
    let finish!: (value: unknown) => void;
    vi.mocked(storeRequest).mockImplementation(async (_url, method) => method === "POST" ? { challengeId: "challenge", senderEmail: "codigo@groundshop.com.br" } : new Promise(resolve => { finish = resolve; }));
    render(<BuyerLogin api={api} disabled={false} onLogged={vi.fn()}/>);
    fill(); await screen.findByText("codigo@groundshop.com.br");
    await act(async () => finish({ senderEmail: "antigo@groundshop.com.br" }));
    expect(screen.queryByText("antigo@groundshop.com.br")).not.toBeInTheDocument();
    expect(screen.getByText("codigo@groundshop.com.br")).toBeVisible();
  });
  it("keeps login usable when the optional sender lookup fails, and still verifies the code", async () => {
    const logged = vi.fn().mockResolvedValue(undefined);
    vi.mocked(storeRequest).mockRejectedValueOnce(new Error("Offline"));
    render(<BuyerLogin api={api} disabled={false} onLogged={logged}/>);
    await waitFor(() => expect(storeRequest).toHaveBeenCalled());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    fill(); await screen.findByText("codigo@groundshop.com.br");
    fireEvent.change(screen.getByLabelText("Código de acesso"), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirmar acesso" }));
    await waitFor(() => expect(logged).toHaveBeenCalled());
    expect(storeRequest).toHaveBeenCalledWith(`${api}/auth`, "POST", { action: "verify", challengeId: "challenge", code: "123456" });
  });
});
