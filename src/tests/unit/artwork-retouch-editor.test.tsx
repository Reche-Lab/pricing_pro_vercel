import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ArtworkRetouchEditor } from "@/components/quotes/ArtworkRetouchEditor";
import { drawArtworkFrame } from "@/components/quotes/artwork-frame-canvas";
import { DEFAULT_RETOUCH_ADJUSTMENTS, DEFAULT_RETOUCH_COMPOSITION } from "@/domain/artwork/retouch";
import { fitArtworkViewport, uncroppedRetouchSize } from "@/domain/artwork/framing";

vi.mock("@/components/quotes/artwork-frame-canvas", () => ({ drawArtworkFrame: vi.fn() }));
const initialCrop = { scale: 0.8, offsetX: 0.3, offsetY: -0.2, rotationDegrees: 25 };
const fullSize = uncroppedRetouchSize(1200, 800, 1, initialCrop);
const fitted = fitArtworkViewport(fullSize.width, fullSize.height, 640, 360);
const props = {
  artworkName: "Arte teste", fileName: "arte.png", imageUrl: "/arte.png", initialCrop,
  geometry: { shape: "circle" as const, widthMm: 53, heightMm: 53, cornerStyle: "sharp" as const, cornerRadiusMm: 0, rotationDegrees: 0, allowPrintRotation: true },
  bleedMm: 2, safeMarginMm: 1.5, onClose: vi.fn(), onSave: vi.fn(), onContinue: vi.fn()
};
let resize: () => void;
let viewport = { width: 640, height: 360 };
const drawImage = vi.fn();
beforeEach(() => {
  viewport = { width: 640, height: 360 };
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => viewport.width);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(() => viewport.height);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
    return { canvas: this, fillRect: vi.fn(), clearRect: vi.fn(), drawImage, save: vi.fn(), restore: vi.fn(), translate: vi.fn(), rotate: vi.fn(), beginPath: vi.fn(), rect: vi.fn(), clip: vi.fn(), getImageData: (_x: number, _y: number, width: number, height: number) => ({ data: new Uint8ClampedArray(width * height * 4), width, height }), putImageData: vi.fn() } as unknown as CanvasRenderingContext2D;
  });
  vi.stubGlobal("ResizeObserver", class {
    constructor(callback: () => void) { resize = callback; }
    observe() {} disconnect() {}
  });
  vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue({ width: 1200, height: 800, close: vi.fn() }));
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, blob: async () => new Blob(["art"]), json: async () => ({ draft: null }) }));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.clearAllMocks(); });
async function loaded() {
  await waitFor(() => expect(screen.queryByText("Carregando imagem...")).not.toBeInTheDocument());
  return screen.getByLabelText("Editor da arte Arte teste") as HTMLCanvasElement;
}

describe("retouch framing and fitted viewport", () => {
  it("highlights incorporation while keeping it unavailable until there is an edit", async () => {
    render(<ArtworkRetouchEditor {...props}/>); await loaded();
    const button = screen.getByRole("button", { name: /^Incorporar tudo:/ });
    expect(button).toHaveClass("bg-amber-300"); expect(button).toBeDisabled();
    fireEvent.change(screen.getByRole("slider", { name: /Posição horizontal/ }), { target: { value: "20" } });
    expect(button).toBeEnabled();
  });
  it("confirms a bucket fill in the fixed footer and returns to saving only after applying", async () => {
    vi.mocked(createImageBitmap).mockResolvedValue({ width: 32, height: 16, close: vi.fn() } as unknown as ImageBitmap);
    vi.stubGlobal("PointerEvent", MouseEvent);
    render(<ArtworkRetouchEditor {...props} onContinue={undefined}/>); const canvas = await loaded();
    vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, width: 32, height: 16 } as DOMRect);
    fireEvent.click(screen.getByRole("button", { name: /^Preencher: Preencher uma área/ }));
    fireEvent.pointerDown(canvas, { clientX: 10, clientY: 8 });
    const apply = screen.getByRole("button", { name: "Aplicar preenchimento" });
    expect(apply.closest("footer")).toHaveAttribute("aria-label", "Ações do editor");
    expect(apply.closest("aside")).toBeNull(); expect(screen.getAllByRole("button", { name: "Aplicar preenchimento" })).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Salvar versão" })).not.toBeInTheDocument();
    fireEvent.click(apply);
    expect(screen.queryByRole("button", { name: "Aplicar preenchimento" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Salvar versão" })).toBeEnabled();
    expect(props.onSave).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /^Desfazer última alteração/ }));
    expect(screen.getByRole("button", { name: "Salvar versão" })).toBeDisabled();
  });
  it("cancels only the fill preview, preserving other image adjustments", async () => {
    vi.mocked(createImageBitmap).mockResolvedValue({ width: 32, height: 16, close: vi.fn() } as unknown as ImageBitmap);
    vi.stubGlobal("PointerEvent", MouseEvent);
    render(<ArtworkRetouchEditor {...props} onContinue={undefined}/>); const canvas = await loaded();
    vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, width: 32, height: 16 } as DOMRect);
    fireEvent.change(screen.getByRole("slider", { name: /Posição horizontal/ }), { target: { value: "20" } });
    fireEvent.click(screen.getByRole("button", { name: /^Preencher: Preencher uma área/ }));
    fireEvent.pointerDown(canvas, { clientX: 10, clientY: 8 });
    fireEvent.click(screen.getByRole("button", { name: "Cancelar preenchimento" }));
    expect(screen.getByRole("slider", { name: /Posição horizontal/ })).toHaveValue("20");
    expect(screen.getByRole("button", { name: "Salvar versão" })).toBeEnabled();
    expect(props.onSave).not.toHaveBeenCalled();
  });
  it("restores and autosaves a version-two draft without cropping the source rectangle", async () => {
    vi.mocked(fetch).mockImplementation(async url => url === "/draft"
      ? { ok: true, json: async () => ({ draft: { version: 2, sourceCrop: initialCrop, operations: [], adjustments: DEFAULT_RETOUCH_ADJUSTMENTS } }) } as Response
      : { ok: true, blob: async () => new Blob(["art"]) } as Response);
    render(<ArtworkRetouchEditor {...props} draftUrl="/draft" />);
    const canvas = await loaded();
    expect(canvas.width).toBe(fullSize.width); expect(canvas.height).toBe(fullSize.height);
    fireEvent.change(screen.getByRole("slider", { name: /Posição vertical/ }), { target: { value: "35" } });
    await waitFor(() => expect(fetch).toHaveBeenCalledWith("/draft", expect.objectContaining({ method: "PUT", body: expect.stringContaining('"version":2') })), { timeout: 2000 });
  });
  it("can discard a legacy draft and recover the full original without keeping its cropped coordinates", async () => {
    vi.mocked(fetch).mockImplementation(async url => url === "/draft"
      ? { ok: true, json: async () => ({ draft: { version: 1, sourceCrop: initialCrop, operations: [], adjustments: DEFAULT_RETOUCH_ADJUSTMENTS } }) } as Response
      : { ok: true, blob: async () => new Blob(["art"]) } as Response);
    render(<ArtworkRetouchEditor {...props} draftUrl="/draft" />);
    const canvas = await loaded(); expect(canvas.width).toBe(800);
    fireEvent.click(screen.getByRole("button", { name: "Restaurar original" }));
    await waitFor(() => expect(canvas.width).toBe(fullSize.width));
    expect(canvas.height).toBe(fullSize.height);
    expect(screen.queryByText(/Rascunho anterior preservado/)).not.toBeInTheDocument();
  });
  it("can remove a background inherited from framing without treating the original as already flattened", async () => {
    render(<ArtworkRetouchEditor {...props} initialCrop={{ ...initialCrop, backgroundColor: "#247a9f" }} initialBackground onContinue={undefined}/>);
    await loaded();
    expect(screen.getByRole("button", { name: "Salvar versão" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Remover cor de fundo" }));
    expect(screen.getByRole("button", { name: "Salvar versão" })).toBeEnabled();
    expect(drawArtworkFrame).toHaveBeenCalledWith(expect.anything(), expect.anything(), 1200, 800, 800, 800, { ...initialCrop, backgroundColor: null });
  });
  it("completes transparent edges directly and lets the user remove the color without incorporating", async () => {
    render(<ArtworkRetouchEditor {...props} onContinue={undefined}/>);
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "Completar bordas" }));
    fireEvent.change(screen.getByLabelText("Cor do fundo"), { target: { value: "#247a9f" } });
    expect(screen.getByRole("button", { name: "Salvar versão" })).toBeEnabled();
    expect(screen.queryByText("Desfazer incorporação")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remover cor de fundo" }));
    expect(screen.getByRole("button", { name: "Salvar versão" })).toBeDisabled();
  });
  it("moves the image at 100% without moving the guides or changing the viewport zoom", async () => {
    render(<ArtworkRetouchEditor {...props} onContinue={undefined} />);
    const canvas = await loaded();
    const guides = canvas.parentElement?.querySelector("svg")?.innerHTML;
    fireEvent.change(screen.getByRole("slider", { name: /Posição horizontal/ }), { target: { value: "40" } });
    fireEvent.change(screen.getByRole("slider", { name: /Posição vertical/ }), { target: { value: "-50" } });
    expect(drawImage).toHaveBeenCalledWith(expect.any(HTMLCanvasElement), fullSize.width * .2, -fullSize.height * .25, fullSize.width, fullSize.height);
    expect(screen.getByRole("button", { name: "Salvar versão" })).toBeEnabled();
    expect(canvas.parentElement?.querySelector("svg path")?.getAttribute("d")).toBeTruthy();
    // The artwork bounds move, but the production paths remain in the same place.
    expect([...canvas.parentElement!.querySelectorAll("svg path")].every(path => guides?.includes(path.outerHTML))).toBe(true);
    expect(parseFloat(canvas.parentElement!.style.width)).toBeCloseTo(fitted.width);
    fireEvent.click(screen.getByRole("button", { name: "Centralizar imagem" }));
    expect(screen.getByRole("slider", { name: /Posição horizontal/ })).toHaveValue("0");
    expect(screen.getByRole("slider", { name: /Posição vertical/ })).toHaveValue("0");
    expect(screen.getByRole("button", { name: "Salvar versão" })).toBeDisabled();
  });

  it("restores and autosaves displacement in the same draft as other image adjustments", async () => {
    vi.mocked(fetch).mockImplementation(async (url) => url === "/draft"
      ? { ok: true, json: async () => ({ draft: { version: 1, sourceCrop: initialCrop, operations: [], adjustments: DEFAULT_RETOUCH_ADJUSTMENTS, composition: { ...DEFAULT_RETOUCH_COMPOSITION, offsetX: 0.25, offsetY: -0.1 } } }) } as Response
      : { ok: true, blob: async () => new Blob(["art"]) } as Response);
    render(<ArtworkRetouchEditor {...props} draftUrl="/draft" />);
    await loaded();
    expect(screen.getByRole("slider", { name: /Posição horizontal/ })).toHaveValue("25");
    expect(screen.getByRole("slider", { name: /Posição vertical/ })).toHaveValue("-10");
    fireEvent.change(screen.getByRole("slider", { name: /Posição vertical/ }), { target: { value: "35" } });
    await waitFor(() => expect(fetch).toHaveBeenCalledWith("/draft", expect.objectContaining({
      method: "PUT", body: expect.stringContaining('"offsetY":0.35')
    })), { timeout: 2000 });
    expect(drawImage).toHaveBeenCalledWith(expect.any(HTMLCanvasElement), 100, 140, 800, 800);
  });

  it("exports the moved artwork without changing the original source or the crop", async () => {
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(callback => callback(new Blob(["retouched"], { type: "image/webp" })));
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(<ArtworkRetouchEditor {...props} onContinue={undefined} onSave={onSave} />);
    await loaded();
    fireEvent.change(screen.getByRole("slider", { name: /Posição horizontal/ }), { target: { value: "-60" } });
    fireEvent.change(screen.getByRole("slider", { name: /Posição vertical/ }), { target: { value: "20" } });
    expect(drawImage).toHaveBeenCalledWith(expect.any(HTMLCanvasElement), -fullSize.width * .3, fullSize.height * .1, fullSize.width, fullSize.height);
    fireEvent.click(screen.getByRole("button", { name: "Salvar versão" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({
      mimeType: "image/webp", dataUrl: expect.stringMatching(/^data:image\/webp;base64,/),
      framing: { scale: Math.min(fullSize.width / 800, fullSize.height / 800), offsetX: 0, offsetY: 0, rotationDegrees: 0 }
    })));
    expect(drawArtworkFrame).toHaveBeenCalledOnce();
    expect(drawArtworkFrame).toHaveBeenCalledWith(expect.anything(), expect.anything(), 1200, 800, 800, 800, { ...initialCrop, backgroundColor: null });
  });

  it("inherits the frame while keeping every edge of the rectangle available and fitting by height", async () => {
    render(<ArtworkRetouchEditor {...props} />);
    const canvas = await loaded();
    expect(drawArtworkFrame).toHaveBeenCalledWith(expect.anything(), expect.anything(), 1200, 800, 800, 800, { ...initialCrop, backgroundColor: null });
    expect(canvas.width).toBe(fullSize.width);
    expect(canvas.height).toBe(fullSize.height);
    expect(parseFloat(canvas.parentElement!.style.width)).toBeCloseTo(fitted.width);
    expect(canvas.parentElement?.style.height).toBe("360px");
    expect(screen.getByText("Ajustado")).toBeInTheDocument();
  });
  it("keeps view zoom and expansion separate from artwork edits and readjusts after resizing", async () => {
    render(<ArtworkRetouchEditor {...props} />);
    const canvas = await loaded();
    fireEvent.click(screen.getByRole("button", { name: "Aumentar zoom" }));
    expect(parseFloat(canvas.parentElement!.style.width)).toBeCloseTo(fitted.width * 1.25);
    fireEvent.click(screen.getByRole("button", { name: "Ajustar à tela" }));
    expect(parseFloat(canvas.parentElement!.style.width)).toBeCloseTo(fitted.width);
    fireEvent.click(screen.getByRole("button", { name: "Expandir editor" }));
    expect(screen.getByRole("button", { name: "Restaurar tamanho do editor" })).toHaveAttribute("aria-pressed", "true");
    viewport = { width: 300, height: 600 };
    act(() => resize());
    expect(canvas.parentElement?.style.width).toBe("300px");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.getByRole("button", { name: "Expandir editor" })).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(screen.getByRole("button", { name: "Ir para enquadramento" }));
    expect(props.onSave).not.toHaveBeenCalled();
    expect(props.onContinue).toHaveBeenCalledOnce();
  });
  it("restores a framed draft using its own crop, not a subsequently changed crop", async () => {
    const sourceCrop = { ...initialCrop, offsetX: -0.4 };
    vi.mocked(fetch).mockImplementation(async (url) => url === "/draft"
      ? { ok: true, json: async () => ({ draft: { version: 1, sourceCrop, operations: [], adjustments: DEFAULT_RETOUCH_ADJUSTMENTS } }) } as Response
      : { ok: true, blob: async () => new Blob(["art"]) } as Response);
    render(<ArtworkRetouchEditor {...props} draftUrl="/draft" />);
    await loaded();
    expect(drawArtworkFrame).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), 1200, 800, 800, 800, sourceCrop);
  });
  it("preserves the coordinate system of older drafts instead of moving their strokes", async () => {
    vi.mocked(fetch).mockImplementation(async (url) => url === "/draft"
      ? { ok: true, json: async () => ({ draft: { version: 1, operations: [], adjustments: DEFAULT_RETOUCH_ADJUSTMENTS } }) } as Response
      : { ok: true, blob: async () => new Blob(["art"]) } as Response);
    render(<ArtworkRetouchEditor {...props} draftUrl="/draft" />);
    const canvas = await loaded();
    expect(canvas.width).toBe(1632);
    expect(canvas.height).toBe(1632);
    expect(drawArtworkFrame).not.toHaveBeenCalled();
  });
});
