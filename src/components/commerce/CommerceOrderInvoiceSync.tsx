"use client";
import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import { ArrowDownToLine, Check, Loader2, RefreshCw, X } from "lucide-react";
import { invoiceStatusLabels, type InvoiceSyncDocument, type InvoiceSyncReview } from "@/domain/commerce/invoice-sync";
import { formatCheckoutDocument } from "@/domain/commerce/checkout";
import { isOlistReconnectRequired } from "@/lib/olist/oauth-errors";
import { requestOlistReconnect } from "@/lib/olist/browser-request";

const button = "focus-ring inline-flex min-h-11 items-center justify-center gap-2 whitespace-normal rounded-md border border-zinc-700 px-3 py-2 text-sm disabled:opacity-40";
function Document({ title, value }: { title: string; value: InvoiceSyncDocument }) {
  return <section className="min-w-0 space-y-2 border-l-2 border-zinc-700 pl-3 text-sm"><h3 className="text-xs text-zinc-400">{title}</h3><strong className="block">{invoiceStatusLabels[value.status ?? 0] || "Não atualizada"}</strong><p>Número: {value.number || "Não informado"} · Série: {value.series || "Não informada"}</p><p className="break-all text-xs leading-5 text-zinc-400">Chave: {value.key || "Não disponível"}</p><p className="text-xs text-zinc-400">Documento: {value.link ? "Link disponível" : "Link não disponível"}</p></section>;
}
export function CommerceOrderInvoiceSync({ endpoint, onClose, onUpdated }: { endpoint: string; onClose: () => void; onUpdated: () => void }) {
  const id = useId(), dialog = useRef<HTMLDialogElement>(null), pending = useRef<AbortController | null>(null), active = useRef(true), submitting = useRef(false);
  const [review, setReview] = useState<InvoiceSyncReview | null>(null), [loading, setLoading] = useState(true), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [accepted, setAccepted] = useState(false), [importBilling, setImportBilling] = useState(false), [note, setNote] = useState("");
  const send = useCallback(async (body: unknown, signal?: AbortSignal) => {
    const response = await fetch(endpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal, cache: "no-store" });
    const result = await response.json();
    if (isOlistReconnectRequired(result)) { onClose(); requestOlistReconnect(); throw new Error("Reconecte o Olist e consulte a nota novamente."); }
    if (!response.ok) throw new Error(result.error || "Não foi possível consultar a nota no Olist.");
    return result;
  }, [endpoint, onClose]);
  const load = useCallback(async () => {
    pending.current?.abort(); const controller = new AbortController(); pending.current = controller;
    setLoading(true); setReview(null); setError(""); setAccepted(false); setImportBilling(false);
    try { const result = await send({ action: "preview" }, controller.signal); if (!controller.signal.aborted) setReview(result.invoiceReview); }
    catch (cause) { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Não foi possível consultar a nota."); }
    finally { if (!controller.signal.aborted) setLoading(false); }
  }, [send]);
  useEffect(() => {
    active.current = true;
    const previous = document.activeElement as HTMLElement | null, overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden"; dialog.current?.showModal?.(); void load();
    return () => { active.current = false; pending.current?.abort(); document.body.style.overflow = overflow; previous?.focus(); };
  }, [load]);
  return <dialog ref={dialog} aria-labelledby={`${id}-title`} className="m-auto max-h-[92dvh] w-[calc(100%_-_2rem)] max-w-2xl overflow-y-auto rounded-lg border border-zinc-700 bg-zinc-950 p-5 text-zinc-100 backdrop:bg-black/75" onCancel={event => { if (busy) event.preventDefault(); else onClose(); }}>
    <form className="min-w-0 space-y-5" onSubmit={async event => {
      event.preventDefault(); if (submitting.current || !review || !accepted || note.trim().length < 5) return;
      submitting.current = true; setBusy(true); setError("");
      try { await send({ action: "apply", reviewToken: review.reviewToken, importBilling, confirmed: true, note }); if (active.current) onUpdated(); }
      catch (cause) { if (active.current) { setError(cause instanceof Error ? cause.message : "Não foi possível atualizar o pedido."); setAccepted(false); } }
      finally { submitting.current = false; if (active.current) setBusy(false); }
    }}>
      <header className="flex items-start justify-between gap-3"><div className="min-w-0"><h2 id={`${id}-title`} className="flex items-start gap-2 text-base font-semibold"><ArrowDownToLine size={19} className="mt-0.5 shrink-0 text-cyan-300"/>Atualizar conforme a nota no Olist</h2><p className="mt-2 text-sm leading-6 text-zinc-400">Traz para este pedido a situação atual da mesma nota no Olist. Não envia alterações para o Olist e não emite, cancela ou recria a nota.</p></div><button type="button" className={`${button} shrink-0`} disabled={busy} aria-label="Fechar atualização da nota" onClick={onClose}><X size={18}/></button></header>
      {loading ? <p role="status" className="flex items-center gap-2 text-sm"><Loader2 size={16} className="animate-spin"/>Consultando como está a nota no Olist…</p> : null}
      {review ? <>
        <div className="border-y border-zinc-800 py-3 text-xs leading-6 text-zinc-400">Nota vinculada: {review.invoiceId}<br/>CPF/CNPJ conferido: {formatCheckoutDocument(review.document)}<br/>Consulta realizada em {new Date(review.checkedAt).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}.</div>
        <div className="grid min-w-0 gap-5 sm:grid-cols-2"><Document title="Salvo no pedido" value={review.local}/><Document title="Situação atual no Olist" value={review.olist}/></div>
        <section className="min-w-0 space-y-3 border-t border-zinc-800 pt-4"><h3 className="text-sm font-semibold">Dados de faturamento</h3><div className="grid min-w-0 gap-4 text-sm sm:grid-cols-2"><div className="min-w-0"><p className="text-xs text-zinc-400">No pedido</p><p className="mt-1 break-words">{review.billing.name}</p><p className="mt-1 text-zinc-400">IE: {review.billing.stateRegistration || "Não informada"} · UF: {review.billing.state}</p></div><div className="min-w-0"><p className="text-xs text-zinc-400">Na nota do Olist</p><p className="mt-1 break-words">{review.olistBilling.name || "Não informada"}</p><p className="mt-1 text-zinc-400">IE: {review.olistBilling.stateRegistration || "Não informada"} · UF: {review.olistBilling.state || "Não informada"}</p></div></div>
          {review.billingDifferences.length ? <p className="text-xs leading-6 text-amber-200">Há diferenças em {review.billingDifferences.map(key => key === "name" ? "razão social" : "inscrição estadual").join(" e ")}. O faturamento só será substituído se você marcar a opção abaixo.</p> : <p className="text-xs text-zinc-400">Os dados de faturamento coincidem.</p>}
          {review.canImportBilling && review.billingDifferences.length ? <label className="flex items-start gap-3 text-sm leading-6"><input type="checkbox" className="mt-1 h-5 w-5 shrink-0 accent-cyan-400" disabled={busy} checked={importBilling} onChange={event => { setImportBilling(event.target.checked); setAccepted(false); }}/><span>Também atualizar a razão social e a inscrição estadual deste pedido conforme estão na nota do Olist.</span></label> : null}
        </section>
        {review.warnings.map(warning => <p key={warning} className="border-l-2 border-amber-500 pl-3 text-xs leading-6 text-amber-200">{warning}</p>)}
        <p className="border-l-2 border-cyan-600 pl-3 text-sm leading-6 text-cyan-100">Esta é somente uma atualização do Olist para o pedido. Pagamento, valores, produtos, entrega e cadastro do cliente no ERP serão preservados. A integração não será retomada por esta ação.</p>
        <label className="grid gap-2 text-sm">Motivo da atualização<textarea required minLength={5} maxLength={500} disabled={busy} className="focus-ring min-h-24 min-w-0 w-full rounded-md border border-zinc-700 bg-zinc-900 p-3 text-sm" value={note} onChange={event => setNote(event.target.value)}/></label>
        <label className="flex items-start gap-3 text-sm leading-6"><input type="checkbox" required disabled={busy} className="mt-1 h-5 w-5 shrink-0 accent-cyan-400" checked={accepted} onChange={event => setAccepted(event.target.checked)}/><span>Confirmo que esta ação apenas atualizará o pedido interno conforme a nota está no Olist, sem solicitar emissão.</span></label>
      </> : null}
      {error ? <p role="alert" className="break-words rounded-md bg-rose-500/10 p-3 text-sm leading-6 text-rose-200">{error}</p> : null}
      <footer className="flex flex-wrap justify-end gap-2 border-t border-zinc-800 pt-4"><button type="button" className={button} disabled={busy || loading} onClick={() => void load()}><RefreshCw size={16}/>Consultar Olist novamente</button><button className={`${button} border-cyan-600 bg-cyan-500/10 text-cyan-100`} disabled={busy || loading || !review || !accepted || note.trim().length < 5}>{busy ? <Loader2 size={16} className="animate-spin"/> : <Check size={16}/>}Confirmar atualização a partir do Olist</button></footer>
    </form>
  </dialog>;
}
