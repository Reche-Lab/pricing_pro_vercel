import React from "react";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdministrativeStudio } from "@/components/studio/AdministrativeStudio";
import {
  initialStudioArtwork,
  studioDocumentSchema,
} from "@/domain/artwork/creation-studio";

const mocks = vi.hoisted(() => ({ render: vi.fn() }));
vi.mock("@/components/commerce/studio-artwork-canvas", () => ({
  renderStudioArtwork: mocks.render,
}));
vi.mock("@/components/commerce/StoreProductMockup", () => ({
  StoreProductMockup: () => <div>Produto simulado</div>,
}));
vi.mock("next/dynamic", () => ({
  default: () => () => <div>Editor de retoque</div>,
}));
const variant = "11111111-1111-4111-8111-111111111111";
const geometry = {
  shape: "circle" as const,
  widthMm: 35,
  heightMm: 35,
  cornerStyle: "sharp" as const,
  cornerRadiusMm: 0,
  rotationDegrees: 0,
  allowPrintRotation: true,
};
const products = [
  {
    id: variant,
    name: "Chaveiro · 35 mm",
    geometry,
    margins: { bleedMm: 3, safeMarginMm: 2 },
  },
];
const props = { scope: "tenant:user", products, platforms: [] };
let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
  mocks.render.mockImplementation(
    async (recipe: ReturnType<typeof initialStudioArtwork>) => ({
      dataUrl: "data:image/png;base64,AQ==",
      mimeType: "image/png",
      fileSize: 1,
      truncated: false,
      outsideSafeArea: false,
      layerBounds: recipe.textLayers.map((layer) => ({
        id: layer.id,
        x: 0.2,
        y: 0.4,
        width: 0.6,
        height: 0.2,
      })),
    }),
  );
  let revision = 0;
  fetchMock = vi.fn(
    async (_url: string, init?: RequestInit) =>
      new Response(
        JSON.stringify(
          init?.method === "PUT" ? { revision: ++revision } : { projects: [] },
        ),
        { headers: { "content-type": "application/json" } },
      ),
  );
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
});
async function open() {
  render(<AdministrativeStudio {...props} />);
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: "Projetos" }),
    ).toBeEnabled(),
  );
}
describe("administrative creation studio", () => {
  it("uses the administrative dark theme for the workspace and its dialogs", async () => {
    await open();
    expect(screen.getByLabelText("Nome da arte").closest("[data-theme]")).toHaveAttribute("data-theme", "dark");
    fireEvent.click(screen.getByRole("button", { name: "Projetos" }));
    expect(screen.getByRole("dialog")).toHaveAttribute("data-theme", "dark");
  });
  it("adds independent editable text, resizes it, centers it and supports undo/redo", async () => {
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Adicionar texto" }));
    fireEvent.change(screen.getByLabelText(/O que vai escrito/), {
      target: { value: "Minha arte" },
    });
    fireEvent.change(screen.getByRole("slider", { name: "Tamanho do texto" }), {
      target: { value: "85" },
    });
    await waitFor(() =>
      expect(mocks.render).toHaveBeenLastCalledWith(
        expect.objectContaining({
          textLayers: [
            expect.objectContaining({ text: "Minha arte", scale: 0.85 }),
          ],
        }),
        geometry,
        products[0].margins,
      ),
    );
    fireEvent.click(
      screen.getAllByRole("button", { name: "Texto" }).at(-1)!,
    );
    expect(
      screen.getByRole("textbox", { name: /O que vai escrito/ }),
    ).toHaveValue("Seu texto");
    fireEvent.click(
      screen.getByRole("button", { name: "Desfazer a última alteração" }),
    );
    expect(
      screen.getByRole("textbox", { name: /O que vai escrito/ }),
    ).toHaveValue("Minha arte");
    fireEvent.click(
      screen.getByRole("button", { name: "Refazer a alteração desfeita" }),
    );
    expect(
      screen.getByRole("textbox", { name: /O que vai escrito/ }),
    ).toHaveValue("Seu texto");
  });
  it("saves a small editable recipe instead of flattened images and names the tooltip for keyboard users", async () => {
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Adicionar texto" }));
    const save = screen.getByRole("button", {
      name: "Salvar projeto e manter os textos editáveis",
    });
    expect(save).toHaveAccessibleDescription(
      "Salvar projeto e manter os textos editáveis",
    );
    fireEvent.click(save);
    await screen.findByText("Salvo na empresa");
    const request = fetchMock.mock.calls.find(
      ([, options]) => options?.method === "PUT",
    );
    const body = JSON.parse(String(request?.[1]?.body));
    expect(body.document.recipe.textLayers).toHaveLength(1);
    expect(body.revision).toBe(0);
    expect(JSON.stringify(body)).not.toContain("data:image");
  });
  it("does not allow concluding when text is outside the safe area", async () => {
    mocks.render.mockResolvedValue({
      dataUrl: "data:image/png;base64,AQ==",
      truncated: false,
      outsideSafeArea: true,
      layerBounds: [],
    });
    await open();
    await screen.findByText(/Há texto fora da área segura/);
    expect(
      screen
        .getAllByRole("button", { name: "Conferir no produto" })
        .every((button) => button.hasAttribute("disabled")),
    ).toBe(true);
  });
  it("recovers another tab's pending draft as a separate project rather than overwriting the server revision", async () => {
    localStorage.setItem(
      "admin-studio:tenant:user",
      JSON.stringify({
        dirty: true,
        document: {
          name: "Edição recuperada",
          variantId: variant,
          recipe: initialStudioArtwork(),
          retouchedAssetId: null,
        },
      }),
    );
    render(<AdministrativeStudio {...props} />);
    await screen.findByText(
      "Encontramos uma edição não concluída neste navegador.",
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Recuperar como novo projeto" }),
    );
    expect(screen.getByLabelText("Nome da arte")).toHaveValue(
      "Edição recuperada",
    );
    fireEvent.click(
      screen.getByRole("button", {
        name: "Salvar projeto e manter os textos editáveis",
      }),
    );
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some(([, options]) => options?.method === "PUT"),
      ).toBe(true),
    );
    const body = JSON.parse(
      String(
        fetchMock.mock.calls.find(
          ([, options]) => options?.method === "PUT",
        )?.[1]?.body,
      ),
    );
    expect(body.revision).toBe(0);
  });
  it("exposes the conclusion destinations without approving the art", async () => {
    await open();
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Concluir" }),
      ).toBeEnabled(),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Concluir" }),
    );
    expect(
      screen.getByRole("button", { name: "Baixar arte PNG" }),
    ).toBeVisible();
    fireEvent.click(
      screen.getByRole("button", { name: "Enviar para orçamento" }),
    );
    const dialog = screen.getByRole("dialog");
    expect(
      within(dialog).getByRole("button", { name: "Novo orçamento" }),
    ).toBeVisible();
    expect(
      within(dialog).getByRole("button", { name: "Já existente" }),
    ).toBeVisible();
    expect(
      screen.queryByRole("button", { name: /aprovar/i }),
    ).not.toBeInTheDocument();
    await act(async () => {});
  });
});
describe("studio recipe validation", () => {
  const document = () => ({
    name: "Arte",
    variantId: variant,
    recipe: initialStudioArtwork(),
    retouchedAssetId: null,
  });
  it("rejects external, data and malformed asset URLs", () => {
    for (const dataUrl of [
      "https://example.test/image.png",
      "data:image/png;base64,AQ==",
      "/api/studio/assets/------------------------------------",
    ]) {
      const doc = document();
      doc.recipe.backgroundImage = {
        asset: { dataUrl, fileName: "foto.png", width: 20, height: 20 },
        scale: 1,
        offsetX: 0,
        offsetY: 0,
        fillColor: "#ffffff",
      };
      expect(studioDocumentSchema.safeParse(doc).success).toBe(false);
    }
  });
  it("bounds layer count, position and scale and keeps empty text valid", () => {
    const doc = document();
    const layer = {
      id: crypto.randomUUID(),
      text: "",
      mode: "centered" as const,
      font: "modern" as const,
      color: "#ffffff",
      scale: 0.5,
      offsetX: 0,
      offsetY: 0,
    };
    doc.recipe.textLayers = [layer];
    expect(studioDocumentSchema.safeParse(doc).success).toBe(true);
    layer.scale = 3;
    expect(studioDocumentSchema.safeParse(doc).success).toBe(false);
    layer.scale = 0.5;
    layer.offsetX = 2;
    expect(studioDocumentSchema.safeParse(doc).success).toBe(false);
    layer.offsetX = 0;
    doc.recipe.textLayers = Array.from({ length: 7 }, () => ({
      ...layer,
      id: crypto.randomUUID(),
    }));
    expect(studioDocumentSchema.safeParse(doc).success).toBe(false);
  });
});
