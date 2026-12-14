"use client";
import React, { useEffect, useRef, useState } from "react";
import { ArrowUpRight, FilePlus2, Send } from "lucide-react";
import type { StudioBackgroundAsset } from "@/domain/commerce/studio-background";
import type { StudioProduct } from "@/domain/artwork/creation-studio";
import { studioBlobDataUrl } from "@/components/commerce/studio-image";
import { StudioDialog } from "./StudioControls";
import { studioRequest } from "./useStudioProject";
import styles from "./studio.module.css";

type Item = {
  id: string;
  name: string;
  variantId: string;
  quantity: number;
  artworks: { id: string; name: string; quantity: number | null }[];
};
export function StudioQuoteDialog({
  product,
  name,
  platforms,
  initialQuoteId,
  initialItemId,
  output,
  onClose,
}: {
  product: StudioProduct;
  name: string;
  platforms: { id: string; name: string }[];
  initialQuoteId?: string;
  initialItemId?: string;
  output: () => Promise<StudioBackgroundAsset & { id: string }>;
  onClose: () => void;
}) {
  const [mode, setMode] = useState<"existing" | "new">(
    initialQuoteId ? "existing" : "new",
  );
  const [quotes, setQuotes] = useState<
    { id: string; customer_name: string | null }[]
  >([]);
  const [quoteId, setQuoteId] = useState(initialQuoteId ?? ""),
    [itemId, setItemId] = useState(initialItemId ?? ""),
    [items, setItems] = useState<Item[]>([]);
  const [locked, setLocked] = useState(false),
    [loading, setLoading] = useState(false);
  const [parent, setParent] = useState(""),
    [quantity, setQuantity] = useState("1");
  const [customer, setCustomer] = useState(""),
    [platformId, setPlatformId] = useState(platforms[0]?.id ?? "");
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [success, setSuccess] = useState("");
  const operationId = useRef(crypto.randomUUID()),
    uncertain = useRef(false);
  useEffect(() => {
    let active = true;
    void studioRequest<{ quotes: typeof quotes }>("/api/studio/quotes")
      .then((data) => {
        if (active) setQuotes(data.quotes);
      })
      .catch((error) => {
        if (active) setError(error.message);
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (!quoteId) {
      setItems([]);
      return;
    }
    let active = true;
    setLoading(true);
    setError("");
    setItems([]);
    setParent("");
    void studioRequest<{ items: Item[]; quote: { locked: boolean } }>(
      `/api/studio/quotes?quoteId=${quoteId}`,
    )
      .then((data) => {
        if (!active) return;
        const matching = data.items.filter(
          (item) => item.variantId === product.id,
        );
        setItems(matching);
        setLocked(data.quote.locked);
        const item =
          matching.find((i) => i.id === initialItemId) ?? matching[0];
        setItemId(item?.id ?? "");
        setQuantity(String(item?.quantity ?? 1));
      })
      .catch((error) => {
        if (active) setError(error.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [quoteId, product.id, initialItemId]);
  const selected = items.find((item) => item.id === itemId);
  async function send() {
    if (busy || success || uncertain.current) return;
    setBusy(true);
    setError("");
    try {
      if (
        !(mode === "existing" && parent) &&
        (!Number.isInteger(Number(quantity)) ||
          Number(quantity) < 1 ||
          Number(quantity) > 50000)
      )
        throw new Error("Informe uma quantidade inteira entre 1 e 50.000.");
      if (mode === "new" && (customer.trim().length < 2 || !platformId))
        throw new Error("Informe o cliente e escolha um canal de venda.");
      const asset = await output();
      if (mode === "existing") {
        const result = await studioRequest<{ quoteId: string }>(
          "/api/studio/quotes",
          {
            operationId: operationId.current,
            assetId: asset.id,
            variantId: product.id,
            quoteId,
            itemId,
            name,
            parentArtworkId: parent || null,
            quantity: parent ? null : Number(quantity),
          },
        );
        setSuccess(result.quoteId);
      } else {
        const response = await fetch(asset.dataUrl, { cache: "no-store" });
        if (!response.ok)
          throw new Error("Não foi possível abrir a arte final.");
        const file = await response.blob();
        if (file.size > 3 * 1024 * 1024)
          throw new Error("A arte final ultrapassa 3 MB. Simplifique o fundo.");
        const dataUrl = await studioBlobDataUrl(file);
        // Quote creation has no idempotent API; an ambiguous transport failure must not silently create duplicates.
        uncertain.current = true;
        const result = await studioRequest<{ quote: { id: string } }>(
          "/api/quotes",
          {
            productVariantId: product.id,
            platformRuleId: platformId,
            quantity: Number(quantity),
            customerName: customer.trim(),
            artworkName: name,
            artworkFile: {
              fileName: asset.fileName,
              mimeType: file.type,
              fileSize: file.size,
              dataUrl,
            },
          },
        );
        uncertain.current = false;
        setSuccess(result.quote.id);
      }
    } catch (error) {
      setError(
        (error instanceof Error
          ? error.message
          : "Não foi possível enviar a arte.") +
          (uncertain.current
            ? " Confira a lista de orçamentos antes de tentar novamente para evitar duplicidade."
            : ""),
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <StudioDialog
      title="Enviar arte para orçamento"
      onClose={onClose}
      busy={busy}
    >
      {success ? (
        <div className={styles.dialogBody}>
          <h3>Arte enviada para revisão</h3>
          <p>
            O orçamento recebeu a imagem. A aprovação continua sendo uma etapa
            separada.
          </p>
          <a className={styles.primary} href={`/quotes/${success}`}>
            <ArrowUpRight size={17} /> Abrir orçamento
          </a>
        </div>
      ) : (
        <div className={styles.dialogBody}>
          <div className={styles.segments} aria-label="Destino da arte">
            <button
              type="button"
              disabled={busy}
              aria-pressed={mode === "new"}
              onClick={() => setMode("new")}
            >
              <FilePlus2 size={16} /> Novo orçamento
            </button>
            <button
              type="button"
              disabled={busy}
              aria-pressed={mode === "existing"}
              onClick={() => setMode("existing")}
            >
              <Send size={16} /> Já existente
            </button>
          </div>
          <p className={styles.muted}>{product.name}</p>
          <fieldset disabled={busy} className={styles.fields}>
            {mode === "new" ? (
              <>
                <label>
                  Nome do cliente
                  <input
                    value={customer}
                    maxLength={160}
                    autoComplete="name"
                    onChange={(e) => setCustomer(e.target.value)}
                  />
                </label>
                <label>
                  Canal de venda
                  <select
                    aria-label="Canal de venda"
                    value={platformId}
                    onChange={(e) => setPlatformId(e.target.value)}
                  >
                    <option value="">Selecionar canal</option>
                    {platforms.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            ) : (
              <>
                <label>
                  Orçamento
                  <select
                    aria-label="Orçamento"
                    value={quoteId}
                    onChange={(e) => setQuoteId(e.target.value)}
                  >
                    <option value="">Selecionar orçamento</option>
                    {quotes.map((q) => (
                      <option key={q.id} value={q.id}>
                        {q.customer_name || "Sem nome"} · {q.id.slice(0, 8)}
                      </option>
                    ))}
                  </select>
                </label>
                {loading ? (
                  <p role="status">Carregando itens…</p>
                ) : quoteId && !items.length ? (
                  <p role="alert">
                    Este orçamento não contém o produto selecionado. Escolha
                    outro orçamento ou volte e troque o produto.
                  </p>
                ) : null}
                {items.length ? (
                  <label>
                    Produto do orçamento
                    <select
                      aria-label="Produto do orçamento"
                      value={itemId}
                      onChange={(e) => {
                        setItemId(e.target.value);
                        setParent("");
                        setQuantity(
                          String(
                            items.find((i) => i.id === e.target.value)
                              ?.quantity ?? 1,
                          ),
                        );
                      }}
                    >
                      {items.map((i) => (
                        <option key={i.id} value={i.id}>
                          {i.name} · {i.quantity} un.
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
                {selected?.artworks.length ? (
                  <label>
                    Como incluir
                    <select
                      aria-label="Como incluir"
                      value={parent}
                      onChange={(e) => setParent(e.target.value)}
                    >
                      <option value="">Adicionar como outra arte</option>
                      {selected.artworks.map((a) => (
                        <option key={a.id} value={a.id}>
                          Nova versão de {a.name}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
                {locked ? (
                  <p role="alert" className={styles.warning}>
                    Este orçamento está fechado para edição ou já possui nota
                    fiscal. A reabertura deve ser feita na página do orçamento.
                  </p>
                ) : null}
                {parent ? (
                  <p className={styles.muted}>
                    A versão anterior será preservada no histórico. Quantidade e
                    preços do item não mudam; a nova versão precisa ser
                    aprovada.
                  </p>
                ) : (
                  <p className={styles.muted}>
                    A nova arte não altera preços nem quantidades do item.
                    Revise a distribuição das cópias no orçamento.
                  </p>
                )}
              </>
            )}
            {!parent || mode === "new" ? (
              <label>
                Quantidade de cópias
                <input
                  aria-label="Quantidade de cópias"
                  type="number"
                  min={1}
                  max={50000}
                  step={1}
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                />
              </label>
            ) : null}
          </fieldset>
          {error ? (
            <p role="alert" className={styles.warning}>
              {error}
            </p>
          ) : null}
          {uncertain.current ? (
            <a href="/quotes" target="_blank" rel="noreferrer">
              Conferir orçamentos
            </a>
          ) : null}
          <button
            type="button"
            className={styles.primary}
            disabled={
              busy ||
              uncertain.current ||
              (mode === "existing" && (!itemId || locked || loading))
            }
            onClick={() => void send()}
          >
            <Send size={17} />
            {busy
              ? "Preparando e enviando…"
              : mode === "new"
                ? "Criar orçamento com esta arte"
                : "Enviar esta arte"}
          </button>
        </div>
      )}
    </StudioDialog>
  );
}
