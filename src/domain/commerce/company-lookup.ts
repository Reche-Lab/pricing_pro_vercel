import { z } from "zod";
import { stateRegistrationSchema } from "@/domain/shipping/fiscal";
import { isValidCnpj } from "@/lib/validation/documents";
import { addressSchema } from "./schemas";

export const companyDocumentSchema = z.string().regex(/^\d{14}$/).refine(isValidCnpj, "Confira os números do CNPJ.");
export const companyLookupSchema = z.object({
  document: companyDocumentSchema,
  name: z.string().trim().min(2).max(100),
  state: addressSchema.shape.state,
  status: z.string().max(80),
  registrations: z.array(z.object({
    state: addressSchema.shape.state,
    number: stateRegistrationSchema.refine(value => Boolean(value) && value !== "ISENTO"),
  }).strict()).max(30),
  source: z.enum(["cnpj_ws", "brasil_api"]),
}).strict();
export type CompanyLookup = z.infer<typeof companyLookupSchema>;
export type CompanyLookupResult = { company: CompanyLookup | null; status: "found" | "not_found" | "unavailable" };

export function companyRegistration(company: CompanyLookup, billingState: string) {
  const state = billingState || company.state;
  const numbers = [...new Set(company.registrations.filter(item => item.state === state).map(item => item.number))];
  return numbers.length === 1 ? numbers[0] : null;
}
