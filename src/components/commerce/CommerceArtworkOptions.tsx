"use client";
import React, { useState } from "react";
import { CircleDot, ImagePlus, Layers } from "lucide-react";
import { defaultArtworkOptions, defaultMockup, type CommerceArtworkOptions as Options, type ProductMockup } from "@/domain/commerce/artwork-options";
import type { PrintGeometry, PrintMargins } from "@/domain/artwork/geometry";
import { CommerceImageUpload } from "./CommerceImageUpload";
import { EditableNumberInput } from "@/components/ui/EditableNumberInput";
import { StoreProductMockup } from "./StoreProductMockup";
import { circularMockupPresets } from "@/domain/commerce/mockup-presets";
const field = "w-full min-w-0 rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-white";
export function CommerceArtworkOptions({ value, onChange, onBusyChange, geometry, margins }: {
  value?: Options; onChange: (value: Options) => void; onBusyChange: (busy: boolean) => void;
  geometry?: PrintGeometry | null; margins?: PrintMargins;
}) {
  const options = value ?? defaultArtworkOptions();
  const [presetId, setPresetId] = useState(() => circularMockupPresets.find(preset => preset.model.back.baseUrl === value?.mockup?.back.baseUrl)?.id ?? "botton");
  const preset = circularMockupPresets.find(item => item.id === presetId) ?? circularMockupPresets[0];
  const incompatibleGeometry = Boolean(geometry && geometry.shape !== "circle");
  const [sample, setSample] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  function update(patch: Partial<Options>) { onChange({ ...options, ...patch }); }
  function updateModel(patch: Partial<ProductMockup>) { update({ mockup: { ...(options.mockup ?? defaultMockup()), ...patch } }); }
  return <details className="min-w-0 border-t border-zinc-800 pt-3 sm:col-span-2"><summary className="cursor-pointer text-sm font-medium text-emerald-200"><Layers size={16} className="mr-2 inline" />Preparação da arte, benefício e modelo do produto</summary><div className="mt-4 grid min-w-0 gap-4">
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={options.allowTeamPreparation} onChange={e => update({ allowTeamPreparation: e.target.checked })} />Permitir comprar enviando a arte para ajuste pela equipe</label>
    <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={Boolean(options.doubleSided)} onChange={e => update({ doubleSided: e.target.checked })} /><span>Duas faces personalizadas: frente e verso<small className="mt-1 block text-zinc-400">Permite duas imagens por unidade. Com apenas uma arte, ela se repete nas duas faces. A produção imprime duas imagens por produto.</small></span></label>
    {options.doubleSided ? <fieldset className="flex flex-wrap items-center gap-3"><legend className="mb-2 text-sm">Cor do aro externo</legend>{(["black", "white"] as const).map(color => <label key={color} className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-md border border-zinc-700 px-3 text-sm"><input type="radio" checked={(options.rimColor ?? "black") === color} onChange={() => update({ rimColor: color })}/><span className={`h-5 w-5 rounded-full border border-zinc-500 ${color === "black" ? "bg-black" : "bg-white"}`} />{color === "black" ? "Preto" : "Branco"}</label>)}</fieldset> : null}
    <div className="grid gap-3 sm:grid-cols-2"><label className="grid gap-1 text-sm">Desconto por arte pronta (R$)<EditableNumberInput className={field} min={0} max={1000} step={0.01} value={options.discountFixedCents / 100} onValueChange={v => update({ discountFixedCents: Math.round(v * 100) })} /></label><label className="grid gap-1 text-sm">Limite do desconto no grupo (%)<EditableNumberInput className={field} min={0} max={30} step={1} value={options.maxDiscountPercent} onValueChange={v => update({ maxDiscountPercent: v })} /></label></div>
    <p className="text-xs leading-5 text-zinc-400">O benefício é o menor valor entre o limite em reais e o percentual do grupo, aplicado uma vez por arte e produto, somente com enquadramento e aprovação válidos. Nos orçamentos, ele aparece como desconto possível, não aplicado ao total até a aprovação. Não incide no frete. Zero em qualquer um dos campos desativa o desconto.</p>
    {!options.doubleSided ? <><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={Boolean(options.mockup)} onChange={e => update({ mockup: e.target.checked ? defaultMockup() : undefined })} />Configurar máscaras de frente e verso</label>
    <div className="grid min-w-0 items-end gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
      <label className="grid min-w-0 gap-1 text-sm">Modelo visual do produto
        <select className={`${field} min-h-10`} value={presetId} disabled={incompatibleGeometry} onChange={event => { setPresetId(event.target.value); setMessage(""); }} title="Modelos circulares com seus acabamentos e ferragens. O diâmetro e as medidas de impressão continuam sendo os do produto.">
          {circularMockupPresets.map(item => <option key={item.id} value={item.id} title={item.finish}>{item.label}</option>)}
        </select>
      </label>
      <button type="button" disabled={incompatibleGeometry}
        title={`Aplicar acabamento ${preset.finish.toLowerCase()} sem alterar preços, descontos, diâmetro, segurança, sangria ou corte. Confira o acabamento com uma peça física.`}
        className="inline-flex min-h-10 items-center gap-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 text-sm text-emerald-200 hover:bg-emerald-500/20 disabled:cursor-not-allowed disabled:opacity-40"
        onClick={() => { update({ mockup: structuredClone(preset.model) }); setMessage(`Modelo ${preset.label} aplicado. Salve a loja para utilizar nos produtos.`); }}><CircleDot size={17} />Aplicar modelo {preset.label}</button>
      <a href={preset.downloadUrl} download className="text-xs text-zinc-400 underline hover:text-zinc-100 sm:col-span-2">Baixar camadas PNG</a>
    </div>
    {message ? <p role="status" className="text-xs text-emerald-300">{message}</p> : null}
    {options.mockup ? <>
      <p className="text-xs leading-5 text-zinc-400">Cada face usa imagens com o mesmo enquadramento: base do produto, máscara com área da arte opaca e restante transparente, e acabamento sobreposto. Use transparência PNG/WebP. A simulação não modifica o PDF de impressão.</p>
      <div className="grid gap-3 text-sm"><label className="flex items-center gap-2"><input type="checkbox" checked={Boolean(options.mockup.showFrontBase)} onChange={event => updateModel({ showFrontBase: event.target.checked })}/>Exibir a base e as ferragens na frente</label><label className="flex items-center gap-2"><input type="checkbox" checked={Boolean(options.mockup.hideBackArtwork)} onChange={event => updateModel({ hideBackArtwork: event.target.checked })}/>Verso sem arte: somente acabamento metálico</label></div>
      {(["front", "back"] as const).map(side => <details key={side} className="border-t border-zinc-800 pt-3"><summary className="cursor-pointer text-sm">{side === "front" ? "Frente" : "Verso"}</summary><div className="mt-3 grid min-w-0 gap-4 sm:grid-cols-2">
        {([ ["baseUrl", "Base"], ["maskUrl", "Máscara de transparência"], ["overlayUrl", "Acabamento: fecho, ímã ou abridor"] ] as const).map(([key, label]) => <CommerceImageUpload key={key} purpose="product" label={`${label} · ${side === "front" ? "frente" : "verso"}`} value={options.mockup![side][key]} onBusyChange={onBusyChange} onChange={url => updateModel({ [side]: { ...options.mockup![side], [key]: url } })} />)}
        <div className="grid grid-cols-2 gap-3 sm:col-span-2">{([ ["x", "Posição X"], ["y", "Posição Y"], ["width", "Largura"], ["height", "Altura"] ] as const).map(([key, label]) => <label key={key} className="grid gap-1 text-xs">{label} (%)<EditableNumberInput className={field} min={key === "width" || key === "height" ? 5 : 0} max={100} step={1} value={Math.round(options.mockup![side][key] * 100)} onValueChange={v => updateModel({ [side]: { ...options.mockup![side], [key]: v / 100 } })} /></label>)}</div>
      </div></details>)}
      {!options.mockup.hideBackArtwork ? <label className="grid max-w-xs gap-1 text-xs">Abertura central do verso (%)<EditableNumberInput className={field} min={20} max={95} value={Math.round(options.mockup.backOpeningRatio * 100)} onValueChange={v => updateModel({ backOpeningRatio: v / 100 })}/></label> : null}
      <p className="text-xs leading-5 text-zinc-400">A borda da frente segue sempre a sangria configurada no produto. Nos modelos circulares, o brilho sobre a arte é omitido e o acabamento central do verso é preservado.</p>
      <p className="text-xs text-zinc-400">A dobra radial é simulada para produtos circulares. Nos demais formatos, são usadas máscaras planas. Calibre com uma peça física antes de publicar.</p>
    </> : null}</> : <p className="text-xs leading-5 text-zinc-400">A simulação usa duas faces completas, com o mesmo formato e o aro selecionado, sem fecho central. Envie uma arte de teste abaixo para conferir. Os modelos de verso com fecho, espelho ou abridor não se aplicam à dupla face.</p>}
    {options.mockup || options.doubleSided ? <>
      <label className="inline-flex min-h-10 w-fit cursor-pointer items-center gap-2 rounded-md border border-zinc-700 px-3 text-sm"><ImagePlus size={16} />Arte de teste (não é publicada)<input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={e => { const file = e.target.files?.[0]; e.target.value = ""; if (!file) return; setError(""); if (!file.size || file.size > 3145728 || !["image/png", "image/jpeg", "image/webp"].includes(file.type)) { setError("Envie uma imagem PNG, JPEG ou WebP de até 3 MB."); return; } const reader = new FileReader(); reader.onload = () => setSample(String(reader.result)); reader.onerror = () => setError("Não foi possível abrir a imagem."); reader.readAsDataURL(file); }} /></label>
      {error ? <p role="alert" className="text-sm text-rose-300">{error}</p> : null}
      {sample && geometry && margins ? <StoreProductMockup name="Calibração" sourceUrl={sample} geometry={geometry} margins={margins} model={options.mockup} doubleSided={options.doubleSided} rimColor={options.rimColor} /> : null}
    </> : null}
  </div></details>;
}
