export async function readCreatedQuoteId(response: Response): Promise<string> {
  const payload = await response.json().catch(() => null);
  const debugId = payload?.debugId || response.headers.get("x-debug-id");
  if (!response.ok || !payload?.quote?.id) {
    console.error("Pricing quote creation response failed.", { status: response.status, debugId, quoteIdPresent: Boolean(payload?.quote?.id) });
    const message = typeof payload?.error === "string" ? payload.error
      : response.status === 413 ? "As artes excedem o limite de envio. Reduza o tamanho dos arquivos e tente novamente."
        : response.status === 401 ? "Sua sessão expirou. Entre novamente para criar o orçamento."
          : "O servidor não confirmou a criação. Consulte a lista de orçamentos antes de repetir para evitar duplicidade.";
    throw new Error(`${message}${debugId ? ` Referência: ${debugId}.` : ""}`);
  }
  return payload.quote.id;
}
