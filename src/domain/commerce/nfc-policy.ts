import { z } from "zod";

const days = z.number().int().min(1).max(730);
export const nfcPolicySchema = z.object({
  inactiveDays: days.default(90), recoveryDays: days.default(30), testDays: days.default(7),
  hostingMonths: z.number().int().min(1).max(120).default(24),
  freeProjects: z.number().int().min(1).max(20).default(3),
  accountPages: z.number().int().min(1).max(200).default(20),
  tenantPages: z.number().int().min(20).max(50000).default(5000),
  draftWarnings: z.array(days).min(1).max(4).default([30, 7]),
  hostingWarnings: z.array(days).min(1).max(4).default([60, 30, 7]),
  renewal: z.enum(["contact", "free"]).default("contact"),
  closureNoticeDays: z.number().int().min(30).max(365).default(90),
}).strict().superRefine((p, ctx) => {
  if (p.freeProjects > p.accountPages || p.accountPages > p.tenantPages) ctx.addIssue({ code: "custom", message: "Confira os limites de projetos por conta e loja." });
  if (p.draftWarnings.some(n => n >= p.inactiveDays)) ctx.addIssue({ code: "custom", message: "Os avisos devem ocorrer antes do arquivamento." });
  if (new Set(p.draftWarnings).size !== p.draftWarnings.length || new Set(p.hostingWarnings).size !== p.hostingWarnings.length) ctx.addIssue({ code: "custom", message: "Não repita os prazos de aviso." });
});
export type NfcPolicy = z.infer<typeof nfcPolicySchema>;
export const DEFAULT_NFC_POLICY = nfcPolicySchema.parse({});
export const NFC_TERMS_VERSION = "2026-12-06.1";
export function nfcTerms(p: NfcPolicy) {
  return `Página digital NFC: cada unidade NFC paga libera uma página com ${p.hostingMonths} meses de hospedagem incluídos, contados da confirmação do pagamento. Edições mantêm o mesmo endereço e QR Code. A durabilidade do produto físico é independente da hospedagem. Antes do vencimento, avisaremos sobre a renovação, ${p.renewal === "free" ? "sem custo adicional, mediante solicitação" : "com condições e eventual preço informados antes da contratação"}. Projetos sem compra podem ser arquivados após ${p.inactiveDays} dias sem edição ou confirmação de interesse, com avisos ${p.draftWarnings.join(" e ")} dias antes e recuperação por mais ${p.recoveryDays} dias. Links de teste expiram em ${p.testDays} dias. Conteúdo fraudulento ou abusivo pode ser suspenso após análise. Links externos dependem dos respectivos serviços. Em eventual encerramento planejado da hospedagem, o prazo de aviso será de pelo menos ${p.closureNoticeDays} dias, com orientação para exportação ou migração e atendimento das condições já contratadas. Não há promessa de hospedagem vitalícia. Registros necessários a obrigações legais e contratuais têm retenção própria; cópias de segurança seguem seu ciclo de descarte e não são usadas para republicação.`;
}
export function addHostingMonths(start: Date, months: number) {
  const result = new Date(start); const day = result.getUTCDate();
  result.setUTCDate(1); result.setUTCMonth(result.getUTCMonth() + months);
  const end = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
  result.setUTCDate(Math.min(day, end)); return result;
}
