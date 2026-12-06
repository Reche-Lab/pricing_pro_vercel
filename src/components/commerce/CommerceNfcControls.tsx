"use client";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import type { NfcContract } from "@/repositories/nfc-contracts";
import type { NfcSettings } from "@/domain/commerce/nfc";
import { NfcAddonPanel } from "@/components/billing/NfcAddonPanel";
import { CommerceNfcSettings } from "./CommerceNfcSettings";
import { storeRequest } from "./store-http";

export function CommerceNfcControls({ initial, value, onChange }: {
  initial: NfcContract; value: NfcSettings; onChange: (patch: NfcSettings) => void;
}) {
  const [contract, setContract] = useState(initial);
  const [refreshing, setRefreshing] = useState(false), [error, setError] = useState("");
  const generation = useRef(0), mounted = useRef(false);
  const initialKey = JSON.stringify(initial), previousInitial = useRef(initialKey);
  const accept = useCallback((next: NfcContract) => {
    generation.current++; setContract(next); setRefreshing(false); setError("");
  }, []);
  useEffect(() => {
    if (initialKey === previousInitial.current) return;
    previousInitial.current = initialKey; accept(initial);
  }, [initialKey, initial, accept]);
  const refresh = useCallback(async () => {
    const request = ++generation.current;
    setRefreshing(true); setError("");
    try {
      const next = await storeRequest<{ contract: NfcContract }>("/api/billing/nfc");
      if (mounted.current && request === generation.current) setContract(next.contract);
    } catch (e) {
      if (mounted.current && request === generation.current) setError(e instanceof Error ? e.message : "Não foi possível atualizar o acesso NFC.");
    } finally { if (mounted.current && request === generation.current) setRefreshing(false); }
  }, []);
  useEffect(() => {
    mounted.current = true; void refresh();
    const focus = () => { if (document.visibilityState === "visible") void refresh(); };
    window.addEventListener("focus", focus); document.addEventListener("visibilitychange", focus);
    return () => { mounted.current = false; window.removeEventListener("focus", focus); document.removeEventListener("visibilitychange", focus); };
  }, [refresh]);
  return <div>
    <NfcAddonPanel initial={contract} onChanged={accept}/>
    <div className="flex flex-wrap items-center justify-between gap-3 py-3">
      <p role="status" className={contract.entitled ? "text-sm text-emerald-300" : "text-sm text-amber-200"}>
        {contract.entitled ? contract.status === "trial" ? "Trial do módulo liberado" : "Acesso ao módulo liberado" : "O módulo ainda não está liberado"}
        {contract.valid_until ? ` · até ${new Date(contract.valid_until).toLocaleDateString("pt-BR")}` : ""}
      </p>
      <button type="button" disabled={refreshing} onClick={() => void refresh()} title="Consultar novamente a liberação concedida pelo superadmin sem perder suas alterações" className="inline-flex min-h-10 items-center gap-2 rounded-md border border-zinc-700 px-3 py-2 text-sm hover:bg-zinc-800 disabled:opacity-50">
        <RefreshCw size={16} className={refreshing ? "animate-spin" : undefined}/>{refreshing ? "Atualizando acesso…" : "Atualizar acesso NFC"}
      </button>
    </div>
    {error ? <p role="alert" className="mb-3 text-sm text-amber-200">{error}</p> : null}
    <CommerceNfcSettings value={value} policy={contract.policy} entitled={contract.entitled} onChange={onChange}/>
  </div>;
}
