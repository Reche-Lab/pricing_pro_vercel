import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CommerceHelp, CommerceThemePicker } from "@/components/commerce/CommerceAdminControls";
import { CommerceAdmin } from "@/components/commerce/CommerceAdmin";
import { storeRequest } from "@/components/commerce/store-http";
import { analyticsFixtureReport, analyticsFixtureSettings } from "../fixtures/commerce-analytics";
import { discoverySettings } from "../fixtures/commerce-discovery";
vi.mock("@/components/commerce/store-http", () => ({ storeRequest: vi.fn(), storeMoney: (n: number) => String(n) }));
afterEach(() => { cleanup(); vi.clearAllMocks(); history.replaceState({}, "", "/"); });

describe("commerce configuration controls", () => {
  it("saves the reviewed return policy from the search tab through the authenticated store endpoint", async () => {
    const initial = { store: { tenant_id: "tenant", enabled: false, status: "draft", platform_id: "channel", settings: discoverySettings }, products: [], variants: [], platforms: [{ id: "channel", name: "WhatsApp" }], orders: [], payments: null };
    let saved = discoverySettings;
    vi.mocked(storeRequest).mockImplementation(async (_url, method, body) => {
      if (method === "PUT") { saved = (body as { settings: typeof discoverySettings }).settings; return { ok: true }; }
      return { ...initial, store: { ...initial.store, settings: saved } };
    });
    render(<CommerceAdmin initial={initial as never} tenantName="Ground Shop"/>);
    fireEvent.click(screen.getByRole("button", { name: "Busca e catálogo" }));
    fireEvent.click(await screen.findByLabelText("Divulgar a política desta loja"));
    fireEvent.change(screen.getByLabelText("Política que o cliente vai ler", { selector: "textarea" }), { target: { value: "Fale com a loja para solicitar sua devolução e receber as instruções de envio." } });
    fireEvent.click(screen.getByLabelText(/Revisei o texto/));
    fireEvent.click(screen.getByRole("button", { name: "Salvar loja e política" }));
    await waitFor(() => expect(storeRequest).toHaveBeenCalledWith("/api/commerce/admin", "PUT", expect.objectContaining({ products: [], settings: expect.objectContaining({ returnPolicy: expect.objectContaining({ enabled: true, confirmed: true, mode: "page" }) }) })));
    expect(await screen.findByText("Política salva")).toBeInTheDocument();
  });
  it("honors the dashboard shortcut directly into the analytics tab", async () => {
    history.replaceState({}, "", "/commerce?tab=analytics");
    const initial = { store: { tenant_id: "tenant" }, products: [], variants: [], platforms: [], orders: [], payments: null };
    vi.mocked(storeRequest).mockResolvedValue({ settings: analyticsFixtureSettings, report: analyticsFixtureReport });
    render(<CommerceAdmin initial={initial as never} tenantName="Ground Shop"/>);
    await waitFor(() => expect(screen.getByRole("button", { name: "Métricas e GA4" })).toHaveAttribute("aria-pressed", "true"));
  });
  it("uploads an independent favicon, previews it, then persists both identity fields on save", async () => {
    const initial = { store: { tenant_id: "tenant", settings: { logoUrl: "https://store.test/logo.webp" } }, products: [], variants: [], platforms: [{ id: "channel", name: "WhatsApp" }], orders: [], payments: null };
    vi.mocked(storeRequest).mockResolvedValueOnce({ url: "https://store.test/icon.webp" }).mockResolvedValue(initial);
    render(<CommerceAdmin initial={initial as never} tenantName="Loja teste"/>);
    fireEvent.change(screen.getByLabelText("E-mail de atendimento"), { target: { value: "teste@example.com" } });
    fireEvent.change(screen.getByLabelText("Enviar Ícone do navegador e Google"), { target: { files: [new File(["png"], "icon.png", { type: "image/png" })] } });
    await waitFor(() => expect(screen.getByAltText("Ícone na aba")).toHaveAttribute("src", "https://store.test/icon.webp"));
    expect(storeRequest).toHaveBeenCalledTimes(1);
    expect(storeRequest).toHaveBeenLastCalledWith("/api/commerce/admin/media", "POST", expect.objectContaining({ purpose: "icon" }));
    expect(screen.getByAltText("Prévia: Logo da loja")).toHaveAttribute("src", "https://store.test/logo.webp");
    fireEvent.click(screen.getByRole("button", { name: "Salvar loja e catálogo" }));
    await waitFor(() => expect(storeRequest).toHaveBeenLastCalledWith("/api/commerce/admin", "PUT", expect.objectContaining({ settings: expect.objectContaining({ logoUrl: "https://store.test/logo.webp", faviconUrl: "https://store.test/icon.webp" }) })));
    fireEvent.click(screen.getByRole("button", { name: "Remover Ícone do navegador e Google" }));
    expect(screen.getByAltText("Ícone na aba")).toHaveAttribute("src", "https://store.test/logo.webp");
  });
  it("compares saved environments without saving the store or reusing a stale diagnostic", async () => {
    const initial = { store: { tenant_id: "tenant" }, products: [], variants: [], platforms: [], orders: [], payments: { mp_enabled: true, mp_configured: true, public_key: "APP_USR-production", test_configured: true, test_public_key: "APP_USR-sandbox", transparent_enabled: true } };
    vi.mocked(storeRequest).mockResolvedValue({ environment: "production", checks: [{ key: "orders_read", endpoint: "/v1/orders", outcome: "failed", httpStatus: 403, message: "Consulta recusada." }] });
    render(<CommerceAdmin initial={initial as never} tenantName="Ground Shop"/>);
    fireEvent.click(screen.getByRole("button", { name: "Pagamentos" }));
    fireEvent.click(screen.getByRole("button", { name: "Diagnosticar conexão sem cobrança" }));
    expect(await screen.findByText("HTTP 403")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Teste" }));
    expect(screen.queryByText("HTTP 403")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Diagnosticar conexão sem cobrança" }));
    await waitFor(() => expect(storeRequest).toHaveBeenLastCalledWith("/api/commerce/admin/payments/diagnostics", "POST", { environment: "test" }));
    await screen.findByText("HTTP 403");
    fireEvent.change(screen.getByLabelText("Access Token de teste", { selector: "input" }), { target: { value: "unsaved-token" } });
    expect(screen.getByRole("button", { name: "Diagnosticar conexão sem cobrança" })).toBeDisabled();
    expect(screen.queryByText("HTTP 403")).not.toBeInTheDocument();
    expect(vi.mocked(storeRequest).mock.calls.every(([url]) => url.endsWith("/diagnostics"))).toBe(true);
  });
  it("saves test credentials separately and never exposes the stored private keys", async () => {
    const initial = { store: { tenant_id: "tenant" }, products: [], variants: [], platforms: [], orders: [], payments: { mp_enabled: true, mp_configured: true, public_key: "APP_USR-production", transparent_enabled: true } };
    vi.mocked(storeRequest).mockResolvedValue(initial);
    render(<CommerceAdmin initial={initial as never} tenantName="Ground Shop"/>);
    fireEvent.click(screen.getByRole("button", { name: "Pagamentos" }));
    fireEvent.click(screen.getByRole("button", { name: "Teste" }));
    fireEvent.change(screen.getByLabelText("Public Key de teste", { selector: "input" }), { target: { value: "APP_USR-test" } });
    fireEvent.change(screen.getByLabelText("Access Token de teste", { selector: "input" }), { target: { value: "sandbox-private" } });
    fireEvent.click(screen.getByLabelText(/Confirmo que copiei/));
    fireEvent.click(screen.getByRole("button", { name: "Salvar meios de pagamento" }));
    await waitFor(() => expect(storeRequest).toHaveBeenCalledWith("/api/commerce/admin/payments", "PUT", expect.objectContaining({ paymentEnvironment: "test", publicKey: "APP_USR-production", accessToken: undefined, testPublicKey: "APP_USR-test", testAccessToken: "sandbox-private", testCredentialsConfirmed: true })));
    await waitFor(() => expect(screen.getByLabelText("Access Token de teste", { selector: "input" })).toHaveValue(""));
  });
  it("opens help on focus or touch, closes on Escape and never submits the form", () => {
    const submit = vi.fn();
    render(<form onSubmit={submit}><CommerceHelp label="Canal" text="Usa os preços publicados do canal selecionado." /></form>);
    const button = screen.getByRole("button", { name: "Ajuda: Canal" });
    fireEvent.focus(button);
    expect(screen.getByRole("tooltip")).toHaveTextContent("preços publicados");
    fireEvent.keyDown(button, { key: "Escape" });
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    fireEvent.click(button);
    expect(screen.getByRole("tooltip")).toBeInTheDocument();
    expect(submit).not.toHaveBeenCalled();
  });
  it("selects an explicit theme without submitting and honors disabled fieldsets", () => {
    const change = vi.fn();
    const { rerender } = render(<CommerceThemePicker value="system" onChange={change} />);
    expect(screen.getByRole("button", { name: "Automático" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Escuro" }));
    expect(change).toHaveBeenCalledWith("dark");
    rerender(<fieldset disabled><CommerceThemePicker value="dark" onChange={change} /></fieldset>);
    expect(screen.getByRole("button", { name: "Escuro" })).toBeDisabled();
  });
  it("preserves theme and store fields when saving through the redesigned controls", async () => {
    const initial = { store: null, products: [], variants: [], platforms: [{ id: "channel", name: "WhatsApp" }], orders: [], payments: null };
    vi.mocked(storeRequest).mockResolvedValue(initial);
    render(<CommerceAdmin initial={initial as never} tenantName="Loja teste" />);
    fireEvent.change(screen.getByLabelText("E-mail de atendimento"), { target: { value: "teste@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Escuro" }));
    fireEvent.click(screen.getByRole("button", { name: "Estúdio" }));
    fireEvent.click(screen.getByLabelText(/Ativar movimentos suaves/));
    fireEvent.click(screen.getByRole("button", { name: "Ajuda: Canal de preços" }));
    expect(storeRequest).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Salvar loja e catálogo" }));
    await waitFor(() => expect(storeRequest).toHaveBeenCalledWith("/api/commerce/admin", "PUT", expect.objectContaining({
      platformId: "channel", settings: expect.objectContaining({ name: "Loja teste", theme: "dark", contactEmail: "teste@example.com", experience: { style: "studio", motion: false, backgroundUrl: "" } }),
    })));
    expect(await screen.findByRole("status")).toHaveTextContent("Alterações salvas");
  });
  it("lets an admin restrict card methods and installments without exposing existing credentials", async () => {
    const initial = { store: { tenant_id: "tenant", slug: "ground-shop" }, products: [], variants: [], platforms: [{ id: "channel", name: "WhatsApp" }], orders: [], payments: { mp_enabled: true, mp_configured: true, checkout_settings: { maxInstallments: 4 } } };
    vi.mocked(storeRequest).mockResolvedValue(initial);
    render(<CommerceAdmin initial={initial as never} tenantName="Ground Shop"/>);
    fireEvent.click(screen.getByRole("button", { name: "Pagamentos" }));
    fireEvent.click(screen.getByLabelText("Cartão de débito"));
    fireEvent.change(screen.getByLabelText("Máximo de parcelas"), { target: { value: "6" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar meios de pagamento" }));
    await waitFor(() => expect(storeRequest).toHaveBeenCalledWith("/api/commerce/admin/payments", "PUT", expect.objectContaining({ checkoutSettings: { pix: true, credit: true, debit: false, boleto: true, maxInstallments: 6 }, accessToken: undefined, webhookSecret: undefined })));
  });
  it("shows the URL and records a desired domain without claiming DNS is already active", async () => {
    const initial = { store: { tenant_id: "tenant", slug: "ground-shop" }, urls: { public: "https://panel.test/loja/ground-shop", domains: [], platform: "https://panel.test/loja/ground-shop", webhook: "https://panel.test/api/store/ground-shop/payment-webhook" }, products: [], variants: [], platforms: [], orders: [], payments: null };
    vi.mocked(storeRequest).mockResolvedValue({ domains: [] });
    render(<CommerceAdmin initial={initial as never} tenantName="Ground Shop"/>);
    fireEvent.click(screen.getByRole("button", { name: "Domínio e DNS" }));
    expect(screen.getByRole("link", { name: "https://panel.test/loja/ground-shop" })).toHaveAttribute("href", initial.urls.public);
    fireEvent.change(screen.getByLabelText("Domínio desejado"), { target: { value: "groundshop.com.br" } });
    expect(screen.getByText(/não altera DNS nem comprova sua propriedade/)).toBeInTheDocument();
    await screen.findByText(/Nenhuma solicitação registrada/);
    expect(storeRequest).toHaveBeenCalledTimes(1);
    expect(storeRequest).toHaveBeenCalledWith("/api/commerce/admin/domains");
  });
});
