"use client";
import React, { useState, type Ref } from "react";
import { Download, Eye, Loader2 } from "lucide-react";
import { extraPrintCount, type PrintExtras } from "@/domain/artwork/print-extras";
import { fetchPrintPdf } from "./print-pdf-request";

export function ProductionPdfActions({ url, extras, disabled, previewRef, onBusyChange }: {
  url: string; extras: PrintExtras; disabled: boolean; previewRef?: Ref<HTMLAnchorElement>; onBusyChange: (busy: boolean) => void;
}) {
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const previewClass = "focus-ring inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-emerald-700 bg-emerald-950/25 px-3 text-center text-sm text-emerald-200 hover:bg-emerald-950/50 disabled:opacity-40";
  const downloadClass = "focus-ring inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-zinc-600 bg-zinc-900 px-3 text-center text-sm font-semibold text-zinc-100 hover:bg-zinc-800 disabled:opacity-40";
  async function generate(download: boolean) {
    if (disabled || busy) return;
    const popup = download ? null : window.open("about:blank", "_blank");
    if (!download && !popup) { setError("Permita abrir uma nova aba para visualizar o PDF, ou use Baixar PDF de produção."); return; }
    if (popup) { popup.opener = null; popup.document.title = "Preparando folhas de impressão"; popup.document.body.textContent = "Preparando PDF de produção…"; }
    setBusy(true); onBusyChange(true); setError("");
    try {
      const response = await fetchPrintPdf(download ? `${url}&download=1` : url, extras);
      const objectUrl = URL.createObjectURL(await response.blob());
      if (download) { const link = document.createElement("a"); link.href = objectUrl; link.download = "producao-com-extras.pdf"; link.click(); }
      else if (popup && !popup.closed) popup.location.replace(objectUrl);
      setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
    } catch (cause) { popup?.close(); setError(cause instanceof Error ? cause.message : "Não foi possível gerar o PDF."); }
    finally { setBusy(false); onBusyChange(false); }
  }
  return <div className="grid min-w-0 gap-2 sm:grid-cols-2">
    {!disabled && !extraPrintCount(extras) ? <>
      <a ref={previewRef} className={previewClass} href={url} target="_blank" rel="noopener noreferrer"><Eye size={16}/>Visualizar folhas A4</a>
      <a className={downloadClass} href={`${url}&download=1`}><Download size={16}/>Baixar PDF de produção</a>
    </> : <>
      <button type="button" className={previewClass} disabled={disabled || busy} onClick={() => void generate(false)}>{busy ? <Loader2 size={16} className="animate-spin"/> : <Eye size={16}/>}Visualizar folhas A4</button>
      <button type="button" className={downloadClass} disabled={disabled || busy} onClick={() => void generate(true)}>{busy ? <Loader2 size={16} className="animate-spin"/> : <Download size={16}/>}Baixar PDF de produção</button>
    </>}
    {error ? <p role="alert" className="col-span-full break-words text-sm text-rose-200">{error}</p> : null}
  </div>;
}
