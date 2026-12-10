import { describe, expect, it } from "vitest";
import { invoiceAccessKey, normalizeInvoiceKeyInput, olistInvoiceFiscal, stateRegistrationSchema } from "@/domain/shipping/fiscal";
describe("shipping fiscal identifiers", () => {
  const key = "1".repeat(44);
  it("accepts complete keys and removes separators without truncating or adding digits", () => {
    expect(invoiceAccessKey(key.match(/.{4}/g)!.join(" "))).toBe(key);
    expect(normalizeInvoiceKeyInput("12.34-56 78")).toBe("12345678");
    for (const value of [null, Number(key), "1".repeat(43), "1".repeat(45), `NFe${key}`, "000226", `https://example.test/${key}`]) expect(invoiceAccessKey(value)).toBeNull();
  });
  it("reads documented and legacy response envelopes without using the invoice number", () => {
    for (const value of [{ situacao: 6, chaveAcesso: key }, { nota: { situacao: 6, chave: key } }, { data: { nota: { situacao: 6, chaveNfe: key } } }]) expect(olistInvoiceFiscal(value).key).toBe(key);
    expect(olistInvoiceFiscal({ situacao: 6, numero: key, transportador: { chaveAcesso: key } }).key).toBeNull();
  });
  it("normalizes a registration or an explicitly selected exemption, never inferring exemption from blank", () => {
    expect(stateRegistrationSchema.parse(" isento ")).toBe("ISENTO");
    expect(stateRegistrationSchema.parse("110.042.490.114")).toBe("110042490114");
    expect(stateRegistrationSchema.parse("P011.004.243/002")).toBe("P011004243002");
    expect(stateRegistrationSchema.parse("")).toBe("");
    for (const value of ["não sei", "ISENTA", "<script>", "1".repeat(31)]) expect(stateRegistrationSchema.safeParse(value).success).toBe(false);
  });
});
