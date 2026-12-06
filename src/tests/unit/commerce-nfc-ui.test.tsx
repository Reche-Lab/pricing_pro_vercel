import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NfcChoicePanel } from "@/components/commerce/NfcChoicePanel";
import { NfcGuide } from "@/components/commerce/NfcGuide";
import { NfcManager } from "@/components/commerce/NfcManager";
import { newNfcDocument, type NfcProject } from "@/domain/commerce/nfc";
vi.mock("next/link", () => ({ default: ({ children, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => <a {...props}>{children}</a> }));
const originalModal = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "showModal");
beforeEach(() => { sessionStorage.clear(); vi.stubGlobal("React", React); Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value: function (this: HTMLDialogElement) { this.setAttribute("open", ""); } }); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); if (originalModal) Object.defineProperty(HTMLDialogElement.prototype, "showModal", originalModal); else Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal"); });
const props = { api: "/api/store/shop", base: "/loja/shop" };
const project: NfcProject = { id: "11111111-1111-4111-8111-111111111111", code: "abcdefghijklmnop", url: "https://example.com/n/abcdefghijklmnop", version: 1, draft: newNfcDocument("card"), published: null, hasChanges: true, publishedAt: null, updatedAt: "2026-12-05T12:00:00Z" };
describe("NFC customer controls", () => {
  it("lets a guest edit a local demo without APIs and carries the selected preview to sign-in only on request", async () => {
    const fetch = vi.fn(), signIn = vi.fn(); vi.stubGlobal("fetch", fetch);
    render(<NfcManager api={props.api} demo onSignIn={signIn}/>);
    fireEvent.click(screen.getByRole("button", { name: "Cartão de visita" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Entrar para continuar" })).toBeEnabled());
    fireEvent.change(screen.getByLabelText("Título ou nome"), { target: { value: "Minha prévia local" } });
    fireEvent.click(screen.getByRole("button", { name: "Entrar para continuar" }));
    expect(signIn).toHaveBeenCalledOnce(); expect(fetch).not.toHaveBeenCalled();
    expect(JSON.parse(sessionStorage.getItem(`commerce-nfc-preview:${props.api}`)!).draft.title).toBe("Minha prévia local");
    expect(screen.queryByRole("link", { name: "Baixar QR Code" })).not.toBeInTheDocument();
  });
  it("shows purchase gating and a distinctly private preview QR for an unpaid project", async () => {
    const pending = { ...project, published: project.draft, activation: { status: "pending_purchase", testExpiresAt: null } };
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ projects: [pending] }))));
    render(<NfcManager api={props.api}/>); fireEvent.click(await screen.findByRole("button", { name: "Editar" }));
    expect(screen.getByRole("link", { name: "QR da prévia privada" })).toHaveAttribute("href", `${props.api}/nfc/${project.id}/qr?preview=1`);
    expect(screen.queryByRole("link", { name: "Baixar QR Code" })).not.toBeInTheDocument();
    expect(screen.getByText(/ainda não está público/)).toBeVisible();
  });
  it("copies an existing destination without any account or API calls", async () => {
    const copy = vi.fn().mockResolvedValue(undefined), fetch = vi.fn();
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: copy } }); vi.stubGlobal("fetch", fetch);
    render(<NfcGuide {...props}/>);
    fireEvent.change(screen.getByLabelText("Endereço completo"), { target: { value: "https://example.com/profile" } });
    fireEvent.click(screen.getByRole("button", { name: "Copiar link" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Link copiado");
    expect(copy).toHaveBeenCalledWith("https://example.com/profile"); expect(fetch).not.toHaveBeenCalled();
    expect(screen.getByRole("link", { name: /Abrir para conferir/ })).toHaveAttribute("href", "https://example.com/profile");
  });
  it("requires explicit URL confirmation and clears the destination when selecting home", async () => {
    const change = vi.fn(), pending = vi.fn();
    const view = render(<NfcChoicePanel {...props} onChange={change} onPendingChange={pending}/>);
    expect(screen.getByRole("radio", { name: /Quero gravar em casa/ })).toBeChecked();
    fireEvent.click(screen.getByRole("radio", { name: /Quero receber já gravado/ }));
    fireEvent.change(screen.getByLabelText("Link HTTPS para gravar"), { target: { value: "https://example.com/profile" } });
    expect(screen.getByRole("button", { name: "Aplicar opção NFC" })).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox")); fireEvent.click(screen.getByRole("button", { name: "Aplicar opção NFC" }));
    await waitFor(() => expect(change).toHaveBeenCalledWith({ mode: "team", source: "external", url: "https://example.com/profile" }));
    // PostgreSQL JSONB can change property order; that must not mark a saved choice as pending.
    view.rerender(<NfcChoicePanel {...props} value={{ source: "external", url: "https://example.com/profile", mode: "team" }} onChange={change} onPendingChange={pending}/>);
    expect(screen.queryByRole("button", { name: "Aplicar opção NFC" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: /Quero gravar em casa/ })); fireEvent.click(screen.getByRole("button", { name: "Aplicar opção NFC" }));
    await waitFor(() => expect(change).toHaveBeenLastCalledWith({ mode: "home" }));
  });
  it("shows only published account pages and handles sign-in failures inline", async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ projects: [project, { ...project, id: crypto.randomUUID(), published: { ...project.draft, title: "Minha página pública" } }] })));
    vi.stubGlobal("fetch", fetch);
    render(<NfcChoicePanel {...props} onChange={vi.fn()}/>);
    fireEvent.click(screen.getByRole("radio", { name: /Quero receber já gravado/ }));
    fireEvent.change(screen.getByLabelText("Destino do NFC"), { target: { value: "page" } });
    await screen.findByRole("option", { name: "Minha página pública" });
    expect(screen.queryByRole("option", { name: "Meu cartão de visita" })).not.toBeInTheDocument();
    fetch.mockResolvedValue(new Response(JSON.stringify({ error: "Entre na sua conta." }), { status: 401 }));
    fireEvent.click(screen.getByRole("button", { name: "Atualizar páginas" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Entre na sua conta");
  });
  it("saves a private draft before asking for explicit publication", async () => {
    const fetch = vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "PUT") { const body = JSON.parse(init.body as string); return new Response(JSON.stringify({ project: { ...project, version: 2, draft: body.draft } })); }
      return new Response(JSON.stringify({ projects: [project] }));
    }); vi.stubGlobal("fetch", fetch);
    render(<NfcManager api={props.api}/>);
    fireEvent.click(await screen.findByRole("button", { name: "Editar" }));
    fireEvent.change(screen.getByLabelText("Título ou nome"), { target: { value: "Meu nome público" } });
    fireEvent.click(screen.getByRole("button", { name: "Publicar página" }));
    await screen.findByRole("heading", { name: "Publicar esta página?" });
    const writes = fetch.mock.calls.filter(([, init]) => init?.method === "PUT");
    expect(writes).toHaveLength(1); expect(JSON.parse(writes[0][1]!.body as string).action).toBe("save");
    expect(screen.getByText(/poderão ser vistos por qualquer pessoa/)).toBeInTheDocument();
  });
});
