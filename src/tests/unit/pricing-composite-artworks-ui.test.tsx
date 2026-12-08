import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { PricingCalculator } from "@/components/pricing/PricingCalculator";
const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/components/quotes/OlistQuoteActions", () => ({ OlistQuoteActions: () => null }));
vi.mock("@/components/olist/OlistReconnectBoundary", () => ({ OlistReconnectBoundary: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("@/components/shipping/MelhorEnvioReconnectBoundary", () => ({ MelhorEnvioReconnectBoundary: ({ children }: { children: React.ReactNode }) => children }));
const id = "00000000-0000-4000-8000-000000000001";
const variant = { id, productName: "Botton", variantName: "2,5 cm", unitCost: 1, unitWeightKg: .01, curve: { mode: "step" as const, points: [{ quantity: 1, unitPrice: 5 }, { quantity: 10, unitPrice: 3 }] } };
function show() { return render(<PricingCalculator variants={[variant]} platforms={{ [id]: { name: "Direto", commissionRate: 0, fixedFee: 0, sellerShippingCost: 0, sellerShippingThreshold: 0 } }} />); }
beforeEach(() => { vi.clearAllMocks(); vi.stubGlobal("React", React); vi.spyOn(console, "error").mockImplementation(() => {}); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
describe("pricing tray original artwork uploads", () => {
  it("waits for file reading before adding an item and reports a failed read", async () => {
    const readers: FileReader[] = [];
    vi.spyOn(FileReader.prototype, "readAsDataURL").mockImplementation(function(this: FileReader) { readers.push(this); });
    show();
    const add = screen.getByRole("button", { name: "Adicionar ao orçamento" });
    fireEvent.change(screen.getByLabelText("Arquivo da arte"), { target: { files: [new File(["abc"], "arte.png", { type: "image/png" })] } });
    expect(add).toBeDisabled();
    readers[0].dispatchEvent(new ProgressEvent("error"));
    await waitFor(() => expect(add).toBeEnabled());
    expect(screen.getByText(/Não foi possível ler a arte/)).toBeInTheDocument();
  });
  it("sends two original files on two ten-unit lots of the same product, showing server errors without clearing the tray", async () => {
    const fetcher = vi.fn().mockResolvedValue(Response.json({ error: "Falha ao salvar as artes", debugId: "ref-artes" }, { status: 500 }));
    vi.stubGlobal("fetch", fetcher);
    const close = vi.fn(); vi.spyOn(window, "open").mockReturnValue({ location: { href: "" }, close } as unknown as Window);
    show();
    fireEvent.change(screen.getAllByLabelText("Quantidade")[0], { target: { value: "10" } });
    for (const name of ["primeira.png", "segunda.png"]) {
      fireEvent.change(screen.getByLabelText("Arquivo da arte"), { target: { files: [new File([name], name, { type: "image/png" })] } });
      await screen.findByText("Arte anexada para o próximo item.");
      fireEvent.click(screen.getByRole("button", { name: "Adicionar ao orçamento" }));
    }
    fireEvent.click(screen.getByRole("button", { name: /Bandeja de orcamento/ }));
    fireEvent.click(screen.getByRole("button", { name: "PDF" }));
    await screen.findAllByText(/Falha ao salvar as artes Referência: ref-artes/);
    const payload = JSON.parse(fetcher.mock.calls[0][1].body);
    expect(payload.items.map((item: { productVariantId: string; quantity: number; artworkFile: { fileName: string; dataUrl: string } }) => [item.productVariantId, item.quantity, item.artworkFile.fileName])).toEqual([[id, 10, "primeira.png"], [id, 10, "segunda.png"]]);
    expect(payload.items.every((item: { artworkFile: { dataUrl: string } }) => item.artworkFile.dataUrl.startsWith("data:image/png;base64,"))).toBe(true);
    expect(close).toHaveBeenCalledOnce();
    expect(screen.getAllByText(/primeira.png/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/segunda.png/).length).toBeGreaterThan(0);
  });
});
