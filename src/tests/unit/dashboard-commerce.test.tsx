import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DashboardOverview } from "@/components/dashboard/DashboardOverview";
import { dashboardFixture, dashboardStore } from "../fixtures/dashboard";
const state = vi.hoisted(() => ({ mounts: 0 }));
vi.mock("@/components/dashboard/DashboardCommerce", () => ({ DashboardCommerce: ({ store }: { store: typeof dashboardStore }) => { const [instance] = React.useState(() => ++state.mounts); return <section aria-label="Indicadores da loja" data-instance={instance}>{store.name}</section>; } }));
afterEach(() => { cleanup(); state.mounts = 0; });
describe("general dashboard sections", () => {
  it("preserves the pricing workflow and omits commerce entirely without an enabled authorized store", () => {
    render(<DashboardOverview data={dashboardFixture} billing={null}/>);
    expect(screen.queryByRole("region", { name: "Indicadores da loja" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Loja online" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Orçamentos e atendimento" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Últimos orçamentos" })).toHaveAttribute("id", "orcamentos-recentes");
    expect(screen.getByRole("link", { name: /Empresa de eventos/ })).toHaveAttribute("href", `/quotes/${dashboardFixture.recentQuotes[0].id}`);
    expect(screen.getByText("Saúde da operação", { selector: "summary span" }).closest("details")).not.toHaveAttribute("open");
  });
  it("adds a separate commerce area and direct navigation while keeping core metrics distinct", () => {
    render(<DashboardOverview data={dashboardFixture} billing={null} store={dashboardStore}/>);
    expect(screen.getByRole("region", { name: "Indicadores da loja" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Loja online" })).toHaveAttribute("href", "#loja-online");
    expect(screen.getByText("Orçamentos no mês")).toBeInTheDocument();
    expect(screen.queryByText("Taxa de conversão")).not.toBeInTheDocument();
  });
  it("remounts the store report when switching tenant instead of carrying the previous tenant's client state", () => {
    const view = render(<DashboardOverview data={dashboardFixture} billing={null} store={dashboardStore}/>);
    const instance = screen.getByRole("region", { name: "Indicadores da loja" }).getAttribute("data-instance");
    view.rerender(<DashboardOverview data={dashboardFixture} billing={null} store={{ ...dashboardStore, name: "Outra loja", slug: "other-tenant" }}/>);
    expect(screen.getByRole("region", { name: "Indicadores da loja" })).not.toHaveAttribute("data-instance", instance);
    expect(screen.getByRole("region", { name: "Indicadores da loja" })).toHaveTextContent("Outra loja");
  });
});
