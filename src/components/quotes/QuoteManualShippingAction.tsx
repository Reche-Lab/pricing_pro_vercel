"use client";

import React, { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Pencil, Save } from "lucide-react";
import { LibraryDialog } from "@/components/commerce/LibraryUI";
import { EditableNumberInput } from "@/components/ui/EditableNumberInput";
import { quoteShippingEditBlock } from "@/domain/quotes/shipping";
import { roundMoney } from "@/domain/pricing/pricing";
import type { QuoteDetail } from "@/repositories/quotes";

const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
type FreightQuote = Pick<QuoteDetail, "id" | "status" | "shipping_total" | "grand_total" | "external_olist_order_id" | "external_olist_invoice_id" | "public_accepted_at" | "edit_reopened_at" | "edit_relocked_at">;

export function QuoteManualShippingAction({ quote }: { quote: FreightQuote }) {
  const router = useRouter();
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false);
  const [amount, setAmount] = useState(Number(quote.shipping_total));
  const [reason, setReason] = useState("Frete ajustado manualmente no orçamento.");
  const [error, setError] = useState(""), [message, setMessage] = useState("");
  const submitting = useRef(false);
  const blocked = quoteShippingEditBlock(quote);
  const currentAmount = Number(quote.shipping_total);
  const valid = Number.isFinite(amount) && amount >= 0 && amount <= 100000;
  const newTotal = roundMoney(Number(quote.grand_total) - currentAmount + amount);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || blocked || !valid || reason.trim().length < 3) return;
    submitting.current = true; setBusy(true); setError("");
    try {
      const response = await fetch(`/api/quotes/${quote.id}`, {
        method: "PATCH", headers: { "content-type": "application/json" },
        body: JSON.stringify({ shippingTotal: roundMoney(amount), expectedShippingTotal: currentAmount, reason: reason.trim() })
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.ok) throw new Error(typeof data?.error === "string" ? data.error : "Não foi possível salvar o frete. Tente novamente.");
      setMessage(quote.external_olist_order_id ? "Frete salvo. Confira o valor e as parcelas no Olist antes de emitir a nota fiscal." : "Frete salvo. Total, parcelas e PDF atualizados.");
      setOpen(false); router.refresh();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Falha de comunicação. Tente novamente."); }
    finally { submitting.current = false; setBusy(false); }
  }

  return <div className="flex min-w-0 items-start justify-between gap-4">
    <dt className="pt-2 text-zinc-500">Frete</dt>
    <dd className="min-w-0 text-right">
      <div className="flex items-center justify-end gap-2"><span className="font-medium tabular-nums text-white">{money.format(currentAmount)}</span><button type="button" title={blocked ?? "Informar ou alterar o valor do frete manualmente"} aria-label="Editar frete manualmente" disabled={Boolean(blocked)} className="focus-ring grid h-9 w-9 shrink-0 place-items-center rounded-md border border-zinc-700 text-cyan-200 transition hover:border-cyan-400/50 hover:bg-cyan-400/10 disabled:opacity-40" onClick={() => { setAmount(currentAmount); setReason("Frete ajustado manualmente no orçamento."); setError(""); setMessage(""); setOpen(true); }}><Pencil size={15}/></button></div>
      {message ? <p role="status" className="mt-2 max-w-72 text-xs leading-5 text-emerald-200">{message}</p> : null}
      {open ? <div className="text-left"><LibraryDialog title="Ajustar frete do orçamento" busy={busy} onClose={() => setOpen(false)}><form className="grid min-w-0 gap-4 text-left" onSubmit={event => void save(event)}>
        <p className="text-sm leading-6 text-zinc-300">Informe o valor que será cobrado do cliente, mesmo sem uma cotação de transportadora.</p>
        <label className="grid gap-1 text-sm text-zinc-300">Valor do frete (R$)<EditableNumberInput autoFocus required disabled={busy} value={amount} onValueChange={setAmount} min={0} max={100000} step={0.01} className="focus-ring min-h-11 w-full min-w-0 rounded-md border border-cyan-400/40 bg-zinc-950 px-3 text-base tabular-nums text-white"/></label>
        <dl className="grid gap-2 border-y border-zinc-700 py-3 text-sm"><div className="flex flex-wrap justify-between gap-2"><dt className="text-zinc-400">Frete atual</dt><dd>{money.format(currentAmount)}</dd></div><div className="flex flex-wrap justify-between gap-2"><dt className="text-zinc-300">Novo total do orçamento</dt><dd className="font-semibold tabular-nums text-cyan-100">{valid ? money.format(newTotal) : "-"}</dd></div></dl>
        <label className="grid gap-1 text-sm text-zinc-300">Motivo do ajuste<textarea required minLength={3} maxLength={500} disabled={busy} value={reason} onChange={event => setReason(event.currentTarget.value)} className="focus-ring min-h-20 w-full min-w-0 rounded-md border border-zinc-700 bg-zinc-950 p-3 text-sm text-white"/></label>
        <p className="text-xs leading-5 text-zinc-400">A alteração ficará no histórico. Ela não muda a cotação da transportadora, não compra ou cancela etiquetas e não faz cobranças ou estornos. Frete zero não muda automaticamente para retirada no local.</p>
        {quote.external_olist_order_id ? <p className="rounded-md border border-amber-400/25 bg-amber-400/10 p-3 text-xs leading-5 text-amber-100">O pedido no Olist precisará de conferência: ajuste o frete e as parcelas no ERP e use “Conferir no Olist” neste orçamento. A emissão da nota fiscal fica bloqueada até essa conferência.</p> : null}
        {error ? <p role="alert" className="text-sm text-rose-200">{error}</p> : null}
        <div className="flex flex-wrap justify-end gap-2"><button type="button" disabled={busy} className="focus-ring min-h-11 rounded-md border border-zinc-700 px-4 text-sm" onClick={() => setOpen(false)}>Cancelar</button><button type="submit" disabled={busy || !valid || reason.trim().length < 3 || Math.abs(roundMoney(amount) - currentAmount) < .005} className="focus-ring inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-cyan-300 px-4 py-2 text-sm font-semibold text-zinc-950 hover:bg-cyan-200 disabled:opacity-40">{busy ? <Loader2 size={16} className="animate-spin"/> : <Save size={16}/>}Salvar frete</button></div>
      </form></LibraryDialog></div> : null}
    </dd>
  </div>;
}
