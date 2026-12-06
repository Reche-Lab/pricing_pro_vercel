export async function storeRequest<T = Awaited<ReturnType<Response["json"]>>>(
  url: string,
  method = "GET",
  body?: unknown,
) {
  const response = await fetch(url, {
    method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error(data?.error ?? "Não foi possível concluir. Tente novamente.");
    Object.assign(error, { details: data?.details, status: response.status });
    throw error;
  }
  return data as T;
}
export const storeMoney = (cents: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(
    cents / 100,
  );
