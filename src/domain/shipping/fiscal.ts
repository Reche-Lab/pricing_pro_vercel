import { z } from "zod";

export const stateRegistrationSchema = z.string().trim().toUpperCase().max(30)
  .refine(value => !value || value === "ISENTO" || /^P?\d[\d.\s/-]*$/.test(value) && value.replace(/[.\s/-]/g, "").length >= 2, "Informe a inscrição estadual da empresa ou ISENTO, quando aplicável.")
  .transform(value => value === "ISENTO" ? value : value.replace(/[.\s/-]/g, ""));

export function normalizeInvoiceKeyInput(value: string) {
  return value.replace(/[.\s-]/g, "");
}

export function invoiceAccessKey(value: unknown) {
  if (typeof value !== "string") return null;
  const key = normalizeInvoiceKeyInput(value);
  return /^\d{44}$/.test(key) ? key : null;
}

export function olistInvoiceFiscal(value: Record<string, unknown>) {
  let data = value;
  for (let depth = 0; depth < 3 && data.situacao === undefined; depth++) {
    const nested = data.nota ?? data.data;
    if (!nested || typeof nested !== "object" || Array.isArray(nested)) break;
    data = nested as Record<string, unknown>;
  }
  return { data, key: invoiceAccessKey(data.chaveAcesso) || invoiceAccessKey(data.chave) || invoiceAccessKey(data.chaveNfe) };
}
