"use client";
/* eslint-disable @next/next/no-img-element */
import React, { useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Gift, Images, Loader2, Plus, RefreshCw, Scan, ShieldPlus, Trash2 } from "lucide-react";
import { ArtworkCropEditor } from "./ArtworkCropEditor";
import { StoreProductMockup } from "@/components/commerce/StoreProductMockup";
import { emptyPrintExtras, extraPrintCount, MAX_EXTRA_PRINTS, printExtrasSchema, type PrintExtras, type PrintExtrasContext } from "@/domain/artwork/print-extras";
import type { ArtworkFrame } from "@/domain/artwork/framing";
import { artworkImagePlacement } from "@/domain/artwork/framing";
import { createPrintGuideLayout } from "@/domain/artwork/geometry";
import type { StudioProduct } from "@/domain/artwork/creation-studio";

const defaultFrame = (): ArtworkFrame => ({ scale: 1, offsetX: 0, offsetY: 0, rotationDegrees: 0 });
const input = "focus-ring min-h-11 min-w-0 w-full rounded-md border border-zinc-600 bg-zinc-900 px-3 py-2 text-sm text-white";

export function ProductionPrintExtras({ contextUrl, value, onChange, disabled = false }: {
  contextUrl: string; value: PrintExtras; onChange: (value: PrintExtras) => void; disabled?: boolean;
}) {
  const [context, setContext] = useState<PrintExtrasContext | null>(null);
  const attempted = useRef(false);
  const [loading, setLoading] = useState(false), [error, setError] = useState("");
  const [editing, setEditing] = useState<{ index: number; side: "front" | "back" } | null>(null);
  const id = useId();
  const validation = printExtrasSchema.safeParse(value);
  const count = extraPrintCount(value);
  async function load(reset = false) {
    setLoading(true); setError("");
    try {
      const response = await fetch(contextUrl, { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data?.error ?? "Não foi possível carregar as artes e os produtos.");
      setContext(data); if (reset) onChange(emptyPrintExtras());
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível carregar os extras."); }
    finally { setLoading(false); }
  }
  function updateGift(index: number, patch: Partial<PrintExtras["gifts"][number]>) {
    onChange({ ...value, gifts: value.gifts.map((row, i) => i === index ? { ...row, ...patch } : row) });
  }
  function addGift() {
    if (!context?.products[0] || !context.sources[0]) return;
    const product = context.products[0], source = context.sources[0];
    const face = { sourceId: source.id, revision: source.revision, frame: defaultFrame() };
    onChange({ ...value, gifts: [...value.gifts, { productId: product.id, quantity: 1, front: face, ...(product.doubleSided ? { back: { ...face, frame: defaultFrame() } } : {}) }] });
  }
  const editingGift = editing ? value.gifts[editing.index] : null;
  const editingFace = editing && editingGift ? editingGift[editing.side] : null;
  const editingSource = context?.sources.find(row => row.id === editingFace?.sourceId);
  const editingProduct = context?.products.find(row => row.id === editingGift?.productId);
  return <details className="min-w-0 border-y border-zinc-700 py-3" onToggle={event => { if (event.currentTarget.open && !attempted.current) { attempted.current = true; void load(); } }}>
    <summary className="focus-ring flex min-h-11 cursor-pointer list-none flex-wrap items-center gap-2 text-sm font-semibold text-zinc-100"><Images size={17} className="text-cyan-300"/><span className="min-w-0 flex-1">Reservas e brindes na impressão</span><span className="rounded bg-cyan-400/10 px-2 py-1 text-xs text-cyan-200">{count ? `${count} extras` : "Opcional"}</span><Plus size={15}/></summary>
    <p className="mb-4 mt-2 text-xs leading-5 text-zinc-400">Somente neste PDF, {value.separateSheets ? "com compra, reservas e brindes em folhas separadas" : "aproveitando o espaço nas mesmas folhas"}. Os itens, as quantidades e os valores da compra permanecem iguais.</p>
    {loading ? <p role="status" className="flex items-center gap-2 py-3 text-sm text-zinc-300"><Loader2 size={16} className="animate-spin"/>Carregando artes e produtos…</p> : null}
    {error ? <div role="alert" className="my-3 space-y-2 text-sm text-rose-200"><p>{error}</p><button type="button" className="focus-ring inline-flex min-h-10 items-center gap-2 rounded-md border border-zinc-600 px-3" onClick={() => void load()}><RefreshCw size={14}/>Tentar novamente</button></div> : null}
    {context ? <fieldset disabled={disabled || loading} className="min-w-0 space-y-5 disabled:opacity-60">
      <legend className="sr-only">Extras exclusivos do PDF de produção</legend>
      <label className="flex min-h-11 cursor-pointer items-start gap-3 text-sm text-zinc-200" title="Desmarcado: aproveita o espaço nas mesmas folhas. Marcado: separa a compra, as reservas e os brindes em grupos de folhas distintos.">
        <input type="checkbox" className="mt-1 h-4 w-4 shrink-0 accent-cyan-400" checked={value.separateSheets ?? false} onChange={event => onChange({ ...value, separateSheets: event.target.checked })}/>
        <span className="min-w-0">Imprimir reservas e brindes em folhas separadas</span>
      </label>
      <div className="min-w-0">
        <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-emerald-200"><ShieldPlus size={16}/>Cópias de segurança</h3>
        {!context.sources.length ? <p className="text-sm text-zinc-400">Nenhuma arte liberada para impressão.</p> : <div className="divide-y divide-zinc-800">{context.sources.map(source => {
          const reserve = value.reserves.find(row => row.sourceId === source.id);
          return <div key={source.id} className="grid min-w-0 grid-cols-[40px_minmax(0,1fr)_76px] items-center gap-3 py-3">
            <img alt="" src={source.preparedUrl} className="h-10 w-10 rounded bg-white object-contain"/>
            <label htmlFor={`${id}-${source.id}`} className="min-w-0 break-words text-xs leading-5 text-zinc-200">{source.label}<span className="block text-zinc-500">Compra: {source.quantity} impressões</span></label>
            <input id={`${id}-${source.id}`} title="Cópias adicionais desta arte já enquadrada. Zero mantém somente a compra." aria-label={`Cópias extras: ${source.label}`} type="number" min={0} max={MAX_EXTRA_PRINTS} step={1} value={reserve?.quantity ?? 0} className={`${input} text-center tabular-nums`} onChange={event => {
              const quantity = Number(event.target.value);
              onChange({ ...value, reserves: [...value.reserves.filter(row => row.sourceId !== source.id), ...(quantity ? [{ sourceId: source.id, revision: source.revision, quantity }] : [])] });
            }}/>
          </div>;
        })}</div>}
      </div>
      <div className="min-w-0 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="flex items-center gap-2 text-sm font-semibold text-cyan-200"><Gift size={16}/>Produtos para brinde</h3><button type="button" title="Reutilizar a arte final preparada de um produto desta impressão, sem incluir o brinde no pedido" className="focus-ring inline-flex min-h-11 items-center gap-2 rounded-md border border-cyan-600 bg-cyan-400/10 px-3 text-xs font-semibold text-cyan-100 hover:bg-cyan-400/20 disabled:opacity-40" disabled={!context.sources.length || !context.products.length || value.gifts.length >= 20} onClick={addGift}><Plus size={15}/>Adicionar brinde</button></div>
        {!context.products.length ? <p className="text-xs text-zinc-400">Não há produtos ativos com geometria de impressão cadastrada.</p> : null}
        {value.gifts.map((gift, index) => {
          const product = context.products.find(row => row.id === gift.productId);
          return <article key={index} aria-label={`Brinde ${index + 1}`} className="min-w-0 space-y-3 rounded-md border border-zinc-700 bg-zinc-950/50 p-3">
            <div className="flex items-center justify-between gap-2"><h4 className="text-sm font-medium text-zinc-200">Brinde {index + 1}</h4><button type="button" title="Remover este brinde somente da impressão" aria-label={`Remover brinde ${index + 1}`} className="focus-ring grid h-10 w-10 shrink-0 place-items-center rounded-md text-zinc-400 hover:bg-rose-400/10 hover:text-rose-200" onClick={() => onChange({ ...value, gifts: value.gifts.filter((_, i) => i !== index) })}><Trash2 size={16}/></button></div>
            <div className="grid min-w-0 gap-3 sm:grid-cols-[minmax(0,1fr)_96px]">
              <label className="grid min-w-0 gap-1 text-xs text-zinc-400">Produto<select className={input} value={gift.productId} onChange={event => {
                const next = context.products.find(row => row.id === event.target.value)!;
                updateGift(index, { productId: next.id, front: { ...gift.front, frame: defaultFrame() }, back: next.doubleSided ? { ...(gift.back ?? gift.front), frame: defaultFrame() } : undefined });
              }}>{context.products.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
              <label className="grid min-w-0 gap-1 text-xs text-zinc-400">Quantidade<input aria-label={`Quantidade do brinde ${index + 1}`} type="number" min={1} max={MAX_EXTRA_PRINTS} step={1} className={`${input} tabular-nums`} value={gift.quantity} onChange={event => updateGift(index, { quantity: Number(event.target.value) })}/></label>
            </div>
            {product ? <div className={`grid min-w-0 gap-4 ${product.doubleSided ? "sm:grid-cols-2" : ""}`}>{(["front", "back"] as const).map(side => {
              const face = gift[side]; if (!face) return null;
              const source = context.sources.find(row => row.id === face.sourceId);
              return <div key={side} className="min-w-0 space-y-2">
                <label className="grid min-w-0 gap-1 text-xs text-zinc-400">Arte final · {side === "front" ? "frente" : "verso"}<select aria-label={`Arte do brinde ${index + 1}: ${side}`} className={input} value={face.sourceId} onChange={event => { const next = context.sources.find(row => row.id === event.target.value)!; updateGift(index, { [side]: { sourceId: next.id, revision: next.revision, frame: defaultFrame() } }); }}>{context.sources.map(row => <option key={row.id} value={row.id}>{row.label}</option>)}</select></label>
                {source ? <><PrintGiftPreview product={product} sourceUrl={source.preparedUrl} frame={face.frame}/><button type="button" title="Alterar zoom, posição, rotação ou fundo somente desta face do brinde" className="focus-ring inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-md border border-zinc-600 bg-zinc-900 px-3 text-xs text-zinc-100 hover:border-cyan-500" onClick={() => setEditing({ index, side })}><Scan size={15}/>Ajustar imagem ao brinde</button></> : null}
              </div>;
            })}</div> : null}
            <p className="text-xs text-zinc-500">{gift.quantity || 0} produto(s) para brinde · {(gift.quantity || 0) * (gift.back ? 2 : 1)} impressões{gift.back ? " (frente e verso)" : ""}</p>
          </article>;
        })}
      </div>
      {count ? <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-700 pt-3 text-xs"><strong className="text-cyan-200">{count} impressões extras neste PDF</strong><button type="button" className="focus-ring inline-flex min-h-10 items-center gap-2 rounded-md px-2 text-zinc-400 hover:text-rose-200" onClick={() => onChange(emptyPrintExtras())}><Trash2 size={14}/>Remover extras</button></div> : null}
      <button type="button" title="Buscar as artes e os produtos atuais. Esta ação limpa os extras selecionados." className="focus-ring inline-flex min-h-10 items-center gap-2 text-xs text-zinc-400 hover:text-white" onClick={() => void load(true)}><RefreshCw size={13}/>Atualizar opções e limpar extras</button>
    </fieldset> : null}
    {!validation.success ? <p role="alert" className="mt-3 text-sm text-rose-200">Confira as quantidades. Cada brinde precisa de pelo menos 1 unidade; o limite é de {MAX_EXTRA_PRINTS} impressões extras por PDF, contando as faces.</p> : null}
    {editing && editingFace && editingSource && editingProduct ? createPortal(<ArtworkCropEditor
      artwork={{ id: editingSource.id, artwork_name: `Brinde ${editing.index + 1} · ${editing.side === "front" ? "Frente" : "Verso"}`, file_name: editingSource.label, crop_scale: String(editingFace.frame.scale), crop_offset_x: String(editingFace.frame.offsetX), crop_offset_y: String(editingFace.frame.offsetY), rotation_degrees: String(editingFace.frame.rotationDegrees), crop_background_color: editingFace.frame.backgroundColor }}
      geometry={editingProduct.geometry} bleedMm={editingProduct.margins.bleedMm} safeMarginMm={editingProduct.margins.safeMarginMm}
      imageUrl={editingSource.preparedUrl} quoteId="" itemId="" saveLabel="Aplicar ao brinde" previewLabel={`Brinde · ${editing.side === "front" ? "Frente" : "Verso"}`}
      onPrepare={async frame => updateGift(editing.index, { [editing.side]: { ...editingFace, frame } })}
      onClose={() => setEditing(null)} onSaved={() => setEditing(null)}
      renderPreview={frame => <StoreProductMockup sourceUrl={editingSource.preparedUrl} geometry={editingProduct.geometry} margins={editingProduct.margins} model={editingProduct.mockup ?? undefined} doubleSided={editingProduct.doubleSided} rimColor={editingProduct.rimColor} frame={frame} fixedSide={editing.side} name={editingProduct.name} compact/>}
    />, document.body) : null}
  </details>;
}

function PrintGiftPreview({ product, sourceUrl, frame }: { product: StudioProduct; sourceUrl: string; frame: ArtworkFrame }) {
  const [size, setSize] = useState<{ url: string; width: number; height: number } | null>(null);
  const id = useId().replaceAll(":", "");
  const layout = createPrintGuideLayout({ geometry: product.geometry, margins: product.margins, viewportWidth: 240, viewportHeight: 200 });
  const width = layout.outputWidthMm, height = layout.outputHeightMm;
  const guides = createPrintGuideLayout({ geometry: product.geometry, margins: product.margins, viewportWidth: 240, viewportHeight: 240 * height / width });
  const sourceSize = size?.url === sourceUrl ? size : { width: 240, height: 240 * height / width };
  const placement = artworkImagePlacement(sourceSize.width, sourceSize.height, 240, 240 * height / width, frame);
  return <div className="grid h-44 min-w-0 place-items-center overflow-hidden rounded bg-zinc-900 p-3">
    <svg role="img" aria-label="Prévia da arte no corte do brinde" viewBox={`0 0 240 ${240 * height / width}`} className="h-full max-w-full" style={{ maxHeight: 152 }}>
      <defs><clipPath id={id}><path d={guides.cut.path}/></clipPath></defs>
      <g clipPath={`url(#${id})`}><path d={guides.cut.path} fill={frame.backgroundColor ?? "white"}/><image href={sourceUrl} x={placement.x} y={placement.y} width={placement.width} height={placement.height} preserveAspectRatio="none" transform={`rotate(${frame.rotationDegrees} 120 ${120 * height / width})`}/></g>
      <path d={guides.bleed.path} fill="none" stroke="#fbbf24" strokeWidth={1} strokeDasharray="4 3"/>
    </svg>
    <img className="hidden" alt="" src={sourceUrl} onLoad={event => setSize({ url: sourceUrl, width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })}/>
  </div>;
}
