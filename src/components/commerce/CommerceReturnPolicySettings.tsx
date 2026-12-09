"use client";
import React, { useId } from "react";
import { Check, ExternalLink, Save, ShieldCheck } from "lucide-react";
import { CommerceCaption } from "./CommerceAdminControls";
import { commerceReturnPolicySchema, commerceReturnPolicySection, defaultCommerceReturnPolicy, returnFeeLabels, returnMethodLabels, type CommerceReturnPolicy } from "@/domain/commerce/return-policy";

const field = "min-w-0 w-full self-start rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100";

export function CommerceReturnPolicySettings({ value, savedValue, onChange, onSave, busy, publicUrl, published, saveError }: {
  value?: CommerceReturnPolicy; savedValue?: CommerceReturnPolicy; onChange: (policy: CommerceReturnPolicy) => void;
  onSave: React.FormEventHandler<HTMLFormElement>; busy: boolean; publicUrl?: string; published: boolean; saveError?: string;
}) {
  const policy = { ...defaultCommerceReturnPolicy(), ...value };
  const id = useId();
  const saved = { ...defaultCommerceReturnPolicy(), ...savedValue };
  const dirty = (Object.keys(policy) as (keyof CommerceReturnPolicy)[]).some(key => key === "text" ? policy.text.trim() !== saved.text.trim() : policy[key] !== saved[key]);
  const validation = commerceReturnPolicySchema.safeParse(policy);
  const preview = commerceReturnPolicySection({ ...policy, confirmed: true });
  function update(patch: Partial<CommerceReturnPolicy>) {
    const next = { ...policy, ...patch, confirmed: false };
    if (!next.enabled && !commerceReturnPolicySchema.safeParse(next).success) { next.days = undefined; next.feeCents = undefined; }
    onChange(next);
  }
  return <form onSubmit={onSave} className="space-y-4 border-t border-zinc-800 pt-5" aria-label="Política de devolução para o Google">
    <header className="flex flex-wrap items-center justify-between gap-3"><h3 className="flex items-center gap-2 text-sm font-semibold"><ShieldCheck size={18} aria-hidden="true"/>Devoluções e confiança na compra</h3><span role="status" className={`text-xs ${dirty ? "text-amber-200" : saved.enabled ? "text-emerald-300" : "text-zinc-400"}`}>{dirty ? "Alterações não salvas" : saved.enabled ? "Política salva" : "Não divulgada"}</span></header>
    <p className="text-sm leading-6 text-zinc-400">A política confirmada aparece nas condições de compra e nos dados enviados aos buscadores. Não altera automaticamente as políticas do Merchant Center.</p>
    <fieldset disabled={busy} className="min-w-0 space-y-4 disabled:opacity-60">
      <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm"><input type="checkbox" checked={policy.enabled} onChange={event => update({ enabled: event.target.checked })}/>Divulgar a política desta loja</label>
      {policy.enabled ? <>
        <div className="grid min-w-0 items-start gap-4 md:grid-cols-2">
          <label htmlFor={`${id}-mode`} className="grid min-w-0 content-start gap-2 text-sm"><CommerceCaption label="Informações para o Google" help="Use somente a página quando as regras dependem do caso. Informe prazo e custos apenas se forem condições gerais verdadeiras para os produtos da loja."/><select id={`${id}-mode`} aria-label="Informações para o Google" className={field} value={policy.mode} onChange={event => update({ mode: event.target.value as CommerceReturnPolicy["mode"] })}><option value="page">Página da política, sem resumir as condições</option><option value="details">Página, prazo e condições gerais</option></select></label>
          <div className="self-start text-sm"><p className="mb-2">País atendido por esta política</p><p className="rounded-md border border-zinc-800 px-3 py-2 text-zinc-300">Brasil</p></div>
        </div>
        {policy.mode === "page" ? <p className="text-xs leading-5 text-zinc-400">O Google receberá o endereço da política, sem presumir prazo, gratuidade ou proibição de devolução. Alguns avisos podem permanecer enquanto essas condições não forem interpretadas ou cadastradas no Merchant Center.</p> : <div className="grid min-w-0 items-start gap-4 md:grid-cols-2">
          <label htmlFor={`${id}-days`} className="grid min-w-0 content-start gap-2 text-sm"><CommerceCaption label="Prazo após o recebimento (dias corridos)" help="Informe o prazo real da política geral, não o prazo de garantia por defeito. O formulário não permite informar menos de 7 dias."/><input id={`${id}-days`} aria-label="Prazo após o recebimento (dias corridos)" type="number" inputMode="numeric" min={7} max={3650} step={1} required className={field} value={policy.days ?? ""} onChange={event => update({ days: event.target.value === "" ? undefined : event.target.valueAsNumber })}/></label>
          <label className="grid min-w-0 content-start gap-2 text-sm">Como o cliente devolve<select aria-label="Como o cliente devolve" className={field} value={policy.method} onChange={event => update({ method: event.target.value as CommerceReturnPolicy["method"] })}>{Object.entries(returnMethodLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
          <label className="grid min-w-0 content-start gap-2 text-sm">Custo do envio de devolução<select aria-label="Custo do envio de devolução" className={field} value={policy.fees} onChange={event => update({ fees: event.target.value as CommerceReturnPolicy["fees"] })}>{Object.entries(returnFeeLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
          {policy.fees === "fixed" ? <label className="grid min-w-0 content-start gap-2 text-sm">Valor cobrado pela loja (R$)<input type="number" inputMode="decimal" min={0.01} max={10000} step={0.01} required className={field} value={policy.feeCents === undefined ? "" : policy.feeCents / 100} onChange={event => update({ feeCents: event.target.value === "" ? undefined : Math.round(event.target.valueAsNumber * 100) })}/></label> : null}
        </div>}
        {policy.mode === "details" && policy.fees !== "free" ? <div role="status" className="space-y-2 border-l-2 border-amber-400 pl-3 text-xs leading-6 text-amber-100"><p>O custo informado será resumido como condição geral nos buscadores. Se o responsável pelo frete depende do motivo da devolução, não publique uma cobrança universal ao comprador. Revise o texto e as condições da sua operação.</p><button type="button" className="min-h-11 text-emerald-300 underline" onClick={() => update({ mode: "page" })}>Divulgar somente a página, sem resumir custos</button></div> : null}
        <div className="grid min-w-0 content-start gap-2 text-sm"><label htmlFor={`${id}-text`}><CommerceCaption label="Política que o cliente vai ler" help="Explique como solicitar, quais condições se aplicam e como a equipe orienta a devolução. O texto será publicado como foi escrito; não inclua informações internas."/></label><textarea id={`${id}-text`} aria-label="Política que o cliente vai ler" className={`${field} min-h-36`} rows={6} minLength={30} maxLength={5000} required value={policy.text} placeholder="Explique as condições reais da loja e como solicitar a devolução pelo atendimento." onChange={event => update({ text: event.target.value })}/><span className="text-xs text-zinc-500">{policy.text.length}/5.000 caracteres</span></div>
        <p className="border-l-2 border-amber-400 pl-3 text-xs leading-5 text-amber-100">Revise as condições para produtos personalizados e os direitos do consumidor. Não declare que personalizados nunca podem ser devolvidos. Se as condições variam entre produtos ou situações, prefira divulgar somente a página.</p>
        {preview ? <details className="border-y border-zinc-800 py-3"><summary className="cursor-pointer text-sm">Conferir texto que será publicado</summary><div className="mt-3 space-y-3 text-sm leading-6 text-zinc-300">{preview.paragraphs.map(text => <p key={text} className="whitespace-pre-wrap break-words">{text}</p>)}{preview.items ? <ul className="list-disc space-y-2 pl-5">{preview.items.map(item => <li key={item}>{item}</li>)}</ul> : null}</div></details> : null}
        <label className="flex cursor-pointer items-start gap-3 text-sm leading-6"><input type="checkbox" className="mt-1" required checked={policy.confirmed} onChange={event => onChange({ ...policy, confirmed: event.target.checked })}/><span>Revisei o texto, os prazos e os custos. Confirmo que representam a política real desta loja e não afastam direitos legais.</span></label>
        {!validation.success ? <p className="text-xs text-amber-200" role="status">{validation.error.issues[0].message}</p> : null}
      </> : null}
      <div className="flex flex-wrap items-center gap-3"><button type="submit" disabled={busy || !validation.success || !dirty} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-emerald-500 bg-emerald-950 px-4 py-2 text-sm text-emerald-100 hover:bg-emerald-900 disabled:opacity-40"><Save size={16} aria-hidden="true"/>{busy ? "Salvando…" : "Salvar loja e política"}</button>{publicUrl && published && saved.enabled ? <a href={`${publicUrl}/condicoes#trocas-e-devolucoes`} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-2 text-sm text-emerald-300 underline">Ver política publicada<ExternalLink size={15} aria-hidden="true"/></a> : null}</div>
      {saveError ? <p role="alert" className="text-sm text-amber-200">{saveError}</p> : null}
      <p className="flex items-start gap-2 text-xs leading-5 text-zinc-400"><Check size={15} className="shrink-0" aria-hidden="true"/>O salvamento também preserva as edições atuais de Loja e catálogo. A publicação depende do estado da loja; não há envio automático para sua conta Google.</p>
    </fieldset>
  </form>;
}
