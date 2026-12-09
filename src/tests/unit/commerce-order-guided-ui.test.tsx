import React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CommerceOrderWorkflow } from "@/components/commerce/CommerceOrderWorkflow";
import { storeRequest } from "@/components/commerce/store-http";
import type { OrderOlistProgress } from "@/domain/commerce/order-progress";
import type { OrderWorkspaceItem } from "@/domain/commerce/order-workflow";
import type { CommerceOlistJob } from "@/domain/commerce/olist";
import { OLIST_CONNECTED_EVENT } from "@/lib/olist/browser-request";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/components/commerce/store-http", async original => ({ ...await original<object>(), storeRequest: vi.fn() }));
vi.mock("@/components/olist/OlistReconnectBoundary", () => ({ OlistReconnectBoundary: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock("@/components/shipping/MelhorEnvioReconnectBoundary", () => ({ MelhorEnvioReconnectBoundary: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
const order = { id: "00000000-0000-4000-8000-000000000001", customer_name: "Cliente teste", payment_status: "paid", payment_environment: "production", fulfillment_status: "production", provider: "manual", required_artworks: 1, prepared_artworks: 1, approved_artworks: 1, total_cents: 15000, item_count: 2 } as OrderWorkspaceItem;
const initial: OrderOlistProgress = { configured: true, enabled: true, autoInvoice: true, autoDispatch: true,
  job: { status: "waiting", customer_id: "11", sales_order_id: "22", production_completed_at: null, invoice_status: null } as CommerceOlistJob };
const shipping = { shipping: null, readiness: { eligible: true, reason: null }, contracted: { name: "SEDEX", priceCents: 2500 }, fiscal: { invoiceKey: null, senderStateRegister: null, productionReady: true, productionSource: "olist" }, notifications: { pending: 0, failed: 0 } };
function show(options: { fact?: OrderWorkspaceItem; olist?: OrderOlistProgress; melhorEnvio?: boolean; pickup?: boolean; canManage?: boolean; history?: React.ReactNode; deliveryAdjustment?: React.ReactNode } = {}) {
  return render(<CommerceOrderWorkflow order={options.fact ?? order} initialOlist={options.olist ?? initial} melhorEnvio={options.melhorEnvio ?? false} pickup={options.pickup ?? false} canManage={options.canManage ?? true} shippingBlockedReason={null} history={options.history} deliveryAdjustment={options.deliveryAdjustment} summary={<h2>Resumo da compra</h2>}><section><h2>Itens e artes</h2></section></CommerceOrderWorkflow>);
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(storeRequest).mockResolvedValue(initial);
  vi.stubGlobal("fetch", vi.fn(async () => Response.json(shipping)));
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value: function() { this.setAttribute("open", ""); } });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("unified staff order journey", () => {
  it("refreshes shipping prerequisites when fiscal authorization and dispatch finish, without replaying operations", async () => {
    const pending = { ...initial, job: { ...initial.job!, production_completed_at: "now", invoice_id: "33", invoice_status: 4, status: "pending" as const } };
    vi.mocked(storeRequest).mockResolvedValue(pending);
    vi.mocked(fetch).mockImplementation(async () => Response.json({ ...shipping, readiness: { eligible: false, reason: "Aguarde a NF-e." } }));
    show({ olist: pending, melhorEnvio: true });
    await screen.findByText("Aguarde a NF-e.");
    vi.mocked(storeRequest).mockResolvedValue({ ...pending, job: { ...pending.job, invoice_status: 6, expedition_id: "44", status: "done" } });
    vi.mocked(fetch).mockImplementation(async () => Response.json(shipping));
    fireEvent(window, new Event(OLIST_CONNECTED_EVENT));
    expect(await screen.findByRole("button", { name: "Revisar envio" })).toBeEnabled();
    expect(vi.mocked(fetch).mock.calls.length).toBeGreaterThan(1);
    expect(vi.mocked(fetch).mock.calls.every(([, input]) => input?.method !== "POST")).toBe(true);
  });
  it("offers early invoicing at the top while artwork approval and production are still pending", async () => {
    show({ fact: { ...order, fulfillment_status: "received", prepared_artworks: 0, approved_artworks: 0 } });
    const band = screen.getByRole("region", { name: "Andamento e próxima ação do pedido" });
    fireEvent.click(await within(band).findByRole("button", { name: "Emitir NF-e antecipada" }));
    const modal = screen.getByRole("dialog", { name: "Antecipar emissão da nota fiscal" });
    expect(within(modal).getByText(/Aprovação das artes e produção continuarão/)).toBeVisible();
    expect(within(modal).getByRole("button", { name: "Confirmar emissão antecipada" })).toBeDisabled();
    expect(within(band).getByRole("heading", { name: "Vamos conferir as artes" })).toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalled();
  });
  it("places the production completion action in the guidance band, preserving its fiscal confirmation", async () => {
    vi.mocked(fetch).mockResolvedValue(Response.json({ error: "Confira a embalagem." }, { status: 409 }));
    show();
    const band = screen.getByRole("region", { name: "Andamento e próxima ação do pedido" });
    const action = await within(band).findByRole("button", { name: "Concluir produção e liberar NF-e" });
    expect(screen.queryByRole("button", { name: "Concluir produção" })).not.toBeInTheDocument();
    fireEvent.click(action);
    const modal = screen.getByRole("dialog", { name: "Concluir produção e liberar faturamento" });
    expect(within(modal).getByRole("button", { name: "Confirmar" })).toBeDisabled();
    expect(fetch).not.toHaveBeenCalled();
    fireEvent.change(within(modal).getByLabelText("Observação"), { target: { value: "Produtos e caixa conferidos" } });
    fireEvent.submit(within(modal).getByLabelText("Observação").closest("form")!);
    expect(await within(modal).findByRole("alert")).toHaveTextContent("Confira a embalagem");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("shows only the current production action and keeps ERP details collapsed", async () => {
    show({ fact: { ...order, fulfillment_status: "received" } });
    const band = screen.getByRole("region", { name: "Andamento e próxima ação do pedido" });
    expect(within(band).getByRole("button", { name: "Iniciar produção" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Conferir e retomar" })).not.toBeInTheDocument();
    expect((await screen.findByText("Integrações e detalhes · Olist")).closest("details")).not.toHaveAttribute("open");
    expect(screen.getByRole("link", { name: "Baixar PDF de produção" })).toBeInTheDocument();
  });
  it("takes the top production action back to its printing section after confirmation", async () => {
    show({ fact: { ...order, fulfillment_status: "received" } });
    const band = screen.getByRole("region", { name: "Andamento e próxima ação do pedido" });
    const print = screen.getByRole("region", { name: "Produção e impressão" }), scroll = vi.fn();
    Object.defineProperty(print, "scrollIntoView", { configurable: true, value: scroll });
    fireEvent.click(within(band).getByRole("button", { name: "Iniciar produção" }));
    expect(scroll).not.toHaveBeenCalled();
    const modal = screen.getByRole("dialog", { name: "Iniciar produção" });
    fireEvent.change(within(modal).getByLabelText("Observação"), { target: { value: "Iniciar lote aprovado" } });
    fireEvent.click(within(modal).getByRole("button", { name: "Confirmar" }));
    await screen.findByText("Produção iniciada. Visualize ou baixe as folhas A4 para imprimir as artes.");
    expect(scroll).toHaveBeenCalledOnce();
    expect(within(print).getByRole("link", { name: "Visualizar folhas A4" })).toHaveFocus();
    expect(within(print).getByRole("link", { name: "Baixar PDF de produção" })).toBeInTheDocument();
  });

  it("waits without offering another invoice while fiscal authorization is pending", async () => {
    const pending = { ...initial, job: { ...initial.job!, status: "pending" as const, production_completed_at: "now", invoice_id: "33", authorization_requested_at: "now" } };
    vi.mocked(storeRequest).mockResolvedValue(pending);
    show({ olist: pending });
    await screen.findByText("Integrações e detalhes · Olist");
    expect(screen.getByRole("heading", { name: "Aguardando autorização da NF-e" })).toBeInTheDocument();
    const band = screen.getByRole("region", { name: "Andamento e próxima ação do pedido" });
    expect(within(band).queryByRole("button")).not.toBeInTheDocument();
    expect(within(band).getByRole("status")).toHaveTextContent("Aguardando confirmação");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("uses the shared production confirmation and does not render a second completion checkbox", async () => {
    const authorized = { ...initial, job: { ...initial.job!, production_completed_at: "now", invoice_id: "33", invoice_status: 6, expedition_id: "44" } };
    vi.mocked(storeRequest).mockResolvedValue(authorized);
    show({ olist: authorized, melhorEnvio: true });
    const band = screen.getByRole("region", { name: "Andamento e próxima ação do pedido" });
    expect(await within(band).findByRole("button", { name: "Revisar envio" })).toBeEnabled();
    expect(screen.queryByRole("checkbox", { name: /A produção está concluída/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("Documento fiscal e produção"));
    expect(screen.getByText(/Confirmação reaproveitada para o envio/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Pagar etiqueta" })).not.toBeInTheDocument();
  });

  it("requires a separate confirmation before buying a label, never charging again for the customer order", async () => {
    const authorized = { ...initial, job: { ...initial.job!, production_completed_at: "now", invoice_status: 6, expedition_id: "44" } };
    vi.mocked(storeRequest).mockResolvedValue(authorized);
    vi.mocked(fetch).mockResolvedValue(Response.json({ ...shipping, shipping: { id: "s", status: "cart", purchase_cents: 2500, parcels: [] } }));
    show({ olist: authorized, melhorEnvio: true });
    fireEvent.click(await screen.findByRole("button", { name: "Comprar etiqueta de envio" }));
    const modal = screen.getByRole("dialog", { name: "Confirmar cobrança da etiqueta" });
    expect(within(modal).getByText(/compra real/)).toBeInTheDocument();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(vi.mocked(fetch).mock.calls[0][1]).not.toHaveProperty("method", "POST");
  });

  it("offers a read-only retry instead of a permanently loading banner when shipping cannot be loaded", async () => {
    const authorized = { ...initial, job: { ...initial.job!, production_completed_at: "now", invoice_status: 6, expedition_id: "44" } };
    vi.mocked(storeRequest).mockResolvedValue(authorized);
    vi.mocked(fetch).mockRejectedValue(new TypeError("Offline"));
    show({ olist: authorized, melhorEnvio: true });
    expect(await screen.findByRole("heading", { name: "Não foi possível consultar o envio" })).toBeInTheDocument();
    const retry = screen.getByRole("button", { name: "Consultar envio novamente" });
    vi.mocked(fetch).mockResolvedValue(Response.json(shipping));
    fireEvent.click(retry);
    expect(await screen.findByRole("button", { name: "Revisar envio" })).toBeInTheDocument();
    expect(vi.mocked(fetch).mock.calls.every(([, input]) => input?.method !== "POST")).toBe(true);
  });

  it("keeps operations unavailable for a reader, and does not require ERP for manual pickup", async () => {
    show({ canManage: false });
    await waitFor(() => expect(storeRequest).toHaveBeenCalled());
    expect(screen.queryByRole("button", { name: /Concluir produção/ })).not.toBeInTheDocument();
    cleanup(); vi.mocked(storeRequest).mockClear();
    show({ olist: { ...initial, configured: false, enabled: false, job: null }, pickup: true });
    expect(screen.getByRole("button", { name: "Confirmar retirada" })).toBeInTheDocument();
    expect(screen.queryByText("Integrações e detalhes · Olist")).not.toBeInTheDocument();
    expect(storeRequest).not.toHaveBeenCalled();
  });

  it("offers resume rather than another OAuth loop after reconnection, without resubmitting anything", async () => {
    const blocked = { ...initial, job: { ...initial.job!, status: "blocked" as const, error_code: "olist_oauth_invalid", debug_id: "last-attempt", last_error: "Reconecte o Olist." } };
    vi.mocked(storeRequest).mockResolvedValue(blocked);
    show({ olist: blocked });
    const band = screen.getByRole("region", { name: "Andamento e próxima ação do pedido" });
    expect(await within(band).findByRole("button", { name: "Reconectar Olist" })).toBeInTheDocument();
    fireEvent(window, new Event(OLIST_CONNECTED_EVENT));
    expect(await within(band).findByRole("button", { name: "Conferir e retomar" })).toBeInTheDocument();
    expect(within(band).getByRole("heading", { name: "Conexão restabelecida" })).toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalled();
    expect(blocked.job.error_code).toBe("olist_oauth_invalid");
  });

  it("provides section shortcuts, an accessible progress indicator and a distinct financial summary", async () => {
    show({ history: <details><summary>Histórico do pedido</summary><p>Compra recebida</p></details> });
    await screen.findByText("Integrações e detalhes · Olist");
    const navigation = screen.getByRole("navigation", { name: "Áreas do pedido" });
    for (const link of within(navigation).getAllByRole("link")) {
      expect(document.getElementById(link.getAttribute("href")!.slice(1))).not.toBeNull();
    }
    const progress = screen.getByRole("progressbar", { name: "Progresso do pedido" });
    expect(progress).toHaveAttribute("aria-valuenow","2"); expect(progress).toHaveAttribute("aria-valuemax","6");
    expect(screen.getByRole("complementary", { name: "Resumo financeiro e dados do cliente" })).toHaveAttribute("id","pedido-resumo");
    const stages = screen.getByRole("list", { name: "Etapas do pedido" });
    expect(within(stages).getByRole("link",{ name: /Pagamento/ })).toHaveAttribute("href","#pedido-resumo");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("orders item/artwork preparation before printing and keeps history independently collapsible", async () => {
    show({ history: <details><summary>Histórico do pedido</summary><p>Atualização registrada</p></details> });
    await screen.findByText("Integrações e detalhes · Olist");
    const arts = document.getElementById("pedido-artes")!, production = document.getElementById("pedido-producao")!;
    expect(arts.compareDocumentPosition(production) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(document.getElementById("pedido-historico")).toHaveTextContent("Histórico do pedido");
    expect(screen.getByText("Atualização registrada")).not.toBeVisible();
    fireEvent.click(screen.getByText("Histórico do pedido")); expect(screen.getByText("Atualização registrada")).toBeVisible();
    const erp = screen.getByText("Integrações e detalhes · Olist").closest("details")!;
    expect(erp).not.toHaveAttribute("open");
    fireEvent.click(within(screen.getByRole("navigation", { name: "Áreas do pedido" })).getByRole("link", { name: "Olist e fiscal" }));
    expect(erp).toHaveAttribute("open");
    expect(vi.mocked(storeRequest).mock.calls.some(([,method]) => method === "POST")).toBe(false);
  });

  it("keeps optional sections out of the navigation when there is no ERP or carrier integration", () => {
    show({ olist: { ...initial, configured: false, enabled: false, job: null }, pickup: true, canManage: false });
    const navigation = screen.getByRole("navigation", { name: "Áreas do pedido" });
    expect(within(navigation).queryByRole("link", { name: "Olist e fiscal" })).not.toBeInTheDocument();
    expect(within(navigation).queryByRole("link", { name: "Envio" })).not.toBeInTheDocument();
    expect(within(navigation).queryByRole("link", { name: "Histórico" })).not.toBeInTheDocument();
    expect(storeRequest).not.toHaveBeenCalled(); expect(fetch).not.toHaveBeenCalled();
  });

  it("makes a delivery adjustment discoverable even when the order originally had no carrier", async () => {
    show({ deliveryAdjustment: <section>Entrega adicional</section> });
    await screen.findByText("Integrações e detalhes · Olist");
    expect(within(screen.getByRole("navigation", { name: "Áreas do pedido" })).getByRole("link", { name: "Envio" })).toHaveAttribute("href","#pedido-envio");
    expect(document.getElementById("pedido-envio")).toHaveTextContent("Entrega adicional");
    expect(screen.queryByRole("region", { name: "Envio do pedido" })).not.toBeInTheDocument(); expect(fetch).not.toHaveBeenCalled();
  });
});
