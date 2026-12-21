"use client";
import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { CheckCircle2, CircleAlert, Loader2, PackageCheck, Printer, Truck, X } from "lucide-react";
import { orderProductionState, type OrderWorkspaceItem } from "@/domain/commerce/order-workflow";
import { storeRequest } from "./store-http";
import { requestMelhorEnvioReconnect } from "@/lib/melhor-envio/browser-request";
import { isMelhorEnvioReconnectRequired } from "@/lib/melhor-envio/oauth-errors";
import s from "./order-progress.module.css";
import { ProductionPrintExtras } from "@/components/quotes/ProductionPrintExtras";
import { ProductionPdfActions } from "@/components/quotes/ProductionPdfActions";
import { emptyPrintExtras, printExtrasSchema } from "@/domain/artwork/print-extras";

export function CommerceOrderProduction({ order, canManage, shippingBlockedReason, guided = false, actionTarget, pickup = false }: { order: OrderWorkspaceItem; canManage: boolean; shippingBlockedReason?: string | null; guided?: boolean; actionTarget?: HTMLElement | null; pickup?: boolean }) {
  const router = useRouter();
  const [cutLines, setCutLines] = useState(true), [action, setAction] = useState<string | null>(null), [note, setNote] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [orderSheet, setOrderSheet] = useState(false), [includeContact, setIncludeContact] = useState(true), [includeValues, setIncludeValues] = useState(false), [identifySheets, setIdentifySheets] = useState(true);
  const [printGuidance, setPrintGuidance] = useState(false);
  const [printExtras, setPrintExtras] = useState(emptyPrintExtras), [printBusy, setPrintBusy] = useState(false);
  useEffect(() => setPrintExtras(emptyPrintExtras()), [order.id]);
  const productionPanel = useRef<HTMLElement>(null), printPreview = useRef<HTMLAnchorElement>(null);
  const pendingPrintFocus = useRef(false);
  const preserveNote = useRef(false);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { const refresh = () => router.refresh(); window.addEventListener("commerce:artworks-updated", refresh); return () => window.removeEventListener("commerce:artworks-updated", refresh); }, [router]);
  useEffect(() => { if (!action) return; const overflow = document.body.style.overflow; document.body.style.overflow = "hidden"; dialog.current?.showModal?.(); return () => { document.body.style.overflow = overflow; }; }, [action]);
  useEffect(() => {
    if (!printGuidance || action || !pendingPrintFocus.current) return;
    pendingPrintFocus.current = false;
    const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    productionPanel.current?.scrollIntoView?.({ behavior: reducedMotion ? "auto" : "smooth", block: "start" });
    (printPreview.current ?? productionPanel.current)?.focus({ preventScroll: true });
  }, [printGuidance, action]);
  const state = orderProductionState(order);
  const labels: Record<string, string> = { confirm_manual: "Confirmar pagamento recebido", production: "Iniciar produção", shipped: pickup ? "Confirmar retirada" : "Confirmar postagem", completed: "Concluir pedido" };
  const next = order.payment_environment === "test" || order.cancelled_at ? null : order.payment_status === "pending" && order.provider === "manual" ? "confirm_manual"
    : order.payment_status !== "paid" ? null
    : order.fulfillment_status === "received" ? "production"
    : order.fulfillment_status === "production" ? "shipped"
    : order.fulfillment_status === "shipped" ? "completed" : null;
  const ready = order.approved_artworks >= order.required_artworks;
  const printQuery = new URLSearchParams({ pdf: "1", cutLines: cutLines ? "1" : "0", orderSheet: orderSheet ? "1" : "0", includeContact: orderSheet && includeContact ? "1" : "0", includeValues: orderSheet && includeValues ? "1" : "0", identifySheets: identifySheets ? "1" : "0" });
  const pdf = `/api/commerce/admin/orders/${order.id}/files?${printQuery}`;
  const nextAction = canManage && next ? <button type="button" disabled={busy || (next === "production" && !ready) || (next === "shipped" && Boolean(shippingBlockedReason))} title={next === "shipped" && shippingBlockedReason ? shippingBlockedReason : next === "production" && !ready ? "Aguarde a aprovação do cliente ou a liberação interna das artes." : labels[next]} className={`focus-ring inline-flex min-h-11 items-center justify-center gap-2 rounded-md px-4 py-3 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-40 ${guided ? "bg-emerald-400 text-zinc-950 hover:bg-emerald-300" : "w-full border border-zinc-700 hover:bg-zinc-900"}`} onClick={() => { setAction(next); if (!preserveNote.current) setNote(""); preserveNote.current = false; setError(""); }}>{next === "shipped" ? <Truck size={16}/> : <PackageCheck size={16}/>}{labels[next]}</button> : null;
  return <section ref={productionPanel} tabIndex={-1} aria-label="Produção e impressão" data-print-guidance={printGuidance || undefined} className={`${s.printPanel} ${guided ? `${s.panel} ${s.production} space-y-4` : "min-w-0 space-y-4 border-y border-zinc-800 py-5"}`}>
    <div className={guided ? s.sectionHeading : "flex items-center gap-2"}><span className={guided ? s.sectionIcon : undefined}><Printer size={18} className="text-emerald-400" /></span><div><h2 className="font-semibold">Produção e impressão</h2>{guided ? <small>Folhas A4 e ficha do pedido</small> : null}</div>{guided ? <span className={s.statusBadge} data-ready={state.printable} data-neutral={!order.required_artworks}>{state.printable ? "Impressão liberada" : order.required_artworks ? `${order.approved_artworks}/${order.required_artworks} artes` : "Sem artes"}</span> : null}</div>
    {!guided ? <><p role="status" className={`flex items-center gap-2 text-sm ${state.key === "ready" ? "text-emerald-300" : "text-amber-200"}`}>{state.key === "ready" ? <PackageCheck size={17} /> : <CircleAlert size={17} />}{state.label}</p>
    <ul className="space-y-2 text-xs text-zinc-400"><li className="flex items-center gap-2"><CheckCircle2 size={15} className={order.payment_status === "paid" ? "text-emerald-400" : "text-zinc-600"} />{order.payment_status === "paid" ? "Pagamento confirmado" : "Pagamento ainda não confirmado"}</li><li className="flex items-center gap-2"><CheckCircle2 size={15} className={ready ? "text-emerald-400" : "text-zinc-600"} />{order.required_artworks ? `${order.approved_artworks} de ${order.required_artworks} artes liberadas para produção` : "Sem artes personalizadas para impressão"}</li></ul></> : null}
    <div className={guided ? s.printOptions : "space-y-4"}><label className="flex min-h-10 items-center gap-2 text-xs text-zinc-300"><input type="checkbox" className="h-4 w-4 accent-emerald-400" checked={cutLines} onChange={e => setCutLines(e.target.checked)} />Incluir linhas de corte no PDF</label>
    <div className="min-w-0 space-y-2">
      <label className="flex min-h-10 items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 shrink-0 accent-emerald-400" checked={orderSheet} onChange={e => setOrderSheet(e.target.checked)} />Incluir ficha do pedido antes das artes</label>
      {orderSheet ? <fieldset className="grid min-w-0 gap-1 border-l border-emerald-500/40 pl-4"><legend className="sr-only">Dados da ficha do pedido</legend><label className="flex min-h-10 items-center gap-2 text-xs text-zinc-300"><input type="checkbox" className="h-4 w-4 shrink-0 accent-emerald-400" checked={includeContact} onChange={e => setIncludeContact(e.target.checked)} />Incluir endereço de entrega e contato</label><label className="flex min-h-10 items-center gap-2 text-xs text-zinc-300"><input type="checkbox" className="h-4 w-4 shrink-0 accent-emerald-400" checked={includeValues} onChange={e => setIncludeValues(e.target.checked)} />Incluir valores da compra</label></fieldset> : null}
      <details className="text-xs text-zinc-400"><summary className="min-h-10 cursor-pointer py-3">Mais opções de impressão</summary><label className="flex min-h-10 items-center gap-2"><input type="checkbox" className="h-4 w-4 shrink-0 accent-emerald-400" checked={identifySheets} onChange={e => setIdentifySheets(e.target.checked)} />Identificar folhas de artes com pedido, produto e página</label></details>
    </div></div>
    {printGuidance ? <p role="status" className="flex items-start gap-2 text-sm leading-6 text-emerald-200"><CheckCircle2 size={17} className="mt-0.5 shrink-0"/>{state.printable ? "Produção iniciada. Visualize ou baixe as folhas A4 para imprimir as artes." : "Produção iniciada. Este pedido não precisa de folhas de arte."}</p> : null}
    {state.printable ? <ProductionPrintExtras key={order.id} contextUrl={`/api/commerce/admin/orders/${order.id}/production-extras`} value={printExtras} onChange={setPrintExtras} disabled={printBusy}/> : null}
    <div className={s.printActions}>{state.printable ? <ProductionPdfActions url={pdf} extras={printExtras} disabled={!printExtrasSchema.safeParse(printExtras).success} previewRef={printPreview} onBusyChange={setPrintBusy}/> : <p className="text-xs leading-5 text-zinc-500">{order.required_artworks ? "As folhas A4 serão liberadas após o pagamento e a aprovação do cliente ou liberação interna de todas as artes." : "Este pedido não precisa de folhas de arte."}</p>}</div>
    {guided ? actionTarget ? createPortal(nextAction, actionTarget) : null : <>{nextAction}{next === "shipped" && shippingBlockedReason ? <p className="text-xs leading-5 text-zinc-400">{shippingBlockedReason}</p> : null}</>}
    {action ? <dialog ref={dialog} aria-labelledby="commerce-order-action" className="m-auto max-h-[90dvh] w-[calc(100%_-_2rem)] max-w-lg overflow-y-auto rounded-lg border border-zinc-700 bg-zinc-950 p-5 text-zinc-100 backdrop:bg-black/75" onCancel={event => { if (busy) event.preventDefault(); else setAction(null); }}>
      <form onSubmit={async event => {
        event.preventDefault(); if (busy) return; setBusy(true); setError("");
        try {
          if (action === "shipped") {
            const response = await fetch(`/api/commerce/admin/orders/${order.id}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, note }), cache: "no-store" });
            const data = await response.json().catch(() => null);
            if (isMelhorEnvioReconnectRequired(data)) {
              // A native modal would otherwise hide the reconnection dialog.
              dialog.current?.close(); setAction(null); preserveNote.current = true;
              requestMelhorEnvioReconnect();
            }
            if (!response.ok) throw new Error(data?.error ?? "Não foi possível consultar a postagem. Atualize o envio e tente novamente.");
          } else await storeRequest(`/api/commerce/admin/orders/${order.id}`, "POST", { action, note });
          if (action === "production") { pendingPrintFocus.current = true; setPrintGuidance(true); } setAction(null); router.refresh(); window.dispatchEvent(new Event("commerce:orders-updated"));
        }
        catch (e) { setError(e instanceof Error ? e.message : "Não foi possível atualizar o pedido."); }
        finally { setBusy(false); }
      }} className="space-y-4"><header className="flex items-start justify-between gap-3"><h2 id="commerce-order-action" className="font-semibold">{labels[action]}</h2><button className="focus-ring grid h-9 w-9 shrink-0 place-items-center rounded-md border border-zinc-700" aria-label="Fechar confirmação" disabled={busy} type="button" onClick={() => setAction(null)}><X size={17} /></button></header><p className="text-sm leading-6 text-zinc-400">{action === "confirm_manual" ? "Confirme somente se o valor realmente foi recebido. Esta ação não realiza uma cobrança." : action === "production" ? "As artes ficarão bloqueadas para edição ao iniciar a produção. Confira a aprovação do cliente antes de continuar." : "A mudança ficará registrada no histórico do pedido."}</p><label className="grid gap-2 text-sm">Observação<textarea autoFocus className="min-h-24 w-full rounded-md border border-zinc-700 bg-zinc-900 p-3" required minLength={5} maxLength={500} value={note} onChange={e => setNote(e.target.value)} /></label>{error ? <p role="alert" className="rounded-md bg-rose-400/10 p-3 text-sm text-rose-200">{error}</p> : null}<div className="flex flex-wrap justify-end gap-2"><button type="button" className="min-h-10 rounded-md border border-zinc-700 px-3 text-sm" disabled={busy} onClick={() => setAction(null)}>Voltar</button><button className="inline-flex min-h-10 items-center gap-2 rounded-md bg-emerald-400 px-4 text-sm font-semibold text-zinc-950 disabled:opacity-40" disabled={busy || note.trim().length < 5}>{busy ? <Loader2 size={16} className="animate-spin" /> : <CheckCircle2 size={16} />}Confirmar</button></div></form>
    </dialog> : null}
  </section>;
}
