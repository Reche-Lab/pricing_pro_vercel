import React from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StoreLibraryQuickBuy } from "@/components/commerce/StoreLibraryQuickBuy";
import {
  CommercePreviewProvider,
  useCommercePreview,
} from "@/components/commerce/CommercePreviewProvider";
import { storeRequest } from "@/components/commerce/store-http";
import { discoveryProduct } from "../fixtures/commerce-discovery";
import type { LibraryArtwork } from "@/domain/commerce/library";
import type { LibraryKitInput } from "@/domain/commerce/library-cart";
vi.mock("@/components/commerce/store-http", () => ({
  storeRequest: vi.fn(),
  storeMoney: (cents: number) => `R$ ${(cents / 100).toFixed(2)}`,
}));
vi.mock("@/components/commerce/StoreProductMockup", () => ({
  StoreProductMockup: ({
    name,
    fixedSide,
    doubleSided,
    frame,
  }: {
    name: string;
    fixedSide: string;
    doubleSided: boolean;
    frame: { scale: number };
  }) => (
    <div
      role="img"
      aria-label={`${name} ${fixedSide}`}
      data-double-sided={doubleSided}
      data-scale={frame.scale}
    />
  ),
}));
const second = {
  ...discoveryProduct,
  id: "22222222-2222-4222-8222-222222222222",
  name: "Chaveiro",
  artworkOptions: {
    allowTeamPreparation: true,
    doubleSided: true,
    discountFixedCents: 1000,
    maxDiscountPercent: 10,
  },
};
const products = [discoveryProduct, second];
const art: LibraryArtwork = {
  id: "33333333-3333-4333-8333-333333333333",
  version: "44444444-4444-4444-8444-444444444444",
  title: "Janeiro Branco",
  description: "Arte da campanha",
  product_ids: products.map((p) => p.id),
  campaign_ids: [],
  tags: [],
  category_id: null,
  editable: true,
  status: "published",
  revision: 1,
  file_name: "arte.webp",
  width: 100,
  height: 100,
};
const response = (input: LibraryKitInput) => ({
  lineIds: input.items.map((i) => i.productId),
  models: input.items.length,
  quantity: input.items.reduce((sum, i) => sum + i.quantity, 0),
  items: input.items.map((i) => ({
    ...i,
    name: products.find((p) => p.id === i.productId)!.name,
    totalCents: i.quantity * 400,
  })),
  environment: "production",
});
function setupRequests() {
  vi.mocked(storeRequest).mockImplementation(async (url, _method, body) => {
    if (url.endsWith("/price")) {
      const { lines } = body as {
        lines: Array<{ id: string; productId: string; quantity: number }>;
      };
      const items = lines.map((line) => ({
        ...line,
        name: products.find((p) => p.id === line.productId)?.name ?? "Produto",
        unitCents: 400,
        totalCents: line.quantity * 400,
      }));
      return {
        items,
        totalCents: items.reduce((sum, i) => sum + i.totalCents, 0),
      };
    }
    if (url.endsWith("/library/select"))
      return {
        version: art.version,
        title: art.title,
        fileName: "arte.webp",
        mimeType: "image/webp",
        fileSize: 1,
        dataUrl: "data:image/webp;base64,AA==",
        initialCrop: null,
        editingAllowed: true,
      };
    if (url.endsWith("/library/cart")) return response(body as LibraryKitInput);
    return { revision: 4, lines: [] };
  });
}
beforeEach(() => {
  vi.stubGlobal("React", React);
  setupRequests();
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});
function mount(preview = false, quoting = false) {
  const node = (
    <StoreLibraryQuickBuy
      artwork={art}
      products={products}
      slug="shop"
      base={preview ? "/commerce/shop/preview" : "/loja/shop"}
      preview={preview}
      quoting={quoting}
      storeName="Ground Shop"
      onClose={vi.fn()}
    />
  );
  return render(
    preview ? (
      <CommercePreviewProvider slug="shop">
        {node}
        <Probe />
      </CommercePreviewProvider>
    ) : (
      node
    ),
  );
}
function Probe() {
  const preview = useCommercePreview();
  return (
    <output aria-label="Itens simulados">
      {JSON.stringify({
        lines: preview?.cart.lines,
        artworks: preview?.cart.artworks,
      })}
    </output>
  );
}
async function select(index = 0, productId = products[index].id) {
  fireEvent.change(screen.getAllByRole("combobox", { name: "Modelo" })[index], {
    target: { value: productId },
  });
  await waitFor(() =>
    expect(
      screen.getByRole("button", {
        name: /Adicionar ao carrinho|Adicionar ao orçamento/,
      }),
    ).toBeEnabled(),
  );
}
describe("campaign quick purchase", () => {
  it("adjusts the live preview per product, preserves it in the cart and keeps approval pending", async () => {
    mount(true);
    await select();
    const scale = screen.getByRole("slider", { name: "Tamanho da imagem" });
    expect(Number((scale as HTMLInputElement).value)).toBeLessThan(1);
    fireEvent.change(scale, { target: { value: "1.35" } });
    expect(
      screen.getByRole("img", { name: `${discoveryProduct.name} front` }),
    ).toHaveAttribute("data-scale", "1.35");
    expect(
      screen
        .getByText(/No carrinho, você pode/)
        .closest('[aria-label^="Prévia de"]'),
    ).toContainElement(
      screen.getByText("Simulação ilustrativa com a mesma arte no produto."),
    );
    fireEvent.click(
      screen.getByRole("button", {
        name: "Adicionar outro produto com esta arte",
      }),
    );
    await select(1);
    fireEvent.change(
      screen.getByRole("slider", { name: "Tamanho da imagem" }),
      { target: { value: "0.65" } },
    );
    fireEvent.focus(screen.getAllByRole("combobox", { name: "Modelo" })[0]);
    expect(
      screen.getByRole("slider", { name: "Tamanho da imagem" }),
    ).toHaveValue("1.35");
    fireEvent.click(
      screen.getByRole("button", { name: "Adicionar ao carrinho" }),
    );
    await screen.findByRole("region", { name: "Produtos adicionados" });
    const state = JSON.parse(
      screen.getByLabelText("Itens simulados").textContent!,
    );
    expect(
      state.artworks.map(
        (item: { initial_crop: { scale: number } }) => item.initial_crop.scale,
      ),
    ).toEqual([1.35, 0.65]);
    expect(
      state.artworks.every(
        (item: { approved_at: unknown; crop: unknown }) =>
          !item.approved_at && !item.crop,
      ),
    ).toBe(true);
  });
  it("resets the suggested frame without repricing or changing quantities", async () => {
    mount();
    await select();
    const priceCalls = () =>
      vi
        .mocked(storeRequest)
        .mock.calls.filter(([url]) => url.endsWith("/price")).length;
    const count = priceCalls();
    const initial = (
      screen.getByRole("slider", {
        name: "Tamanho da imagem",
      }) as HTMLInputElement
    ).value;
    fireEvent.click(screen.getByRole("button", { name: "Aumentar imagem" }));
    expect(
      (
        screen.getByRole("slider", {
          name: "Tamanho da imagem",
        }) as HTMLInputElement
      ).value,
    ).not.toBe(initial);
    fireEvent.click(
      screen.getByRole("button", { name: "Centralizar e ajustar imagem" }),
    );
    expect(
      screen.getByRole("slider", { name: "Tamanho da imagem" }),
    ).toHaveValue(initial);
    expect(screen.getByRole("textbox", { name: "Quantidade" })).toHaveValue(
      "10",
    );
    expect(priceCalls()).toBe(count);
  });
  it("celebrates a valid quantity as a kit selection without submitting the cart", async () => {
    mount();
    await select();
    fireEvent.change(screen.getByRole("textbox", { name: "Quantidade" }), {
      target: { value: "35" },
    });
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("35 unidades"),
    );
    expect(document.querySelector("[data-kit-flight]")).toHaveTextContent(
      "+35",
    );
    expect(
      screen.getByRole("heading", { name: "Monte seu kit com esta arte" }),
    ).toBeInTheDocument();
    expect(
      vi
        .mocked(storeRequest)
        .mock.calls.some(([url]) => url.endsWith("/library/cart")),
    ).toBe(false);
  });
  it("respects reduced motion while announcing the updated kit", async () => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({ matches: true })),
    );
    mount();
    await select();
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("10 unidades"),
    );
    expect(document.querySelector("[data-kit-flight]")).toBeNull();
    expect(
      screen.getByRole("button", { name: "Adicionar ao carrinho" }),
    ).toBeEnabled();
  });
  it("focuses the next model and keeps the previous product preview while building the kit", async () => {
    mount();
    await select();
    fireEvent.click(
      screen.getByRole("button", {
        name: "Adicionar outro produto com esta arte",
      }),
    );
    expect(
      screen.getAllByRole("combobox", { name: "Modelo" })[1],
    ).toHaveFocus();
    expect(screen.getByText("Subtotal R$ 40.00")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Adicionar ao carrinho" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("img", { name: `${discoveryProduct.name} front` }),
    ).toBeInTheDocument();
    fireEvent.change(screen.getAllByRole("combobox", { name: "Modelo" })[1], {
      target: { value: second.id },
    });
    expect(
      screen.getByRole("img", { name: `${second.name} front` }),
    ).toBeInTheDocument();
  });
  it("names the tenant team only when its chosen products allow team preparation", async () => {
    mount();
    await select();
    expect(screen.getByText(/No carrinho, você pode/)).not.toHaveTextContent(
      "equipe da Ground Shop",
    );
    await select(0, second.id);
    expect(screen.getByText(/No carrinho, você pode/)).toHaveTextContent(
      "equipe da Ground Shop",
    );
  });
  it("retries a price lookup without losing the chosen model or quantity", async () => {
    const original = vi.mocked(storeRequest).getMockImplementation()!;
    let failed = false;
    vi.mocked(storeRequest).mockImplementation(async (...args) => {
      if (args[0].endsWith("/price") && !failed) {
        failed = true;
        throw new Error("Preço indisponível");
      }
      return original(...args);
    });
    mount();
    fireEvent.change(screen.getByRole("combobox", { name: "Modelo" }), {
      target: { value: products[0].id },
    });
    await screen.findByRole("alert");
    fireEvent.click(
      screen.getByRole("button", { name: "Tentar calcular novamente" }),
    );
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Adicionar ao carrinho" }),
      ).toBeEnabled(),
    );
    expect(screen.getByRole("textbox", { name: "Quantidade" })).toHaveValue(
      "10",
    );
  });
  it("does not partially change the preview cart if the second artwork cannot be loaded", async () => {
    const original = vi.mocked(storeRequest).getMockImplementation()!;
    let selected = 0;
    vi.mocked(storeRequest).mockImplementation(async (...args) => {
      if (args[0].endsWith("/library/select") && ++selected === 2)
        throw new Error("Arte indisponível");
      return original(...args);
    });
    mount(true);
    await select();
    fireEvent.click(
      screen.getByRole("button", {
        name: "Adicionar outro produto com esta arte",
      }),
    );
    await select(1);
    fireEvent.click(
      screen.getByRole("button", { name: "Adicionar ao carrinho" }),
    );
    await screen.findByRole("alert");
    expect(
      JSON.parse(screen.getByLabelText("Itens simulados").textContent!),
    ).toEqual({ lines: [], artworks: [] });
  });
  it("adds a single product and art without opening another product page or approving it", async () => {
    mount();
    await select();
    fireEvent.change(screen.getByRole("textbox", { name: "Quantidade" }), {
      target: { value: "50" },
    });
    await waitFor(() =>
      expect(screen.getByText("Subtotal R$ 200.00")).toBeInTheDocument(),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Adicionar ao carrinho" }),
    );
    await screen.findByRole("region", { name: "Produtos adicionados" });
    expect(storeRequest).toHaveBeenCalledWith(
      "/api/store/shop/library/cart",
      "POST",
      expect.objectContaining({
        artworkId: art.id,
        artworkVersion: art.version,
        revision: 4,
        items: [
          expect.objectContaining({
            productId: discoveryProduct.id,
            quantity: 50,
            crop: expect.objectContaining({ offsetX: 0, offsetY: 0 }),
          }),
        ],
      }),
    );
    expect(
      screen.getByRole("link", { name: "Ir para o carrinho" }),
    ).toHaveAttribute("href", "/loja/shop/carrinho");
    expect(
      vi
        .mocked(storeRequest)
        .mock.calls.some(
          ([url]) => url.includes("/approve") || url.includes("/artworks"),
        ),
    ).toBe(false);
  });
  it("builds two different models with independent quantities and one cart mutation", async () => {
    mount();
    await select();
    fireEvent.click(
      screen.getByRole("button", {
        name: "Adicionar outro produto com esta arte",
      }),
    );
    await select(1);
    fireEvent.change(
      screen.getAllByRole("textbox", { name: "Quantidade" })[0],
      { target: { value: "50" } },
    );
    fireEvent.change(
      screen.getAllByRole("textbox", { name: "Quantidade" })[1],
      { target: { value: "20" } },
    );
    await waitFor(() =>
      expect(screen.getByText("Subtotal R$ 80.00")).toBeInTheDocument(),
    );
    expect(
      screen.getByText(/mesma arte na frente e no verso/),
    ).toBeInTheDocument();
    expect(
      within(
        screen.getAllByRole("combobox", { name: "Modelo" })[1],
      ).queryByRole("option", { name: discoveryProduct.name }),
    ).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Adicionar ao carrinho" }),
    );
    await screen.findByText("2 modelos · 70 unidades · arte anexada");
    const calls = vi
      .mocked(storeRequest)
      .mock.calls.filter(([url]) => url.endsWith("/library/cart"));
    expect(calls).toHaveLength(1);
    expect(calls[0][2]).toMatchObject({
      items: [
        { productId: discoveryProduct.id, quantity: 50 },
        { productId: second.id, quantity: 20 },
      ],
    });
  });
  it("allows clearing the quantity without injecting zero and blocks invalid kits", async () => {
    mount();
    await select();
    const input = screen.getByRole("textbox", { name: "Quantidade" });
    fireEvent.change(input, { target: { value: "" } });
    expect(input).toHaveValue("");
    expect(
      screen.getByRole("button", { name: "Adicionar ao carrinho" }),
    ).toBeDisabled();
    expect(
      screen.getByText("Informe a quantidade para cada produto."),
    ).toBeInTheDocument();
  });
  it("reuses the same request identity after an uncertain error instead of adding twice", async () => {
    const original = vi.mocked(storeRequest).getMockImplementation()!;
    let count = 0;
    vi.mocked(storeRequest).mockImplementation(async (...args) => {
      if (args[0].endsWith("/library/cart") && count++ === 0)
        throw new Error("Conexão interrompida");
      return original(...args);
    });
    mount();
    await select();
    fireEvent.click(
      screen.getByRole("button", { name: "Adicionar ao carrinho" }),
    );
    await screen.findByRole("alert");
    fireEvent.click(
      screen.getByRole("button", { name: "Adicionar ao carrinho" }),
    );
    await screen.findByRole("region", { name: "Produtos adicionados" });
    const calls = vi
      .mocked(storeRequest)
      .mock.calls.filter(([url]) => url.endsWith("/library/cart"));
    expect(calls).toHaveLength(2);
    expect(calls[0][2]).toEqual(calls[1][2]);
  });
  it("blocks repeated submissions and closing while saving", async () => {
    const original = vi.mocked(storeRequest).getMockImplementation()!;
    let finish: (value: unknown) => void = () => {};
    vi.mocked(storeRequest).mockImplementation(async (...args) =>
      args[0].endsWith("/library/cart")
        ? new Promise((resolve) => {
            finish = resolve;
          })
        : original(...args),
    );
    mount();
    await select();
    const button = screen.getByRole("button", {
      name: "Adicionar ao carrinho",
    });
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Fechar janela" }),
      ).toBeDisabled(),
    );
    const calls = vi
      .mocked(storeRequest)
      .mock.calls.filter(([url]) => url.endsWith("/library/cart"));
    expect(calls).toHaveLength(1);
    await act(async () => {
      finish(response(calls[0][2] as LibraryKitInput));
    });
  });
  it("preserves quotation intent and sends the customer back to the quotation", async () => {
    mount(false, true);
    await select();
    fireEvent.click(
      screen.getByRole("button", { name: "Adicionar ao orçamento" }),
    );
    await screen.findByRole("region", { name: "Produtos adicionados" });
    expect(
      screen.getByRole("link", { name: "Ver meu orçamento" }),
    ).toHaveAttribute("href", "/loja/shop/orcamento");
    expect(
      vi
        .mocked(storeRequest)
        .mock.calls.find(([url]) => url.endsWith("/library/cart"))?.[2],
    ).toMatchObject({ intent: "quote" });
  });
  it("simulates a kit without any real cart mutation and keeps approval pending", async () => {
    mount(true);
    await select();
    fireEvent.click(
      screen.getByRole("button", {
        name: "Adicionar outro produto com esta arte",
      }),
    );
    await select(1);
    fireEvent.click(
      screen.getByRole("button", { name: "Adicionar ao carrinho" }),
    );
    await screen.findByRole("region", { name: "Produtos adicionados" });
    const state = JSON.parse(
      screen.getByLabelText("Itens simulados").textContent!,
    );
    expect(state.lines).toHaveLength(2);
    expect(state.artworks).toHaveLength(2);
    expect(
      state.artworks.every((a: { approved_at: unknown }) => !a.approved_at),
    ).toBe(true);
    expect(state.lines[1].backArtworkId).toBe(state.lines[1].artworkId);
    expect(
      vi
        .mocked(storeRequest)
        .mock.calls.every(([url]) =>
          url.startsWith("/api/commerce/shop/preview/"),
        ),
    ).toBe(true);
  });
});
