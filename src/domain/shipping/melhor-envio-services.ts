import { z } from "zod";
import type { MelhorEnvioSettings } from "@/services/melhor-envio/types";

export const melhorEnvioServiceIdSchema = z.string().regex(/^[1-9]\d{0,11}$/, "Serviço de envio inválido.");
export const melhorEnvioServicesSelectionSchema = z.object({
  services: z.array(melhorEnvioServiceIdSchema).min(1, "Selecione pelo menos um serviço de envio.").max(200)
}).strict();
export type MelhorEnvioService = { id: string; name: string; company: string };

export function parseMelhorEnvioServices(value: unknown): MelhorEnvioService[] {
  if (!Array.isArray(value)) return [];
  const services = new Map<string, MelhorEnvioService>();
  for (const row of value) {
    if (!row || typeof row !== "object") continue;
    const id = melhorEnvioServiceIdSchema.safeParse(String(row.id));
    if (!id.success || typeof row.name !== "string" || !row.name.trim()) continue;
    services.set(id.data, { id: id.data, name: row.name.trim().slice(0, 150), company: typeof row.company?.name === "string" && row.company.name.trim() ? row.company.name.trim().slice(0, 150) : "Outros serviços" });
  }
  return [...services.values()].sort((a, b) => a.company.localeCompare(b.company, "pt-BR") || a.name.localeCompare(b.name, "pt-BR"));
}

// Empty legacy settings mean unrestricted; an explicit request never widens the tenant's selection.
export function selectedMelhorEnvioServices(settings: MelhorEnvioSettings, requested?: string[]): string[] {
  const allowed = settings.services ?? [];
  if (!allowed.length) return requested ?? [];
  return requested?.length ? requested.filter(id => allowed.includes(id)) : allowed;
}

export function filterMelhorEnvioServices(response: unknown, allowed: string[] | undefined): unknown {
  if (!allowed?.length || !Array.isArray(response)) return response;
  return response.filter(row => row && typeof row === "object" && allowed.includes(String(row.id)));
}
