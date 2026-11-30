import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MelhorEnvioServices } from "@/components/settings/MelhorEnvioServices";
import { melhorEnvioAwareFetch } from "@/lib/melhor-envio/browser-request";
vi.mock("@/lib/melhor-envio/browser-request", () => ({ melhorEnvioAwareFetch: vi.fn(), requestMelhorEnvioReconnect: vi.fn() }));
const catalogue = { ok: true, services: [{ id: "1", name: "PAC", company: "Correios" }, { id: "2", name: "SEDEX", company: "Correios" }, { id: "17", name: "Mini", company: "Correios" }], selectedServiceIds: [] };
beforeEach(() => { vi.stubGlobal("React", React); vi.clearAllMocks(); vi.mocked(melhorEnvioAwareFetch).mockImplementation(async (_url, init) => new Response(JSON.stringify(init?.method === "POST" ? { ok: true, selectedServiceIds: JSON.parse(init.body as string).services } : catalogue))); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
describe("tenant shipping checkboxes", () => {
  it("loads current defaults, hides Mini after saving and restores the saved selection", async () => {
    const view = render(<MelhorEnvioServices authorized/>);
    const mini = await screen.findByRole("checkbox", { name: "Correios · Mini" });
    expect(mini).toBeChecked(); expect(screen.getByRole("button", { name: "Salvar serviços" })).toBeDisabled();
    fireEvent.click(mini); fireEvent.click(screen.getByRole("button", { name: "Salvar serviços" }));
    await screen.findByText(/Serviços salvos/);
    expect(melhorEnvioAwareFetch).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ method: "POST", body: JSON.stringify({ services: ["1", "2"] }) }));
    view.unmount();
    vi.mocked(melhorEnvioAwareFetch).mockResolvedValueOnce(new Response(JSON.stringify({ ...catalogue, selectedServiceIds: ["1", "2"] })));
    render(<MelhorEnvioServices authorized/>);
    expect(await screen.findByRole("checkbox", { name: "Correios · Mini" })).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Correios · PAC" })).toBeChecked();
  });
  it("requires a selection and leaves unsaved edits visible on provider failure", async () => {
    render(<MelhorEnvioServices authorized/>); await screen.findByRole("checkbox", { name: "Correios · PAC" });
    fireEvent.click(screen.getByRole("button", { name: "Desmarcar todos" }));
    expect(screen.getByRole("button", { name: "Salvar serviços" })).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox", { name: "Correios · SEDEX" }));
    vi.mocked(melhorEnvioAwareFetch).mockResolvedValueOnce(new Response(JSON.stringify({ ok: false, error: "Tente novamente." }), { status: 503 }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar serviços" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Tente novamente.");
    expect(screen.getByRole("checkbox", { name: "Correios · SEDEX" })).toBeChecked();
    await waitFor(() => expect(screen.getByRole("button", { name: "Salvar serviços" })).toBeEnabled());
  });
  it("does not fetch services until the tenant authorizes the integration", () => {
    render(<MelhorEnvioServices authorized={false}/>);
    expect(screen.getByText(/Autorize o aplicativo acima/)).toBeVisible(); expect(melhorEnvioAwareFetch).not.toHaveBeenCalled();
  });
  it("lets an administrator remove a saved service that disappeared from the catalogue", async () => {
    vi.mocked(melhorEnvioAwareFetch).mockResolvedValueOnce(new Response(JSON.stringify({ ...catalogue, selectedServiceIds: ["1", "999"] })));
    render(<MelhorEnvioServices authorized/>);
    expect(await screen.findByRole("checkbox", { name: "Correios · PAC" })).toBeChecked();
    expect(screen.getByText(/Alguns serviços salvos/)).toBeVisible();
    expect(screen.getByRole("button", { name: "Salvar serviços" })).toBeEnabled();
  });
  it("loads correctly under React Strict Mode without losing the default selection", async () => {
    render(<React.StrictMode><MelhorEnvioServices authorized/></React.StrictMode>);
    expect(await screen.findByRole("checkbox", { name: "Correios · PAC" })).toBeChecked();
  });
});
