type LegacyDestination =
  | { kind: "product" | "category" | "campaign"; reference: string }
  | { kind: "page"; reference: "catalogo" | "termos-de-uso" | "campanhas" };

// Audited against Search Console exports and historical catalog pages, not inferred from URL names alone.
export const groundShopLegacyUrls: readonly { destination: LegacyDestination; sources: readonly string[] }[] = [
  {
    destination: { kind: "product", reference: "botton-2-5-cm" },
    sources: [
      "/produtos/botton-25-mm-personalizado",
      "/produtos/botton-25-cm-personalizado",
      "/produtos/botton-25cm-personalizado-com-sua-arte-buttons-butons-botoms-botons-tamanho-mini-escolha-a-quantidade",
      "/bottons-personalizados/25mm-bottons-mini-personalizados",
    ],
  },
  {
    destination: { kind: "product", reference: "botton-3-5-cm" },
    sources: [
      "/produtos/botton-35mm-personalizado",
      "/produtos/botton-medio-35mm-personalizado",
      "/bottons-personalizados/35mm-bottons-medio-personalizados",
      "/produtos/20-bottons-personalizado-35cm-com-sua-arte-button-buton-botom-broche-botons-copia-42zol",
      "/produtos/30-bottons-personalizado-35cm-com-sua-arte-button-buton-botom-broche-botons",
      "/produtos/bottons-40-botons-35cm-personalizado-com-sua-arte-butons-buttons-botoms-broche",
      "/produtos/bottons-50-botons-35cm-personalizados-button-buton-botom-broches",
      "/produtos/70-bottons-35cm-botons-personalizados-butons-buttons",
      "/produtos/bottons-35cm-80-botons-com-sua-arte-personalizados-button-broche-butom",
      "/produtos/bottons-100-botons-35cm-personalizado-com-sua-arte-buttons-butons-botoms",
    ],
  },
  {
    destination: { kind: "product", reference: "botton-4-5-cm" },
    sources: [
      "/produtos/botton-45mm-personalizado",
      "/produtos/botton-45-cm-personalizado",
      "/produtos/botton-45cm-personalizado-com-sua-arte-buttons-butons-botoms-botons-tamanho-grande-escolha-a-quantidade-ov7l3",
      "/bottons-personalizados/45mm-bottons-medio-grande-personalizados",
    ],
  },
  {
    destination: { kind: "product", reference: "botton-5-5-cm" },
    sources: [
      "/produtos/botton-55-mm-personalizado",
      "/produtos/botton-55-cm-personalizado",
      "/produtos/botton-55cm-personalizado-com-sua-arte-buttons-butons-botoms-botons-tamanho-grandao-escolha-a-quantidade",
      "/produtos/45bottons55mm",
      "/bottons-personalizados/55mm-bottons-grande-personalizados",
    ],
  },
  {
    destination: { kind: "product", reference: "ima-5-5cm-redondo" },
    sources: [
      "/produtos/ima-55-cm-personalizado-com-sua-arte-imagem-logo-6qq0l",
      "/produtos/ima-55-cm-personalizado-com-sua-arte-imagem-logo",
      "/imas/imas-com-foto-personalizados-55cm",
      "/imas-personalizados1/imas-com-foto-personalizados-55cm",
    ],
  },
  {
    destination: { kind: "product", reference: "espelho-5-5cm-personalizado" },
    sources: ["/espelhos-de-bolsa/espelhos-de-bolsa-personalizados", "/produtos/espelhopersonalizado"],
  },
  {
    destination: { kind: "product", reference: "abridor-de-garrafa-com-ima-redondo-5-5cm" },
    sources: ["/produtos/abridorcomima", "/abridores-de-garrafas/abridor-de-garrafas-personalizados-com-ima"],
  },
  {
    destination: { kind: "product", reference: "chaveiro-dupla-face-3-5cm-aro-branco" },
    sources: ["/produtos/chaveiropersonalizado"],
  },
  {
    destination: { kind: "product", reference: "chaveiro-dupla-face-3-5cm-aro-preto" },
    sources: ["/produtos/chaveiros-personalizados-dupla-face-tamanho-35mm"],
  },
  { destination: { kind: "category", reference: "Botton" }, sources: ["/bottons-personalizados"] },
  { destination: { kind: "category", reference: "Imã" }, sources: ["/imas", "/imas-personalizados", "/imas-personalizados1", "/imas/imas-personalizados"] },
  { destination: { kind: "category", reference: "Chaveiro" }, sources: ["/chaveiros", "/chaveiros/chaveiros-personalizados"] },
  { destination: { kind: "category", reference: "Espelho" }, sources: ["/espelhos-de-bolsa"] },
  { destination: { kind: "category", reference: "Abridor" }, sources: ["/abridores-de-garrafas"] },
  { destination: { kind: "campaign", reference: "outubro-rosa" }, sources: ["/outubro-rosa-e-novembro-azul/outubro-rosa"] },
  { destination: { kind: "campaign", reference: "novembro-azul" }, sources: ["/outubro-rosa-e-novembro-azul/novembro-azul"] },
  { destination: { kind: "page", reference: "campanhas" }, sources: ["/outubro-rosa-e-novembro-azul"] },
  { destination: { kind: "page", reference: "catalogo" }, sources: ["/produtos"] },
  { destination: { kind: "page", reference: "termos-de-uso" }, sources: ["/termosdeuso"] },
];

const destinations = new Map(groundShopLegacyUrls.flatMap(entry => entry.sources.map(source => [source, entry.destination] as const)));
export function storeLegacyDestination(slug: string, path: readonly string[] | string): LegacyDestination | undefined {
  if (typeof path === "string" && (!path.startsWith("/") || path.startsWith("//"))) return;
  const parts = typeof path === "string" ? path.replace(/\/$/, "").slice(1).split("/") : path;
  if (slug !== "ground-shop" || parts.some(part => /[/\\?#\u0000-\u001f\u007f]/.test(part))) return;
  return destinations.get(`/${parts.join("/")}`);
}

export function storeLegacyTargetAvailable(destination: LegacyDestination, catalog: {
  products: readonly { slug?: string; category?: string }[];
  campaigns: readonly { slug: string }[];
}) {
  switch (destination.kind) {
    case "product": return catalog.products.some(product => product.slug === destination.reference);
    case "category": return catalog.products.some(product => product.category === destination.reference);
    case "campaign": return catalog.campaigns.some(campaign => campaign.slug === destination.reference);
    case "page": return destination.reference !== "campanhas" || catalog.campaigns.length > 0;
  }
}

const campaignParameters = ["utm_source", "utm_medium", "utm_campaign", "utm_id", "utm_term", "utm_content", "gclid", "dclid", "gbraid", "wbraid", "msclkid"];
export function storeLegacyRedirectUrl(base: string, destination: LegacyDestination, query: Record<string, string | string[] | undefined> = {}) {
  const prefix = { product: "produto/", category: "categoria/", campaign: "campanhas/", page: "" }[destination.kind];
  const path = `${base}/${prefix}${encodeURIComponent(destination.reference)}`;
  const params = new URLSearchParams();
  // Legacy quantities, variant IDs and action/redirect parameters are deliberately not replayed.
  for (const name of campaignParameters) {
    const raw = query[name], value = Array.isArray(raw) ? raw[0] : raw;
    if (value && value.length <= 512 && !/[\u0000-\u001f\u007f]/.test(value)) params.set(name, value);
  }
  return `${path}${params.size ? `?${params}` : ""}`;
}
