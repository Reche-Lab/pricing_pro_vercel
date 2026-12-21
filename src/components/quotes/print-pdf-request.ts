import { extraPrintCount, type PrintExtras } from "@/domain/artwork/print-extras";

export async function fetchPrintPdf(url: string, extras: PrintExtras, signal?: AbortSignal) {
  const response = await fetch(url, extraPrintCount(extras) ? {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(extras), cache: "no-store", signal,
  } : { cache: "no-store", signal });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new Error(data?.error ?? "Não foi possível gerar o PDF de produção.");
  }
  return response;
}
