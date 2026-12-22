import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StoreFeedbackDialog, StoreFeedbackHelp, StoreFeedbackPrompt } from "@/components/commerce/StoreFeedback";
import { CommerceFeedback } from "@/components/commerce/CommerceFeedback";
import { storeRequest } from "@/components/commerce/store-http";
import { feedbackEntry, feedbackOrderId, feedbackWorkspace } from "../fixtures/commerce-feedback";
vi.mock("@/components/commerce/store-http", () => ({ storeRequest: vi.fn() }));
vi.mock("next/link", () => ({ default: ({ children, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => <a {...props}>{children}</a> }));
const context = { journey: "order" as const, page: "order" as const, orderId: feedbackOrderId };
beforeEach(() => { vi.mocked(storeRequest).mockImplementation(async (_url, method) => method === "POST" ? { ok: true } : { source: null, answered: false }); });
afterEach(() => { cleanup(); sessionStorage.clear(); vi.resetAllMocks(); });
describe("quick private experience feedback", () => {
  it("submits two choices without requiring contact information or text", async () => {
    render(<StoreFeedbackDialog api="/api/store/shop" context={context} initialExperience="easy" onClose={vi.fn()} onHelp={vi.fn()}/>);
    fireEvent.click(await screen.findByRole("radio", { name: "Busca no Google" }));
    fireEvent.click(screen.getByRole("button", { name: "Enviar avaliação" }));
    await screen.findByText("Sua opinião chegou à equipe");
    expect(storeRequest).toHaveBeenCalledWith("/api/store/shop/feedback", "POST", expect.objectContaining({ experience: "easy", source: "google", comment: "", topics: [], context }));
    expect(screen.queryByLabelText("E-mail")).not.toBeInTheDocument();
  });
  it("asks about difficulties only when relevant and separates support from a suggestion", async () => {
    const help = vi.fn(); render(<StoreFeedbackDialog api="/api/store/shop" context={context} onClose={vi.fn()} onHelp={help}/>);
    await screen.findByRole("radio", { name: "Indicação" });
    expect(screen.queryByRole("checkbox", { name: "Pagamento" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Tive dificuldade" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Pagamento" }));
    fireEvent.click(screen.getByRole("button", { name: "Preciso de ajuda agora" })); expect(help).toHaveBeenCalledTimes(1);
    expect(vi.mocked(storeRequest).mock.calls.some(([, method]) => method === "POST")).toBe(false);
    fireEvent.click(screen.getByRole("radio", { name: "Foi fácil" }));
    fireEvent.click(screen.getByRole("button", { name: "Enviar avaliação" }));
    await screen.findByText("Sua opinião chegou à equipe");
    expect(storeRequest).toHaveBeenCalledWith("/api/store/shop/feedback", "POST", expect.objectContaining({ topics: [] }));
  });
  it("does not repeat an already declared origin and preserves the request ID and text for retry", async () => {
    vi.mocked(storeRequest).mockResolvedValueOnce({ source: "referral", answered: false }).mockRejectedValueOnce(new Error("Tente novamente.")).mockResolvedValueOnce({ ok: true });
    render(<StoreFeedbackDialog api="/api/store/shop" context={context} initialExperience="mixed" onClose={vi.fn()} onHelp={vi.fn()}/>);
    await waitFor(() => expect(screen.getByRole("button", { name: "Enviar avaliação" })).toBeEnabled());
    expect(screen.queryByText("Como você conheceu a loja?")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/O que podemos melhorar/), { target: { value: "Gostaria de comparar os fretes com mais facilidade." } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar avaliação" }));
    await screen.findByRole("alert");
    expect(screen.getByLabelText(/O que podemos melhorar/)).toHaveValue("Gostaria de comparar os fretes com mais facilidade.");
    const first = vi.mocked(storeRequest).mock.calls.find(([, method]) => method === "POST")![2];
    fireEvent.click(screen.getByRole("button", { name: "Enviar avaliação" }));
    await screen.findByText("Sua opinião chegou à equipe");
    expect(vi.mocked(storeRequest).mock.calls.filter(([, method]) => method === "POST")[1][2]).toEqual(first);
  });
  it("hides an answered/dismissed invitation without interrupting the page and hides it after submission", async () => {
    const view = render(<StoreFeedbackPrompt api="/api/store/shop" context={context}/>);
    await screen.findByRole("button", { name: "Foi fácil" });
    fireEvent.click(screen.getByRole("button", { name: "Dispensar avaliação" }));
    expect(screen.queryByLabelText("Avaliação da experiência")).not.toBeInTheDocument();
    view.unmount(); render(<StoreFeedbackPrompt api="/api/store/shop" context={context}/>);
    await act(async () => {}); expect(screen.queryByLabelText("Avaliação da experiência")).not.toBeInTheDocument();
  });
  it("does not restore an invitation when an outdated preference response arrives after submission", async () => {
    let resolve!: (value: unknown) => void;
    vi.mocked(storeRequest).mockImplementationOnce(() => new Promise(done => { resolve = done; }));
    render(<StoreFeedbackPrompt api="/api/store/shop" context={context}/>);
    await act(async () => { window.dispatchEvent(new CustomEvent("commerce:feedback-sent", { detail: { api: "/api/store/shop", context } })); resolve({ source: null, answered: false }); });
    expect(screen.queryByLabelText("Avaliação da experiência")).not.toBeInTheDocument();
  });
  it("offers human help independently of any feedback or assistant configuration", () => {
    const listener = vi.fn(); window.addEventListener("commerce:support-open", listener);
    try {
      render(<StoreFeedbackHelp api="/api/store/shop" context={{ journey: "general", page: "product" }} onClose={vi.fn()} onFeedback={vi.fn()}/>);
      fireEvent.click(screen.getByRole("button", { name: /Preciso de ajuda agora/ })); expect(listener).toHaveBeenCalledTimes(1);
      expect(storeRequest).not.toHaveBeenCalled();
    } finally { window.removeEventListener("commerce:support-open", listener); }
  });
});
describe("administrative voice-of-customer workspace", () => {
  it("shows experience metrics, declared origins, difficulty topics and linked order without treating them as Analytics", async () => {
    vi.mocked(storeRequest).mockImplementation(async url => url.includes("?id=") ? { entry: feedbackEntry, events: [] } : feedbackWorkspace);
    render(<CommerceFeedback/>);
    await screen.findByText("Avaliações recebidas");
    expect(screen.getByText("71%")).toBeInTheDocument(); expect(screen.getByText(/Não representa atribuição de anúncios/)).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "Analisar" })[0]);
    const dialog = screen.getByRole("dialog");
    await within(dialog).findByRole("link", { name: /Abrir pedido/ });
    expect(within(dialog).getByRole("link", { name: /Abrir pedido/ })).toHaveAttribute("href", `/commerce/orders/${feedbackOrderId}`);
  });
  it("keeps internal notes on a version conflict and updates status/assignee only on explicit save", async () => {
    vi.mocked(storeRequest).mockImplementation(async (url, method) => { if (method === "POST") throw new Error("Atualizada por outra pessoa."); return url.includes("?id=") ? { entry: feedbackEntry, events: [] } : feedbackWorkspace; });
    render(<CommerceFeedback/>); await screen.findByText("Avaliações recebidas");
    fireEvent.click(screen.getAllByRole("button", { name: "Analisar" })[0]);
    await waitFor(() => expect(screen.getByRole("button", { name: "Salvar tratamento" })).toBeEnabled());
    fireEvent.change(screen.getByLabelText("Situação da avaliação"), { target: { value: "in_progress" } });
    fireEvent.change(screen.getByLabelText("Responsável"), { target: { value: feedbackWorkspace.members[0].id } });
    fireEvent.change(screen.getByLabelText("Observação interna"), { target: { value: "Revisar o ajuste da arte no celular." } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar tratamento" }));
    await screen.findByRole("alert");
    expect(screen.getByLabelText("Observação interna")).toHaveValue("Revisar o ajuste da arte no celular.");
    expect(storeRequest).toHaveBeenCalledWith("/api/commerce/admin/feedback", "POST", expect.objectContaining({ id: feedbackEntry.id, version: 1, status: "in_progress", assigneeId: feedbackWorkspace.members[0].id }));
  });
});
