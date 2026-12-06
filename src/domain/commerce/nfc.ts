import { z } from "zod";

const line = (max: number, min = 0) => z.string().trim().min(min, "Preencha este campo.").max(max).refine(value => !/[\u0000-\u001f\u007f]/.test(value), "Não use quebras de linha neste campo.");
export const nfcHttpsUrl = z.string().trim().min(1).max(1000).refine(value => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && (!url.port || url.port === "443") &&
      /^(?:[a-z0-9-]+\.)+[a-z]{2,63}$/i.test(url.hostname) && !/(?:^|\.)(?:localhost|local|internal|test|invalid)$/i.test(url.hostname) && !/[\u0000-\u0020\u007f]/.test(value);
  } catch { return false; }
}, "Informe um endereço HTTPS completo e público, sem usuário ou senha.");
export const nfcChoiceSchema = z.union([
  z.object({ mode: z.literal("home") }).strip(),
  z.object({ mode: z.literal("team"), source: z.literal("external"), url: nfcHttpsUrl }).strict(),
  z.object({ mode: z.literal("team"), source: z.literal("page"), projectId: z.string().uuid(), url: nfcHttpsUrl.optional() }).strict(),
]);
export type NfcChoice = z.infer<typeof nfcChoiceSchema>;
export const nfcDocumentSchema = z.object({
  template: z.enum(["card", "links", "message"]),
  title: line(100, 1),
  description: z.string().trim().max(500),
  message: z.string().trim().max(4000),
  company: line(100), role: line(100),
  email: line(254).refine(value => !value || z.string().email().safeParse(value).success, "Confira o e-mail publicado."),
  phone: line(20).refine(value => !value || /^\+?[1-9]\d{9,14}$/.test(value), "Informe WhatsApp com DDI e DDD, por exemplo +5511999999999."),
  links: z.array(z.object({ id: z.string().uuid(), label: line(60, 1), url: nfcHttpsUrl }).strict()).max(12),
  imageId: z.string().uuid().nullable(),
  accent: z.enum(["cyan", "green", "rose", "ink"]),
}).strict().superRefine((value, ctx) => {
  if (new Set(value.links.map(link => link.id)).size !== value.links.length) ctx.addIssue({ code: "custom", path: ["links"], message: "Revise os botões repetidos." });
});
export type NfcDocument = z.infer<typeof nfcDocumentSchema>;
export const nfcProjectMutation = z.discriminatedUnion("action", [
  z.object({ action: z.literal("save"), version: z.number().int().positive(), draft: nfcDocumentSchema }).strict(),
  z.object({ action: z.literal("publish"), version: z.number().int().positive(), confirmed: z.literal(true) }).strict(),
  z.object({ action: z.literal("unpublish"), version: z.number().int().positive() }).strict(),
  z.object({ action: z.literal("keep"), version: z.number().int().positive() }).strict(),
  z.object({ action: z.literal("restore"), version: z.number().int().positive() }).strict(),
  z.object({ action: z.literal("delete"), version: z.number().int().positive(), confirmed: z.literal(true) }).strict(),
]);
export function newNfcDocument(template: NfcDocument["template"]): NfcDocument {
  return { template, title: ({ card: "Meu cartão de visita", links: "Meus links", message: "Uma mensagem especial" })[template], description: "", message: "", company: "", role: "", email: "", phone: "", links: [], imageId: null, accent: "cyan" };
}
export function publishedNfcDocument(draft: NfcDocument): NfcDocument {
  const value = nfcDocumentSchema.parse(draft);
  return { ...value, ...(value.template !== "card" ? { company: "", role: "", email: "", phone: "" } : {}),
    message: value.template === "message" ? value.message : "", links: value.template === "message" ? value.links.slice(0, 1) : value.links };
}
export const NFC_CODE = /^[A-Za-z0-9_-]{16}$/;
export type NfcActivation = { status: "pending_purchase" | "active" | "test" | "test_expired" | "suspended" | "expired"; testExpiresAt: string | null; hostingExpiresAt?: string | null };
export type NfcProject = { id: string; code: string; url: string; version: number; draft: NfcDocument; published: NfcDocument | null; hasChanges: boolean; publishedAt: string | null; updatedAt: string; activation?: NfcActivation; archivedAt?: string | null; purgeAfter?: string | null; inactiveDeadline?: string | null };
export type NfcSettings = { nfcEnabled?: boolean; nfcTestMode?: boolean; nfcTestEmails?: string[] };
export const NFC_FREE_PROJECTS = 3;
export const NFC_TEST_DAYS = 7;
export function nfcCustomerAllowed(settings: NfcSettings, email?: string | null) {
  return Boolean(settings.nfcEnabled && (!settings.nfcTestMode || email && settings.nfcTestEmails?.some(value => value.toLowerCase() === email.trim().toLowerCase())));
}
export function publicNfcSettings<T extends NfcSettings>(settings: T): Omit<T, "nfcTestEmails"> {
  const publicSettings = { ...settings }; delete publicSettings.nfcTestEmails;
  return { ...publicSettings, ...(settings.nfcTestMode ? { nfcEnabled: false } : {}) };
}
export function nfcProjectIsLive(project: Pick<NfcProject, "published" | "activation">) {
  return Boolean(project.published && (!project.activation || ["active", "test"].includes(project.activation.status)));
}
export function nfcActivationLabel(activation?: NfcActivation) {
  return ({ pending_purchase: "Aguardando compra NFC paga", active: "Ativo com sua compra", test: "Teste temporário", test_expired: "Teste encerrado", suspended: "Página suspensa · fale com a loja", expired: "Hospedagem vencida · fale com a loja para renovar" })[activation?.status ?? "active"];
}
export const NFC_TOOLS_ANDROID = "https://play.google.com/store/apps/details?id=com.wakdev.wdnfc";
export const NFC_TOOLS_IOS = "https://apps.apple.com/app/nfc-tools/id1252962749";
export function nfcLineLabel(choice?: NfcChoice | null) { return choice?.mode === "team" ? "Receber já gravado" : "Gravar em casa · tag sem conteúdo e regravável"; }
