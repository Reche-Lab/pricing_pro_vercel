"use client";

import { useEffect, useState } from "react";
import { Download, Loader2, X } from "lucide-react";
import { emptyPrintExtras, type PrintExtras } from "@/domain/artwork/print-extras";
import { fetchPrintPdf } from "./print-pdf-request";

const noExtras = emptyPrintExtras();
export function ArtworkPdfPreview({ quoteId, drawCutLines, onClose, extras = noExtras }: { quoteId: string; drawCutLines: boolean; onClose: () => void; extras?: PrintExtras }) {
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const [summary, setSummary] = useState("");

  useEffect(() => {
    let objectUrl = "";
    const controller = new AbortController();
    void fetchPrintPdf(`/api/quotes/${quoteId}/production/pdf?preview=1&cutLines=${drawCutLines ? "1" : "0"}`, extras, controller.signal).then(async (response) => {
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw new Error(data?.error ?? "Não foi possível montar a pré-visualização.");
      }
      objectUrl = URL.createObjectURL(await response.blob());
      if (controller.signal.aborted) { URL.revokeObjectURL(objectUrl); return; }
      setSummary(`${response.headers.get("x-production-pages") ?? "-"} página(s) · ${response.headers.get("x-production-copies") ?? "-"} cópias`);
      setUrl(objectUrl);
    }).catch((reason) => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Não foi possível montar a pré-visualização."); });
    return () => { controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [quoteId, drawCutLines, extras]);

  const [downloading, setDownloading] = useState(false);
  return <div role="dialog" aria-modal="true" aria-label="Pré-visualização A4" className="fixed inset-0 z-[70] grid place-items-center overflow-hidden bg-black/80 p-0 backdrop-blur-sm sm:p-6"><div className="flex h-dvh w-full max-w-6xl flex-col overflow-hidden border border-zinc-700 bg-zinc-950 sm:h-[94dvh] sm:rounded-lg">
    <header className="flex min-w-0 items-start justify-between gap-3 border-b border-zinc-800 p-3 sm:items-center sm:gap-4 sm:p-4">
      <div className="min-w-0"><h3 className="font-semibold text-white">Pré-visualização A4</h3><p className="break-words text-xs text-zinc-500">{summary || "Montando páginas..."} · {drawCutLines ? "com linhas de corte" : "sem linhas de corte"}</p></div>
      <div className="flex shrink-0 gap-1.5 sm:gap-2"><button type="button" aria-label="Baixar PDF" disabled={!url || downloading} className="focus-ring inline-flex h-9 items-center gap-2 rounded-md bg-amber-400 px-2.5 text-xs font-semibold text-zinc-950 disabled:opacity-50 sm:px-3 sm:text-sm" onClick={async () => {
        if (downloading) return; setDownloading(true);
        try {
          const response = await fetchPrintPdf(`/api/quotes/${quoteId}/production/pdf?cutLines=${drawCutLines ? "1" : "0"}`, extras);
          const downloadUrl = URL.createObjectURL(await response.blob());
          const link = document.createElement("a"); link.href = downloadUrl; link.download = `producao-${quoteId}.pdf`; link.click(); setTimeout(() => URL.revokeObjectURL(downloadUrl), 60_000);
        } catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível baixar o PDF."); }
        finally { setDownloading(false); }
      }}>{downloading ? <Loader2 size={15} className="animate-spin"/> : <Download size={15}/>}<span className="hidden sm:inline">Baixar</span></button><button aria-label="Fechar pré-visualização" className="focus-ring grid h-9 w-9 place-items-center rounded-md text-zinc-400 hover:bg-zinc-900" type="button" onClick={onClose}><X size={18}/></button></div>
    </header>
    <div className="grid min-h-0 flex-1 place-items-center bg-zinc-900 p-1 sm:p-2">{error ? <p className="max-w-lg rounded-md bg-red-400/10 p-4 text-sm text-red-300">{error}</p> : url ? <iframe className="h-full w-full rounded bg-white" src={url} title="Pré-visualização do PDF de produção"/> : <Loader2 className="animate-spin text-cyan-300" size={28}/>}</div>
  </div></div>;
}
