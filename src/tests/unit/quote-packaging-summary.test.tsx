import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { QuotePackagingSummary } from "@/components/quotes/QuotePackagingSummary";
import type { ShipmentPackagingSnapshot } from "@/repositories/shipments";
import { MelhorEnvioQuoteLabelActions } from "@/components/quotes/MelhorEnvioQuoteLabelActions";
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const packaging: ShipmentPackagingSnapshot = { box: { id: "box", name: "Caixa pequena", widthCm: 12.5, lengthCm: 20, heightCm: 8, weightKg: .1 }, boxesNeeded: 2, capacity: 10, netWeightKg: .8, grossWeightKg: 1, grossWeightPerBoxKg: .5 };
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
describe("quote packaging summary", () => {
  it("shows named box dimensions with units, volume count and gross total without multiplying the total again", () => {
    render(<QuotePackagingSummary packaging={packaging} />);
    expect(screen.getByRole("region", { name: "Embalagem e peso do orçamento" })).toBeInTheDocument();
    expect(screen.getByText("12,5 × 20 × 8 cm")).toBeInTheDocument();
    expect(screen.getByText("2 caixas")).toBeInTheDocument();
    expect(screen.getByText("1,000 kg")).toBeInTheDocument();
    expect(screen.queryByText("2,000 kg")).not.toBeInTheDocument();
    expect(screen.getByText("Envio salvo")).toBeInTheDocument();
    expect(screen.getByText(/produtos e de todas as caixas/)).toBeInTheDocument();
  });
  it("clearly identifies estimates and formats a single volume", () => {
    render(<QuotePackagingSummary packaging={{ ...packaging, boxesNeeded: 1 }} estimated />);
    expect(screen.getByText("Estimativa")).toBeInTheDocument(); expect(screen.getByText("1 caixa")).toBeInTheDocument();
    expect(screen.getByText(/confirme ao calcular o frete/)).toBeInTheDocument();
  });
  it.each([null, { ...packaging, box: undefined }, { ...packaging, grossWeightKg: Number.NaN }, { ...packaging, grossWeightKg: null }])("does not invent dimensions or a weight when data is incomplete", value => {
    render(<QuotePackagingSummary packaging={value as ShipmentPackagingSnapshot | null} />);
    expect(screen.getByText(/Dimensões e peso ainda não disponíveis/)).toBeInTheDocument();
    expect(screen.queryByText("1,000 kg")).not.toBeInTheDocument();
  });
  it("shows the package returned by a freight calculation before saving the service", async () => {
    vi.stubGlobal("React", React);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ ok: true, packaging, options: [{ code: "1", label: "SEDEX", price: 30, deliveryTime: 2 }] })));
    render(<MelhorEnvioQuoteLabelActions quoteId="quote" quoteShippingTotal={0} shipments={[]} />);
    fireEvent.click(screen.getByRole("button", { name: "Cotar Melhor Envio" }));
    expect(await screen.findByText("12,5 × 20 × 8 cm")).toBeInTheDocument();
    expect(screen.getByText("1,000 kg")).toBeInTheDocument();
    expect(screen.getByText("Estimativa")).toBeInTheDocument();
  });
});
