import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MelhorEnvioHealthBanner, MelhorEnvioHealthPreferences } from "@/components/shipping/MelhorEnvioHealthBanner";
import { MelhorEnvioReconnectBoundary } from "@/components/shipping/MelhorEnvioReconnectBoundary";
import type { CarrierHealthView } from "@/domain/shipping/connection-health";
import { MELHOR_ENVIO_CONNECTED_EVENT, requestMelhorEnvioReconnect } from "@/lib/melhor-envio/browser-request";
vi.mock("next/link", () => ({ default: ({ children, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => <a {...props}>{children}</a> }));
let health: CarrierHealthView;
const fetcher = vi.fn();
beforeEach(() => {
  health = { configured: true, enabled: true, state: "reconnect_required", checkedAt: new Date().toISOString(), lastSuccessAt: null, accessExpiresAt: null, emailAlerts: false, canManage: true, history: [] };
  fetcher.mockReset().mockImplementation(async () => Response.json({ ok: true, health })); vi.stubGlobal("fetch", fetcher);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
describe("global carrier health alert", () => {
  it("shows a persistent high-contrast alert and opens only one reconnection modal when boundaries coexist", async () => {
    render(<><MelhorEnvioHealthBanner/><MelhorEnvioReconnectBoundary><input aria-label="Pedido atual" defaultValue="Arte em preparação"/></MelhorEnvioReconnectBoundary></>);
    await screen.findByRole("alert");
    fireEvent.click(screen.getByRole("button", { name: "Reconectar Melhor Envio" }));
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(screen.getByLabelText("Pedido atual")).toHaveValue("Arte em preparação");
  });
  it("does not offer authorization to a read-only member", async () => {
    health.canManage = false; render(<MelhorEnvioHealthBanner/>);
    expect(await screen.findByRole("alert")).toHaveTextContent("Peça ao administrador");
    expect(screen.queryByRole("button", { name: "Reconectar Melhor Envio" })).not.toBeInTheDocument();
  });
  it("does not show an expired-authentication alert for a temporary provider outage", async () => {
    health.state = "temporarily_unavailable"; render(<MelhorEnvioHealthBanner/>);
    expect(await screen.findByRole("status")).toHaveTextContent("não é necessário refazer a autorização");
    expect(screen.queryByRole("button", { name: "Reconectar Melhor Envio" })).not.toBeInTheDocument();
  });
  it("keeps healthy connections discreet and verifies after OAuth completion without replaying shipping", async () => {
    render(<MelhorEnvioHealthBanner/>); await screen.findByRole("alert");
    health.state = "connected";
    act(() => window.dispatchEvent(new Event(MELHOR_ENVIO_CONNECTED_EVENT)));
    await screen.findByText("Melhor Envio conectado");
    expect(fetcher).toHaveBeenCalledWith("/api/integrations/melhor-envio/health", expect.objectContaining({ method: "POST", body: JSON.stringify({ action: "check" }) }));
    expect(fetcher.mock.calls.every(([url]) => String(url).endsWith("/health"))).toBe(true);
  });
  it("shows no alert when the tenant has no enabled integration", async () => {
    health.configured = false; render(<MelhorEnvioHealthBanner/>);
    await waitFor(() => expect(fetcher).toHaveBeenCalledOnce()); expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
  it("persists optional administrator email alerts", async () => {
    render(<MelhorEnvioHealthPreferences/>);
    const checkbox = await screen.findByRole("checkbox"); expect(checkbox).not.toBeChecked(); fireEvent.click(checkbox);
    await waitFor(() => expect(fetcher).toHaveBeenCalledWith("/api/integrations/melhor-envio/health", expect.objectContaining({ method: "POST", body: JSON.stringify({ action: "preferences", emailAlerts: true }) })));
  });
  it("handles a manual reconnect request without duplicating dialogs", async () => {
    render(<MelhorEnvioHealthBanner/>); await screen.findByRole("alert");
    act(() => { requestMelhorEnvioReconnect(); requestMelhorEnvioReconnect(); });
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
  });
});
