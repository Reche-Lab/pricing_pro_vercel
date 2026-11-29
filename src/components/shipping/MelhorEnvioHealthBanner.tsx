"use client";
import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CheckCircle2, CircleAlert, Clock3, History, KeyRound, Loader2, Mail, RefreshCw, Settings2, Truck } from "lucide-react";
import { actionableCarrierState, carrierHealthCopy, type CarrierHealthView } from "@/domain/shipping/connection-health";
import { MELHOR_ENVIO_CONNECTED_EVENT, MELHOR_ENVIO_HEALTH_EVENT, requestMelhorEnvioReconnect } from "@/lib/melhor-envio/browser-request";
import { MelhorEnvioReconnectBoundary } from "./MelhorEnvioReconnectBoundary";
import styles from "./melhor-envio-health.module.css";
const endpoint = "/api/integrations/melhor-envio/health";
const date = (value: string | null) => value ? new Date(value).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "Aguardando verificação";
function useCarrierHealth() {
  const [health, setHealth] = useState<CarrierHealthView | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const controller = useRef<AbortController | null>(null), mounted = useRef(false);
  const load = useCallback(async (action?: "check" | "preferences", emailAlerts?: boolean) => {
    controller.current?.abort(); const abort = new AbortController(); controller.current = abort;
    if (action) setBusy(true);
    try {
      const response = await fetch(endpoint, { signal: abort.signal, cache: "no-store", ...(action ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, ...(action === "preferences" ? { emailAlerts } : {}) }) } : {}) });
      const data = await response.json();
      if (!mounted.current || abort.signal.aborted) return;
      if (response.status === 401 || response.status === 403) { setHealth(null); return; }
      if (!response.ok || !data.ok) throw new Error(typeof data.error === "string" ? data.error : "Não foi possível consultar o monitor da integração.");
      setHealth(data.health); setError("");
    } catch (cause) { if (mounted.current && !abort.signal.aborted) setError(cause instanceof Error ? cause.message : "Não foi possível consultar a integração."); }
    finally { if (mounted.current && !abort.signal.aborted) setBusy(false); }
  }, []);
  useEffect(() => {
    mounted.current = true; void load();
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => { timer = setTimeout(() => { if (!document.hidden) void load(); tick(); }, 60000); }; tick();
    const refresh = () => { if (!document.hidden) void load(); };
    const reconnected = () => { void load("check"); };
    window.addEventListener("focus", refresh); window.addEventListener(MELHOR_ENVIO_HEALTH_EVENT, refresh); window.addEventListener(MELHOR_ENVIO_CONNECTED_EVENT, reconnected);
    return () => { mounted.current = false; controller.current?.abort(); clearTimeout(timer); window.removeEventListener("focus", refresh); window.removeEventListener(MELHOR_ENVIO_HEALTH_EVENT, refresh); window.removeEventListener(MELHOR_ENVIO_CONNECTED_EVENT, reconnected); };
  }, [load]);
  return { health, busy, error, load };
}
export function MelhorEnvioHealthBanner() {
  const { health, busy, error, load } = useCarrierHealth();
  if (!health?.configured || !health.enabled) return null;
  const copy = carrierHealthCopy[health.state], alert = actionableCarrierState(health.state);
  const content = health.state === "connected" && !error ? <div role="status" className="mb-4 flex min-w-0 flex-wrap items-center justify-end gap-x-3 gap-y-1 text-xs text-zinc-400"><span className="inline-flex items-center gap-1.5 text-emerald-300"><CheckCircle2 size={14}/>Melhor Envio conectado</span><span title="Última verificação autenticada">{date(health.checkedAt)}</span></div> :
    <section role={alert ? "alert" : "status"} aria-label="Estado da integração Melhor Envio" className={`mb-5 min-w-0 border-l-4 px-4 py-4 ${alert ? `border-rose-400 bg-rose-400/10 ${styles.attention}` : "border-amber-400 bg-amber-400/10"}`}>
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-4"><div className="min-w-0 flex-1"><h2 className={`flex items-center gap-2 text-sm font-semibold ${alert ? "text-rose-100" : "text-amber-100"}`}>{alert ? <CircleAlert size={20} className="shrink-0 text-rose-300"/> : health.state === "unknown" ? <Clock3 size={19} className="shrink-0"/> : <Truck size={19} className="shrink-0"/>}{copy.title}</h2><p className="mt-2 max-w-3xl text-sm leading-6 text-zinc-200">{copy.message}</p><p className="mt-2 text-xs text-zinc-400">Última verificação: {date(health.checkedAt)}{health.lastSuccessAt ? ` · Último sucesso: ${date(health.lastSuccessAt)}` : ""}</p>{!health.canManage && alert ? <p className="mt-2 text-xs text-amber-200">Peça ao administrador desta empresa para conferir a integração.</p> : null}</div>
        {health.canManage ? <div className="flex w-full shrink-0 flex-wrap gap-2 sm:w-auto">{alert && health.state !== "configuration_required" ? <button type="button" onClick={requestMelhorEnvioReconnect} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-amber-300 px-4 py-2 text-sm font-semibold text-zinc-950 transition hover:bg-amber-200"><KeyRound size={17}/>Reconectar Melhor Envio</button> : null}{health.state === "configuration_required" ? <Link href="/settings?section=melhor-envio" className="inline-flex min-h-11 items-center gap-2 rounded-md bg-amber-300 px-3 text-sm font-semibold text-zinc-950"><Settings2 size={17}/>Conferir configuração</Link> : null}<button type="button" disabled={busy} onClick={() => void load("check")} className="inline-flex min-h-11 items-center gap-2 rounded-md border border-current/25 px-3 text-sm disabled:opacity-50">{busy ? <Loader2 size={16} className="animate-spin"/> : <RefreshCw size={16}/>}Verificar novamente</button></div> : null}
      </div>{error ? <p className="mt-3 text-xs text-amber-200">{error} O último estado conhecido foi mantido.</p> : null}
    </section>;
  return health.canManage ? <MelhorEnvioReconnectBoundary>{content}</MelhorEnvioReconnectBoundary> : content;
}
export function MelhorEnvioHealthPreferences() {
  const { health, busy, error, load } = useCarrierHealth();
  if (!health?.configured || !health.canManage) return null;
  return <div className="mt-5 min-w-0 space-y-3 border-t border-zinc-800 pt-4"><h3 className="flex items-center gap-2 text-sm font-semibold"><Mail size={16}/>Monitoramento da conexão</h3><label className="flex min-h-11 items-start gap-2 py-2 text-sm text-zinc-300"><input type="checkbox" className="mt-1 h-4 w-4 shrink-0 accent-emerald-400" disabled={busy} checked={health.emailAlerts} onChange={event => void load("preferences", event.target.checked)}/>Avisar por e-mail os administradores quando a integração precisar de atenção</label><details className="text-xs text-zinc-400"><summary className="flex min-h-10 cursor-pointer items-center gap-2"><History size={15}/>Histórico de conexão</summary><ol className="mt-2 space-y-2">{health.history.map((entry, index) => <li key={`${entry.at}:${index}`} className="border-l border-zinc-700 pl-3"><span className="block text-zinc-200">{carrierHealthCopy[entry.state].title}</span><time>{date(entry.at)}</time></li>)}</ol>{!health.history.length ? <p className="py-2">Nenhuma mudança de estado registrada ainda.</p> : null}</details>{error ? <p role="alert" className="text-xs text-amber-200">{error}</p> : null}</div>;
}
