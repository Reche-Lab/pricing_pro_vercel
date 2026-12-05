import { z } from "zod";

export const commerceReturnPolicySchema = z.object({
  enabled: z.boolean().default(false),
  mode: z.enum(["page", "details"]).default("page"),
  country: z.literal("BR").default("BR"),
  days: z.number().int().min(7).max(3650).optional(),
  method: z.enum(["mail", "store", "mail_store"]).default("mail"),
  fees: z.enum(["free", "customer", "fixed"]).default("free"),
  feeCents: z.number().int().min(1).max(1000000).optional(),
  text: z.string().trim().max(5000).default(""),
  confirmed: z.boolean().default(false),
}).strict().superRefine((policy, ctx) => {
  if (!policy.enabled) return;
  if (!policy.confirmed) ctx.addIssue({ code: "custom", path: ["confirmed"], message: "Revise e confirme a política de devolução antes de publicá-la." });
  if (policy.text.length < 30) ctx.addIssue({ code: "custom", path: ["text"], message: "Descreva a política de devolução em pelo menos 30 caracteres." });
  if (policy.mode === "details" && policy.days === undefined) ctx.addIssue({ code: "custom", path: ["days"], message: "Informe o prazo de devolução em dias corridos após o recebimento." });
  if (policy.mode === "details" && policy.fees === "fixed" && policy.feeCents === undefined) ctx.addIssue({ code: "custom", path: ["feeCents"], message: "Informe o custo de devolução cobrado pela loja." });
});
export type CommerceReturnPolicy = z.infer<typeof commerceReturnPolicySchema>;
export function defaultCommerceReturnPolicy(): CommerceReturnPolicy { return commerceReturnPolicySchema.parse({}); }

export function activeCommerceReturnPolicy(input: unknown) {
  const result = commerceReturnPolicySchema.safeParse(input);
  return result.success && result.data.enabled ? result.data : undefined;
}

export const returnMethodLabels = { mail: "Devolução pelos Correios ou transportadora", store: "Devolução presencial", mail_store: "Devolução por envio ou presencial" } as const;
export const returnFeeLabels = { free: "Sem custo de devolução para o cliente", customer: "Cliente organiza e paga o envio de devolução", fixed: "Loja cobra um valor fixo pelo envio de devolução" } as const;

export function commerceReturnPolicySection(input: unknown) {
  const policy = activeCommerceReturnPolicy(input);
  if (!policy) return undefined;
  return {
    id: "trocas-e-devolucoes", title: "Política de devolução da loja",
    paragraphs: [policy.text, "Estas condições não afastam direitos legais, garantias por defeito ou a responsabilidade por divergências no pedido. Fale com a loja para receber as instruções de devolução."],
    ...(policy.mode === "details" ? { items: [
      "Aplicável às compras no Brasil.", `Prazo informado pela loja: ${policy.days} dias corridos após o recebimento.`,
      returnMethodLabels[policy.method], policy.fees === "fixed"
        ? `Custo de envio de devolução informado: ${new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(policy.feeCents! / 100)}.`
        : returnFeeLabels[policy.fees],
    ] } : {}),
  };
}

export function commerceReturnPolicyStructuredData(input: unknown, base: string) {
  const policy = activeCommerceReturnPolicy(input);
  if (!policy) return undefined;
  return {
    "@type": "MerchantReturnPolicy", "@id": `${base}/condicoes#return-policy`,
    merchantReturnLink: `${base}/condicoes#trocas-e-devolucoes`,
    ...(policy.mode === "details" ? {
      applicableCountry: policy.country,
      returnPolicyCategory: "https://schema.org/MerchantReturnFiniteReturnWindow",
      merchantReturnDays: policy.days,
      returnMethod: policy.method === "mail_store" ? ["https://schema.org/ReturnByMail", "https://schema.org/ReturnInStore"] : `https://schema.org/${policy.method === "mail" ? "ReturnByMail" : "ReturnInStore"}`,
      returnFees: `https://schema.org/${({ free: "FreeReturn", customer: "ReturnFeesCustomerResponsibility", fixed: "ReturnShippingFees" } as const)[policy.fees]}`,
      ...(policy.fees === "fixed" ? { returnShippingFeesAmount: { "@type": "MonetaryAmount", value: (policy.feeCents! / 100).toFixed(2), currency: "BRL" } } : {}),
    } : {}),
  };
}
