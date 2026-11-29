import React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StoreArtworkTools, type StoreArtwork } from "@/components/commerce/StoreArtworkTools";
import { CommerceOrderArtworks } from "@/components/commerce/CommerceOrderArtworks";
import { storeRequest } from "@/components/commerce/store-http";
import type { ArtworkGuidedStudio } from "@/components/quotes/ArtworkGuidedStudio";
vi.mock("next/dynamic", () => ({ default: () => (props: React.ComponentProps<typeof ArtworkGuidedStudio>) => <section role="dialog" aria-label="Estúdio em teste">
  <p>{props.initialAsset.name}</p><output aria-label="Etapa ativa">{props.initialStep}</output>
  {props.faces?.options.map(face => <button key={face.id} aria-pressed={face.id === props.faces?.activeId} onClick={() => props.faces?.onSelect(face.id, props.initialStep ?? "crop")}>{face.label}</button>)}
  <button onClick={() => void props.onPrepare(props.initialAsset, { ...props.initialAsset.crop, scale: 1.4 })}>Salvar enquadramento</button>
  <button onClick={() => void props.onRetouch(props.initialAsset, { fileName: "nova.webp", mimeType: "image/webp", fileSize: 3, dataUrl: "data:image/webp;base64,YWJj" })}>Salvar retoque</button>
  <button onClick={props.onClose}>Fechar estúdio em teste</button>
</section> }));
vi.mock("@/components/commerce/store-http", () => ({ storeRequest: vi.fn() }));
vi.mock("@/components/commerce/StoreProductMockup", () => ({ StoreProductMockup: () => null }));
const product = {
  id: "33333333-3333-4333-8333-333333333333", name: "Chaveiro", description: "", category: "", imageUrl: "",
  minQuantity: 1, maxQuantity: 100, maxArtworks: 3, personalized: true, pricingRule: "per_art" as const,
  geometry: { shape: "circle" as const, widthMm: 35, heightMm: 35, cornerStyle: "sharp" as const, cornerRadiusMm: 0, rotationDegrees: 0, allowPrintRotation: true }, margins: { bleedMm: 2, safeMarginMm: 2 }, unitCents: 500,
  artworkOptions: { allowTeamPreparation: true, discountFixedCents: 150, maxDiscountPercent: 10, doubleSided: true },
  offer: { originalUnitCents: 500, minimumUnitCents: 500, maxDiscountPercent: 0, discountQuantity: 1 },
};
const crop = { scale: 1, offsetX: 0, offsetY: 0, rotationDegrees: 0 };
const front: StoreArtwork = { id: "11111111-1111-4111-8111-111111111111", product_id: product.id, file_name: "frente.png", approved_at: null, crop };
const back: StoreArtwork = { ...front, id: "22222222-2222-4222-8222-222222222222", file_name: "verso.png" };
beforeEach(() => { vi.clearAllMocks(); vi.stubGlobal("React", React); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
describe("face navigation integration", () => {
  it("keeps the storefront studio open and targets the selected face for crop and retouch", async () => {
    const selectFront = vi.fn(), selectBack = vi.fn();
    vi.mocked(storeRequest).mockImplementation(async (url) => url.endsWith("/artworks") ? { artwork: { id: "44444444-4444-4444-8444-444444444444" } } : { ok: true });
    render(<StoreArtworkTools slug="shop" storeName="Ground Shop" product={product} artwork={front} backArtwork={back} artworks={[front, back]} onSelect={selectFront} onBackSelect={selectBack} onRefresh={vi.fn()}/>);
    fireEvent.click(screen.getByRole("button", { name: "Enquadrar" }));
    const dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Verso" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("Chaveiro · Verso");
    expect(screen.getByLabelText("Etapa ativa")).toHaveTextContent("crop");
    fireEvent.click(screen.getByRole("button", { name: "Salvar enquadramento" }));
    await waitFor(() => expect(storeRequest).toHaveBeenCalledWith(`/api/store/shop/artworks/${back.id}`, "POST", { action: "prepare", ...crop, scale: 1.4 }));
    fireEvent.click(screen.getByRole("button", { name: "Fechar estúdio em teste" }));
    fireEvent.click(screen.getByRole("button", { name: "Retocar" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("Chaveiro · Verso");
    fireEvent.click(screen.getByRole("button", { name: "Salvar retoque" }));
    await waitFor(() => expect(selectBack).toHaveBeenCalledWith("44444444-4444-4444-8444-444444444444", undefined));
    expect(selectFront).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Frente" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("Chaveiro · Frente");
    expect(screen.getByLabelText("Etapa ativa")).toHaveTextContent("retouch");
  });
  it("does not offer independent face editing when the same image repeats on both sides", () => {
    render(<StoreArtworkTools slug="shop" storeName="Ground Shop" product={product} artwork={front} backArtwork={front} artworks={[front]} onSelect={vi.fn()} onBackSelect={vi.fn()} onRefresh={vi.fn()}/>);
    fireEvent.click(screen.getByRole("button", { name: "Enquadrar" }));
    expect(screen.getByRole("dialog").querySelectorAll('button[aria-pressed]')).toHaveLength(0);
  });
  it("uses each order face revision, including after switching back to a saved face", async () => {
    let proofs = [
      { product, lineId: "line", side: "front", revision: 3, prepared: true, approvedAt: null, crop, quantity: 3, artworkName: "Evento" },
      { product, lineId: "line", side: "back", revision: 5, prepared: true, approvedAt: null, crop, quantity: 3, artworkName: "Evento" },
    ];
    vi.mocked(storeRequest).mockImplementation(async (_url, method, input) => {
      if (method === "POST") { const body = input as { side: string }; const revision = proofs.find(proof => proof.side === body.side)!.revision + 1; proofs = proofs.map(proof => proof.side === body.side ? { ...proof, revision } : proof); return { revision }; }
      return { proofs, editable: true };
    });
    render(<CommerceOrderArtworks endpoint="/proofs" admin/>);
    fireEvent.click((await screen.findAllByRole("button", { name: "Retocar e enquadrar" }))[0]);
    fireEvent.click(screen.getByRole("button", { name: "Verso" }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar enquadramento" }));
    await waitFor(() => expect(storeRequest).toHaveBeenCalledWith("/proofs", "POST", expect.objectContaining({ side: "back", revision: 5, action: "prepare" })));
    await waitFor(() => expect(vi.mocked(storeRequest).mock.calls.filter(([, method]) => method !== "POST")).toHaveLength(2));
    fireEvent.click(screen.getByRole("button", { name: "Frente" }));
    fireEvent.click(screen.getByRole("button", { name: "Verso" }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar enquadramento" }));
    await waitFor(() => expect(storeRequest).toHaveBeenCalledWith("/proofs", "POST", expect.objectContaining({ side: "back", revision: 6, action: "prepare" })));
  });
});
