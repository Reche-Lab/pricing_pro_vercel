import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ArtworkGuidedStudio } from "@/components/quotes/ArtworkGuidedStudio";
import { ArtworkCropEditor } from "@/components/quotes/ArtworkCropEditor";
import type { ArtworkStudioAsset, ArtworkPreviewCallbacks } from "@/components/quotes/artwork-studio-types";
import type { ArtworkRetouchEditor } from "@/components/quotes/ArtworkRetouchEditor";
import { inspectArtworkCoverage } from "@/components/quotes/artwork-coverage";
const retouchResult = vi.hoisted(() => ({ framing: undefined as { scale: number; offsetX: number; offsetY: number; rotationDegrees: number } | undefined }));
vi.mock("@/components/quotes/artwork-coverage", () => ({ inspectArtworkCoverage: vi.fn(async () => ({ warning: false, uncoveredPercent: 0 })) }));

vi.mock("next/dynamic", () => ({ default: (loader: () => unknown) => {
  if (loader.toString().includes("ArtworkCropEditor")) return function Crop(props: React.ComponentProps<typeof ArtworkCropEditor>) { return <ArtworkCropEditor {...props} />; };
  return function Retouch(props: React.ComponentProps<typeof ArtworkRetouchEditor>) { return <div data-testid="retouch" data-crop={JSON.stringify(props.initialCrop)}>{props.navigation}{props.renderNavigation?.(action => action(), false)}<p>Retoque em teste</p><button onClick={async () => {
    await props.onSave({ fileName: "nova.webp", mimeType: "image/webp", fileSize: 3, dataUrl: "data:image/webp;base64,YWJj", ...(retouchResult.framing ? { framing: retouchResult.framing } : {}) });
    props.onContinue?.();
  }}>Salvar e enquadrar</button></div>; };
} }));
afterEach(() => { cleanup(); vi.clearAllMocks(); retouchResult.framing = undefined; });
const asset: ArtworkStudioAsset = {
  id: "original", name: "Arte 1", fileName: "original.png", sourceUrl: "/original.png",
  geometry: { shape: "circle", widthMm: 35, heightMm: 35, cornerStyle: "sharp", cornerRadiusMm: 0, rotationDegrees: 0, allowPrintRotation: true },
  margins: { bleedMm: 2, safeMarginMm: 2 }, crop: { scale: 1, offsetX: 0, offsetY: 0, rotationDegrees: 0 }, approved: false,
};
function callbacks() {
  return { onRetouch: vi.fn().mockResolvedValue({ ...asset, id: "retouched", sourceUrl: "/retouched.webp", approved: true, crop: { ...asset.crop, scale: 2 } }),
    onPrepare: vi.fn().mockImplementation(async (current, crop) => ({ ...current, crop, preparedUrl: "/prepared.webp" })),
    onApprove: vi.fn().mockResolvedValue(undefined), onClose: vi.fn() };
}
describe("guided artwork workflow", () => {
  it("uses the finished-product face selector without losing unsaved framing", async () => {
    const handlers = callbacks(), select = vi.fn();
    render(<ArtworkGuidedStudio initialAsset={asset} {...handlers}
      faces={{ activeId: "front", options: [{ id: "front", label: "Frente" }, { id: "back", label: "Verso" }], onSelect: select }}
      renderFramingPreview={(_asset, _frame, navigation) => <button onClick={() => navigation?.select("back")}>Editar arte do verso</button>}/>);
    expect(screen.getByRole("button", { name: "Frente · em edição" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.change(screen.getByRole("slider", { name: /Posição horizontal/ }), { target: { value: "0.3" } });
    fireEvent.click(screen.getByRole("button", { name: "Editar arte do verso" }));
    expect(select).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Continuar editando" }));
    expect(screen.getByRole("slider", { name: /Posição horizontal/ })).toHaveValue("0.3");
    fireEvent.click(screen.getByRole("button", { name: "Editar arte do verso" }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar e continuar" }));
    await waitFor(() => expect(select).toHaveBeenCalledWith("back", "crop"));
    expect(handlers.onPrepare).toHaveBeenCalledWith(asset, { ...asset.crop, offsetX: 0.3 });
    expect(handlers.onApprove).not.toHaveBeenCalled();
  });
  it("does not change faces when saving fails and supports an explicit discard", async () => {
    const handlers = callbacks(), select = vi.fn(); handlers.onPrepare.mockRejectedValue(new Error("Sem conexão"));
    render(<ArtworkGuidedStudio initialAsset={asset} {...handlers} faces={{ activeId: "front", options: [{ id: "front", label: "Frente" }, { id: "back", label: "Verso" }], onSelect: select }}/>);
    fireEvent.change(screen.getByRole("slider", { name: /^Zoom/ }), { target: { value: "1.4" } });
    fireEvent.click(screen.getByRole("button", { name: "Verso" }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar e continuar" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Não foi possível salvar"));
    expect(select).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Descartar e continuar" }));
    await waitFor(() => expect(select).toHaveBeenCalledWith("back", "crop"));
  });
  it("offers face switching in retouch and keeps that editing step", () => {
    const handlers = callbacks(), select = vi.fn();
    render(<ArtworkGuidedStudio initialAsset={asset} initialStep="retouch" {...handlers} faces={{ activeId: "back", options: [{ id: "front", label: "Frente" }, { id: "back", label: "Verso" }], onSelect: select }}/>);
    fireEvent.click(screen.getByRole("button", { name: "Frente" }));
    expect(select).toHaveBeenCalledWith("front", "retouch");
    expect(handlers.onRetouch).not.toHaveBeenCalled();
  });
  it("preserves the retouched rectangular workspace framing without sending UI metadata to the upload API", async () => {
    retouchResult.framing = { scale: 1.5, offsetX: 0, offsetY: 0, rotationDegrees: 0 };
    const handlers = callbacks();
    render(<ArtworkGuidedStudio initialAsset={asset} initialStep="retouch" {...handlers} />);
    fireEvent.click(screen.getByRole("button", { name: "Salvar e enquadrar" }));
    await screen.findByText("Centralizar e enquadrar arte");
    expect(screen.getByRole("slider", { name: /^Zoom/ })).toHaveValue("1.5");
    expect(handlers.onRetouch).toHaveBeenCalledWith(asset, { fileName: "nova.webp", mimeType: "image/webp", fileSize: 3, dataUrl: "data:image/webp;base64,YWJj" });
    expect(handlers.onPrepare).toHaveBeenCalledTimes(1);
    expect(handlers.onPrepare).toHaveBeenCalledWith(expect.objectContaining({ id: "retouched", approved: false }), retouchResult.framing);
    expect(handlers.onApprove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Revisar e aprovar" }));
    await screen.findByAltText("Arte final para aprovação");
    expect(handlers.onPrepare).toHaveBeenCalledWith(expect.objectContaining({ id: "retouched", approved: false }), retouchResult.framing);
  });

  it("shows only the finished-product preview and requires its successful render before approval", async () => {
    const handlers = callbacks(); let preview!: ArtworkPreviewCallbacks;
    render(<ArtworkGuidedStudio initialAsset={{ ...asset, preparedUrl: "/prepared.png" }} initialStep="review" {...handlers}
      renderProductPreview={(_art, status) => { preview = status; return <div role="img" aria-label="Produto: frente e verso" />; }} />);
    expect(screen.getByRole("img", { name: "Produto: frente e verso" })).toBeVisible();
    expect(screen.queryByAltText("Arte final para aprovação")).not.toBeInTheDocument();
    expect(screen.getByRole("checkbox")).toBeDisabled();
    act(() => preview.onReady());
    fireEvent.click(screen.getByRole("checkbox"));
    expect(screen.getByRole("button", { name: "Aprovar arte" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Aprovar arte" }));
    await screen.findByText("Esta versão está aprovada.");
    expect(handlers.onApprove).toHaveBeenCalledOnce();
  });
  it("blocks confirmation if the finished product fails to load and requires a new check after recovery", () => {
    const handlers = callbacks(); let preview!: ArtworkPreviewCallbacks;
    render(<ArtworkGuidedStudio initialAsset={{ ...asset, preparedUrl: "/prepared.png" }} initialStep="review" {...handlers}
      renderProductPreview={(_art, status) => { preview = status; return <div role="img" aria-label="Produto" />; }} />);
    act(() => preview.onReady()); fireEvent.click(screen.getByRole("checkbox"));
    act(() => preview.onError("Não foi possível carregar o produto."));
    expect(screen.getByRole("checkbox")).not.toBeChecked(); expect(screen.getByRole("checkbox")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Aprovar arte" })).toBeDisabled();
    expect(screen.getByRole("alert")).toHaveTextContent("Não foi possível carregar o produto.");
    act(() => preview.onReady());
    expect(screen.getByRole("checkbox")).toBeEnabled(); expect(screen.getByRole("button", { name: "Aprovar arte" })).toBeDisabled();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(handlers.onApprove).not.toHaveBeenCalled();
  });
  it("takes an uncovered artwork straight to reversible background completion", async () => {
    vi.mocked(inspectArtworkCoverage).mockResolvedValueOnce({ warning: true, uncoveredPercent: 18 });
    const handlers = callbacks();
    render(<ArtworkGuidedStudio initialAsset={{ ...asset, preparedUrl: "/prepared.png" }} initialStep="review" {...handlers}/>);
    fireEvent.load(screen.getByAltText("Arte final para aprovação"));
    fireEvent.click(screen.getByRole("checkbox")); fireEvent.click(screen.getByRole("button", { name: "Aprovar arte" }));
    await screen.findByRole("alertdialog");
    fireEvent.click(screen.getByRole("button", { name: "Completar bordas no enquadramento" }));
    expect(await screen.findByLabelText("Cor do fundo")).toHaveFocus();
    fireEvent.change(screen.getByLabelText("Cor do fundo"), { target: { value: "#247a9f" } });
    fireEvent.click(screen.getByRole("button", { name: "Revisar e aprovar" }));
    await screen.findByAltText("Arte final para aprovação");
    expect(handlers.onPrepare).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ backgroundColor: "#247a9f" }));
    expect(handlers.onApprove).not.toHaveBeenCalled();
  });
  it("requires explicit confirmation for uncovered regions and offers the editor", async () => {
    vi.mocked(inspectArtworkCoverage).mockResolvedValueOnce({ warning: true, uncoveredPercent: 18 });
    const handlers = callbacks();
    render(<ArtworkGuidedStudio initialAsset={{ ...asset, preparedUrl: "/prepared.png" }} initialStep="review" {...handlers}/>);
    fireEvent.load(screen.getByAltText("Arte final para aprovação"));
    fireEvent.click(screen.getByRole("checkbox")); fireEvent.click(screen.getByRole("button", { name: "Aprovar arte" }));
    await screen.findByRole("alertdialog"); expect(handlers.onApprove).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Retocar e completar o fundo" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Conferi e aprovo assim mesmo" }));
    await screen.findByText("Esta versão está aprovada.");
    expect(handlers.onApprove).toHaveBeenCalledWith(expect.anything(), { acceptUncovered: true });
  });
  it("keeps the new version in the studio, resets its crop and requires final review before approval", async () => {
    const handlers = callbacks();
    handlers.onApprove.mockRejectedValueOnce(new Error("Aprovação indisponível"));
    render(<ArtworkGuidedStudio initialAsset={asset} {...handlers} />);
    fireEvent.click(screen.getByRole("button", { name: "Retocar arte" }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar e enquadrar" }));
    await screen.findByText("Centralizar e enquadrar arte");
    expect(screen.getByRole("slider", { name: /Zoom/ })).toHaveValue("1");
    fireEvent.click(screen.getByRole("button", { name: "Revisar e aprovar" }));
    const final = await screen.findByAltText("Arte final para aprovação");
    expect(handlers.onPrepare).toHaveBeenCalledWith(expect.objectContaining({ id: "retouched", approved: false }), asset.crop);
    expect(handlers.onApprove).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Aprovar arte" })).toBeDisabled();
    fireEvent.load(final);
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Aprovar arte" }));
    await screen.findByRole("alert");
    expect(handlers.onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Aprovar arte" }));
    await screen.findByText("Esta versão está aprovada.");
    expect(handlers.onApprove).toHaveBeenLastCalledWith(expect.objectContaining({ id: "retouched" }), { acceptUncovered: false });
    fireEvent.click(screen.getByRole("button", { name: "Concluir" }));
    expect(handlers.onClose).toHaveBeenCalledOnce();
  });
  it("asks before losing crop edits and keeps the editor open when saving fails", async () => {
    const handlers = callbacks();
    handlers.onPrepare.mockRejectedValue(new Error("Falha ao salvar enquadramento"));
    render(<ArtworkGuidedStudio initialAsset={asset} {...handlers} />);
    fireEvent.change(screen.getByRole("slider", { name: /Zoom/ }), { target: { value: "1.5" } });
    fireEvent.click(screen.getByRole("button", { name: "Fechar enquadramento" }));
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Continuar editando" }));
    expect(screen.getByRole("slider", { name: /Zoom/ })).toHaveValue("1.5");
    fireEvent.click(screen.getByRole("button", { name: "Fechar enquadramento" }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar e continuar" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Não foi possível salvar"));
    expect(handlers.onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Descartar e continuar" }));
    await waitFor(() => expect(handlers.onClose).toHaveBeenCalledOnce());
  });
  it("saves crop coordinates before switching to retouch and never approves implicitly", async () => {
    const handlers = callbacks();
    render(<ArtworkGuidedStudio initialAsset={asset} {...handlers} />);
    fireEvent.change(screen.getByRole("slider", { name: /Posição horizontal/ }), { target: { value: "0.4" } });
    fireEvent.click(screen.getByRole("button", { name: "Retocar arte" }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar e continuar" }));
    await screen.findByText("Retoque em teste");
    expect(screen.getByTestId("retouch")).toHaveAttribute("data-crop", JSON.stringify({ ...asset.crop, offsetX: 0.4 }));
    expect(handlers.onPrepare).toHaveBeenCalledWith(asset, { ...asset.crop, offsetX: 0.4 });
    expect(handlers.onApprove).not.toHaveBeenCalled();
  });
});
