import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { CommerceAnalytics } from "@/components/commerce/CommerceAnalytics";
import { storeRequest } from "@/components/commerce/store-http";
import { analyticsFixtureReport as report, analyticsFixtureSettings as settings } from "../fixtures/commerce-analytics";
import { emptyEngagementReport } from "@/domain/commerce/engagement";
vi.mock("@/components/commerce/store-http", () => ({ storeRequest: vi.fn(), storeMoney: (cents: number) => `R$ ${(cents / 100).toFixed(2)}` }));
afterEach(() => { cleanup(); vi.resetAllMocks(); vi.useRealTimers(); });

describe("store analytics dashboard", () => {
  it("uses eligible conversion counts instead of all retained financial receipts", async () => {
    vi.mocked(storeRequest).mockResolvedValue({ settings, report: { ...report, summary: { ...report.summary, conversions: 5, conversionOrders: 20 } } });
    render(<CommerceAnalytics/>);
    const heading = await screen.findByRole("heading", { name: "Conversões de compra" });
    expect(within(heading.closest("article")!).getByText("5")).toBeInTheDocument();
    expect(screen.getByText("25%")).toBeInTheDocument();
    expect(screen.getByText("5 de 20 pedidos criados · não é taxa por visita")).toBeInTheDocument();
    expect(screen.getByText("9 pedidos pagos · inclui frete")).toBeInTheDocument();
  });
  it("embeds commerce business and activity metrics in the general dashboard without duplicating configuration forms", async () => {
    const engagement = emptyEngagementReport(); engagement.summary = { ...engagement.summary, studioOpens: 25, productViews: 150, priceSimulations: 36, shippingRequests: 9 };
    vi.mocked(storeRequest).mockResolvedValue({ settings, report: { ...report, engagement } });
    render(<CommerceAnalytics embedded/>); await screen.findByText("R$ 1234.50");
    expect(screen.getByLabelText("Atividade da loja")).toHaveTextContent("Acessos ao estúdio25");
    expect(screen.getByText("Pedidos criados", { selector: "dt" })).toBeInTheDocument(); expect(screen.getByText("Carrinhos com itens")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Configurar métricas da loja" })).toHaveAttribute("href", "/commerce?tab=analytics");
    expect(screen.queryByRole("button", { name: "Configurar métricas" })).not.toBeInTheDocument();
    expect(screen.queryByRole("form")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Interesse na loja" }));
    expect(screen.getByText("Produtos que mais despertaram interesse")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "7 dias" })); await waitFor(() => expect(storeRequest).toHaveBeenLastCalledWith("/api/commerce/admin/analytics?days=7&environment=production"));
  });
  it("refreshes the embedded report on focus or order updates without a polling interval, and cleans up listeners", async () => {
    vi.mocked(storeRequest).mockResolvedValue({ settings, report });
    const view = render(<CommerceAnalytics embedded/>); await screen.findByText("R$ 1234.50"); vi.useFakeTimers();
    await act(async () => { window.dispatchEvent(new Event("focus")); window.dispatchEvent(new Event("commerce:orders-updated")); await vi.advanceTimersByTimeAsync(600); });
    expect(storeRequest).toHaveBeenCalledTimes(2);
    await act(async () => { await vi.advanceTimersByTimeAsync(120000); }); expect(storeRequest).toHaveBeenCalledTimes(2);
    view.unmount(); await act(async () => { window.dispatchEvent(new Event("focus")); await vi.advanceTimersByTimeAsync(600); }); expect(storeRequest).toHaveBeenCalledTimes(2);
  });
  it("enables internal aggregates without activating Google or requiring its measurement ID", async () => {
    vi.mocked(storeRequest).mockImplementation(async (_url, method, body) => method === "PUT" ? { settings: body } : { settings, report });
    render(<CommerceAnalytics/>); await screen.findByText("R$ 1234.50");
    fireEvent.click(screen.getByRole("button", { name: "Configurar métricas" }));
    fireEvent.click(screen.getByLabelText("Ativar estatísticas internas agregadas"));
    fireEvent.click(screen.getByLabelText(/Revisei a política de privacidade/));
    fireEvent.click(screen.getByRole("button", { name: "Salvar métricas" }));
    await waitFor(() => expect(storeRequest).toHaveBeenCalledWith("/api/commerce/admin/analytics", "PUT", expect.objectContaining({ enabled: false, internalEnabled: true, privacyReviewed: true, measurementId: "" })));
  });
  it("distinguishes paid revenue, pending orders, saved quotes and guest drafts without pretending to be GA4", async () => {
    vi.mocked(storeRequest).mockResolvedValue({ settings, report });
    render(<CommerceAnalytics/>);
    expect(await screen.findByText("R$ 1234.50")).toBeInTheDocument();
    expect(screen.getByText("Rascunhos de orçamento sem login")).toBeInTheDocument();
    expect(screen.getByText(/Fonte deste painel: banco da loja/)).toBeInTheDocument();
    expect(screen.queryByText("Taxa de conversão")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "7 dias" }));
    await waitFor(() => expect(storeRequest).toHaveBeenLastCalledWith("/api/commerce/admin/analytics?days=7&environment=production"));
    fireEvent.change(screen.getByLabelText("Ambiente"), { target: { value: "test" } });
    await waitFor(() => expect(storeRequest).toHaveBeenLastCalledWith("/api/commerce/admin/analytics?days=7&environment=test"));
  });
  it("saves only analytics settings and never publishes the store or sends a Google request", async () => {
    vi.mocked(storeRequest).mockImplementation(async (url, method, body) => method === "PUT" ? { settings: body } : { settings, report });
    render(<CommerceAnalytics/>); await screen.findByText("R$ 1234.50");
    fireEvent.click(screen.getByRole("button", { name: "Configurar métricas" }));
    fireEvent.change(screen.getByLabelText("ID de medição GA4"), { target: { value: "G-ABC1234567" } });
    fireEvent.click(screen.getByLabelText("Ativar métricas opcionais do Google Analytics"));
    fireEvent.click(screen.getByRole("button", { name: "Salvar métricas" }));
    await waitFor(() => expect(storeRequest).toHaveBeenCalledWith("/api/commerce/admin/analytics", "PUT", expect.objectContaining({ measurementId: "G-ABC1234567", enabled: true })));
    expect(document.querySelector("script[data-commerce-ga4]")).toBeNull();
    expect(vi.mocked(storeRequest).mock.calls.every(([url]) => url.startsWith("/api/commerce/admin/analytics"))).toBe(true);
  });
  it("shows a retryable failure instead of zeros when the report fails", async () => {
    vi.mocked(storeRequest).mockRejectedValue(new Error("Aplique a migration 0081_commerce_analytics.sql"));
    render(<CommerceAnalytics/>);
    expect(await screen.findByRole("alert")).toHaveTextContent("0081");
    expect(screen.queryByText("Recebido em pedidos")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Atualizar" }));
    await waitFor(() => expect(storeRequest).toHaveBeenCalledTimes(2));
  });
});
