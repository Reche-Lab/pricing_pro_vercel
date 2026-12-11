"use client";

import React, { createContext, useContext, useRef, useState } from "react";
import type { cartView } from "@/repositories/commerce";
import type { CartLine } from "@/domain/commerce/schemas";
import type { StoreArtwork } from "./StoreArtworkTools";
import { storeRequest } from "./store-http";
import { artworkDiscountForLines } from "@/domain/commerce/artwork-benefit";
import { appendLibraryKit, libraryKitFingerprint, libraryKitLine, type LibraryKitInput, type LibraryKitResult } from "@/domain/commerce/library-cart";
import type { publicCommerceProduct } from "@/repositories/commerce";

export type PreviewFile = {
  fileName: string;
  mimeType: string;
  fileSize: number;
  dataUrl: string;
};
export type PreviewCrop = NonNullable<StoreArtwork["crop"]>;
export type PreviewArtwork = StoreArtwork & {
  source: PreviewFile;
  preparedUrl?: string;
};
type Cart = Omit<Awaited<ReturnType<typeof cartView>>, "artworks"> & {
  artworks: PreviewArtwork[];
};
type PreviewSession = {
  cart: Cart;
  update: (lines: CartLine[]) => Promise<void>;
  upload: (productId: string, file: PreviewFile) => Promise<string>;
  chooseLibrary: (artworkId: string, productId: string) => Promise<string>;
  addLibraryKit: (input: LibraryKitInput, products: ReturnType<typeof publicCommerceProduct>[], title: string) => Promise<LibraryKitResult>;
  prepare: (id: string, crop: PreviewCrop) => Promise<void>;
  approve: (id: string, lines?: CartLine[]) => Promise<{ newlyApproved: boolean; artworkDiscountCents: number | null }>;
  getArtwork: (id: string) => PreviewArtwork;
  reset: () => void;
};
const Context = createContext<PreviewSession | null>(null);
const emptyCart = (): Cart => ({
  pendingOrder: null,
  lines: [],
  revision: 0,
  calculation: null,
  customer: null,
  artworks: [],
  payments: {
    mp_enabled: false,
    manual_enabled: true,
    manual_instructions: "Simulação sem cobrança.",
  },
});

// Kept only in this layout's memory: never localStorage, buyer cookies or real orders.
export function CommercePreviewProvider({
  slug,
  children,
}: {
  slug: string;
  children: React.ReactNode;
}) {
  const [cart, setCart] = useState<Cart>(emptyCart);
  const current = useRef(cart);
  const epoch = useRef(0);
  const libraryRequests = useRef(new Map<string, { fingerprint: string; result: LibraryKitResult }>());
  const kitBusy = useRef(false);
  const api = `/api/commerce/${slug}/preview`;
  function commit(next: Cart) {
    current.current = next;
    setCart(next);
  }
  function saveArt(art: PreviewArtwork) {
    const artworks = [
      ...current.current.artworks.filter((old) => old.id !== art.id),
      art,
    ];
    const size = artworks.reduce(
      (sum, item) =>
        sum + item.source.dataUrl.length + (item.preparedUrl?.length ?? 0),
      0,
    );
    if (artworks.length > 20 || size > 24 * 1024 * 1024)
      throw new Error(
        "Limite de memória da prévia atingido. Reinicie a simulação para enviar novas artes.",
      );
    commit({ ...current.current, artworks });
  }
  function getArt(id: string) {
    const art = current.current.artworks.find((item) => item.id === id);
    if (!art)
      throw new Error("Esta arte não está mais disponível na simulação.");
    return art;
  }
  async function reprice() {
    const snapshot = current.current;
    if (!snapshot.lines.length) return null;
    const version = epoch.current;
    const calculation = await storeRequest(`${api}/price`, "POST", { lines: snapshot.lines, readyArtworkIds: snapshot.artworks.filter(art => art.approved_at && art.preparedUrl).map(art => art.id) });
    if (version === epoch.current && snapshot === current.current) commit({ ...snapshot, calculation });
    return calculation as Cart["calculation"];
  }
  return (
    <Context.Provider
      value={{
        cart,
        getArtwork: getArt,
        reset() {
          epoch.current++;
          libraryRequests.current.clear();
          commit(emptyCart());
        },
        async update(lines) {
          const revision = current.current.revision;
          const version = epoch.current;
          const calculation = await storeRequest(`${api}/price`, "POST", {
            lines,
            readyArtworkIds: current.current.artworks.filter(art => art.approved_at && art.preparedUrl).map(art => art.id),
          });
          if (
            revision !== current.current.revision ||
            version !== epoch.current
          )
            throw new Error(
              "O carrinho mudou durante a atualização. Tente novamente.",
            );
          commit({
            ...current.current,
            lines,
            calculation,
            revision: revision + 1,
          });
        },
        async chooseLibrary(artworkId, productId) {
          const version = epoch.current;
          const result = await storeRequest(`${api}/library/select`, "POST", { artworkId, productId });
          if (version !== epoch.current) throw new Error("A simulação foi reiniciada.");
          const id = crypto.randomUUID();
          saveArt({ id, product_id: productId, file_name: result.fileName, approved_at: null, crop: null, initial_crop: result.initialCrop, editing_allowed: result.editingAllowed, source: { fileName: result.fileName, mimeType: result.mimeType, fileSize: result.fileSize, dataUrl: result.dataUrl } });
          return id;
        },
        async addLibraryKit(input, products, title) {
          const fingerprint = libraryKitFingerprint(input), receipt = libraryRequests.current.get(input.requestId);
          if (receipt) {
            if (receipt.fingerprint !== fingerprint) throw new Error("Esta tentativa já foi utilizada com outros itens.");
            return { ...receipt.result, alreadyAdded: true };
          }
          if (kitBusy.current) throw new Error("Aguarde a inclusão em andamento.");
          if (libraryRequests.current.size >= 100) throw new Error("Reinicie a simulação para continuar.");
          kitBusy.current = true;
          try {
            const version = epoch.current, snapshot = current.current;
            if (snapshot.revision !== input.revision) throw new Error("O carrinho mudou. Confira a seleção e tente novamente.");
            const staged: PreviewArtwork[] = [], additions: CartLine[] = [];
            for (const item of input.items) {
              const product = products.find(p => p.id === item.productId && p.personalized && p.geometry);
              if (!product) throw new Error("Produto indisponível para esta arte.");
              const result = await storeRequest(`${api}/library/select`, "POST", { artworkId: input.artworkId, productId: item.productId });
              if (result.version && result.version !== input.artworkVersion) throw new Error("A arte foi atualizada. Reabra a galeria.");
              const id = crypto.randomUUID();
              staged.push({ id, product_id: product.id, file_name: result.fileName, approved_at: null, crop: null, initial_crop: item.crop ?? result.initialCrop, editing_allowed: result.editingAllowed, source: { fileName: result.fileName, mimeType: result.mimeType, fileSize: result.fileSize, dataUrl: result.dataUrl } });
              additions.push(libraryKitLine(product, item.quantity, title, crypto.randomUUID(), id));
            }
            const artworks = [...snapshot.artworks, ...staged], next = appendLibraryKit(snapshot.lines, additions);
            if (artworks.length > 20 || next.lines.length > 40 || artworks.reduce((sum, art) => sum + art.source.dataUrl.length + (art.preparedUrl?.length ?? 0), 0) > 24 * 1024 * 1024) throw new Error("Limite de memória da prévia atingido. Reinicie a simulação.");
            const calculation = await storeRequest(`${api}/price`, "POST", { lines: next.lines, readyArtworkIds: snapshot.artworks.filter(a => a.approved_at && a.preparedUrl).map(a => a.id) });
            if (epoch.current !== version || current.current !== snapshot) throw new Error("A simulação mudou durante a inclusão. Tente novamente.");
            const quote = await storeRequest(`${api}/price`, "POST", { lines: additions, readyArtworkIds: [] });
            if (epoch.current !== version || current.current !== snapshot) throw new Error("A simulação mudou durante a inclusão. Tente novamente.");
            const result: LibraryKitResult = { lineIds: next.lineIds, quantity: input.items.reduce((sum, item) => sum + item.quantity, 0), models: input.items.length, items: quote.items.map((item: LibraryKitResult["items"][number]) => ({ productId: item.productId, name: item.name, quantity: item.quantity, totalCents: item.totalCents })), environment: "test" };
            commit({ ...snapshot, artworks, lines: next.lines, calculation, revision: snapshot.revision + 1 });
            libraryRequests.current.set(input.requestId, { fingerprint, result });
            return result;
          } finally { kitBusy.current = false; }
        },
        async upload(productId, file) {
          const version = epoch.current;
          const source: PreviewFile = await storeRequest(
            `${api}/artworks`,
            "POST",
            { productId, ...file },
          );
          if (version !== epoch.current)
            throw new Error("A simulação foi reiniciada.");
          const id = crypto.randomUUID();
          saveArt({
            id,
            product_id: productId,
            file_name: source.fileName,
            approved_at: null,
            crop: null,
            source,
          });
          return id;
        },
        async prepare(id, crop) {
          const art = getArt(id);
          const version = epoch.current;
          const result = await storeRequest(`${api}/artworks`, "POST", {
            productId: art.product_id,
            ...art.source,
            crop,
          });
          if (version !== epoch.current)
            throw new Error("A simulação foi reiniciada.");
          saveArt({
            ...art,
            crop,
            approved_at: null,
            preparedUrl: result.dataUrl,
          });
          await reprice();
        },
        async approve(id, lines) {
          const art = getArt(id);
          if (!art.crop || !art.preparedUrl)
            throw new Error("Enquadre a arte antes de aprovar.");
          const newlyApproved = !art.approved_at;
          if (newlyApproved) saveArt({ ...art, approved_at: new Date().toISOString() });
          const version = epoch.current;
          let discount: number | null = null;
          try {
            const cartPrice = await reprice();
            const calculation = lines ? await storeRequest(`${api}/price`, "POST", {
              lines, readyArtworkIds: current.current.artworks.filter(a => a.approved_at && a.preparedUrl).map(a => a.id),
            }) : cartPrice;
            discount = artworkDiscountForLines(calculation, lines ?? current.current.lines, art.product_id, id);
          } catch {
            if (version === epoch.current) commit({ ...current.current, calculation: null });
          }
          if (version !== epoch.current) throw new Error("A simulação foi reiniciada.");
          return { newlyApproved, artworkDiscountCents: discount };
        },
      }}
    >
      {children}
    </Context.Provider>
  );
}

export function useCommercePreview() {
  return useContext(Context);
}
