import { z } from "zod";
import type { FiscalParty } from "./fiscal-review";
import { invoiceAccessKey } from "@/domain/shipping/fiscal";

export const invoiceStatusLabels: Record<number, string> = {
  1: "Pendente", 2: "Emitida", 3: "Cancelada", 4: "Aguardando recibo", 5: "Rejeitada",
  6: "Autorizada", 7: "DANFE emitido", 8: "Registrada", 9: "Aguardando protocolo", 10: "Denegada",
};
export const invoiceSyncActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("preview") }).strict(),
  z.object({ action: z.literal("apply"), reviewToken: z.string().regex(/^[a-f0-9]{64}$/),
    importBilling: z.boolean(), confirmed: z.literal(true), note: z.string().trim().min(5).max(500),
  }).strict(),
]);
export function safeInvoiceUrl(value: unknown) {
  if (typeof value !== "string" || value.length > 2000) return null;
  try { const url = new URL(value); return url.protocol === "https:" && !url.username && !url.password ? url.toString() : null; } catch { return null; }
}
export type InvoiceSyncDocument = { status: number | null; number: string | null; series: string | null; key: string | null; link: string | null };
export type InvoiceSyncReview = {
  invoiceId: string; document: string; totalCents: number; checkedAt: string;
  local: InvoiceSyncDocument; olist: InvoiceSyncDocument; billing: FiscalParty; olistBilling: FiscalParty;
  canImportBilling: boolean; billingDifferences: Array<"name" | "stateRegistration">;
  warnings: string[]; reviewToken: string;
};
export function publicOrderInvoice(job: { invoice_status: number | null; invoice_number: string | null; invoice_series: string | null; invoice_key?: string | null; invoice_link: string | null }) {
  const authorized = [6, 7].includes(job.invoice_status ?? 0);
  return { status: job.invoice_status, label: invoiceStatusLabels[job.invoice_status ?? 0] ?? "Situação em conferência", number: job.invoice_number, series: job.invoice_series,
    key: authorized ? invoiceAccessKey(job.invoice_key) : null, link: authorized ? safeInvoiceUrl(job.invoice_link) : null };
}
