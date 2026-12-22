import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CommerceOrderProduction } from "@/components/commerce/CommerceOrderProduction";
import { CommerceOrderAlerts, CommerceOrderSeen } from "@/components/commerce/CommerceOrderAlerts";
import { CommerceOrdersWorkspace } from "@/components/commerce/CommerceOrdersWorkspace";
import { storeRequest } from "@/components/commerce/store-http";
import type { OrderWorkspaceItem } from "@/domain/commerce/order-workflow";
import { COMMERCE_ORDER_SUMMARY_EVENT } from "@/components/commerce/order-workspace-events";
import { MELHOR_ENVIO_CONNECTED_EVENT, MELHOR_ENVIO_RECONNECT_EVENT } from "@/lib/melhor-envio/browser-request";
const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("next/link", () => ({ default: ({ children, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => <a {...props}>{children}</a> }));
vi.mock("@/components/commerce/store-http", () => ({ storeRequest: vi.fn(), storeMoney: (c: number) => `R$ ${(c / 100).toFixed(2)}` }));
const order: OrderWorkspaceItem = { id: "11111111-1111-4111-8111-111111111111", payment_status: "paid", fulfillment_status: "received", required_artworks: 2, prepared_artworks: 2, approved_artworks: 2, provider: "manual", total_cents: 10000, customer_name: "Cliente teste", created_at: "2026-11-06T10:00:00Z", activity_at: "2026-11-06T12:00:00Z", unread: true, item_count: 2 };
const workspace = { orders: [order], total: 1, page: 1, pageSize: 20, summary: { total: 1, unread: 1, payment: 0, preparation: 0, approval: 0, ready: 1, production: 0, shipped: 0, completed: 0, test: 0, cancelled: 0, approvalOverdue: 0 } };
beforeEach(() => {
  vi.stubGlobal("React", React);
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value: function(this: HTMLDialogElement) { this.setAttribute("open", ""); } });
  Object.defineProperty(HTMLDialogElement.prototype, "close", { configurable: true, value: function(this: HTMLDialogElement) { this.removeAttribute("open"); } });
  vi.stubGlobal("fetch", vi.fn().mockImplementation(async url => new Response(JSON.stringify(url === "/api/me" ? { commerce: { read: true } } : workspace), { headers: { "content-type": "application/json" } })));
});
afterEach(() => { cleanup(); Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal"); Reflect.deleteProperty(HTMLDialogElement.prototype, "close"); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.clearAllMocks(); });
describe("staff purchase and production UX", () => {
  it("shows the saved Melhor Envio situation next to order tags, including failures without claiming a new carrier status", () => {
    const shipping = { status: "posted", serviceName: "Correios SEDEX", updatedAt: "2026-12-22T14:00:00Z", checkedAt: "2026-12-22T15:00:00Z", syncError: true };
    render(<CommerceOrdersWorkspace data={{ ...workspace, orders: [{ ...order, shipping }] }} filter="all"/>);
    expect(screen.getByText("Melhor Envio · Pedido postado · consulta pendente")).toBeInTheDocument();
    expect(screen.getByRole("tooltip", { hidden: true })).toHaveTextContent("Exibindo a última situação salva");
  });
  it("provides print controls to read-only users without payment or workflow buttons", () => {
    render(<CommerceOrderProduction order={order} canManage={false} />);
    expect(screen.getByRole("link", { name: "Baixar PDF de produção" })).toHaveAttribute("href", expect.stringContaining("cutLines=1"));
    fireEvent.click(screen.getByLabelText("Incluir linhas de corte no PDF"));
    expect(screen.getByRole("link", { name: "Visualizar folhas A4" })).toHaveAttribute("href", expect.stringContaining("cutLines=0"));
    expect(screen.queryByRole("button", { name: "Iniciar produção" })).not.toBeInTheDocument();
  });
  it("keeps the production sheet opt-in and applies privacy controls to both PDF links", () => {
    render(<CommerceOrderProduction order={order} canManage={false}/>);
    const sheet = screen.getByLabelText("Incluir ficha do pedido antes das artes");
    expect(sheet).not.toBeChecked();
    const params = (name: string) => new URL(screen.getByRole("link", { name }).getAttribute("href")!, "https://panel.test").searchParams;
    expect(params("Visualizar folhas A4").get("orderSheet")).toBe("0");
    fireEvent.click(sheet);
    expect(screen.getByLabelText("Incluir endereço de entrega e contato")).toBeChecked();
    const prices = screen.getByLabelText("Incluir valores da compra"); expect(prices).not.toBeChecked();
    fireEvent.click(prices); fireEvent.click(screen.getByLabelText("Incluir endereço de entrega e contato"));
    for (const name of ["Visualizar folhas A4", "Baixar PDF de produção"]) {
      expect(params(name).get("orderSheet")).toBe("1"); expect(params(name).get("includeValues")).toBe("1"); expect(params(name).get("includeContact")).toBe("0");
    }
    fireEvent.click(sheet);
    expect(params("Baixar PDF de produção").get("includeValues")).toBe("0");
    expect(screen.queryByLabelText("Incluir valores da compra")).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("Mais opções de impressão"));
    fireEvent.click(screen.getByLabelText("Identificar folhas de artes com pedido, produto e página"));
    expect(params("Visualizar folhas A4").get("identifySheets")).toBe("0");
  });
  it("withholds print and production until every artwork is approved", () => {
    render(<CommerceOrderProduction order={{ ...order, approved_artworks: 1 }} canManage />);
    expect(screen.queryByRole("link", { name: "Baixar PDF de produção" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Iniciar produção" })).toBeDisabled();
    expect(screen.getByText("1 de 2 artes liberadas para produção")).toBeInTheDocument();
  });
  it("keeps a failed workflow action visible in its confirmation modal", async () => {
    vi.mocked(storeRequest).mockRejectedValue(new Error("A arte foi alterada. Aguarde nova aprovação."));
    render(<CommerceOrderProduction order={order} canManage />);
    fireEvent.click(screen.getByRole("button", { name: "Iniciar produção" }));
    fireEvent.change(screen.getByLabelText("Observação"), { target: { value: "Conferido pela equipe" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
    await waitFor(() => expect(screen.getByRole("dialog")).toHaveTextContent("A arte foi alterada."));
    expect(refresh).not.toHaveBeenCalled();
    expect(screen.queryByText(/Produção iniciada/)).not.toBeInTheDocument();
  });
  it("guides the operator to print only after production start succeeds, preserving the selected PDF options", async () => {
    const scroll = vi.fn();
    vi.mocked(storeRequest).mockResolvedValue({ ok: true });
    vi.stubGlobal("matchMedia", vi.fn().mockReturnValue({ matches: true }));
    const view = render(<CommerceOrderProduction order={order} canManage/>);
    const panel = screen.getByRole("region", { name: "Produção e impressão" });
    Object.defineProperty(panel, "scrollIntoView", { configurable: true, value: scroll });
    fireEvent.click(screen.getByLabelText("Incluir linhas de corte no PDF"));
    fireEvent.click(screen.getByLabelText("Incluir ficha do pedido antes das artes"));
    fireEvent.click(screen.getByRole("button", { name: "Iniciar produção" }));
    expect(scroll).not.toHaveBeenCalled(); expect(storeRequest).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Observação"), { target: { value: "Artes e materiais conferidos" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
    await screen.findByText("Produção iniciada. Visualize ou baixe as folhas A4 para imprimir as artes.");
    expect(scroll).toHaveBeenCalledWith({ behavior: "auto", block: "start" });
    const preview = screen.getByRole("link", { name: "Visualizar folhas A4" });
    expect(preview).toHaveFocus();
    expect(preview).toHaveAttribute("href", expect.stringContaining("cutLines=0&orderSheet=1"));
    expect(panel).toHaveAttribute("data-print-guidance", "true");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(storeRequest).toHaveBeenCalledOnce();
    expect(storeRequest).toHaveBeenCalledWith(`/api/commerce/admin/orders/${order.id}`, "POST", { action: "production", note: "Artes e materiais conferidos" });
    view.rerender(<CommerceOrderProduction order={{ ...order, fulfillment_status: "production" }} canManage/>);
    fireEvent.click(screen.getByRole("button", { name: "Confirmar postagem" }));
    fireEvent.click(screen.getByRole("button", { name: "Voltar" }));
    expect(scroll).toHaveBeenCalledOnce();
    expect(storeRequest).toHaveBeenCalledOnce();
  });
  it("does not start production or move to printing when the confirmation is cancelled", () => {
    render(<CommerceOrderProduction order={order} canManage/>);
    fireEvent.click(screen.getByRole("button", { name: "Iniciar produção" }));
    fireEvent.click(screen.getByRole("button", { name: "Voltar" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Produção e impressão" })).not.toHaveAttribute("data-print-guidance");
    expect(storeRequest).not.toHaveBeenCalled();
  });
  it("refreshes the order after the server confirms the carrier posting", async () => {
    vi.mocked(fetch).mockResolvedValue(Response.json({ ok: true, alreadyCompleted: true }));
    render(<CommerceOrderProduction order={{ ...order, fulfillment_status: "production" }} canManage/>);
    fireEvent.click(screen.getByRole("button", { name: "Confirmar postagem" }));
    fireEvent.change(screen.getByLabelText("Observação"), { target: { value: "Postagem conferida" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(fetch).toHaveBeenCalledWith(`/api/commerce/admin/orders/${order.id}`, expect.objectContaining({ method: "POST", body: JSON.stringify({ action: "shipped", note: "Postagem conferida" }) }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  it("opens reconnection outside the native modal, preserving the note without replaying posting", async () => {
    vi.mocked(fetch).mockResolvedValue(Response.json({ provider: "melhor_envio", code: "melhor_envio_oauth_invalid", reconnectRequired: true, error: "Reconecte o Melhor Envio." }, { status: 409 }));
    const reconnect = vi.fn(); window.addEventListener(MELHOR_ENVIO_RECONNECT_EVENT, reconnect);
    try {
      render(<CommerceOrderProduction order={{ ...order, fulfillment_status: "production" }} canManage/>);
      fireEvent.click(screen.getByRole("button", { name: "Confirmar postagem" }));
      fireEvent.change(screen.getByLabelText("Observação"), { target: { value: "Postagem conferida" } });
      fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
      await waitFor(() => expect(reconnect).toHaveBeenCalledOnce());
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      act(() => window.dispatchEvent(new Event(MELHOR_ENVIO_CONNECTED_EVENT)));
      expect(fetch).toHaveBeenCalledOnce(); expect(refresh).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: "Confirmar postagem" }));
      expect(screen.getByLabelText("Observação")).toHaveValue("Postagem conferida");
    } finally { window.removeEventListener(MELHOR_ENVIO_RECONNECT_EVENT, reconnect); }
  });
  it("focuses the production section without inventing a PDF when the order has no artwork", async () => {
    vi.mocked(storeRequest).mockResolvedValue({ ok: true });
    render(<CommerceOrderProduction order={{ ...order, required_artworks: 0, approved_artworks: 0, prepared_artworks: 0 }} canManage/>);
    fireEvent.click(screen.getByRole("button", { name: "Iniciar produção" }));
    fireEvent.change(screen.getByLabelText("Observação"), { target: { value: "Materiais conferidos" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
    await screen.findByText("Produção iniciada. Este pedido não precisa de folhas de arte.");
    expect(screen.getByRole("region", { name: "Produção e impressão" })).toHaveFocus();
    expect(screen.queryByRole("link", { name: "Visualizar folhas A4" })).not.toBeInTheDocument();
  });
  it("shows purchase updates with direct navigation and supports closing with Escape", async () => {
    render(<CommerceOrderAlerts />);
    const button = await screen.findByRole("button", { name: "Alertas da loja: 1 atualização não vista" });
    fireEvent.click(button);
    expect(screen.getByRole("link", { name: /Compra #11111111/ })).toHaveAttribute("href", `/commerce/orders/${order.id}`);
    expect(screen.getByText("Pronto para produção")).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(button).toHaveAttribute("aria-expanded", "false");
  });
  it("hides alerts for tenants without access instead of querying private orders", async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify({ commerce: { read: false } })));
    render(<CommerceOrderAlerts />);
    await waitFor(() => expect(fetch).toHaveBeenCalledOnce());
    expect(screen.queryByRole("button", { name: /Alertas da loja/ })).not.toBeInTheDocument();
  });
  it("marks only the displayed revision as seen and exposes failures without blocking production", async () => {
    vi.mocked(fetch).mockResolvedValue(new Response("{}", { status: 503 }));
    render(<CommerceOrderSeen orderId={order.id} seenThrough={order.activity_at} />);
    await screen.findByText(/Não foi possível marcar este aviso como visto/);
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining(`/${order.id}/seen`), expect.objectContaining({ method: "POST", body: JSON.stringify({ seenThrough: order.activity_at }) }));
  });
  it("keeps production filters and order navigation discoverable", () => {
    render(<CommerceOrdersWorkspace data={workspace} filter="ready" />);
    expect(screen.getByRole("link", { name: "Prontos para produção: 1 pedido" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Abrir pedido" })).toHaveAttribute("href", `/commerce/orders/${order.id}`);
    expect(screen.getByText(/2\/2 artes aprovadas/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Excluir pedido #11111111" })).not.toBeInTheDocument();
  });
  it("offers deletion only when administrative access was granted by the server", () => {
    render(<CommerceOrdersWorkspace data={workspace} filter="ready" canDelete />);
    fireEvent.click(screen.getByRole("button", { name: "Excluir pedido #11111111" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("EXCLUIR 11111111");
    expect(screen.getByRole("button", { name: "Excluir da gestão" })).toBeDisabled();
  });
  it("counts every filter across the full workspace, highlighting actionable queues but not completed orders", () => {
    const summary = { total: 28, unread: 4, payment: 2, preparation: 3, approval: 6, ready: 5, production: 2, shipped: 3, completed: 7, test: 1, cancelled: 2, approvalOverdue: 2 };
    render(<CommerceOrdersWorkspace data={{ ...workspace, summary, total: 28 }} filter="all"/>);
    const nav = screen.getByRole("navigation", { name: "Filtrar pedidos" });
    const links = within(nav).getAllByRole("link");
    expect(links).toHaveLength(11);
    expect(within(nav).getByRole("link", { name: "Todos: 28 pedidos" })).toHaveAttribute("aria-current", "page");
    for (const name of ["Não vistos: 4 pedidos", "Preparar artes: 3 pedidos", "Prontos para produção: 5 pedidos"]) expect(within(nav).getByRole("link", { name })).toHaveAttribute("data-attention", "action");
    expect(within(nav).getByRole("link", { name: "Aguardando aprovação: 6 pedidos" })).toHaveAttribute("data-attention", "overdue");
    expect(within(nav).getByRole("link", { name: "Concluídos: 7 pedidos" })).not.toHaveAttribute("data-attention");
    expect(within(nav).getByRole("link", { name: "Testes: 1 pedido" })).toHaveAttribute("href", "/commerce/orders?filter=test&page=1");
  });
  it("pulses actionable filters once, then restarts only the increasing queue without replacing its focused link", () => {
    const view = render(<CommerceOrdersWorkspace data={workspace} filter="all"/>);
    const nav = screen.getByRole("navigation", { name: "Filtrar pedidos" });
    const unread = within(nav).getByRole("link", { name: "Não vistos: 1 pedido" });
    const badge = () => unread.querySelector('[data-filter-count]')!;
    expect(badge()).toHaveAttribute("data-pulse", "1");
    expect(within(nav).getByRole("link", { name: "Todos: 1 pedido" }).querySelector('[data-filter-count]')).not.toHaveAttribute("data-pulse");
    expect(within(nav).getByRole("link", { name: "Preparar artes: 0 pedidos" }).querySelector('[data-filter-count]')).not.toHaveAttribute("data-pulse");
    fireEvent.animationEnd(badge());
    expect(badge()).not.toHaveAttribute("data-pulse");
    expect(unread.querySelector('[data-attention-ring]')).toBeNull();
    view.rerender(<CommerceOrdersWorkspace data={{ ...workspace }} filter="ready"/>);
    expect(badge()).not.toHaveAttribute("data-pulse");
    unread.focus();
    view.rerender(<CommerceOrdersWorkspace data={{ ...workspace, summary: { ...workspace.summary, unread: 2 } }} filter="ready"/>);
    expect(within(nav).getByRole("link", { name: "Não vistos: 2 pedidos" })).toBe(unread);
    expect(unread).toHaveFocus();
    expect(badge()).toHaveAttribute("data-pulse", "2");
    fireEvent.animationEnd(badge());
    view.rerender(<CommerceOrdersWorkspace data={workspace} filter="all"/>);
    expect(badge()).not.toHaveAttribute("data-pulse");
    view.rerender(<CommerceOrdersWorkspace data={{ ...workspace, summary: { ...workspace.summary, unread: 0 } }} filter="all"/>);
    expect(badge()).not.toHaveAttribute("data-pulse");
    expect(unread).not.toHaveAttribute("data-attention");
  });
  it("replays approval attention for newly overdue orders, not for fresh approvals", () => {
    const summary = { ...workspace.summary, approval: 3, approvalOverdue: 0 };
    const view = render(<CommerceOrdersWorkspace data={{ ...workspace, summary }} filter="approval"/>);
    const filter = screen.getByRole("navigation", { name: "Filtrar pedidos" }).querySelector('a[href*="filter=approval"]')!;
    const badge = () => filter.querySelector('[data-filter-count]')!;
    expect(badge()).not.toHaveAttribute("data-pulse");
    view.rerender(<CommerceOrdersWorkspace data={{ ...workspace, summary: { ...summary, approvalOverdue: 1 } }} filter="approval"/>);
    expect(badge()).toHaveAttribute("data-pulse", "2");
    expect(filter).toHaveAttribute("data-tone", "amber");
    fireEvent.animationEnd(badge());
    view.rerender(<CommerceOrdersWorkspace data={{ ...workspace, summary: { ...summary, approvalOverdue: 2 } }} filter="approval"/>);
    expect(badge()).toHaveAttribute("data-pulse", "3");
  });
  it("refreshes from changed alert summaries without polling again or reacting twice to the same snapshot", () => {
    const listener = vi.spyOn(window, "removeEventListener");
    const view = render(<CommerceOrdersWorkspace data={workspace} filter="all"/>);
    const publish = (detail: unknown) => act(() => { window.dispatchEvent(new CustomEvent(COMMERCE_ORDER_SUMMARY_EVENT, { detail })); });
    publish(workspace.summary); publish(null); publish({ unread: 4 });
    expect(refresh).not.toHaveBeenCalled();
    const updated = { ...workspace.summary, total: 2, unread: 2 };
    publish(updated); publish({ ...updated });
    expect(refresh).toHaveBeenCalledOnce();
    expect(fetch).not.toHaveBeenCalled();
    view.rerender(<CommerceOrdersWorkspace data={{ ...workspace, summary: updated }} filter="all"/>);
    publish(updated);
    expect(refresh).toHaveBeenCalledOnce();
    view.unmount();
    expect(listener).toHaveBeenCalledWith(COMMERCE_ORDER_SUMMARY_EVENT, expect.any(Function));
    publish({ ...updated, unread: 3 });
    expect(refresh).toHaveBeenCalledOnce();
  });
  it("shares only changed counters from the existing alert query, without including buyer details", async () => {
    const summaries: unknown[] = [];
    const receive = (event: Event) => summaries.push((event as CustomEvent).detail);
    window.addEventListener(COMMERCE_ORDER_SUMMARY_EVENT, receive);
    try {
      render(<CommerceOrderAlerts/>);
      await screen.findByRole("button", { name: "Alertas da loja: 1 atualização não vista" });
      expect(summaries).toEqual([workspace.summary]);
      await act(async () => { window.dispatchEvent(new Event("commerce:orders-updated")); });
      expect(summaries).toHaveLength(1);
      vi.mocked(fetch).mockResolvedValueOnce(Response.json({ ...workspace, summary: { ...workspace.summary, unread: 2 } }));
      await act(async () => { window.dispatchEvent(new Event("commerce:orders-updated")); });
      await screen.findByRole("button", { name: "Alertas da loja: 2 atualizações não vistas" });
      expect(summaries).toHaveLength(2);
      expect(summaries[1]).toEqual({ ...workspace.summary, unread: 2 });
      expect(JSON.stringify(summaries)).not.toContain("Cliente teste");
    } finally { window.removeEventListener(COMMERCE_ORDER_SUMMARY_EVENT, receive); }
  });
  it("keeps the exact count accessible while capping floating badge text, without changing the filter label", () => {
    render(<CommerceOrdersWorkspace data={{ ...workspace, summary: { ...workspace.summary, total: 1234, unread: 104 } }} filter="all"/>);
    const nav = screen.getByRole("navigation", { name: "Filtrar pedidos" });
    const all = within(nav).getByRole("link", { name: "Todos: 1234 pedidos" });
    expect(all.querySelector('[data-filter-count]')).toHaveTextContent("99+");
    expect(all).toHaveAttribute("title", "Todos: 1234 pedidos");
    expect(within(all).getByText("Todos")).toBeInTheDocument();
    expect(within(nav).getByRole("link", { name: "Pagamento pendente: 0 pedidos" }).querySelector('[data-filter-count]')).toHaveAttribute("data-empty", "true");
  });
  it("groups each order by customer and exposes artwork progress without adding production actions", () => {
    const view = render(<CommerceOrdersWorkspace data={workspace} filter="ready"/>);
    const card = screen.getByRole("article", { name: "Cliente teste" });
    const progress = within(card).getByRole("progressbar", { name: "Artes aprovadas do pedido #11111111" });
    expect(progress).toHaveAttribute("aria-valuenow", "2");
    expect(progress).toHaveAttribute("aria-valuemax", "2");
    expect(within(card).getByRole("heading", { name: "Cliente teste" })).toBeInTheDocument();
    expect(within(card).getByRole("link", { name: "Abrir pedido" })).toHaveAttribute("href", `/commerce/orders/${order.id}`);
    expect(screen.queryByRole("button", { name: "Iniciar produção" })).not.toBeInTheDocument();
    view.rerender(<CommerceOrdersWorkspace data={{ ...workspace, orders: [{ ...order, required_artworks: 0, approved_artworks: 0, prepared_artworks: 0 }] }} filter="ready"/>);
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Limpar filtro" })).toHaveAttribute("href", "/commerce/orders?filter=all&page=1");
  });
  it("opens the overdue approval contact details without navigating away, with safe phone, WhatsApp and email links", () => {
    const waiting = { ...order, approved_artworks: 1, approval_overdue: true, approval_waiting_since: "2026-12-06T10:00:00Z", customer_phone: "(11) 99999-0000", customer_email: "buyer@example.test" };
    render(<CommerceOrdersWorkspace data={{ ...workspace, orders: [waiting], summary: { ...workspace.summary, approval: 1, ready: 0, approvalOverdue: 1 } }} filter="approval"/>);
    fireEvent.click(screen.getByRole("button", { name: "Contatar cliente do pedido #11111111" }));
    const dialog = screen.getByRole("dialog", { name: "Retomar aprovação · #11111111" });
    expect(within(dialog).getByText("(11) 99999-0000")).toBeInTheDocument();
    expect(within(dialog).getByText("buyer@example.test")).toBeInTheDocument();
    expect(within(dialog).getByRole("link", { name: "Ligar para o cliente" })).toHaveAttribute("href", "tel:+5511999990000");
    expect(within(dialog).getByRole("link", { name: "Abrir WhatsApp" }).getAttribute("href")).toMatch(/^https:\/\/wa\.me\/5511999990000\?text=/);
    expect(within(dialog).getByRole("link", { name: "Enviar e-mail" }).getAttribute("href")).toContain("mailto:buyer%40example.test");
    fireEvent.click(within(dialog).getByRole("button", { name: "Fechar janela" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  it("does not flag fresh approvals or make contact links from invalid data", () => {
    const waiting = { ...order, approved_artworks: 1, approval_overdue: false };
    const view = render(<CommerceOrdersWorkspace data={{ ...workspace, orders: [waiting] }} filter="approval"/>);
    expect(screen.queryByRole("button", { name: /Contatar cliente/ })).not.toBeInTheDocument();
    view.rerender(<CommerceOrdersWorkspace data={{ ...workspace, orders: [{ ...waiting, approval_overdue: true, customer_phone: "javascript:alert(1)", customer_email: "buyer@example.test\nBcc:bad@example.test" }] }} filter="approval"/>);
    fireEvent.click(screen.getByRole("button", { name: /Contatar cliente/ }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).queryByRole("link", { name: "Ligar para o cliente" })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole("link", { name: "Enviar e-mail" })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole("link", { name: "Abrir WhatsApp" })).not.toBeInTheDocument();
    expect(within(dialog).getByRole("link", { name: "Abrir pedido" })).toBeInTheDocument();
  });
});
