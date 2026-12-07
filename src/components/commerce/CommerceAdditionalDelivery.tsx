"use client";
import React, { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2, Plus, Truck } from "lucide-react";
import { LibraryDialog } from "./LibraryUI";
import { storeRequest, storeMoney } from "./store-http";
import { addressSchema, type CommerceAddress } from "@/domain/commerce/schemas";
import type { DeliveryAdjustment } from "@/domain/commerce/additional-delivery";
import { formatCheckoutDocument, formatCheckoutPhone } from "@/domain/commerce/checkout";
import { fetchCepAddress, formatCep, normalizeCep } from "@/lib/cep";
import { EditableNumberInput } from "@/components/ui/EditableNumberInput";
import { MelhorEnvioReconnectBoundary } from "@/components/shipping/MelhorEnvioReconnectBoundary";
import { melhorEnvioAwareFetch } from "@/lib/melhor-envio/browser-request";
import s from "./order-progress.module.css";
type State = { adjustment: DeliveryAdjustment | null; available: boolean; blockedReason: string | null; address: CommerceAddress | null };
const field = "min-h-10 w-full min-w-0 rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100";
const button = "inline-flex min-h-10 items-center justify-center gap-2 rounded-md border border-zinc-700 px-3 py-2 text-sm disabled:opacity-40";
export function CommerceAdditionalDelivery(props: { orderId: string; canManage: boolean }) {
  return <MelhorEnvioReconnectBoundary><DeliveryConsole {...props}/></MelhorEnvioReconnectBoundary>;
}
function DeliveryConsole({ orderId, canManage }: { orderId: string; canManage: boolean }) {
  const router = useRouter(), endpoint = `/api/commerce/admin/orders/${orderId}/delivery`;
  const [state, setState] = useState<State | null>(null), [modal, setModal] = useState<"add" | "received" | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [message, setMessage] = useState("");
  const [address, setAddress] = useState<CommerceAddress>({ name: "", document: "", phone: "", postalCode: "", street: "", number: "", complement: "", district: "", city: "", state: "SP", attention: "" });
  const latestAddress = useRef(address); latestAddress.current = address;
  const [quote, setQuote] = useState<{ quoteId: string; options: Array<{ id: string; name: string; priceCents: number; transitDays?: number | null }> } | null>(null);
  const [service, setService] = useState(""), [payer, setPayer] = useState<"store" | "customer">("store"), [amount, setAmount] = useState(0);
  const [instructions, setInstructions] = useState(""), [note, setNote] = useState(""), [confirmed, setConfirmed] = useState(false);
  useEffect(() => { let active = true; void storeRequest(endpoint).then(data => { if (active) setState(data); }).catch(cause => { if (active) setError(cause.message); }); return () => { active = false; }; }, [endpoint]);
  const adjustment = state?.adjustment;
  function open(mode: "add" | "received") {
    setModal(mode); setError(""); setMessage(""); setNote(""); setConfirmed(false); setQuote(null); setService(""); setPayer("store"); setAmount(0); setInstructions("");
    if (state?.address) { const parsed = addressSchema.strip().safeParse(state.address); if (parsed.success) setAddress(parsed.data); }
  }
  async function request(body: unknown) {
    setBusy(true); setError("");
    try {
      const response = await melhorEnvioAwareFetch(endpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Não foi possível atualizar a entrega.");
      setState(data);
      if (data.quoteId) { setQuote({ quoteId: data.quoteId, options: data.options }); setService(data.options[0]?.id ?? ""); setAmount(data.options[0]?.priceCents ?? 0); }
      else { setModal(null); setMessage("Alteração registrada no histórico. O pagamento original do pedido foi preservado."); router.refresh(); window.dispatchEvent(new Event("commerce:orders-updated")); }
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível atualizar a entrega."); }
    finally { setBusy(false); }
  }
  async function cep() {
    if (busy || address.postalCode.length !== 8) return;
    const previous = address; setBusy(true); setError("");
    try { const found = await fetchCepAddress(previous.postalCode); if (found && latestAddress.current.postalCode === previous.postalCode) setAddress(current => ({ ...current, ...Object.fromEntries((["street", "district", "city", "state"] as const).filter(key => current[key] === previous[key] || !current[key]).map(key => [key, found[key]])) })); }
    catch { setError("Não foi possível consultar o CEP. Preencha o endereço manualmente."); }
    finally { setBusy(false); }
  }
  return <section className={`${s.additionalDelivery} min-w-0 space-y-3`} aria-label="Frete adicional do pedido"><h2 className="flex items-center gap-2 text-sm font-semibold"><Truck size={17} className="text-emerald-300"/>Entrega adicional</h2>
    <p className="text-xs leading-5 text-zinc-400">Inclua entrega em uma compra paga sem frete. O pedido e a nota fiscal originais não terão seus valores alterados; eventual cobrança será registrada separadamente.</p>
    {adjustment ? <div className="space-y-2 text-sm"><p>{adjustment.shipping_option.name} · cotação {storeMoney(adjustment.shipping_option.priceCents)}</p><p className={adjustment.payment_status === "pending" ? "text-amber-200" : "text-emerald-300"}>{adjustment.payer === "store" ? "Frete por conta da loja · sem cobrança ao cliente" : `${storeMoney(adjustment.amount_cents)} a cargo do cliente · ${adjustment.payment_status === "paid" ? "recebimento confirmado" : "aguardando recebimento"}`}</p>{adjustment.payment_instructions ? <p className="whitespace-pre-wrap break-words text-xs text-zinc-400">{adjustment.payment_instructions}</p> : null}{canManage && adjustment.payment_status === "pending" ? <button type="button" className={button} onClick={() => open("received")}><Check size={16}/>Confirmar recebimento do frete</button> : null}</div> : canManage ? <button type="button" className={button} disabled={!state?.available} onClick={() => open("add")}><Plus size={16}/>Incluir frete no pedido</button> : null}
    {!adjustment && state?.blockedReason ? <p className="text-xs text-zinc-500">{state.blockedReason}</p> : null}{message ? <p role="status" className="text-sm text-emerald-300">{message}</p> : null}{error && !modal ? <p role="alert" className="text-sm text-rose-300">{error}</p> : null}
    {modal ? <LibraryDialog title={modal === "received" ? "Confirmar recebimento do frete adicional" : "Incluir entrega no pedido"} wide={modal === "add"} busy={busy} onClose={() => setModal(null)}><form className="grid min-w-0 gap-4" onSubmit={event => {
      event.preventDefault(); if (busy) return;
      if (modal === "received" && adjustment) { if (confirmed && note.trim().length >= 10) void request({ action: "confirm_received", version: adjustment.version, note, confirmed }); return; }
      if (!quote) { const parsed = addressSchema.safeParse(address); if (!parsed.success) { setError(parsed.error.issues[0]?.message ?? "Confira o endereço."); return; } if (!parsed.data.document.trim()) { setError("Informe o CPF/CNPJ do destinatário para emitir a etiqueta."); return; } void request({ action: "quote", address: parsed.data }); }
      else if (confirmed && note.trim().length >= 10) void request({ action: "apply", quoteId: quote.quoteId, serviceId: service, payer, amountCents: payer === "store" ? 0 : amount, instructions, note, confirmed });
    }}>
      {modal === "add" && !quote ? <fieldset disabled={busy} className="grid min-w-0 gap-3 sm:grid-cols-2"><legend className="mb-3 text-sm font-semibold">Confira o destinatário e o endereço de entrega</legend>{([
        ["name", "Nome do destinatário"], ["document", "CPF/CNPJ"], ["phone", "Telefone com DDD"], ["postalCode", "CEP"], ["street", "Endereço"], ["number", "Número"], ["complement", "Complemento"], ["district", "Bairro"], ["city", "Cidade"], ["attention", "Aos cuidados de"],
      ] as const).map(([key, label]) => <label key={key} className={`grid min-w-0 gap-1 text-xs ${key === "street" ? "sm:col-span-2" : ""}`}>{label}<input className={field} value={key === "postalCode" ? formatCep(address.postalCode) : address[key] ?? ""} maxLength={key === "postalCode" ? 9 : key === "document" ? 18 : key === "phone" ? 25 : 150} onBlur={key === "postalCode" ? () => void cep() : undefined} onChange={event => { setQuote(null); setAddress(current => ({ ...current, [key]: key === "postalCode" ? normalizeCep(event.target.value) : key === "document" ? formatCheckoutDocument(event.target.value) : key === "phone" ? formatCheckoutPhone(event.target.value) : event.target.value })); }}/></label>)}<label className="grid gap-1 text-xs">UF<select className={field} value={address.state} onChange={event => setAddress(current => ({ ...current, state: event.target.value as CommerceAddress["state"] }))}>{addressSchema.shape.state.options.map(state => <option key={state}>{state}</option>)}</select></label></fieldset> : null}
      {modal === "add" && quote ? <><fieldset disabled={busy} className="grid gap-2"><legend className="mb-2 text-sm font-semibold">Escolha o serviço</legend>{quote.options.map(option => <label key={option.id} className={`flex items-start gap-2 rounded-md border p-3 text-sm ${service === option.id ? "border-emerald-500 bg-emerald-500/10" : "border-current/20"}`}><input type="radio" name="additional-service" checked={service === option.id} onChange={() => { setService(option.id); setAmount(option.priceCents); }}/><span>{option.name}<strong className="block">{storeMoney(option.priceCents)}</strong>{option.transitDays != null ? <small>{option.transitDays} dias úteis de transporte após a produção</small> : null}</span></label>)}</fieldset><fieldset disabled={busy} className="grid gap-2"><legend className="mb-2 text-sm font-semibold">Quem pagará este frete?</legend><label className="flex gap-2 text-sm"><input type="radio" name="freight-payer" checked={payer === "store"} onChange={() => setPayer("store")}/>A loja assume o custo</label><label className="flex gap-2 text-sm"><input type="radio" name="freight-payer" checked={payer === "customer"} onChange={() => setPayer("customer")}/>Repassar o valor ao cliente</label></fieldset>{payer === "customer" ? <><label className="grid gap-1 text-sm">Valor a cobrar do cliente (R$)<EditableNumberInput className={field} value={amount / 100} min={0.01} max={1000000} step={0.01} onValueChange={value => setAmount(Math.round(value * 100))}/></label><label className="grid gap-1 text-sm">Como o cliente deve pagar<textarea className={field} maxLength={1500} minLength={10} required rows={3} value={instructions} onChange={event => setInstructions(event.target.value)}/></label><p className="text-xs text-amber-200">Cobrança complementar combinada com o cliente, sem débito automático. A etiqueta só será liberada após a confirmação manual do recebimento.</p></> : <p className="text-xs text-emerald-300">Nenhum valor será acrescentado à conta do cliente.</p>}<button type="button" disabled={busy} className="justify-self-start text-xs underline" onClick={() => setQuote(null)}>Alterar endereço ou recalcular</button></> : null}
      {modal === "received" || quote ? <><label className="grid gap-1 text-sm">{modal === "received" ? `Registro do recebimento de ${storeMoney(adjustment?.amount_cents ?? 0)}` : "Motivo / observação interna"}<textarea className={field} rows={3} minLength={10} maxLength={500} required value={note} onChange={event => setNote(event.target.value)}/></label><label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)}/>{modal === "received" ? "Conferi e o valor foi efetivamente recebido." : "Conferi endereço, serviço e a responsabilidade pelo custo."}</label></> : null}
      {error ? <p role="alert" className="text-sm text-rose-300">{error}</p> : null}<button type="submit" disabled={busy || Boolean((modal === "received" || quote) && (!confirmed || note.trim().length < 10))} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-emerald-400 px-4 py-2 text-sm font-semibold text-emerald-950 disabled:opacity-40">{busy ? <Loader2 className="animate-spin" size={17}/> : <Truck size={17}/>} {modal === "received" ? "Registrar recebimento" : quote ? "Confirmar entrega adicional" : "Calcular frete do pedido"}</button>
    </form></LibraryDialog> : null}
  </section>;
}
