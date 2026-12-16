import { z } from "zod";
import { stateRegistrationSchema } from "@/domain/shipping/fiscal";

export const fiscalFieldsSchema = z.object({
  name: z.string().trim().min(2, "Informe a razão social.").max(100),
  stateRegistration: stateRegistrationSchema.refine(Boolean, "Informe a inscrição estadual ou selecione ISENTO."),
}).strict();
export const fiscalActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("lookup") }).strict(),
  z.object({ action: z.literal("update"), reviewToken: z.string().regex(/^[a-f0-9]{64}$/),
    fields: fiscalFieldsSchema, note: z.string().trim().min(5).max(500), confirmed: z.literal(true),
  }).strict(),
  z.object({ action: z.literal("resume"), reviewToken: z.string().regex(/^[a-f0-9]{64}$/),
    note: z.string().trim().min(5).max(500), confirmed: z.literal(true),
  }).strict(),
]);
export type FiscalFields = z.infer<typeof fiscalFieldsSchema>;
export type FiscalParty = FiscalFields & { state: string };
export type CommerceFiscalReview = {
  document: string; billing: FiscalParty; contact: FiscalParty | null; customerId: string | null;
  invoice: { id: string; number: string | null; status: number; party: FiscalParty } | null;
  editable: boolean; blockedReason: string; canResume: boolean; reviewToken: string;
};
