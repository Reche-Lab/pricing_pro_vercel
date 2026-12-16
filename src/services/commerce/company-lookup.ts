import { companyDocumentSchema, companyLookupSchema, type CompanyLookupResult } from "@/domain/commerce/company-lookup";

const record = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const text = (value: unknown) => typeof value === "string" ? value.trim() : "";

export function normalizeCompany(value: unknown, document: string, source: "cnpj_ws" | "brasil_api") {
  const data = record(value), establishment = record(data.estabelecimento);
  const received = text(source === "cnpj_ws" ? establishment.cnpj : data.cnpj).replace(/\D/g, "");
  if (received !== document) return null;
  const registrations = source === "cnpj_ws" && Array.isArray(establishment.inscricoes_estaduais)
    ? establishment.inscricoes_estaduais.filter(item => record(item).ativo === true).map(item => ({ state: record(record(item).estado).sigla, number: record(item).inscricao_estadual })) : [];
  const registrationSchema = companyLookupSchema.shape.registrations.element;
  const parsed = companyLookupSchema.safeParse({
    document, name: data.razao_social,
    state: source === "cnpj_ws" ? record(establishment.estado).sigla : data.uf,
    status: text(source === "cnpj_ws" ? establishment.situacao_cadastral : data.descricao_situacao_cadastral),
    registrations: registrations.flatMap(item => { const parsed = registrationSchema.safeParse(item); return parsed.success ? [parsed.data] : []; }).slice(0, 30),
    source,
  });
  return parsed.success ? parsed.data : null;
}

async function boundedJson(response: Response) {
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Empty provider response");
  const chunks: Uint8Array[] = []; let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read(); if (done) break;
      size += value.length;
      if (size > 512 * 1024) throw new Error("Provider response too large");
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
  } finally { await reader.cancel().catch(() => undefined); }
}

// Cache only the minimal company DTO, never partners, phones or the raw response.
export function createCompanyLookup({ fetcher = fetch, reservePrimary = async () => true, now = Date.now }: {
  fetcher?: typeof fetch; reservePrimary?: () => Promise<boolean>; now?: () => number;
} = {}) {
  const cache = new Map<string, { result: CompanyLookupResult; expires: number }>();
  const pending = new Map<string, Promise<CompanyLookupResult>>();
  async function query(document: string): Promise<CompanyLookupResult> {
    let notFound = 0;
    for (const source of ["cnpj_ws", "brasil_api"] as const) {
      if (source === "cnpj_ws" && !await reservePrimary()) continue;
      const timeout = AbortSignal.timeout(4000);
      try {
        const response = await fetcher(source === "cnpj_ws" ? `https://publica.cnpj.ws/cnpj/${document}` : `https://brasilapi.com.br/api/cnpj/v1/${document}`, {
          signal: timeout, cache: "no-store", redirect: "error", headers: { accept: "application/json" },
        });
        if (response.status === 404) notFound++;
        if (!response.ok) { await response.body?.cancel(); continue; }
        const company = normalizeCompany(await boundedJson(response), document, source);
        if (company) return { status: "found", company };
      } catch { /* Timeouts and quota failures fall back to the free provider. */ }
    }
    return { status: notFound === 2 ? "not_found" : "unavailable", company: null };
  }
  return async function lookup(value: string): Promise<CompanyLookupResult> {
    const document = companyDocumentSchema.parse(value);
    const saved = cache.get(document);
    if (saved && saved.expires > now()) return saved.result;
    const active = pending.get(document); if (active) return active;
    if (pending.size >= 20) return { status: "unavailable", company: null };
    const operation = query(document).then(result => {
      cache.delete(document);
      if (cache.size >= 500) cache.delete(cache.keys().next().value!);
      cache.set(document, { result, expires: now() + (result.company ? 86400000 : 60000) });
      return result;
    }).finally(() => pending.delete(document));
    pending.set(document, operation);
    return operation;
  };
}
