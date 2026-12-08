import React from "react";
import { Package, Weight } from "lucide-react";
import type { ShipmentPackagingSnapshot } from "@/repositories/shipments";

const dimensions = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
const weight = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 3, maximumFractionDigits: 3 });

export function QuotePackagingSummary({ packaging, estimated = false }: {
  packaging: ShipmentPackagingSnapshot | null | undefined;
  estimated?: boolean;
}) {
  const valid = packaging?.box && [packaging.box.widthCm, packaging.box.lengthCm, packaging.box.heightCm, packaging.boxesNeeded].every(value => Number.isFinite(Number(value)) && Number(value) > 0)
    && packaging.grossWeightKg !== null && packaging.grossWeightKg !== undefined
    && Number.isFinite(Number(packaging.grossWeightKg)) && Number(packaging.grossWeightKg) >= 0;
  return <section aria-label="Embalagem e peso do orçamento" className="mt-4 min-w-0 border-t border-zinc-700/70 pt-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-zinc-200"><Package size={16} className="shrink-0 text-cyan-300"/>Embalagem e peso</h3>
      {valid ? <span className="rounded bg-cyan-400/10 px-2 py-1 text-[11px] text-cyan-200">{estimated ? "Estimativa" : "Envio salvo"}</span> : null}
    </div>
    {valid && packaging ? <>
      <p className="mt-2 break-words text-xs text-zinc-400">{packaging.box.name}</p>
      <dl className="mt-3 grid min-w-0 gap-3 text-sm">
        <div className="min-w-0"><dt className="text-xs text-zinc-400">Dimensões por caixa · largura × comprimento × altura</dt><dd className="mt-1 break-words font-medium tabular-nums text-white">{[packaging.box.widthCm, packaging.box.lengthCm, packaging.box.heightCm].map(value => dimensions.format(Number(value))).join(" × ")} cm</dd></div>
        <div className="grid min-w-0 grid-cols-2 gap-3">
          <div><dt className="text-xs text-zinc-400">Volumes</dt><dd className="mt-1 font-medium text-white">{packaging.boxesNeeded} {Number(packaging.boxesNeeded) === 1 ? "caixa" : "caixas"}</dd></div>
          <div><dt className="flex items-center gap-1 text-xs text-zinc-400"><Weight size={13}/>Peso total</dt><dd className="mt-1 break-words font-medium tabular-nums text-cyan-100">{weight.format(Number(packaging.grossWeightKg))} kg</dd></div>
        </div>
      </dl>
      <p className="mt-2 text-xs leading-5 text-zinc-400">Peso total dos produtos e de todas as caixas.{estimated ? " Embalagem estimada com os itens atuais; confirme ao calcular o frete." : " Medidas e peso utilizados no envio vinculado."}</p>
    </> : <p className="mt-2 text-xs leading-5 text-zinc-400">Dimensões e peso ainda não disponíveis. Confira as medidas e os pesos dos produtos e das caixas cadastradas.</p>}
  </section>;
}
