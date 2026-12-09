"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { CheckCircle2, Loader2, Mail, RefreshCw, Send } from "lucide-react";
import type { CommerceInvoiceEmailContext } from "@/domain/commerce/invoice-email";
import { OlistReconnectBoundary } from "@/components/olist/OlistReconnectBoundary";
import { requestOlistReconnect } from "@/lib/olist/browser-request";
import { LibraryDialog } from "./LibraryUI";

const button = "focus-ring inline-flex min-h-11 min-w-0 max-w-full items-center justify-center gap-2 rounded-md border border-emerald-800 bg-emerald-950/30 px-3 py-2 text-sm text-emerald-200 hover:bg-emerald-950/60 disabled:cursor-not-allowed disabled:opacity-50";
export function CommerceInvoiceEmailAction({ orderId, initialContext }: { orderId: string; initialContext?: CommerceInvoiceEmailContext | null }) {
  const endpoint = `/api/commerce/admin/orders/${encodeURIComponent(orderId)}/invoice-email`;
  const [open, setOpen] = useState(false), [busy, setBusy] = useState<"read" | "send" | null>(null);
  const [data, setData] = useState<CommerceInvoiceEmailContext | null>(initialContext ?? null), [error, setError] = useState(""), [feedback, setFeedback] = useState("");
  const active = useRef(false), mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => { if (initialContext) setData(initialContext); }, [initialContext]);
  const read = useCallback(async () => {
    if (active.current) return;
    active.current = true; setBusy("read"); setError("");
    try {
      const response = await fetch(endpoint, { cache: "no-store" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Não foi possível conferir os dados do envio.");
      if (mounted.current) setData(result);
    } catch (caught) { if (mounted.current) setError(caught instanceof Error ? caught.message : "Não foi possível conferir os dados do envio."); }
    finally { active.current = false; if (mounted.current) setBusy(null); }
  }, [endpoint]);
  const status = data?.notification?.status;
  const pending = status === "pending" || status === "sending";
  const sent = status === "sent";
  useEffect(() => {
    if (!pending) return;
    const timer = setInterval(() => { if (document.visibilityState === "visible") void read(); }, 15000);
    return () => clearInterval(timer);
  }, [pending, read]);

  async function send() {
    if (active.current || !data?.canSend) return;
    active.current = true; setBusy("send"); setError(""); setFeedback("");
    try {
      const response = await fetch(endpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ confirm: true, reviewToken: data.reviewToken }) });
      const result = await response.json();
      if (!mounted.current) return;
      if (result.code === "olist_oauth_invalid") { setOpen(false); setFeedback("Reconecte o Olist para obter o link da nota e confira o envio novamente."); requestOlistReconnect(); return; }
      if (!response.ok) throw new Error(result.error || "Não foi possível solicitar o envio da nota.");
      setData(result.context);
      setFeedback(result.queued ? "Envio solicitado. Você pode continuar trabalhando; o resultado ficará salvo neste pedido." : "O envio desta nota já estava registrado. Nenhum envio duplicado foi criado.");
    } catch (caught) { if (mounted.current) setError(caught instanceof Error ? caught.message : "Não foi possível solicitar o envio da nota."); }
    finally { active.current = false; if (mounted.current) setBusy(null); }
  }
  const deliveryMessage = sent ? "Nota enviada pelo e-mail da loja. O envio foi aceito pelo servidor; a entrega final depende do provedor do destinatário."
    : pending ? "Envio da nota pela loja na fila ou em andamento." : status === "failed" ? "O envio pela loja não foi concluído. Confira os dados e tente novamente." : status === "skipped" ? "Os dados do envio precisam ser conferidos novamente." : feedback;
  return <OlistReconnectBoundary>
    <button type="button" className={button} disabled={Boolean(busy) || pending || sent} title={sent ? "Envio da nota pela loja já registrado" : "Enviar a nota fiscal também pelo e-mail da loja"} onClick={() => { setOpen(true); setFeedback(""); void read(); }}>
      {busy ? <Loader2 size={16} className="shrink-0 animate-spin"/> : sent ? <CheckCircle2 size={16} className="shrink-0"/> : <Mail size={16} className="shrink-0"/>}
      {sent ? "Nota enviada por e-mail" : pending ? "Envio da nota em andamento" : "Enviar nota por e-mail"}
    </button>
    {!open && deliveryMessage ? <span role="status" className="min-w-0 break-words text-xs leading-5 text-emerald-200">{deliveryMessage}</span> : null}
    {open ? createPortal(<LibraryDialog title="Enviar nota fiscal por e-mail" busy={busy === "send"} onClose={() => setOpen(false)}><div className="min-w-0 space-y-4 text-sm leading-6 text-zinc-200">
      {busy === "read" && !data ? <p role="status" className="flex items-center gap-2"><Loader2 size={17} className="animate-spin"/>Conferindo nota e destinatário…</p> : null}
      {data ? <>
        <p className="break-words rounded-md border border-amber-500/25 bg-amber-500/10 p-3 text-amber-100">{data.olistEmailRequestedAt ? `O envio desta nota fiscal já foi solicitado ao Olist. Deseja enviá-la também pelo e-mail da ${data.storeName}?` : `Não há registro de envio desta nota por e-mail pelo Olist. Deseja enviá-la pelo e-mail da ${data.storeName}?`}</p>
        <dl className="grid min-w-0 gap-3 rounded-md bg-zinc-900/70 p-3">
          {[["Nota fiscal", `${data.invoiceNumber || "Autorizada"}${data.invoiceSeries ? ` · Série ${data.invoiceSeries}` : ""}`], ["Remetente", data.senderEmail || "E-mail da empresa não configurado"], ["Destinatário · faturamento da compra", data.recipientEmail]].map(([label, value]) => <div key={label} className="min-w-0"><dt className="text-xs text-zinc-400">{label}</dt><dd className="break-words font-medium">{value}</dd></div>)}
        </dl>
        <p className="text-xs text-zinc-400">O cliente receberá a identificação da nota, o resumo da compra e um botão para acessar o documento. Esta ação não emite outra nota nem solicita novo envio pelo Olist.</p>
        {data.disabledReason && !pending && !sent ? <p className="text-amber-200">{data.disabledReason} <Link className="underline underline-offset-2" href="/commerce?tab=email">Conferir e-mail da empresa</Link></p> : null}
        {deliveryMessage ? <p role="status" className="rounded-md border-l-2 border-emerald-500 bg-emerald-950/20 p-3 text-emerald-200">{deliveryMessage}</p> : null}
      </> : null}
      {error ? <div role="alert" className="space-y-2 rounded-md bg-rose-500/10 p-3 text-rose-200"><p className="break-words">{error}</p><button type="button" className={button} disabled={Boolean(busy)} onClick={() => void read()}><RefreshCw size={15}/>Conferir dados novamente</button></div> : null}
      <footer className="flex flex-wrap justify-end gap-2"><button type="button" className="focus-ring min-h-11 rounded-md border border-zinc-700 px-4 py-2" disabled={busy === "send"} onClick={() => setOpen(false)}>{pending || sent ? "Fechar" : "Voltar"}</button>
        {!pending && !sent ? <button type="button" className={button} disabled={Boolean(busy) || !data?.canSend || Boolean(error)} onClick={() => void send()}>{busy === "send" ? <Loader2 size={16} className="shrink-0 animate-spin"/> : <Send size={16} className="shrink-0"/>}<span className="min-w-0 whitespace-normal break-words">Enviar pelo e-mail da {data?.storeName || "loja"}</span></button> : null}
      </footer>
    </div></LibraryDialog>, document.body) : null}
  </OlistReconnectBoundary>;
}
