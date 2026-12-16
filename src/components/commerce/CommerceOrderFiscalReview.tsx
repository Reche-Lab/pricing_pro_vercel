"use client";
import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import { Building2, Check, Copy, ExternalLink, Loader2, RefreshCw, Search, X } from "lucide-react";
import { companyLookupSchema, companyRegistration, type CompanyLookup } from "@/domain/commerce/company-lookup";
import { fiscalFieldsSchema, type CommerceFiscalReview, type FiscalFields, type FiscalParty } from "@/domain/commerce/fiscal-review";
import { formatCheckoutDocument } from "@/domain/commerce/checkout";
import { requestOlistReconnect } from "@/lib/olist/browser-request";
import { isOlistReconnectRequired } from "@/lib/olist/oauth-errors";

const button = "focus-ring inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-zinc-700 px-3 py-2 text-sm hover:bg-zinc-900 disabled:opacity-40";
const field = "focus-ring min-h-11 min-w-0 w-full rounded-md border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-100";
function Party({ title, value }: { title: string; value: FiscalParty }) {
  return <section className="min-w-0 border-l-2 border-zinc-700 pl-3 text-sm"><h3 className="text-xs font-medium text-zinc-400">{title}</h3><p className="mt-1 break-words font-medium">{value.name || "Razão social não informada"}</p><p className="mt-1 break-words text-zinc-300">IE: {value.stateRegistration || "Não informada"} · UF: {value.state || "Não informada"}</p></section>;
}
export function CommerceOrderFiscalReview({ endpoint, onClose, onChecked }: { endpoint: string; onClose: () => void; onChecked: (resumed: boolean) => void }) {
  const id = useId(), dialog = useRef<HTMLDialogElement>(null), alive = useRef(true), submitting = useRef(false), pending = useRef<AbortController | null>(null);
  const [review, setReview] = useState<CommerceFiscalReview | null>(null), [fields, setFields] = useState<FiscalFields>({ name: "", stateRegistration: "" });
  const [company, setCompany] = useState<CompanyLookup | null>(null), [lookupNotice, setLookupNotice] = useState("");
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(false), [looking, setLooking] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState("");
  const [accepted, setAccepted] = useState(false), [resumeAccepted, setResumeAccepted] = useState(false), [note, setNote] = useState("");
  const send = useCallback(async (body?: unknown, signal?: AbortSignal) => {
    const response = await fetch(endpoint, { method: body ? "POST" : "GET", headers: body ? { "content-type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined, signal, cache: "no-store" });
    const result = await response.json();
    if (isOlistReconnectRequired(result)) { onClose(); requestOlistReconnect(); throw new Error("Reconecte o Olist antes de conferir os dados fiscais."); }
    if (!response.ok) throw new Error(result.error || "Não foi possível conferir os dados fiscais.");
    return result;
  }, [endpoint, onClose]);
  const load = useCallback(async () => {
    pending.current?.abort(); const controller = new AbortController(); pending.current = controller;
    setLoading(true); setError(""); setAccepted(false); setResumeAccepted(false); setCompany(null); setLookupNotice("");
    try { const result = await send(undefined, controller.signal); if (!controller.signal.aborted) { setReview(result.fiscalReview); setFields({ name: result.fiscalReview.billing.name, stateRegistration: result.fiscalReview.billing.stateRegistration }); } }
    catch (cause) { if (!controller.signal.aborted) { setReview(null); setError(cause instanceof Error ? cause.message : "Não foi possível consultar."); } }
    finally { if (!controller.signal.aborted) setLoading(false); }
  }, [send]);
  useEffect(() => {
    alive.current = true;
    const previous = document.activeElement as HTMLElement | null, overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden"; dialog.current?.showModal?.(); void load();
    return () => { alive.current = false; pending.current?.abort(); document.body.style.overflow = overflow; previous?.focus(); };
  }, [load]);
  function edit(next: FiscalFields) { setFields(next); setAccepted(false); setResumeAccepted(false); setNotice(""); }
  async function lookup() {
    if (looking || busy) return;
    const controller = new AbortController(); pending.current = controller; setLooking(true); setError(""); setCompany(null); setLookupNotice("");
    try {
      const result = await send({ action: "lookup" }, controller.signal), parsed = companyLookupSchema.safeParse(result.company);
      if (controller.signal.aborted || !alive.current) return;
      if (parsed.success && parsed.data.document === review?.document) { setCompany(parsed.data); setLookupNotice(parsed.data.registrations.length ? "Confira a empresa e a IE encontrada antes de aplicar." : "Razão social localizada. A consulta não retornou IE; informe manualmente ou selecione ISENTO, quando aplicável."); }
      else setLookupNotice(result.status === "not_found" ? "CNPJ não localizado nas bases consultadas. Confira o cadastro e informe a IE manualmente." : "Consulta indisponível. Você pode preencher a razão social e a IE manualmente.");
    } catch (cause) { if (!controller.signal.aborted && alive.current) setLookupNotice(cause instanceof Error ? cause.message : "Consulta indisponível. Preencha os dados manualmente."); }
    finally { if (alive.current) setLooking(false); }
  }
  async function confirm(action: "update" | "resume") {
    if (submitting.current || !review || looking || note.trim().length < 5 || !(action === "update" ? accepted : resumeAccepted)) return;
    const parsed = fiscalFieldsSchema.safeParse(fields);
    if (action === "update" && !parsed.success) { setError(parsed.error.issues[0].message); return; }
    submitting.current = true; setBusy(true); setError(""); setNotice("");
    try {
      const result = await send({ action, reviewToken: review.reviewToken, confirmed: true, note, ...(action === "update" && parsed.success ? { fields: parsed.data } : {}) });
      if (!alive.current) return;
      setReview(result.fiscalReview); setAccepted(false); setResumeAccepted(false);
      setNotice(result.fiscalReview.invoice ? "Dados do pedido e cadastro conferidos. Verifique a razão social e a IE nessa mesma nota no Olist, corrija se necessário e use Consultar novamente. Nenhuma nota foi recriada ou emitida por esta atualização." : "Dados fiscais salvos e cadastro conferido. Confira os dados antes de retomar a integração.");
      onChecked(Boolean(result.resumed));
    } catch (cause) { if (alive.current) { setError(cause instanceof Error ? cause.message : "Não foi possível salvar."); setAccepted(false); setResumeAccepted(false); } }
    finally { submitting.current = false; if (alive.current) setBusy(false); }
  }
  const unchanged = review && fields.name === review.billing.name && fields.stateRegistration === review.billing.stateRegistration;
  const exempt = fields.stateRegistration === "ISENTO";
  return <dialog ref={dialog} aria-labelledby={`${id}-title`} className="m-auto max-h-[92dvh] w-[calc(100%_-_2rem)] max-w-2xl overflow-y-auto rounded-lg border border-zinc-700 bg-zinc-950 p-5 text-zinc-100 backdrop:bg-black/75" onCancel={event => { if (busy) event.preventDefault(); else onClose(); }}>
    <form className="min-w-0 space-y-5" noValidate onSubmit={event => { event.preventDefault(); void confirm("update"); }}>
      <header className="flex items-start justify-between gap-3"><div className="min-w-0"><h2 id={`${id}-title`} className="flex items-center gap-2 text-base font-semibold"><Building2 size={19} className="shrink-0 text-emerald-300"/>Dados fiscais do pedido</h2><p className="mt-2 text-sm leading-6 text-zinc-400">Confira o faturamento e corrija a razão social ou a inscrição estadual sem alterar o CNPJ, os valores ou a entrega.</p></div><button type="button" className={`${button} shrink-0`} disabled={busy} aria-label="Fechar dados fiscais" onClick={onClose}><X size={18}/></button></header>
      {loading ? <p role="status" className="flex items-center gap-2 text-sm"><Loader2 size={17} className="animate-spin"/>Conferindo pedido, cadastro e nota no Olist…</p> : null}
      {review && !loading ? <>
        <div className="flex flex-wrap items-center justify-between gap-3 border-y border-zinc-800 py-3"><p className="text-sm"><span className="block text-xs text-zinc-400">CNPJ de faturamento · {review.billing.state}</span><strong className="mt-1 block">{formatCheckoutDocument(review.document)}</strong></p><button type="button" className={`${button} border-emerald-800 text-emerald-200`} disabled={busy || looking} title="Consultar razão social e inscrição estadual nas bases públicas gratuitas" onClick={() => void lookup()}>{looking ? <Loader2 size={16} className="animate-spin"/> : <Search size={16}/>}Consultar CNPJ e IE</button></div>
        <div className="grid min-w-0 gap-4 sm:grid-cols-2"><Party title="Faturamento da compra" value={review.billing}/>{review.contact ? <Party title={`Cadastro Olist · ID ${review.customerId}`} value={review.contact}/> : <p className="text-sm text-zinc-400">Cliente ainda não cadastrado no Olist.</p>}</div>
        {review.invoice ? <div className="space-y-2 border-b border-zinc-800 pb-4"><p className="text-xs text-zinc-400">Nota {review.invoice.number || review.invoice.id} · {({ 1: "Pendente", 5: "Rejeitada", 6: "Autorizada", 7: "Autorizada" } as Record<number, string>)[review.invoice.status] || `Situação ${review.invoice.status}`}</p><Party title="Dados registrados na nota" value={review.invoice.party}/><a href="https://erp.tiny.com.br/" target="_blank" rel="noopener noreferrer" className={`${button} text-zinc-300`}><ExternalLink size={15}/>Abrir Olist</a></div> : null}
        {lookupNotice ? <div role="status" className="space-y-3 border-l-2 border-cyan-600 pl-3 text-sm leading-6 text-cyan-100"><p>{lookupNotice}</p>{company ? <><p className="break-words font-medium">{company.name}<small className="block font-normal text-zinc-400">{company.source === "cnpj_ws" ? "CNPJ.ws" : "BrasilAPI"} · {company.state} · {company.status || "Situação não informada"}</small></p><p>IE para {review.billing.state}: {companyRegistration(company, review.billing.state) || "Não encontrada ou resultado ambíguo"}</p>{review.editable ? <button type="button" className={button} disabled={busy || company.state !== review.billing.state} onClick={() => edit({ name: company.name, stateRegistration: companyRegistration(company, review.billing.state) || fields.stateRegistration })}><Check size={16}/>Usar dados consultados</button> : null}{company.state !== review.billing.state ? <p className="text-amber-200">A UF consultada difere do faturamento. Confira o endereço antes de aplicar.</p> : null}</> : null}</div> : null}
        {!review.editable ? <p role="status" className="border-l-2 border-amber-500 pl-3 text-sm leading-6 text-amber-100">{review.blockedReason}</p> : <>
          <fieldset disabled={busy || looking} className="min-w-0 space-y-4"><legend className="mb-3 text-sm font-semibold">Correção do faturamento</legend>
            <label className="grid gap-2 text-sm">Razão social<input className={field} required maxLength={100} value={fields.name} onChange={event => edit({ ...fields, name: event.target.value })}/></label>
            <div className="grid gap-3 sm:grid-cols-2"><label className="grid min-w-0 gap-2 text-sm">Inscrição estadual<input className={field} required={!exempt} disabled={exempt} maxLength={30} placeholder={exempt ? "ISENTO" : "Número da IE"} value={exempt ? "" : fields.stateRegistration} onChange={event => edit({ ...fields, stateRegistration: event.target.value.toUpperCase() })}/></label><label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" className="h-5 w-5 shrink-0 accent-emerald-400" checked={exempt} onChange={event => edit({ ...fields, stateRegistration: event.target.checked ? "ISENTO" : "" })}/><span>ISENTO<small className="block text-xs leading-5 text-zinc-400">Empresa isenta de inscrição estadual.</small></span></label></div>
            <p className="text-xs leading-5 text-zinc-400">A ausência de IE na consulta não comprova isenção. Confirme os dados com o cliente.</p>
            <button type="button" className={button} title="Copiar razão social e IE para conferir na nota do Olist" onClick={async () => { try { await navigator.clipboard.writeText(`${fields.name}\nCNPJ: ${review.document}\nIE: ${fields.stateRegistration}\nUF: ${review.billing.state}`); setNotice("Dados fiscais copiados."); } catch { setError("Não foi possível copiar. Confira os campos acima."); } }}><Copy size={15}/>Copiar dados fiscais</button>
            <label className="grid gap-2 text-sm">Motivo da correção ou retomada<textarea className={`${field} min-h-24`} required minLength={5} maxLength={500} value={note} onChange={event => setNote(event.target.value)}/></label>
            <label className="flex items-start gap-3 text-sm leading-6"><input type="checkbox" className="mt-1 h-5 w-5 shrink-0 accent-emerald-400" checked={accepted} onChange={event => setAccepted(event.target.checked)}/><span>Confirmo os dados e autorizo atualizar o faturamento deste pedido e o cadastro compartilhado do cliente no Olist. A nota existente não será alterada nem emitida por esta ação.</span></label>
          </fieldset>
          {review.canResume && unchanged ? <label className="flex items-start gap-3 border-t border-zinc-800 pt-4 text-sm leading-6"><input type="checkbox" className="mt-1 h-5 w-5 shrink-0 accent-emerald-400" disabled={busy || looking} checked={resumeAccepted} onChange={event => setResumeAccepted(event.target.checked)}/><span>Conferi os dados no Olist e autorizo retomar a integração e a emissão configurada, usando a mesma nota quando já existir.</span></label> : review.invoice ? <p className="text-xs leading-6 text-amber-200">Após salvar, confira essa mesma nota no Olist. A retomada só será liberada quando ela estiver pendente e os dados fiscais coincidirem.</p> : null}
        </>}
      </> : null}
      {notice ? <p role="status" className="rounded-md border border-emerald-800 bg-emerald-500/10 p-3 text-sm leading-6 text-emerald-100">{notice}</p> : null}
      {error ? <p role="alert" className="break-words rounded-md bg-rose-500/10 p-3 text-sm leading-6 text-rose-200">{error}</p> : null}
      <footer className="flex flex-wrap justify-end gap-2 border-t border-zinc-800 pt-4"><button type="button" className={button} disabled={busy || loading || looking} onClick={() => void load()}><RefreshCw size={16}/>Consultar novamente</button>{review?.editable ? <><button className={`${button} border-emerald-600 bg-emerald-500/10 text-emerald-200`} disabled={busy || loading || looking || !accepted || note.trim().length < 5}>{busy ? <Loader2 size={16} className="animate-spin"/> : <Check size={16}/>}Salvar e conferir cadastro</button>{review.canResume && unchanged ? <button type="button" className={`${button} bg-emerald-400 font-medium text-zinc-950 hover:bg-emerald-300`} disabled={busy || looking || !resumeAccepted || note.trim().length < 5} onClick={() => void confirm("resume")}><RefreshCw size={16}/>Retomar integração</button> : null}</> : null}</footer>
    </form>
  </dialog>;
}
