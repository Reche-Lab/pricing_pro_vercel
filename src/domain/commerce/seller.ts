import { z } from "zod";
import { isValidCpfOrCnpj, onlyDigits } from "@/lib/validation/documents";
import type { StoreSettings } from "./schemas";

// A read-only projection of General settings; never a second seller registration.
export const storeSellerSchema = z.object({
  companyName: z.string().max(300), document: z.string().max(50), phone: z.string().max(50),
  address: z.object({
    street: z.string().max(300), number: z.string().max(50), complement: z.string().max(300),
    district: z.string().max(200), city: z.string().max(200), state: z.string().max(50), postalCode: z.string().max(30),
  }).strict(),
}).strict();
export type StoreSeller = z.infer<typeof storeSellerSchema>;

export function storePhoneLinks(value: string) {
  if (!/^[+\d\s().-]+$/.test(value)) return null;
  const digits = onlyDigits(value);
  const international = value.trim().startsWith("+") || digits.length > 11 ? digits : `55${digits}`;
  return /^[1-9]\d{9,14}$/.test(international) ? { tel: `tel:+${international}`, whatsapp: `https://wa.me/${international}` } : null;
}

export function sellerIdentityEnabled(slug: string, settings?: Pick<StoreSettings, "publishSellerIdentity">) {
  return settings?.publishSellerIdentity ?? slug === "ground-shop";
}

export function storeSellerIdentity(slug: string, settings?: StoreSettings): StoreSeller | null {
  if (!sellerIdentityEnabled(slug, settings)) return null;
  const parsed = storeSellerSchema.safeParse(settings?.seller);
  return parsed.success ? parsed.data : null;
}

export function sellerDocument(seller: StoreSeller) {
  const digits = onlyDigits(seller.document);
  if (!digits || !isValidCpfOrCnpj(digits)) return "";
  return digits.length === 14
    ? digits.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5")
    : digits.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4");
}

export function sellerAddress(seller: StoreSeller) {
  const a = seller.address;
  const street = [a.street, a.number, a.complement].filter(Boolean).join(", ");
  const locality = [a.city, a.state].filter(Boolean).join(" - ");
  const cep = onlyDigits(a.postalCode).replace(/^(\d{5})(\d{3})$/, "$1-$2");
  return [street, a.district, locality, cep].filter(Boolean).join(" · ");
}

export function sellerIdentityText(slug: string, settings?: StoreSettings) {
  const seller = storeSellerIdentity(slug, settings);
  if (!seller) return `A compra é feita com a loja ${settings?.name || "identificada nesta página"}. Solicite ao atendimento os dados do vendedor e qualquer informação que faltar antes de concluir o pedido.`;
  const document = sellerDocument(seller), address = sellerAddress(seller);
  return [`Empresa cadastrada: ${seller.companyName || settings?.name}.`,
    document ? `${onlyDigits(document).length === 14 ? "CNPJ" : "CPF"}: ${document}.` : "",
    address ? `Endereço do remetente / expedição: ${address}.` : "",
  ].filter(Boolean).join(" ");
}

export function sellerStructuredData(slug: string, settings: StoreSettings) {
  const seller = storeSellerIdentity(slug, settings);
  if (!seller) return {};
  const document = sellerDocument(seller), a = seller.address;
  return {
    ...(document ? { taxID: document } : {}),
    ...(a.street && a.city && a.state && a.postalCode ? { address: {
      "@type": "PostalAddress", streetAddress: [a.street, a.number, a.complement].filter(Boolean).join(", "),
      addressLocality: a.city, addressRegion: a.state, postalCode: a.postalCode, addressCountry: "BR",
    } } : {}),
  };
}
