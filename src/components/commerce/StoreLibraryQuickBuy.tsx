"use client";
/* eslint-disable @next/next/no-img-element */
import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Layers3,
  Loader2,
  Minus,
  Plus,
  RotateCcw,
  ShoppingBag,
  Trash2,
  WandSparkles,
} from "lucide-react";
import type { publicCommerceProduct } from "@/repositories/commerce";
import type { LibraryArtwork, LibraryCrop } from "@/domain/commerce/library";
import { suggestLibraryFrame } from "@/domain/commerce/library-framing";
import {
  libraryKitLine,
  type LibraryKitInput,
  type LibraryKitResult,
} from "@/domain/commerce/library-cart";
import { analyticsCommercePayload } from "@/domain/commerce/analytics";
import { LibraryDialog, LibraryPicture } from "./LibraryUI";
import { useCommercePreview } from "./CommercePreviewProvider";
import { useStoreAnalytics } from "./StoreAnalytics";
import { StoreProductMockup } from "./StoreProductMockup";
import { storeMoney, storeRequest } from "./store-http";
import styles from "./library.module.css";

type Product = ReturnType<typeof publicCommerceProduct>;
type Selection = {
  id: string;
  productId: string;
  quantity: string;
  crop?: LibraryCrop;
};
type KitFlight = {
  id: number;
  image: string;
  quantity: number;
  x: number;
  y: number;
  dx: number;
  dy: number;
};
export function StoreLibraryQuickBuy({
  artwork,
  products,
  slug,
  base,
  preview,
  quoting = false,
  storeName,
  onClose,
  onAdded,
}: {
  artwork: LibraryArtwork;
  products: Product[];
  slug: string;
  base: string;
  preview: boolean;
  quoting?: boolean;
  storeName?: string;
  onClose: () => void;
  onAdded?: () => Promise<void>;
}) {
  const compatible = useMemo(
    () =>
      products.filter(
        (p) =>
          artwork.product_ids.includes(p.id) && p.personalized && p.geometry,
      ),
    [products, artwork.product_ids],
  );
  const simulation = useCommercePreview(),
    analytics = useStoreAnalytics(),
    inputId = useId();
  const api = preview ? `/api/commerce/${slug}/preview` : `/api/store/${slug}`;
  const [selections, setSelections] = useState<Selection[]>(() => [
    { id: crypto.randomUUID(), productId: "", quantity: "" },
  ]);
  const [activeProduct, setActiveProduct] = useState("");
  const [quote, setQuote] = useState<{
    key: string;
    items: Array<{ id: string; unitCents: number; totalCents: number }>;
    totalCents: number;
  } | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [priceError, setPriceError] = useState("");
  const [priceAttempt, setPriceAttempt] = useState(0);
  const [result, setResult] = useState<LibraryKitResult | null>(null);
  const [flight, setFlight] = useState<KitFlight | null>(null);
  const [feedback, setFeedback] = useState({ id: 0, text: "" });
  const rowElements = useRef(new Map<string, HTMLFieldSetElement>());
  const submitButton = useRef<HTMLButtonElement>(null);
  const pendingFeedback = useRef<Selection | null>(null);
  const pendingFocus = useRef<string | null>(null);
  const feedbackSequence = useRef(0);
  const locked = useRef(false),
    attempt = useRef<LibraryKitInput | null>(null),
    frozenKey = useRef<string | null>(null);
  const source = `${api}/library/thumbnail/${artwork.id}?v=${artwork.version}`;
  let invalid = "";
  const lines = selections.flatMap((row) => {
    const product = compatible.find((p) => p.id === row.productId);
    if (!product) {
      invalid = "Escolha um produto para continuar.";
      return [];
    }
    try {
      return [
        libraryKitLine(
          product,
          Number(row.quantity),
          artwork.title,
          row.id,
          null,
        ),
      ];
    } catch (cause) {
      invalid = row.quantity.trim()
        ? (cause as Error).message
        : "Informe a quantidade para cada produto.";
      return [];
    }
  });
  const key = JSON.stringify(lines),
    currentQuote = quote?.key === key ? quote : null;
  const selected = compatible.find((p) => p.id === activeProduct);
  const activeSelection = selections.find(
    (row) => row.productId === activeProduct,
  );
  const initialFrame = useMemo(
    () =>
      selected?.geometry
        ? suggestLibraryFrame(
            artwork.width,
            artwork.height,
            selected.geometry,
            selected.margins,
          )
        : undefined,
    [selected, artwork.width, artwork.height],
  );
  const frame = activeSelection?.crop ?? initialFrame;
  const teamAvailable = Boolean(selected?.artworkOptions?.allowTeamPreparation);
  const kitItems = lines.map((line) => {
    const product = compatible.find((p) => p.id === line.productId)!;
    return {
      productId: line.productId,
      quantity: line.quantity,
      crop:
        selections.find((row) => row.id === line.id)?.crop ??
        suggestLibraryFrame(
          artwork.width,
          artwork.height,
          product.geometry!,
          product.margins,
        ),
    };
  });
  const requestKey = JSON.stringify({ key, items: kitItems });
  useEffect(() => {
    if (!lines.length || result) return;
    let active = true;
    setPriceError("");
    const timer = setTimeout(() => {
      void storeRequest(`${api}/price`, "POST", {
        lines: JSON.parse(key),
        ...(preview ? { readyArtworkIds: [] } : {}),
      })
        .then((data) => {
          if (active)
            setQuote({ key, items: data.items, totalCents: data.totalCents });
        })
        .catch((cause) => {
          if (active)
            setPriceError(
              cause instanceof Error
                ? cause.message
                : "Não foi possível calcular os preços.",
            );
        });
    }, 300);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [api, key, preview, result, lines.length, priceAttempt]);
  useEffect(() => {
    const pending = pendingFeedback.current;
    if (!pending || !currentQuote || busy || result) return;
    const row = selections.find((item) => item.id === pending.id);
    const product = compatible.find((item) => item.id === pending.productId);
    if (
      !row ||
      !product ||
      !currentQuote.items.some((item) => item.id === row.id) ||
      row.productId !== pending.productId ||
      row.quantity !== pending.quantity
    )
      return;
    pendingFeedback.current = null;
    const id = ++feedbackSequence.current;
    setFeedback({
      id,
      text: `${Number(row.quantity).toLocaleString("pt-BR")} unidades de ${product.name} selecionadas para o kit.`,
    });
    const element = rowElements.current.get(row.id);
    const from = (
      element?.querySelector("img") ?? element
    )?.getBoundingClientRect();
    const to = submitButton.current?.getBoundingClientRect();
    if (
      !from ||
      !to ||
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ||
      from.bottom < 0 ||
      from.top > window.innerHeight
    )
      return;
    const x = from.x + from.width / 2 - 24,
      y = from.y + from.height / 2 - 24;
    setFlight({
      id,
      image: product.imageUrl || source,
      quantity: Number(row.quantity),
      x,
      y,
      dx: to.x + to.width / 2 - 24 - x,
      dy: to.y + to.height / 2 - 24 - y,
    });
  }, [currentQuote, busy, result, selections, compatible, source]);
  useEffect(() => {
    if (!flight) return;
    const timeout = window.setTimeout(() => setFlight(null), 900);
    return () => window.clearTimeout(timeout);
  }, [flight]);
  useEffect(() => {
    const element =
      pendingFocus.current && rowElements.current.get(pendingFocus.current);
    if (!element) return;
    pendingFocus.current = null;
    element.querySelector("select")?.focus({ preventScroll: true });
    element.scrollIntoView?.({
      block: "nearest",
      behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
  }, [selections]);
  function change(id: string, patch: Partial<Selection>) {
    if (locked.current) return;
    setFlight(null);
    const row = selections.find((item) => item.id === id);
    if (row) pendingFeedback.current = { ...row, ...patch };
    setSelections((rows) =>
      rows.map((row) => (row.id === id ? { ...row, ...patch } : row)),
    );
    attempt.current = null;
    frozenKey.current = null;
    setError("");
    setPriceError("");
  }
  function adjustFrame(crop: LibraryCrop) {
    if (locked.current || !activeSelection) return;
    setSelections((rows) =>
      rows.map((row) =>
        row.id === activeSelection.id ? { ...row, crop } : row,
      ),
    );
    attempt.current = null;
    frozenKey.current = null;
    setError("");
  }
  async function add(event: React.FormEvent) {
    event.preventDefault();
    if (locked.current || invalid || !currentQuote) return;
    locked.current = true;
    setBusy(true);
    setError("");
    try {
      if (!attempt.current || frozenKey.current !== requestKey) {
        const cart = preview
          ? simulation?.cart
          : await storeRequest(`${api}/cart`);
        if (!cart) throw new Error("Reabra a prévia da loja.");
        attempt.current = {
          requestId: crypto.randomUUID(),
          artworkId: artwork.id,
          artworkVersion: artwork.version,
          revision: cart.revision,
          intent: quoting ? "quote" : "purchase",
          items: kitItems,
        };
        frozenKey.current = requestKey;
      }
      const response: LibraryKitResult = preview
        ? await simulation!.addLibraryKit(
            attempt.current,
            compatible,
            artwork.title,
          )
        : await storeRequest(`${api}/library/cart`, "POST", attempt.current);
      setResult(response);
      if (!preview && response.environment !== "test")
        analytics.once(
          `library-kit:${attempt.current.requestId}`,
          "add_to_cart",
          {
            ...analyticsCommercePayload(response.items),
            journey: quoting ? "quote" : "purchase",
          },
        );
      // A failed refresh cannot turn a successfully saved kit into a failed add.
      await onAdded?.().catch(() => undefined);
    } catch (cause) {
      setError(
        cause instanceof TypeError
          ? "Não foi possível confirmar a inclusão. Confira o carrinho ou tente novamente mantendo esta seleção."
          : cause instanceof Error
            ? cause.message
            : "Não foi possível adicionar os produtos. Tente novamente.",
      );
      if (
        cause &&
        typeof cause === "object" &&
        "details" in cause &&
        (cause.details as { code?: string })?.code === "cart_changed"
      ) {
        attempt.current = null;
        frozenKey.current = null;
      }
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  return (
    <LibraryDialog title={artwork.title} onClose={onClose} busy={busy} wide>
      {result ? (
        <section
          className={styles.quickSuccess}
          aria-label="Produtos adicionados"
        >
          <span className={styles.quickCheck}>
            <CheckCircle2 size={32} />
          </span>
          <h3>
            {quoting
              ? "Sua seleção entrou no orçamento"
              : "Sua seleção já está no carrinho"}
          </h3>
          <p role="status">
            {result.models} {result.models === 1 ? "modelo" : "modelos"} ·{" "}
            {result.quantity.toLocaleString("pt-BR")} unidades · arte anexada
          </p>
          <ul>
            {result.items.map((item) => (
              <li key={item.productId}>
                <Check size={15} />
                <span>{item.name}</span>
                <strong>{item.quantity} un.</strong>
              </li>
            ))}
          </ul>
          <div className={styles.actions}>
            <Link
              className={styles.primary}
              href={`${base}/${quoting ? "orcamento" : "carrinho"}`}
            >
              {quoting ? "Ver meu orçamento" : "Ir para o carrinho"}
              <ArrowRight size={17} />
            </Link>
            <button type="button" className={styles.button} onClick={onClose}>
              Continuar escolhendo artes
            </button>
          </div>
        </section>
      ) : (
        <form
          className={styles.quickForm}
          onSubmit={(event) => void add(event)}
        >
          {flight ? (
            <div
              key={flight.id}
              data-kit-flight
              aria-hidden="true"
              className={styles.quickFlight}
              style={
                {
                  left: flight.x,
                  top: flight.y,
                  "--flight-x": `${flight.dx}px`,
                  "--flight-y": `${flight.dy}px`,
                } as React.CSSProperties
              }
            >
              <img src={flight.image} alt="" />
              <span>+{flight.quantity}</span>
            </div>
          ) : null}
          <span
            className={styles.quickLive}
            role="status"
            aria-live="polite"
            aria-atomic="true"
          >
            {feedback.text}
          </span>
          <div className={styles.quickGrid}>
            <div className={styles.quickArt}>
              <LibraryPicture src={source} alt={artwork.title} />
              {artwork.description ? (
                <details className={styles.quickDescription}>
                  <summary>Sobre esta arte</summary>
                  <p>{artwork.description}</p>
                </details>
              ) : null}
            </div>
            {selected?.geometry ? (
              <div
                className={styles.quickPreview}
                aria-label={`Prévia de ${selected.name}`}
              >
                <strong>Como fica no produto</strong>
                <span className={styles.quickPreviewProduct}>
                  {selected.name}
                </span>
                <div className={styles.quickMockups}>
                  {(["front", "back"] as const).map((side) => (
                    <div key={side}>
                      <StoreProductMockup
                        sourceUrl={source}
                        geometry={selected.geometry!}
                        margins={selected.margins}
                        model={selected.artworkOptions?.mockup}
                        doubleSided={selected.artworkOptions?.doubleSided}
                        rimColor={selected.artworkOptions?.rimColor}
                        frame={frame}
                        name={selected.name}
                        fixedSide={side}
                        compact
                      />
                    </div>
                  ))}
                </div>
                {frame && initialFrame ? (
                  <fieldset className={styles.quickFrame} disabled={busy}>
                    <legend>Ajuste a imagem ao produto</legend>
                    <div className={styles.quickFrameHeading}>
                      <label htmlFor={`${inputId}-scale`}>
                        Tamanho da imagem
                      </label>
                      <span aria-hidden="true">
                        {Math.round(frame.scale * 100)}%
                      </span>
                      <button
                        type="button"
                        className={styles.iconButton}
                        title="Restaurar o enquadramento centralizado sugerido para este produto"
                        aria-label="Centralizar e ajustar imagem"
                        onClick={() => adjustFrame(initialFrame)}
                      >
                        <RotateCcw size={16} />
                      </button>
                    </div>
                    <div className={styles.quickFrameScale}>
                      <button
                        type="button"
                        className={styles.iconButton}
                        title="Diminuir a imagem no produto"
                        aria-label="Diminuir imagem"
                        disabled={busy || frame.scale <= 0.1}
                        onClick={() =>
                          adjustFrame({
                            ...frame,
                            scale: Math.max(
                              0.1,
                              Math.round((frame.scale - 0.05) * 100) / 100,
                            ),
                          })
                        }
                      >
                        <Minus size={16} />
                      </button>
                      <input
                        id={`${inputId}-scale`}
                        type="range"
                        min="0.1"
                        max="5"
                        step="any"
                        value={frame.scale}
                        aria-valuetext={`${Math.round(frame.scale * 100)}%`}
                        title="Ajustar o tamanho da imagem no produto"
                        onChange={(event) =>
                          adjustFrame({
                            ...frame,
                            scale: Number(event.target.value),
                          })
                        }
                      />
                      <button
                        type="button"
                        className={styles.iconButton}
                        title="Aumentar a imagem no produto"
                        aria-label="Aumentar imagem"
                        disabled={busy || frame.scale >= 5}
                        onClick={() =>
                          adjustFrame({
                            ...frame,
                            scale: Math.min(
                              5,
                              Math.round((frame.scale + 0.05) * 100) / 100,
                            ),
                          })
                        }
                      >
                        <Plus size={16} />
                      </button>
                    </div>
                    <small>
                      Encaixe centralizado sugerido. Confira textos e bordas; a
                      aprovação será feita no carrinho.
                    </small>
                  </fieldset>
                ) : null}
                <small>
                  Simulação ilustrativa com a mesma arte no produto.
                </small>
                <div className={styles.quickPending}>
                  <WandSparkles size={18} aria-hidden="true" />
                  <p>
                    No carrinho, você pode{" "}
                    <strong>ajustar o tamanho da imagem ao produto</strong>
                    {teamAvailable ? (
                      <>
                        {" "}
                        ou deixar os ajustes finais com{" "}
                        {storeName
                          ? `a equipe da ${storeName}`
                          : "a nossa equipe"}
                        .
                      </>
                    ) : (
                      <> e conferir o enquadramento antes de aprovar.</>
                    )}
                  </p>
                </div>
              </div>
            ) : null}
            <div className={styles.quickProducts}>
              <header>
                <span className={styles.eyebrow}>
                  <Layers3 size={15} />
                  Uma arte, várias possibilidades
                </span>
                <h3>Monte seu kit com esta arte</h3>
                <p className={styles.quickIntro}>
                  Combine produtos diferentes e escolha a quantidade de cada um.
                </p>
              </header>
              {!compatible.length ? (
                <p role="status" className={styles.hint}>
                  Esta arte não possui um produto disponível no momento.
                </p>
              ) : null}
              {selections.map((row, index) => {
                const product = compatible.find((p) => p.id === row.productId),
                  price = currentQuote?.items.find(
                    (item) => item.id === row.id,
                  );
                return (
                  <fieldset
                    key={row.id}
                    ref={(element) => {
                      if (element) rowElements.current.set(row.id, element);
                      else rowElements.current.delete(row.id);
                    }}
                    className={styles.quickRow}
                    data-selected={Boolean(product)}
                    disabled={busy}
                    onFocus={() => {
                      if (row.productId) setActiveProduct(row.productId);
                    }}
                  >
                    <legend>
                      <span>{index + 1}</span> Produto do kit
                    </legend>
                    <div className={styles.quickProductSelect}>
                      {product?.imageUrl ? (
                        <img
                          src={product.imageUrl}
                          alt=""
                          width={52}
                          height={52}
                        />
                      ) : (
                        <ShoppingBag size={26} aria-hidden="true" />
                      )}
                      <div className={styles.field}>
                        <label
                          className={styles.quickLive}
                          htmlFor={`${inputId}-${index}-product`}
                        >
                          Modelo
                        </label>
                        <select
                          id={`${inputId}-${index}-product`}
                          value={row.productId}
                          title={
                            product?.name || "Selecione um produto para o kit"
                          }
                          onChange={(event) => {
                            const next = compatible.find(
                              (p) => p.id === event.target.value,
                            );
                            change(row.id, {
                              productId: event.target.value,
                              quantity: next ? String(next.minQuantity) : "",
                              crop: undefined,
                            });
                            setActiveProduct(event.target.value);
                          }}
                        >
                          <option value="">Selecione o produto</option>
                          {compatible
                            .filter(
                              (p) =>
                                p.id === row.productId ||
                                !selections.some(
                                  (other) => other.productId === p.id,
                                ),
                            )
                            .map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name}
                              </option>
                            ))}
                        </select>
                      </div>
                      {selections.length > 1 ? (
                        <button
                          type="button"
                          className={styles.iconButton}
                          title="Remover produto do kit"
                          aria-label={`Remover produto ${index + 1}`}
                          onClick={() => {
                            if (activeProduct === row.productId)
                              setActiveProduct(
                                selections.find(
                                  (item) =>
                                    item.id !== row.id && item.productId,
                                )?.productId ?? "",
                              );
                            setSelections((rows) =>
                              rows.filter((r) => r.id !== row.id),
                            );
                            attempt.current = null;
                            setError("");
                          }}
                        >
                          <Trash2 size={17} />
                        </button>
                      ) : null}
                    </div>
                    {product ? (
                      <>
                        <div className={styles.quickQuantity}>
                          <div className={styles.field}>
                            <label htmlFor={`${inputId}-${index}-quantity`}>
                              Quantidade
                            </label>
                            <div className={styles.quickStepper}>
                              <button
                                type="button"
                                title="Diminuir quantidade"
                                aria-label={`Diminuir quantidade do produto ${index + 1}`}
                                disabled={
                                  Number(row.quantity) <= product.minQuantity
                                }
                                onClick={() =>
                                  change(row.id, {
                                    quantity: String(
                                      Math.max(
                                        product.minQuantity,
                                        Number(row.quantity) - 1,
                                      ),
                                    ),
                                  })
                                }
                              >
                                <Minus size={16} />
                              </button>
                              <input
                                id={`${inputId}-${index}-quantity`}
                                value={row.quantity}
                                inputMode="numeric"
                                pattern="[0-9]+"
                                required
                                onChange={(event) =>
                                  change(row.id, {
                                    quantity: event.target.value,
                                  })
                                }
                              />
                              <button
                                type="button"
                                title="Aumentar quantidade"
                                aria-label={`Aumentar quantidade do produto ${index + 1}`}
                                disabled={
                                  Number(row.quantity) >= product.maxQuantity
                                }
                                onClick={() =>
                                  change(row.id, {
                                    quantity: String(
                                      Math.min(
                                        product.maxQuantity,
                                        Math.max(
                                          product.minQuantity,
                                          Number(row.quantity),
                                        ) + 1,
                                      ),
                                    ),
                                  })
                                }
                              >
                                <Plus size={16} />
                              </button>
                            </div>
                          </div>
                          <div className={styles.quickRowPrice}>
                            <span>Por unidade</span>
                            {price ? (
                              <>
                                <strong>{storeMoney(price.unitCents)}</strong>
                                {price.unitCents <
                                product.offer.originalUnitCents ? (
                                  <del>
                                    {storeMoney(
                                      product.offer.originalUnitCents,
                                    )}
                                  </del>
                                ) : null}
                                <small>
                                  Subtotal {storeMoney(price.totalCents)}
                                </small>
                              </>
                            ) : (
                              <span>
                                {row.quantity.trim()
                                  ? "Calculando…"
                                  : "Informe a quantidade"}
                              </span>
                            )}
                          </div>
                        </div>
                        <div className={styles.quickRowMeta}>
                          <small className={styles.hint}>
                            {product.minQuantity} a{" "}
                            {product.maxQuantity.toLocaleString("pt-BR")}{" "}
                            unidades
                            {product.artworkOptions?.doubleSided
                              ? " · mesma arte na frente e no verso"
                              : ""}
                          </small>
                          {product.offer.maxDiscountPercent > 0 ? (
                            <span className={styles.quickDiscount}>
                              Até −{product.offer.maxDiscountPercent}% por
                              quantidade
                            </span>
                          ) : null}
                        </div>
                      </>
                    ) : null}
                  </fieldset>
                );
              })}
              {selections.length < Math.min(10, compatible.length) ? (
                <button
                  type="button"
                  className={styles.quickAddModel}
                  aria-label="Adicionar outro produto com esta arte"
                  disabled={busy || selections.some((row) => !row.productId)}
                  onClick={() => {
                    const id = crypto.randomUUID();
                    pendingFocus.current = id;
                    setSelections((rows) => [
                      ...rows,
                      { id, productId: "", quantity: "" },
                    ]);
                    attempt.current = null;
                    pendingFeedback.current = null;
                    setError("");
                  }}
                >
                  <span className={styles.quickAddIcon}>
                    <Plus size={20} />
                  </span>
                  <span>
                    <strong>Adicionar outro produto com esta arte</strong>
                    <small>Mais modelos para completar seu kit</small>
                  </span>
                  <ArrowRight size={17} />
                  {feedback.id ? (
                    <span
                      key={feedback.id}
                      className={styles.quickAddEcho}
                      aria-hidden="true"
                    />
                  ) : null}
                </button>
              ) : null}
            </div>
          </div>
          <footer className={styles.quickFooter}>
            <div>
              <span>
                Seu kit · {lines.length}{" "}
                {lines.length === 1 ? "modelo" : "modelos"} ·{" "}
                {lines
                  .reduce((sum, line) => sum + line.quantity, 0)
                  .toLocaleString("pt-BR")}{" "}
                unidades
              </span>
              <strong>
                {currentQuote
                  ? storeMoney(currentQuote.totalCents)
                  : "Escolha produto e quantidade"}
              </strong>
              <small>Produtos selecionados · frete no carrinho</small>
            </div>
            <button
              type="submit"
              ref={submitButton}
              data-kit-submit
              className={styles.primary}
              disabled={busy || !currentQuote || Boolean(invalid || priceError)}
            >
              {busy ? (
                <Loader2 size={18} className="animate-spin" />
              ) : (
                <ShoppingBag size={18} />
              )}
              <span>
                {busy
                  ? "Adicionando sua seleção…"
                  : quoting
                    ? "Adicionar ao orçamento"
                    : "Adicionar ao carrinho"}
              </span>
              {feedback.id ? (
                <span
                  key={feedback.id}
                  className={styles.quickButtonEcho}
                  aria-hidden="true"
                />
              ) : null}
            </button>
            {error || priceError ? (
              <p
                role="alert"
                className={`${styles.error} ${styles.quickError}`}
              >
                {error || priceError}
                {error ? (
                  <>
                    {" "}
                    <Link
                      href={`${base}/${quoting ? "orcamento" : "carrinho"}`}
                    >
                      Conferir carrinho
                    </Link>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setPriceAttempt((value) => value + 1)}
                  >
                    Tentar calcular novamente
                  </button>
                )}
              </p>
            ) : null}
            {invalid && selections.some((row) => row.productId) ? (
              <p role="status" className={styles.quickValidation}>
                {invalid}
              </p>
            ) : null}
          </footer>
        </form>
      )}
    </LibraryDialog>
  );
}
