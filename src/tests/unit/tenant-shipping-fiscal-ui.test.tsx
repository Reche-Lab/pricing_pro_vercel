import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TenantSettingsForm } from "@/components/settings/TenantSettingsForm";
import type { TenantShippingProfile } from "@/repositories/tenant-settings";
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
describe("tenant sender state registration configuration", () => {
  it("saves the explicit exemption even when its text input is disabled", async () => {
    const fetcher = vi.fn().mockResolvedValue(Response.json({ ok: true }));
    vi.stubGlobal("fetch", fetcher);
    render(<TenantSettingsForm tenant={{ name: "Loja de teste" } as TenantShippingProfile}/>);
    expect(screen.getByLabelText("Empresa isenta de inscrição estadual")).not.toBeChecked();
    fireEvent.click(screen.getByLabelText("Empresa isenta de inscrição estadual"));
    expect(screen.getByLabelText("Inscrição estadual do remetente")).toHaveValue("ISENTO");
    expect(screen.getByLabelText("Inscrição estadual do remetente")).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(fetcher).toHaveBeenCalledOnce());
    expect(JSON.parse(fetcher.mock.calls[0][1].body).companyStateRegister).toBe("ISENTO");
    await screen.findByText("Configuracoes salvas.");
  });
  it("loads the tenant's registration without inferring an exemption from a recipient", () => {
    render(<TenantSettingsForm tenant={{ name: "Loja de teste", company_state_register: "110042490114" } as TenantShippingProfile}/>);
    expect(screen.getByLabelText("Inscrição estadual do remetente")).toHaveValue("110042490114");
    expect(screen.getByLabelText("Empresa isenta de inscrição estadual")).not.toBeChecked();
  });
});
