import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StoreSupportForm } from "@/components/commerce/StoreSupportForm";
import { CommerceSupportInbox } from "@/components/commerce/CommerceSupportInbox";
import { storeSettingsSchema } from "@/domain/commerce/schemas";
import type { SupportTicket, SupportWorkspace } from "@/domain/commerce/support";
const settings = storeSettingsSchema.parse({ name: "Ground Shop", description: "", logoUrl: "", bannerUrl: "", accent: "#047857", contactEmail: "loja@example.test", contactPhone: "11999990000", pickupEnabled: true, pickupAddress: "Rua teste", deliveryEnabled: false, deliveryCents: 0, deliveryDescription: "", terms: "Condições de teste" });
const api = "/api/store/ground-shop";
const fetcher = vi.fn();
beforeEach(() => {
  fetcher.mockReset().mockResolvedValue(Response.json({ contact: { name: "", whatsapp: "", email: "" } })); vi.stubGlobal("fetch", fetcher);
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value: function(this: HTMLDialogElement) { this.setAttribute("open", ""); } });
  Object.defineProperty(HTMLDialogElement.prototype, "close", { configurable: true, value: function(this: HTMLDialogElement) { this.removeAttribute("open"); } });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
function fill() {
  fireEvent.change(screen.getByRole("textbox", { name: "Seu nome" }), { target: { value: "Cliente de teste" } });
  fireEvent.change(screen.getByRole("textbox", { name: /^WhatsApp/ }), { target: { value: "11999990000" } });
  fireEvent.change(screen.getByRole("textbox", { name: /^O que aconteceu/ }), { target: { value: "Não consegui continuar o pagamento da compra." } });
  fireEvent.click(screen.getByRole("checkbox"));
}
function submit() { fireEvent.submit(screen.getByRole("button", { name: "Enviar solicitação à loja" }).closest("form")!); }
describe("buyer help form", () => {
  it("submits without login, confirms persistence with a protocol and never changes the cart", async () => {
    fetcher.mockImplementation(async (_url, init) => Response.json(init?.method === "POST" ? { reference: "AT-123456ABCDEF" } : { contact: {} }));
    render(<StoreSupportForm api={api} settings={settings} context={{ location: "checkout" }} onClose={vi.fn()}/>);
    fill(); submit();
    expect(await screen.findByText("AT-123456ABCDEF")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Continuar pelo WhatsApp" })).toHaveAttribute("href", expect.stringContaining("https://wa.me/5511999990000"));
    const calls = fetcher.mock.calls.filter(([, init]) => init?.method === "POST"); expect(calls).toHaveLength(1);
    expect(calls[0][0]).toBe(`${api}/support`); expect(JSON.parse(calls[0][1].body)).toMatchObject({ preferred: "whatsapp", whatsapp: "+5511999990000", consent: true, location: "checkout" });
    expect(fetcher.mock.calls.every(([url]) => String(url).endsWith("/support"))).toBe(true);
  });
  it("validates missing contact and consent before sending", async () => {
    render(<StoreSupportForm api={api} settings={settings} context={{ location: "cart" }} onClose={vi.fn()}/>);
    submit(); expect(await screen.findByRole("alert")).toHaveTextContent("Informe seu nome");
    expect(fetcher.mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
  });
  it("retains the message and idempotency key after a network error and offers direct contact", async () => {
    let attempted = false;
    fetcher.mockImplementation(async (_url, init) => {
      if (init?.method !== "POST") return Response.json({ contact: {} });
      if (!attempted) { attempted = true; throw new Error("Conexão interrompida."); }
      return Response.json({ reference: "AT-RECOVERED" });
    });
    render(<StoreSupportForm api={api} settings={settings} context={{ location: "cart" }} onClose={vi.fn()}/>);
    fill(); submit(); await screen.findByText("Conexão interrompida.");
    expect(screen.getByRole("link", { name: "Falar diretamente pelo WhatsApp" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: /^O que aconteceu/ })).toHaveValue("Não consegui continuar o pagamento da compra.");
    submit(); await screen.findByText("AT-RECOVERED");
    const calls = fetcher.mock.calls.filter(([, init]) => init?.method === "POST").map(([, init]) => JSON.parse(init.body));
    expect(calls[0].requestId).toBe(calls[1].requestId);
  });
});
const ticket: SupportTicket = { id: "10000000-0000-4000-8000-000000000001", reference: "AT-1234", name: "Cliente da loja", preferred: "whatsapp", whatsapp: "+5511999990000", email: "cliente@example.test", topic: "payment", message: "Houve um problema ao pagar a compra.", status: "new", version: 1, assigneeId: null, assigneeName: null, createdAt: "2026-11-28T12:00:00Z", updatedAt: "2026-11-28T12:00:00Z", orderId: null, context: { location: "checkout", cart: [{ productId: "product", name: "Botton", quantity: 5 }] } };
const data: SupportWorkspace = { tickets: [ticket], page: 1, total: 1, summary: { new: 1, in_progress: 0, resolved: 0 }, members: [{ id: "20000000-0000-4000-8000-000000000002", name: "Atendente" }] };
describe("internal help inbox", () => {
  it("shows the issue and contact actions, and updates assignment only after an explicit action", async () => {
    fetcher.mockImplementation(async (url, init) => {
      if (init?.method === "POST") return Response.json({ ticket: { ...ticket, version: 2, status: "in_progress", assigneeId: data.members[0].id }, events: [] });
      return Response.json(String(url).includes("?id=") ? { ticket, events: [] } : data);
    });
    render(<CommerceSupportInbox initial={data} userId={data.members[0].id} storeName="Ground Shop"/>);
    fireEvent.click(screen.getByRole("button", { name: /Cliente da loja/ }));
    await screen.findByRole("link", { name: ticket.whatsapp });
    expect(screen.getByRole("dialog")).toHaveTextContent("5 × Botton");
    expect(screen.getByRole("link", { name: ticket.email })).toHaveAttribute("href", expect.stringContaining("mailto:"));
    expect(fetcher.mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Assumir atendimento" }));
    await screen.findByText(/Atendimento atualizado/);
    const body = JSON.parse(fetcher.mock.calls.find(([, init]) => init?.method === "POST")![1].body);
    expect(body).toMatchObject({ id: ticket.id, version: 1, status: "in_progress", assigneeId: data.members[0].id });
  });
  it("keeps a conflicting update visible in the modal without discarding the internal note", async () => {
    fetcher.mockImplementation(async (_url, init) => init?.method === "POST" ? Response.json({ error: "Outro membro atualizou este atendimento." }, { status: 409 }) : Response.json({ ticket, events: [] }));
    render(<CommerceSupportInbox initial={data} userId={data.members[0].id} storeName="Ground Shop"/>);
    fireEvent.click(screen.getByRole("button", { name: /Cliente da loja/ }));
    const note = await screen.findByRole("textbox", { name: "Observação interna" });
    fireEvent.change(note, { target: { value: "Cliente contatado pelo WhatsApp." } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar atendimento" }));
    await screen.findByText("Outro membro atualizou este atendimento.");
    expect(note).toHaveValue("Cliente contatado pelo WhatsApp.");
    fireEvent.click(screen.getByRole("button", { name: "Recarregar solicitação" }));
    expect(await screen.findByRole("textbox", { name: "Observação interna" })).toHaveValue("Cliente contatado pelo WhatsApp.");
  });
});
