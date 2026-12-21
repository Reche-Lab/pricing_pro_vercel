import React, { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ProductionPrintExtras } from "@/components/quotes/ProductionPrintExtras";
import { ProductionPdfActions } from "@/components/quotes/ProductionPdfActions";
import { emptyPrintExtras } from "@/domain/artwork/print-extras";
vi.mock("@/components/commerce/StoreProductMockup", () => ({ StoreProductMockup: () => <div>Produto simulado</div> }));
vi.mock("@/components/quotes/ArtworkCropEditor", () => ({ ArtworkCropEditor: ({ onPrepare, onSaved, saveLabel, imageUrl }: { onPrepare: (frame: unknown) => Promise<void>; onSaved: () => void; saveLabel: string; imageUrl: string }) => <><span data-testid="crop-source" data-image-url={imageUrl}/><button onClick={async () => { await onPrepare({ scale: 1.5, offsetX: .2, offsetY: 0, rotationDegrees: 0 }); onSaved(); }}>{saveLabel}</button></> }));
const geometry = { shape: "circle", widthMm: 35, heightMm: 35, cornerStyle: "sharp", cornerRadiusMm: 0, rotationDegrees: 0, allowPrintRotation: true };
const context = {
  sources: [{ id: "line:front", revision: "current", label: "Botton · Campanha", quantity: 10, imageUrl: "/original", preparedUrl: "/prepared" }],
  products: [{ id: "11111111-1111-4111-8111-111111111111", name: "Botton", geometry, margins: { bleedMm: 2, safeMarginMm: 2 } }, { id: "22222222-2222-4222-8222-222222222222", name: "Chaveiro duas faces", geometry, margins: { bleedMm: 2, safeMarginMm: 2 }, doubleSided: true }],
};
const fetchMock = vi.fn();
function Harness() {
  const [value, setValue] = useState(emptyPrintExtras);
  return <><ProductionPrintExtras contextUrl="/context" value={value} onChange={setValue}/><output data-testid="extras">{JSON.stringify(value)}</output></>;
}
async function open() {
  const summary = screen.getByText("Reservas e brindes na impressão").closest("summary")!;
  const details = summary.parentElement as HTMLDetailsElement; details.open = true; fireEvent(details, new Event("toggle"));
  await screen.findByRole("spinbutton", { name: /Cópias extras/ });
}
beforeEach(() => { fetchMock.mockReset().mockResolvedValue({ ok: true, json: async () => context }); vi.stubGlobal("fetch", fetchMock); });
describe("print extras editor", () => {
  it("defaults to shared sheets and toggles separation without losing selected extras", async () => {
    render(<Harness/>); await open();
    const checkbox = screen.getByRole("checkbox", { name: "Imprimir reservas e brindes em folhas separadas" });
    expect(checkbox).not.toBeChecked();
    fireEvent.change(screen.getByRole("spinbutton", { name: /Cópias extras/ }), { target: { value: "3" } });
    fireEvent.click(screen.getByRole("button", { name: "Adicionar brinde" }));
    const selected = JSON.parse(screen.getByTestId("extras").textContent!);
    fireEvent.click(checkbox);
    expect(checkbox).toBeChecked();
    expect(JSON.parse(screen.getByTestId("extras").textContent!)).toEqual({ ...selected, separateSheets: true });
    expect(screen.getByText("4 impressões extras neste PDF")).toBeTruthy();
    fireEvent.click(checkbox);
    expect(JSON.parse(screen.getByTestId("extras").textContent!)).toEqual(selected);
  });
  it("loads only when opened and keeps purchased counts separate from reserves", async () => {
    render(<Harness/>); expect(fetchMock).not.toHaveBeenCalled(); await open();
    fireEvent.change(screen.getByRole("spinbutton", { name: /Cópias extras/ }), { target: { value: "3" } });
    expect(JSON.parse(screen.getByTestId("extras").textContent!)).toMatchObject({ reserves: [{ sourceId: "line:front", quantity: 3 }] });
    expect(screen.getByText("Compra: 10 impressões")).toBeTruthy();
    expect(screen.getByText("3 impressões extras neste PDF")).toBeTruthy();
  });
  it("supports double-sided gifts and independent framing, resets frames when the product changes", async () => {
    render(<Harness/>); await open(); fireEvent.click(screen.getByRole("button", { name: "Adicionar brinde" }));
    const article = screen.getByRole("article", { name: "Brinde 1" });
    fireEvent.change(within(article).getByRole("combobox", { name: "Produto" }), { target: { value: context.products[1].id } });
    expect(within(article).getAllByRole("button", { name: "Ajustar imagem ao brinde" })).toHaveLength(2);
    fireEvent.change(screen.getByRole("spinbutton", { name: "Quantidade do brinde 1" }), { target: { value: "4" } });
    expect(screen.getByText("8 impressões extras neste PDF")).toBeTruthy();
    expect([...article.querySelectorAll("svg image")].map(image => image.getAttribute("href"))).toEqual(["/prepared", "/prepared"]);
    fireEvent.click(within(article).getAllByRole("button", { name: "Ajustar imagem ao brinde" })[1]);
    expect(screen.getByTestId("crop-source")).toHaveAttribute("data-image-url", "/prepared");
    fireEvent.click(screen.getByRole("button", { name: "Aplicar ao brinde" }));
    await waitFor(() => expect(JSON.parse(screen.getByTestId("extras").textContent!).gifts[0].back.frame.scale).toBe(1.5));
    expect(JSON.parse(screen.getByTestId("extras").textContent!).gifts[0].front.frame.scale).toBe(1);
    fireEvent.change(within(article).getByRole("combobox", { name: "Produto" }), { target: { value: context.products[0].id } });
    expect(JSON.parse(screen.getByTestId("extras").textContent!).gifts[0].back).toBeUndefined();
    fireEvent.click(screen.getByRole("button", { name: "Remover brinde 1" })); expect(screen.queryByRole("article")).toBeNull();
  });
  it("shows invalid quantities and exposes safe retries without silently discarding choices", async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, json: async () => ({ error: "Arte atualizada" }) });
    render(<Harness/>); const details = screen.getByText("Reservas e brindes na impressão").closest("details")!; details.open = true; fireEvent(details, new Event("toggle"));
    await screen.findByText("Arte atualizada"); fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
    fireEvent.change(await screen.findByRole("spinbutton", { name: /Cópias extras/ }), { target: { value: "501" } });
    expect(screen.getByRole("alert").textContent).toMatch(/500/);
    fireEvent.click(screen.getByRole("button", { name: "Remover extras" })); expect(JSON.parse(screen.getByTestId("extras").textContent!)).toEqual(emptyPrintExtras());
  });
  it("never falls back to downloading a plain GET when extras are present or invalid", () => {
    render(<ProductionPdfActions url="/pdf?pdf=1" extras={{ reserves: [{ sourceId: "line:front", revision: "current", quantity: 2 }], gifts: [] }} disabled onBusyChange={vi.fn()}/>);
    expect(screen.queryByRole("link")).toBeNull(); expect(screen.getByRole("button", { name: "Baixar PDF de produção" })).toBeDisabled();
  });
});
