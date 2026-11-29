import React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StoreCartItems } from "@/components/commerce/StoreCartItems";
import { StoreArtworkTools, type StoreArtwork } from "@/components/commerce/StoreArtworkTools";
import { discoveryProduct, discoverySource } from "../fixtures/commerce-discovery";
import { defaultArtworkOptions } from "@/domain/commerce/artwork-options";
import { calculateCart } from "@/domain/commerce/commerce";
import { withBackArtwork } from "@/domain/commerce/artwork-faces";
import type { CartLine } from "@/domain/commerce/schemas";

vi.mock("next/dynamic", () => ({ default: () => () => null }));
vi.mock("@/components/commerce/StoreItemThumbnail", () => ({ StoreItemThumbnail: ({ name }: { name: string }) => <span>Miniatura: {name}</span> }));
beforeEach(() => vi.stubGlobal("React", React));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const product = { ...discoveryProduct, artworkOptions: { ...defaultArtworkOptions(), allowTeamPreparation: true, discountFixedCents: 150, maxDiscountPercent: 10 } };
const front: StoreArtwork = { id: crypto.randomUUID(), product_id: product.id, file_name: "frente.png", approved_at: null, crop: null };
const back = { ...front, id: crypto.randomUUID(), file_name: "verso.png" };
const crop = { scale: 1, offsetX: 0, offsetY: 0, rotationDegrees: 0 };
const line: CartLine = { id: crypto.randomUUID(), productId: product.id, quantity: 20, artworkName: "Equipe", artworkId: null, preparation: "customer" };
const cart = (lines: CartLine[], artworks: StoreArtwork[] = []): React.ComponentProps<typeof StoreCartItems>["cart"] => ({ lines, artworks: artworks.map(art => ({ ...art, preview_approved: false })), revision: 1, customer: null, pendingOrder: null, payments: {}, calculation: calculateCart(lines, [discoverySource]) });

function Tools({ optional = false, expanded = false, preparation = "customer", artwork, backArtwork, double = false, disabled = false, onBackSelect = vi.fn().mockResolvedValue(undefined) }: {
  optional?: boolean; expanded?: boolean; preparation?: "customer" | "team"; artwork?: StoreArtwork; backArtwork?: StoreArtwork; double?: boolean; disabled?: boolean; onBackSelect?: (id: string | null) => Promise<void>;
}) {
  return <StoreArtworkTools compact optional={optional} expanded={expanded} slug="shop" storeName="Ground Shop" product={{ ...product, artworkOptions: { ...product.artworkOptions, doubleSided: double } }} artwork={artwork} backArtwork={backArtwork} artworks={[front, back]} preparation={preparation} onSelect={vi.fn()} onRefresh={vi.fn()} disabled={disabled} onBackSelect={onBackSelect} libraryEnabled/>;
}
describe("compact cart groups", () => {
  it("separates artwork groups into individual product cards and keeps quantity editing collapsed", async () => {
    const second = { ...line, id: crypto.randomUUID(), artworkName: "Convidados" }, update = vi.fn().mockResolvedValue(true);
    render(<StoreCartItems cart={cart([line, second])} products={[product]} api="/api/store/shop" disabled={false} onUpdate={update} renderArtwork={() => null}/>);
    const first = screen.getByRole("article", { name: `${product.name} · Equipe` });
    expect(screen.getAllByRole("article")).toHaveLength(2);
    expect(first).toHaveAttribute("id", `item-${line.id}`);
    expect(first.querySelector("details")).not.toHaveAttribute("open");
    fireEvent.click(within(first).getByText("20 unidades · alterar quantidade"));
    fireEvent.click(within(first).getByRole("button", { name: /Aumentar/ }));
    await waitFor(() => expect(update).toHaveBeenCalledWith([{ ...line, quantity: 21 }, second]));
    fireEvent.click(within(first).getByRole("button", { name: /Remover/ }));
    expect(update).toHaveBeenLastCalledWith([second]);
  });
  it("shows missing and approval notices even while the editing tools are collapsed", () => {
    const view = render(<Tools/>);
    expect(screen.getByText("Falta enviar a arte")).toBeVisible();
    expect(screen.getByText("Falta enviar a arte").closest("details")).not.toHaveAttribute("open");
    expect(screen.queryByRole("button", { name: "Escolher arte pronta" })).not.toBeInTheDocument();
    view.rerender(<Tools artwork={front}/>);
    expect(screen.getByText("Aprove a arte para receber o desconto")).toBeVisible();
    view.rerender(<Tools artwork={{ ...front, crop, approved_at: new Date().toISOString() }}/>);
    expect(screen.getByText("Arte aprovada").closest("summary")).toHaveAttribute("data-state", "ready");
  });
  it("does not demand customer approval for team preparation or artwork on a quote", () => {
    const view = render(<Tools preparation="team" artwork={front}/>);
    expect(screen.getByText("Arte enviada para a equipe")).toBeVisible();
    expect(screen.queryByText(/Aprove a arte para receber/)).not.toBeInTheDocument();
    view.rerender(<Tools optional/>);
    expect(screen.getByText("Artes opcionais para o orçamento").closest("summary")).toHaveAttribute("data-state", "optional");
  });
  it("opens the focused line for checkout corrections without forcing it to remain open", () => {
    const view = render(<Tools expanded/>);
    const details = screen.getByText("Falta enviar a arte").closest("details")!;
    expect(details).toHaveAttribute("open");
    details.open = false;
    view.rerender(<Tools expanded/>);
    expect(details).not.toHaveAttribute("open");
  });
  it("shows empty faces side by side, opens the chosen face and persists the repeat choice", async () => {
    const select = vi.fn().mockResolvedValue(undefined);
    const view = render(<Tools double artwork={front} onBackSelect={select}/>);
    const faces = screen.getByRole("group", { name: "Face para personalizar" });
    expect(within(faces).getAllByRole("button")).toHaveLength(2);
    expect(within(faces).getByAltText("Arte da frente")).toHaveAttribute("src", `/api/store/shop/artworks/${front.id}`);
    expect(within(faces).getByRole("button", { name: "Verso · Enviar arte" })).toHaveTextContent("Sem arte própria");
    fireEvent.click(within(faces).getByRole("button", { name: "Verso · Enviar arte" }));
    expect(screen.getByLabelText("Enviar arte do verso")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Usar a arte da frente" }));
    await waitFor(() => expect(select).toHaveBeenCalledWith(front.id));
    view.rerender(<Tools double artwork={front} backArtwork={front} onBackSelect={select}/>);
    expect(screen.getByRole("button", { name: "Verso · Editar arte" })).toHaveTextContent("Mesma arte da frente");
    expect(screen.queryByRole("button", { name: "Usar a arte da frente" })).not.toBeInTheDocument();
    expect(withBackArtwork(line, front.id)).toMatchObject({ artworkId: front.id, backArtworkId: front.id });
  });
  it("keeps the pending back visible when only the front is approved", () => {
    render(<Tools double artwork={{ ...front, approved_at: new Date().toISOString(), crop }} backArtwork={back}/>);
    expect(screen.getByRole("button", { name: "Frente · Arte aprovada" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Verso · Editar arte" })).toHaveTextContent("Ajustar arte");
    expect(screen.getByText("Aprove a arte para receber o desconto")).toBeVisible();
  });
  it("keeps the original back and displays an error if reusing the front fails", async () => {
    const select = vi.fn().mockRejectedValue(new Error("Não foi possível salvar."));
    render(<Tools double artwork={front} backArtwork={back} onBackSelect={select}/>);
    fireEvent.click(screen.getByRole("button", { name: "Usar a arte da frente" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível salvar.");
    expect(screen.getByAltText("Arte do verso")).toHaveAttribute("src", `/api/store/shop/artworks/${back.id}`);
  });
  it("locks mutation controls for a pending order", () => {
    render(<Tools double artwork={front} disabled/>);
    expect(screen.getByRole("button", { name: "Usar a arte da frente" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Frente · Editar arte" })).toBeDisabled();
  });
});
