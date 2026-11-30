"use client";
import { useEffect, useRef, useState } from "react";
import { Check, Loader2, RefreshCw, Save, Truck } from "lucide-react";
import type { MelhorEnvioService } from "@/domain/shipping/melhor-envio-services";
import { melhorEnvioAwareFetch, requestMelhorEnvioReconnect } from "@/lib/melhor-envio/browser-request";

const endpoint = "/api/integrations/melhor-envio/services";
const sameSelection = (a: string[], b: string[]) => a.length === b.length && a.every(id => b.includes(id));
export function MelhorEnvioServices({ authorized }: { authorized: boolean }) {
  const [catalogue, setCatalogue] = useState<MelhorEnvioService[]>([]);
  const [selected, setSelected] = useState<string[]>([]), [saved, setSaved] = useState<string[]>([]);
  const [busy, setBusy] = useState(""), [error, setError] = useState(""), [notice, setNotice] = useState("");
  const [reconnect, setReconnect] = useState(false);
  const initialized = useRef(false), lock = useRef(false);

  async function load() {
    if (lock.current) return;
    lock.current = true; setBusy("load"); setError(""); setNotice("");
    try {
      const response = await melhorEnvioAwareFetch(endpoint, { cache: "no-store" });
      const data = await response.json();
      setReconnect(Boolean(data.reconnectRequired));
      if (!response.ok || !data.ok) throw new Error(typeof data.error === "string" ? data.error : "Não foi possível consultar os serviços do Melhor Envio.");
      const services: MelhorEnvioService[] = data.services;
      const ids = services.map(service => service.id);
      const stored: string[] = data.selectedServiceIds.length ? data.selectedServiceIds : ids;
      const available = stored.filter(id => ids.includes(id));
      const wasInitialized = initialized.current;
      setCatalogue(services); setSaved(stored);
      setSelected(current => wasInitialized ? current.filter(id => ids.includes(id)) : available);
      if (stored.some(id => !ids.includes(id))) setNotice("Alguns serviços salvos não estão mais no catálogo. Revise a seleção antes de salvar.");
      initialized.current = true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível carregar os serviços.");
    } finally { lock.current = false; setBusy(""); }
  }
  useEffect(() => {
    if (!authorized) return;
    void load();
    // The catalogue is loaded when OAuth becomes available, not on checkbox changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authorized]);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (lock.current || !selected.length) return;
    lock.current = true; setBusy("save"); setError(""); setNotice("");
    try {
      const response = await melhorEnvioAwareFetch(endpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ services: selected }) });
      const data = await response.json();
      setReconnect(Boolean(data.reconnectRequired));
      if (!response.ok || !data.ok) throw new Error(typeof data.error === "string" ? data.error : "Não foi possível salvar os serviços. Tente novamente.");
      setSaved(data.selectedServiceIds); setSelected(data.selectedServiceIds);
      setNotice("Serviços salvos. As novas cotações mostrarão somente as opções selecionadas.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível salvar os serviços."); }
    finally { lock.current = false; setBusy(""); }
  }
  return <section className="mt-6 min-w-0 border-t border-zinc-800 pt-5" aria-labelledby="melhor-envio-services-title">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0"><h3 id="melhor-envio-services-title" className="flex items-center gap-2 font-semibold"><Truck size={18} className="shrink-0 text-amber-400"/>Serviços de entrega para o cliente</h3><p className="mt-1 max-w-2xl text-sm leading-6 text-zinc-400">Escolha quais modalidades podem aparecer na loja e nas novas cotações de frete. Envios já contratados permanecem com o serviço original.</p></div>
      {authorized ? <button type="button" disabled={Boolean(busy)} title="Consultar novamente os serviços disponíveis no Melhor Envio" className="focus-ring inline-flex min-h-10 items-center gap-2 rounded-md border border-zinc-700 px-3 py-2 text-sm disabled:opacity-50" onClick={() => void load()}><RefreshCw size={16} className={busy === "load" ? "animate-spin" : ""}/>Atualizar serviços</button> : null}
    </header>
    {!authorized ? <p className="mt-4 text-sm text-zinc-400">Autorize o aplicativo acima para consultar as transportadoras e escolher os serviços.</p> : <>
      {busy === "load" && !catalogue.length ? <p role="status" className="mt-4 flex items-center gap-2 text-sm text-zinc-400"><Loader2 size={16} className="animate-spin"/>Consultando serviços…</p> : null}
      {catalogue.length ? <form onSubmit={save} className="mt-4 space-y-5" aria-label="Serviços de entrega habilitados" aria-busy={Boolean(busy)}>
        <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400"><span className="mr-auto">{selected.length} de {catalogue.length} serviços selecionados</span><button type="button" disabled={Boolean(busy)} className="focus-ring min-h-10 rounded px-2 hover:text-white disabled:opacity-50" onClick={() => setSelected(catalogue.map(service => service.id))}>Selecionar todos</button><button type="button" disabled={Boolean(busy)} className="focus-ring min-h-10 rounded px-2 hover:text-white disabled:opacity-50" onClick={() => setSelected([])}>Desmarcar todos</button></div>
        {[...new Set(catalogue.map(service => service.company))].map(company => <fieldset key={company} disabled={Boolean(busy)} className="min-w-0"><legend className="mb-2 text-sm font-semibold text-zinc-300">{company}</legend><div className="grid min-w-0 gap-2 sm:grid-cols-2 lg:grid-cols-3">{catalogue.filter(service => service.company === company).map(service => {
          const checked = selected.includes(service.id);
          return <label key={service.id} className={`flex min-h-12 min-w-0 cursor-pointer items-center gap-3 rounded-md border px-3 py-2 text-sm transition-colors ${checked ? "border-emerald-600/60 bg-emerald-500/10 text-emerald-100" : "border-zinc-700 text-zinc-400 hover:border-zinc-500"}`} title={checked ? "Disponível nas novas cotações. Desmarque para ocultar do cliente." : "Marque para oferecer este serviço ao cliente."}><input type="checkbox" className="h-4 w-4 shrink-0 accent-emerald-500" aria-label={`${company} · ${service.name}`} checked={checked} onChange={event => setSelected(current => event.target.checked ? [...current, service.id] : current.filter(id => id !== service.id))}/><span className="min-w-0 break-words">{service.name}</span></label>;
        })}</div></fieldset>)}
        {!selected.length ? <p className="text-sm text-amber-300">Selecione pelo menos um serviço para salvar.</p> : null}
        <div className="flex flex-wrap items-center gap-3"><button type="submit" disabled={Boolean(busy) || !selected.length || sameSelection(selected, saved)} className="focus-ring inline-flex min-h-11 items-center gap-2 rounded-md bg-emerald-500 px-4 py-2 text-sm font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50">{busy === "save" ? <Loader2 size={16} className="animate-spin"/> : <Save size={16}/>}Salvar serviços</button>{!sameSelection(selected, saved) ? <span className="text-xs text-amber-300">Alterações ainda não salvas</span> : <span className="flex items-center gap-1 text-xs text-zinc-400"><Check size={14}/>Seleção atual</span>}</div>
      </form> : null}
    </>}
    {error ? <div role="alert" className="mt-4 rounded-md border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-200">{error}{reconnect ? <button type="button" className="focus-ring ml-2 min-h-10 underline" onClick={requestMelhorEnvioReconnect}>Reconectar Melhor Envio</button> : null}</div> : null}
    {notice ? <p role="status" className="mt-4 text-sm text-emerald-300">{notice}</p> : null}
  </section>;
}
